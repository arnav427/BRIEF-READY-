import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  deleteUser,
  reauthenticateWithPopup,
  updateProfile,
  type User,
} from 'firebase/auth';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { AI_CONFIG } from '../config/ai';
import { buildPublicReviewSnapshot } from '../engine/clientApproval';
import { buildPublicChangeRequestSnapshot } from '../engine/scopeControl';
import {
  getItem as safeGetStorageItem,
  removeItem as safeRemoveStorageItem,
  setItem as safeSetStorageItem,
} from '../utils/safeStorage';
import type {
  AnalysisState,
  ApprovalSnapshot,
  ChangeLogEntry,
  ChangeRequestRecord,
  ConversationThread,
  ProjectDecisionEvent,
  ProjectStatus,
  ReviewApprovalStatus,
  ReviewRequestRecord,
  SavedProject,
  ScopeVersion,
  UserProfile,
} from '../engine/types';
import { auth, db, googleProvider, handleFirestoreError, OperationType, storage } from './firebase';

function makeSafeId(prefix: string): string {
  const webCrypto = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  let rand = '';
  if (webCrypto && typeof webCrypto.randomUUID === 'function') {
    rand = webCrypto.randomUUID().replace(/-/g, '').slice(0, 16);
  } else if (webCrypto && typeof webCrypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(8);
    webCrypto.getRandomValues(bytes);
    rand = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } else {
    throw new Error('Cryptographic random generator is unavailable.');
  }
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function toSafeEventDocId(candidateId: string | undefined): string {
  if (candidateId && /^[a-zA-Z0-9_-]{4,120}$/.test(candidateId)) {
    return candidateId;
  }
  return makeSafeId('ev');
}

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (
    val !== null &&
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate?: unknown }).toDate === 'function'
  ) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (
    val !== null &&
    typeof val === 'object' &&
    'seconds' in val &&
    typeof (val as { seconds?: unknown }).seconds === 'number'
  ) {
    const tsObj = val as { seconds: number; nanoseconds?: unknown };
    const secs = tsObj.seconds;
    const nanos = typeof tsObj.nanoseconds === 'number' ? tsObj.nanoseconds : 0;
    return new Date(secs * 1000 + Math.floor(nanos / 1_000_000)).toISOString();
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return new Date(val).toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

function sanitizeProjectPayload(params: {
  ownerUid: string;
  title: string;
  status: ProjectStatus;
  state: AnalysisState;
  version: number;
}) {
  const { ownerUid, title, status, state, version } = params;
  return stripUndefined({
    ownerUid,
    title: title.trim().slice(0, 160) || 'Untitled Project',
    projectType: state.projectType,
    status,
    sourceLanguage: state.sourceLanguage,
    outputLanguage: state.outputLanguage,
    originalText: state.originalText.slice(0, AI_CONFIG.maxInputChars),
    requirements: state.requirements.slice(0, 120),
    questions: state.questions.slice(0, 120),
    contradictions: state.contradictions.slice(0, 30),
    naDecisions: state.naDecisions.slice(0, 8),
    clarityScore: state.clarity.score,
    clarityHistory: state.clarityHistory.slice(-30),
    scopeChanges: (state.scopeChanges ?? []).slice(0, 80),
    approvalSnapshots: (state.approvalSnapshots ?? []).slice(-25),
    reviewRequests: (state.reviewRequests ?? []).slice(-25),
    scopeVersions: (state.scopeVersions ?? []).slice(-25),
    changeRequests: (state.changeRequests ?? []).slice(-40),
    activeApprovedVersion: state.activeApprovedVersion ?? null,
    conversationThread: state.conversationThread ?? null,
    manualBriefOverrides: state.manualBriefOverrides ?? {},
    deliverableChecks: state.deliverableChecks ?? {},
    aiUsed: Boolean(state.aiUsed),
    lastAnalysisDurationMs:
      typeof state.analysisDurationMs === 'number' &&
      Number.isFinite(state.analysisDurationMs) &&
      state.analysisDurationMs >= 0
        ? Math.min(600_000, Math.round(state.analysisDurationMs * 10) / 10)
        : null,
    manualEstimateMinutes:
      typeof state.manualEstimateMinutes === 'number' &&
      Number.isFinite(state.manualEstimateMinutes) &&
      state.manualEstimateMinutes >= 0
        ? Math.min(100_000, Math.round(state.manualEstimateMinutes))
        : null,
    version,
  });
}

// ---------------------------------------------------------------------------
// User Profile Operations (/users/{uid})
// ---------------------------------------------------------------------------
export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      uid: String(d.uid),
      displayName: String(d.displayName ?? ''),
      email: String(d.email ?? ''),
      preferredLanguage: (d.preferredLanguage ?? 'en') as UserProfile['preferredLanguage'],
      timezone: String(d.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC'),
      professionalRole: String(d.professionalRole ?? 'Freelancer'),
      defaultProjectType: (d.defaultProjectType ?? 'website') as UserProfile['defaultProjectType'],
      photoUrl: typeof d.photoUrl === 'string' && d.photoUrl.startsWith('https://') ? d.photoUrl : null,
      onboardingCompleted: Boolean(d.onboardingCompleted),
      createdAt: timestampToIso(d.createdAt),
      updatedAt: timestampToIso(d.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserProfile(
  profile: Omit<UserProfile, 'createdAt' | 'updatedAt'>,
  isNew: boolean
): Promise<void> {
  const path = `users/${profile.uid}`;
  const refDoc = doc(db, 'users', profile.uid);
  const validPhotoUrl =
    typeof profile.photoUrl === 'string' &&
    profile.photoUrl.startsWith('https://') &&
    profile.photoUrl.length <= 1024
      ? profile.photoUrl
      : null;

  const sanitized = {
    uid: profile.uid,
    displayName: profile.displayName.trim().slice(0, 120),
    email: (profile.email.trim() || 'user@example.com').slice(0, 254),
    preferredLanguage: profile.preferredLanguage,
    timezone: (profile.timezone || 'UTC').slice(0, 80),
    professionalRole: (profile.professionalRole || 'Freelancer').slice(0, 60),
    defaultProjectType: profile.defaultProjectType,
    photoUrl: validPhotoUrl,
    onboardingCompleted: Boolean(profile.onboardingCompleted),
  };

  try {
    if (isNew) {
      await setDoc(refDoc, {
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(refDoc, {
        displayName: sanitized.displayName,
        email: sanitized.email,
        preferredLanguage: sanitized.preferredLanguage,
        timezone: sanitized.timezone,
        professionalRole: sanitized.professionalRole,
        defaultProjectType: sanitized.defaultProjectType,
        photoUrl: sanitized.photoUrl,
        onboardingCompleted: sanitized.onboardingCompleted,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

// ---------------------------------------------------------------------------
// Profile Photo Storage & Validation
// ---------------------------------------------------------------------------
export const ALLOWED_AVATAR_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB

export function validateAvatarFile(file: File): string | null {
  if (!ALLOWED_AVATAR_MIME_TYPES.includes(file.type as (typeof ALLOWED_AVATAR_MIME_TYPES)[number])) {
    return 'Unsupported file type. Please choose a JPG, PNG, or WebP image.';
  }
  if (file.size > MAX_AVATAR_BYTES) {
    return 'Image exceeds the 2 MB size limit. Choose a smaller photo.';
  }
  return null;
}

export function getLocalAvatarFallback(uid: string): string | null {
  return safeGetStorageItem(`briefready_local_avatar_${uid}`);
}

export function saveLocalAvatarFallback(uid: string, dataUrl: string): void {
  safeSetStorageItem(`briefready_local_avatar_${uid}`, dataUrl);
}

export function clearLocalAvatarFallback(uid: string): void {
  safeRemoveStorageItem(`briefready_local_avatar_${uid}`);
}

export async function uploadProfilePhotoToStorage(
  user: User,
  file: File
): Promise<string> {
  const validationErr = validateAvatarFile(file);
  if (validationErr) {
    throw new Error(validationErr);
  }
  if (!storage) {
    throw new Error('Firebase Storage is not configured for this project.');
  }

  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const storageRef = ref(storage, `users/${user.uid}/profile_avatar.${ext}`);

  const uploadPromise = (async () => {
    await uploadBytes(storageRef, file, {
      contentType: file.type,
      cacheControl: 'public,max-age=3600',
    });
    return getDownloadURL(storageRef);
  })();

  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(
      () =>
        reject(
          new Error(
            'Cloud storage upload timed out. Firebase Storage may not be enabled or rules may block uploads.'
          )
        ),
      10_000
    );
  });

  const downloadUrl = await Promise.race([uploadPromise, timeoutPromise]);

  await updateProfile(user, { photoURL: downloadUrl });
  clearLocalAvatarFallback(user.uid);
  return downloadUrl;
}

export async function removeProfilePhotoFromAccount(
  user: User,
  currentPhotoUrl?: string | null
): Promise<void> {
  clearLocalAvatarFallback(user.uid);
  if (storage && currentPhotoUrl && currentPhotoUrl.includes('firebasestorage')) {
    try {
      const targetRef = ref(storage, currentPhotoUrl);
      await deleteObject(targetRef);
    } catch {
      // Ignore if object no longer exists or storage bucket is unavailable
    }
  }
  try {
    await updateProfile(user, { photoURL: '' });
  } catch {
    // Non-fatal if auth update fails
  }
}

// ---------------------------------------------------------------------------
// Saved Projects Operations (/projects/{projectId})
// ---------------------------------------------------------------------------
function mapDocToSavedProject(id: string, d: Record<string, unknown>): SavedProject {
  return {
    id,
    ownerUid: String(d.ownerUid),
    title: String(d.title ?? 'Untitled Project'),
    projectType: d.projectType as SavedProject['projectType'],
    status: d.status as SavedProject['status'],
    sourceLanguage: (d.sourceLanguage ?? 'en') as SavedProject['sourceLanguage'],
    outputLanguage: (d.outputLanguage ?? 'en') as SavedProject['outputLanguage'],
    originalText: String(d.originalText ?? ''),
    requirements: Array.isArray(d.requirements) ? d.requirements : [],
    questions: Array.isArray(d.questions) ? d.questions : [],
    contradictions: Array.isArray(d.contradictions) ? d.contradictions : [],
    naDecisions: Array.isArray(d.naDecisions) ? d.naDecisions : [],
    clarityScore: typeof d.clarityScore === 'number' ? d.clarityScore : null,
    clarityHistory: Array.isArray(d.clarityHistory) ? d.clarityHistory : [],
    scopeChanges: Array.isArray(d.scopeChanges) ? d.scopeChanges : [],
    approvalSnapshots: Array.isArray(d.approvalSnapshots) ? d.approvalSnapshots : [],
    reviewRequests: Array.isArray(d.reviewRequests) ? d.reviewRequests : [],
    scopeVersions: Array.isArray(d.scopeVersions) ? (d.scopeVersions as ScopeVersion[]) : [],
    changeRequests: Array.isArray(d.changeRequests) ? (d.changeRequests as ChangeRequestRecord[]) : [],
    activeApprovedVersion:
      typeof d.activeApprovedVersion === 'string' ? d.activeApprovedVersion : null,
    conversationThread:
      d.conversationThread && typeof d.conversationThread === 'object'
        ? (d.conversationThread as ConversationThread)
        : null,
    manualBriefOverrides: (d.manualBriefOverrides as SavedProject['manualBriefOverrides']) ?? {},
    deliverableChecks: (d.deliverableChecks as SavedProject['deliverableChecks']) ?? {},
    aiUsed: Boolean(d.aiUsed),
    lastAnalysisDurationMs:
      typeof d.lastAnalysisDurationMs === 'number' && Number.isFinite(d.lastAnalysisDurationMs)
        ? d.lastAnalysisDurationMs
        : null,
    manualEstimateMinutes:
      typeof d.manualEstimateMinutes === 'number' && Number.isFinite(d.manualEstimateMinutes)
        ? d.manualEstimateMinutes
        : null,
    version: Number(d.version ?? 1),
    createdAt: timestampToIso(d.createdAt),
    updatedAt: timestampToIso(d.updatedAt),
  };
}

export async function loadSavedProjectById(
  projectId: string,
  ownerUid: string
): Promise<SavedProject | null> {
  const safeId = projectId.trim();
  if (!safeId || safeId.includes('/')) return null;
  const path = `projects/${safeId}`;
  try {
    const snap = await getDoc(doc(db, 'projects', safeId));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    if (String(data.ownerUid ?? '') !== ownerUid) {
      throw new Error('PERMISSION_DENIED: You do not have permission to open this project.');
    }
    return mapDocToSavedProject(snap.id, data);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('PERMISSION_DENIED:')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listUserProjects(uid: string): Promise<SavedProject[]> {
  const path = 'projects';
  try {
    const q = query(
      collection(db, path),
      where('ownerUid', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) =>
      mapDocToSavedProject(docSnap.id, docSnap.data() as Record<string, unknown>)
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('index') || msg.includes('failed-precondition')) {
      try {
        const fallbackQ = query(
          collection(db, path),
          where('ownerUid', '==', uid),
          limit(100)
        );
        const snap = await getDocs(fallbackQ);
        const items = snap.docs.map((docSnap) =>
          mapDocToSavedProject(docSnap.id, docSnap.data() as Record<string, unknown>)
        );
        return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createSavedProject(params: {
  ownerUid: string;
  title: string;
  status: ProjectStatus;
  state: AnalysisState;
}): Promise<string> {
  const projectId = makeSafeId('proj');
  const path = `projects/${projectId}`;
  const payload = sanitizeProjectPayload({
    ownerUid: params.ownerUid,
    title: params.title,
    status: params.status,
    state: params.state,
    version: 1,
  });

  try {
    await setDoc(doc(db, 'projects', projectId), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const batch = writeBatch(db);
    const createdEventId = makeSafeId('ev');
    batch.set(doc(db, 'projects', projectId, 'history', createdEventId), {
      projectId,
      ownerUid: params.ownerUid,
      eventType: 'project_created',
      actorType: 'user',
      description: `Created project "${payload.title}"`.slice(0, 320),
      action: 'Project Created',
      field: 'project',
      previousValue: 'None',
      newValue: payload.title.slice(0, 500),
      createdAt: serverTimestamp(),
    });

    const entries = params.state.changeLog.slice(-15);
    for (const entry of entries) {
      const evId = toSafeEventDocId(entry.id);
      batch.set(doc(db, 'projects', projectId, 'history', evId), {
        projectId,
        ownerUid: params.ownerUid,
        action: (entry.action || 'Edited').slice(0, 80),
        field: (entry.field || 'scope').slice(0, 80),
        previousValue: (entry.previousValue || '').slice(0, 500),
        newValue: (entry.newValue || '').slice(0, 500),
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return projectId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function assertUpdateSavedProjectVersionPreconditions(params: {
  exists: boolean;
  docOwnerUid?: string;
  ownerUid: string;
  currentVersion: number;
  expectedCurrentVersion?: number;
}): void {
  if (!params.exists || params.docOwnerUid !== params.ownerUid) {
    throw new Error('PERMISSION_DENIED: Project not found or permission denied.');
  }
  if (
    params.expectedCurrentVersion != null &&
    params.currentVersion !== params.expectedCurrentVersion
  ) {
    throw new Error(
      `VERSION_CONFLICT: This project was modified in another tab (expected v${params.expectedCurrentVersion}, found v${params.currentVersion}). Refresh to load the latest changes.`
    );
  }
}

export async function updateSavedProject(params: {
  projectId: string;
  ownerUid: string;
  title: string;
  status: ProjectStatus;
  state: AnalysisState;
  nextVersion: number;
  expectedCurrentVersion?: number;
  newAuditEntries?: ChangeLogEntry[];
  newDecisionEvents?: ProjectDecisionEvent[];
}): Promise<number> {
  const path = `projects/${params.projectId}`;
  const payload = sanitizeProjectPayload({
    ownerUid: params.ownerUid,
    title: params.title,
    status: params.status,
    state: params.state,
    version: params.nextVersion,
  });

  try {
    const committedVersion = await runTransaction(db, async (tx) => {
      const projRef = doc(db, 'projects', params.projectId);
      const projSnap = await tx.get(projRef);
      const currentVersion = Number(projSnap.data()?.version ?? 1);

      assertUpdateSavedProjectVersionPreconditions({
        exists: projSnap.exists(),
        docOwnerUid: projSnap.data()?.ownerUid ? String(projSnap.data()?.ownerUid) : undefined,
        ownerUid: params.ownerUid,
        currentVersion,
        expectedCurrentVersion: params.expectedCurrentVersion,
      });

      const resolvedNextVersion = Math.max(payload.version, currentVersion + 1);

      tx.update(projRef, {
        title: payload.title,
        projectType: payload.projectType,
        status: payload.status,
        sourceLanguage: payload.sourceLanguage,
        outputLanguage: payload.outputLanguage,
        originalText: payload.originalText,
        requirements: payload.requirements,
        questions: payload.questions,
        contradictions: payload.contradictions,
        naDecisions: payload.naDecisions,
        clarityScore: payload.clarityScore,
        clarityHistory: payload.clarityHistory,
        scopeChanges: payload.scopeChanges,
        approvalSnapshots: payload.approvalSnapshots,
        reviewRequests: payload.reviewRequests,
        scopeVersions: payload.scopeVersions,
        changeRequests: payload.changeRequests,
        activeApprovedVersion: payload.activeApprovedVersion,
        conversationThread: payload.conversationThread,
        manualBriefOverrides: payload.manualBriefOverrides,
        deliverableChecks: payload.deliverableChecks,
        aiUsed: payload.aiUsed,
        lastAnalysisDurationMs: payload.lastAnalysisDurationMs,
        manualEstimateMinutes: payload.manualEstimateMinutes,
        version: resolvedNextVersion,
        updatedAt: serverTimestamp(),
      });

      const writtenIds = new Set<string>();
      const decisionEvents = (params.newDecisionEvents ?? []).slice(-12);
      for (const ev of decisionEvents) {
        const eventId = toSafeEventDocId(ev.id);
        if (writtenIds.has(eventId)) continue;
        writtenIds.add(eventId);
        tx.set(doc(db, 'projects', params.projectId, 'history', eventId), {
          projectId: params.projectId,
          ownerUid: params.ownerUid,
          action: (ev.eventType || 'decision').slice(0, 80),
          field: ev.relatedRequirementId ? `req:${ev.relatedRequirementId}`.slice(0, 80) : 'decision',
          previousValue: (ev.previousValue ?? '').slice(0, 500),
          newValue: (ev.newValue ?? ev.description ?? '').slice(0, 500),
          eventType: ev.eventType.slice(0, 64),
          actorType: ev.actorType,
          description: ev.description.slice(0, 320),
          relatedRequirementId: ev.relatedRequirementId ? ev.relatedRequirementId.slice(0, 128) : null,
          createdAt: serverTimestamp(),
        });
      }

      if (decisionEvents.length === 0 && params.newAuditEntries && params.newAuditEntries.length > 0) {
        for (const entry of params.newAuditEntries.slice(-10)) {
          const eventId = toSafeEventDocId(entry.id);
          if (writtenIds.has(eventId)) continue;
          writtenIds.add(eventId);
          tx.set(doc(db, 'projects', params.projectId, 'history', eventId), {
            projectId: params.projectId,
            ownerUid: params.ownerUid,
            action: (entry.action || 'Edited').slice(0, 80),
            field: (entry.field || 'scope').slice(0, 80),
            previousValue: (entry.previousValue || '').slice(0, 500),
            newValue: (entry.newValue || '').slice(0, 500),
            createdAt: serverTimestamp(),
          });
        }
      }

      return resolvedNextVersion;
    });

    return committedVersion;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.startsWith('VERSION_CONFLICT:') || error.message.startsWith('PERMISSION_DENIED:'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function renameOrUpdateProjectStatus(
  projectId: string,
  title: string,
  status: ProjectStatus
): Promise<void> {
  const path = `projects/${projectId}`;
  try {
    await updateDoc(doc(db, 'projects', projectId), {
      title: title.trim().slice(0, 160) || 'Untitled Project',
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function duplicateSavedProject(project: SavedProject): Promise<string> {
  const newId = makeSafeId('proj');
  const path = `projects/${newId}`;
  try {
    await setDoc(doc(db, 'projects', newId), {
      ownerUid: project.ownerUid,
      title: `${project.title} (Copy)`.slice(0, 160),
      projectType: project.projectType,
      status: 'draft',
      sourceLanguage: project.sourceLanguage,
      outputLanguage: project.outputLanguage,
      originalText: project.originalText.slice(0, AI_CONFIG.maxInputChars),
      requirements: project.requirements.slice(0, 120),
      questions: project.questions.slice(0, 120),
      contradictions: project.contradictions.slice(0, 30),
      naDecisions: project.naDecisions.slice(0, 8),
      clarityScore: project.clarityScore,
      clarityHistory: project.clarityHistory.slice(-30),
      scopeChanges: (project.scopeChanges ?? []).slice(0, 80),
      approvalSnapshots: [],
      reviewRequests: [],
      manualBriefOverrides: project.manualBriefOverrides ?? {},
      deliverableChecks: project.deliverableChecks ?? {},
      aiUsed: project.aiUsed,
      version: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return newId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function appendAuditEvent(
  projectId: string,
  ownerUid: string,
  entry: ChangeLogEntry
): Promise<void> {
  const eventId = makeSafeId('ev');
  const path = `projects/${projectId}/history/${eventId}`;
  try {
    await setDoc(doc(db, 'projects', projectId, 'history', eventId), {
      projectId,
      ownerUid,
      action: (entry.action || 'Edited').slice(0, 80),
      field: (entry.field || 'scope').slice(0, 80),
      previousValue: (entry.previousValue || '').slice(0, 500),
      newValue: (entry.newValue || '').slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function appendDecisionHistoryEvent(
  projectId: string,
  ownerUid: string,
  ev: {
    eventType: ProjectDecisionEvent['eventType'];
    actorType: ProjectDecisionEvent['actorType'];
    description: string;
    relatedRequirementId?: string | null;
    action: string;
    field: string;
    previousValue?: string;
    newValue?: string;
  }
): Promise<void> {
  const eventId = makeSafeId('ev');
  const path = `projects/${projectId}/history/${eventId}`;
  try {
    await setDoc(doc(db, 'projects', projectId, 'history', eventId), {
      projectId,
      ownerUid,
      action: (ev.action || ev.eventType).slice(0, 80),
      field: (ev.field || 'decision').slice(0, 80),
      previousValue: (ev.previousValue ?? '').slice(0, 500),
      newValue: (ev.newValue ?? '').slice(0, 500),
      eventType: ev.eventType.slice(0, 64),
      actorType: ev.actorType,
      description: ev.description.slice(0, 320),
      relatedRequirementId: ev.relatedRequirementId ? ev.relatedRequirementId.slice(0, 128) : null,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listProjectHistory(
  projectId: string,
  ownerUid: string
): Promise<ChangeLogEntry[]> {
  const path = `projects/${projectId}/history`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'history'),
      where('ownerUid', '==', ownerUid),
      limit(80)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          timestamp: timestampToIso(data.createdAt),
          action: String(data.action ?? ''),
          field: String(data.field ?? ''),
          previousValue: String(data.previousValue ?? ''),
          newValue: String(data.newValue ?? ''),
        };
      })
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listProjectDecisionHistory(
  projectId: string,
  ownerUid: string
): Promise<ProjectDecisionEvent[]> {
  const path = `projects/${projectId}/history`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'history'),
      where('ownerUid', '==', ownerUid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        const eventType = (data.eventType || 'requirement_edited') as ProjectDecisionEvent['eventType'];
        const actorType = (data.actorType || 'user') as ProjectDecisionEvent['actorType'];
        const description = data.description
          ? String(data.description)
          : `${String(data.action ?? '')} (${String(data.field ?? '')})`;
        return {
          id: d.id,
          projectId,
          eventType,
          description,
          timestamp: timestampToIso(data.createdAt),
          actorType,
          relatedRequirementId:
            typeof data.relatedRequirementId === 'string' ? data.relatedRequirementId : null,
          previousValue: data.previousValue ? String(data.previousValue) : undefined,
          newValue: data.newValue ? String(data.newValue) : undefined,
        };
      })
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ---------------------------------------------------------------------------
// Public Client Review Links (/reviewLinks/{tokenHash})
// ---------------------------------------------------------------------------
export async function createPublicReviewLink(params: {
  ownerUid: string;
  projectId: string;
  snapshot: ApprovalSnapshot;
  request: ReviewRequestRecord;
}): Promise<void> {
  const { ownerUid, projectId, snapshot, request } = params;
  const path = `reviewLinks/${request.tokenHash}`;
  const publicSnapshot = stripUndefined(buildPublicReviewSnapshot(snapshot, request));
  try {
    await setDoc(doc(db, 'reviewLinks', request.tokenHash), {
      tokenHash: request.tokenHash,
      ownerUid,
      projectId,
      requestId: request.id,
      version: request.version,
      status: 'awaiting_client_review',
      revoked: false,
      expiresAt: Timestamp.fromDate(new Date(request.expiresAt)),
      createdAt: serverTimestamp(),
      revokedAt: null,
      respondedAt: null,
      clientName: null,
      clientFeedback: null,
      snapshot: publicSnapshot,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function revokePublicReviewLink(tokenHash: string): Promise<void> {
  const path = `reviewLinks/${tokenHash}`;
  try {
    await updateDoc(doc(db, 'reviewLinks', tokenHash), {
      revoked: true,
      status: 'revoked',
      revokedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteReviewLinkByHash(tokenHash: string): Promise<void> {
  if (!/^[a-f0-9]{64}$/.test(tokenHash)) return;
  try {
    await deleteDoc(doc(db, 'reviewLinks', tokenHash));
  } catch {
    // Ignore if already deleted or unavailable
  }
}

export function resolveReviewLinkStateFromDoc(
  d: Record<string, unknown>,
  nowMs = Date.now()
): {
  status: ReviewApprovalStatus;
  revoked: boolean;
  expired: boolean;
  expiresAt: string | null;
  respondedAt: string | null;
  clientName: string | null;
  clientFeedback: string | null;
} {
  const rawStatus = (d.status ?? 'awaiting_client_review') as ReviewApprovalStatus;
  const revoked = Boolean(d.revoked);
  const expiresAt = d.expiresAt ? timestampToIso(d.expiresAt) : null;
  const expiresMs = expiresAt ? Date.parse(expiresAt) : Number.NaN;
  const isExpired =
    !revoked &&
    rawStatus === 'awaiting_client_review' &&
    (!Number.isFinite(expiresMs) || expiresMs <= nowMs);

  return {
    status: isExpired ? 'expired' : rawStatus,
    revoked,
    expired: isExpired,
    expiresAt,
    respondedAt: d.respondedAt ? timestampToIso(d.respondedAt) : null,
    clientName: typeof d.clientName === 'string' ? d.clientName : null,
    clientFeedback: typeof d.clientFeedback === 'string' ? d.clientFeedback : null,
  };
}

export async function fetchReviewLinkStatus(tokenHash: string): Promise<{
  status: ReviewApprovalStatus;
  revoked: boolean;
  expired: boolean;
  expiresAt: string | null;
  respondedAt: string | null;
  clientName: string | null;
  clientFeedback: string | null;
} | null> {
  const path = `reviewLinks/${tokenHash}`;
  try {
    const snap = await getDoc(doc(db, 'reviewLinks', tokenHash));
    if (!snap.exists()) return null;
    return resolveReviewLinkStateFromDoc(snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

// ---------------------------------------------------------------------------
// Round 3: Subcollections + Transactional Versioned Scope Control
// ---------------------------------------------------------------------------
export async function saveConversationThreadDoc(params: {
  projectId: string;
  ownerUid: string;
  thread: ConversationThread;
}): Promise<void> {
  const { projectId, ownerUid, thread } = params;
  const path = `projects/${projectId}/conversations/${thread.id}`;
  try {
    await setDoc(doc(db, 'projects', projectId, 'conversations', thread.id), {
      ...stripUndefined(thread),
      projectId,
      ownerUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listProjectScopeVersions(
  projectId: string,
  ownerUid: string
): Promise<ScopeVersion[]> {
  const path = `projects/${projectId}/scopeVersions`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'scopeVersions'),
      where('ownerUid', '==', ownerUid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as ScopeVersion)
      .sort((a, b) =>
        a.semanticMajor !== b.semanticMajor
          ? a.semanticMajor - b.semanticMajor
          : a.semanticMinor - b.semanticMinor
      );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listProjectChangeRequests(
  projectId: string,
  ownerUid: string
): Promise<ChangeRequestRecord[]> {
  const path = `projects/${projectId}/changeRequests`;
  try {
    const q = query(
      collection(db, 'projects', projectId, 'changeRequests'),
      where('ownerUid', '==', ownerUid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as ChangeRequestRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function assertImmutableVersionPreconditions(params: {
  projExists: boolean;
  projOwnerUid?: string;
  ownerUid: string;
  verExists: boolean;
  existingVersions: ScopeVersion[];
  activeApprovedVersion?: string | null;
  scopeVersion: ScopeVersion;
}): void {
  if (!params.projExists || params.projOwnerUid !== params.ownerUid) {
    throw new Error('PERMISSION_DENIED: Project not found or permission denied.');
  }
  const hasDuplicateSemantic = params.existingVersions.some(
    (v) =>
      v.version === params.scopeVersion.version ||
      (v.semanticMajor === params.scopeVersion.semanticMajor &&
        v.semanticMinor === params.scopeVersion.semanticMinor)
  );
  if (
    params.verExists ||
    hasDuplicateSemantic ||
    params.activeApprovedVersion === params.scopeVersion.version
  ) {
    throw new Error(
      `CONFLICT: Scope Version v${params.scopeVersion.version} already exists and is immutable.`
    );
  }
}

export async function commitImmutableScopeVersionTransaction(params: {
  projectId: string;
  ownerUid: string;
  scopeVersion: ScopeVersion;
}): Promise<void> {
  const { projectId, ownerUid, scopeVersion } = params;
  const path = `projects/${projectId}/scopeVersions/${scopeVersion.id}`;
  try {
    await runTransaction(db, async (tx) => {
      const projRef = doc(db, 'projects', projectId);
      const projSnap = await tx.get(projRef);
      const verRef = doc(db, 'projects', projectId, 'scopeVersions', scopeVersion.id);
      const verSnap = await tx.get(verRef);

      const projData = projSnap.data() ?? {};
      const existingVersions = Array.isArray(projData.scopeVersions)
        ? (projData.scopeVersions as ScopeVersion[])
        : [];

      assertImmutableVersionPreconditions({
        projExists: projSnap.exists(),
        projOwnerUid: projData.ownerUid ? String(projData.ownerUid) : undefined,
        ownerUid,
        verExists: verSnap.exists(),
        existingVersions,
        activeApprovedVersion:
          typeof projData.activeApprovedVersion === 'string'
            ? projData.activeApprovedVersion
            : null,
        scopeVersion,
      });

      const cleanedVersion = stripUndefined({
        ...scopeVersion,
        ownerUid,
        immutable: true as const,
      });

      tx.set(verRef, {
        ...cleanedVersion,
        createdAt: serverTimestamp(),
      });

      const nextVersionsList = [
        ...existingVersions.filter((v) => v.id !== scopeVersion.id),
        stripUndefined(scopeVersion),
      ].slice(-25);

      tx.update(projRef, {
        scopeVersions: nextVersionsList,
        activeApprovedVersion: scopeVersion.version,
        status: 'scope_confirmed',
        updatedAt: serverTimestamp(),
      });

      const evId = makeSafeId('ev');
      tx.set(doc(db, 'projects', projectId, 'history', evId), {
        projectId,
        ownerUid,
        eventType: 'scope_version_created',
        actorType: 'system',
        description: `Locked immutable Scope Version v${scopeVersion.version} (${scopeVersion.approvedBy})`.slice(
          0,
          320
        ),
        action: 'Scope Version Locked',
        field: 'scopeVersions',
        previousValue: String(projData.activeApprovedVersion ?? 'Draft'),
        newValue: `v${scopeVersion.version}`,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.startsWith('CONFLICT:') || error.message.startsWith('PERMISSION_DENIED:'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveChangeRequestDoc(params: {
  projectId: string;
  ownerUid: string;
  changeRequest: ChangeRequestRecord;
}): Promise<void> {
  const { projectId, ownerUid, changeRequest } = params;
  const path = `projects/${projectId}/changeRequests/${changeRequest.id}`;
  try {
    await setDoc(doc(db, 'projects', projectId, 'changeRequests', changeRequest.id), {
      ...stripUndefined(changeRequest),
      ownerUid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createChangeRequestReviewLink(params: {
  ownerUid: string;
  projectId: string;
  projectTitle: string;
  baseVersion: ScopeVersion;
  changeRequest: ChangeRequestRecord;
  reviewRequest: ReviewRequestRecord;
  clarityScore: number | null;
}): Promise<void> {
  const {
    ownerUid,
    projectId,
    projectTitle,
    baseVersion,
    changeRequest,
    reviewRequest,
    clarityScore,
  } = params;
  const path = `reviewLinks/${reviewRequest.tokenHash}`;
  const publicSnapshot = stripUndefined(
    buildPublicChangeRequestSnapshot({
      projectTitle,
      baseVersion,
      changeRequest,
      reviewRequest,
      clarityScore,
    })
  );

  try {
    await setDoc(doc(db, 'reviewLinks', reviewRequest.tokenHash), {
      tokenHash: reviewRequest.tokenHash,
      ownerUid,
      projectId,
      requestId: reviewRequest.id,
      version: reviewRequest.version,
      status: 'awaiting_client_review',
      revoked: false,
      expiresAt: Timestamp.fromDate(new Date(reviewRequest.expiresAt)),
      createdAt: serverTimestamp(),
      revokedAt: null,
      respondedAt: null,
      clientName: null,
      clientFeedback: null,
      snapshot: publicSnapshot,
    });

    await setDoc(doc(db, 'projects', projectId, 'changeRequests', changeRequest.id), {
      ...stripUndefined(changeRequest),
      ownerUid,
      status: 'pending_client_approval',
      reviewTokenHash: reviewRequest.tokenHash,
      shareUrl: reviewRequest.shareUrl,
      recipientLabel: reviewRequest.recipientLabel,
      expiresAt: reviewRequest.expiresAt,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function assertApproveChangeRequestPreconditions(params: {
  projExists: boolean;
  projOwnerUid?: string;
  ownerUid: string;
  verExists: boolean;
  crDocStatus?: string;
  existingVersions: ScopeVersion[];
  existingCrs: ChangeRequestRecord[];
  activeApprovedVersion?: string | null;
  changeRequest: ChangeRequestRecord;
  nextScopeVersion: ScopeVersion;
}): void {
  if (!params.projExists || params.projOwnerUid !== params.ownerUid) {
    throw new Error('PERMISSION_DENIED: Project not found or unauthorized.');
  }
  if (
    params.activeApprovedVersion &&
    params.activeApprovedVersion !== params.changeRequest.baseVersion
  ) {
    throw new Error(
      `CONFLICT: Approved baseline changed from v${params.changeRequest.baseVersion} to v${params.activeApprovedVersion}. Refresh to review against the latest locked version.`
    );
  }
  if (params.crDocStatus === 'approved' || params.crDocStatus === 'rejected') {
    throw new Error(
      `CONFLICT: Change request ${params.changeRequest.id} already decided (${params.crDocStatus}).`
    );
  }
  const embeddedCr = params.existingCrs.find((c) => c.id === params.changeRequest.id);
  if (embeddedCr && (embeddedCr.status === 'approved' || embeddedCr.status === 'rejected')) {
    throw new Error(
      `CONFLICT: Change request ${params.changeRequest.id} already decided (${embeddedCr.status}).`
    );
  }
  const hasDuplicateVersion = params.existingVersions.some(
    (v) =>
      v.version === params.nextScopeVersion.version ||
      (v.semanticMajor === params.nextScopeVersion.semanticMajor &&
        v.semanticMinor === params.nextScopeVersion.semanticMinor)
  );
  if (params.verExists || hasDuplicateVersion) {
    throw new Error(
      `CONFLICT: Immutable Scope Version v${params.nextScopeVersion.version} already exists.`
    );
  }
}

export function assertRejectChangeRequestPreconditions(params: {
  projExists: boolean;
  projOwnerUid?: string;
  ownerUid: string;
  crDocStatus?: string;
  existingCrs: ChangeRequestRecord[];
  changeRequestId: string;
}): void {
  if (!params.projExists || params.projOwnerUid !== params.ownerUid) {
    throw new Error('PERMISSION_DENIED: Project not found or unauthorized.');
  }
  if (params.crDocStatus === 'approved' || params.crDocStatus === 'rejected') {
    throw new Error(
      `CONFLICT: Change request ${params.changeRequestId} already decided (${params.crDocStatus}).`
    );
  }
  const embeddedCr = params.existingCrs.find((c) => c.id === params.changeRequestId);
  if (embeddedCr && (embeddedCr.status === 'approved' || embeddedCr.status === 'rejected')) {
    throw new Error(
      `CONFLICT: Change request ${params.changeRequestId} already decided (${embeddedCr.status}).`
    );
  }
}

/**
 * Atomically approves a pending/draft ChangeRequest inside a Firestore transaction:
 * - Guards against concurrent duplicate approvals, stale baseVersion races, or mutating an already-decided CR.
 * - Creates a brand-new immutable ScopeVersion document without modifying prior versions.
 * - Updates ChangeRequest status to 'approved' and sets project.activeApprovedVersion.
 * - Writes both change_request_approved and scope_version_created events to /history.
 */
export async function approveChangeRequestAtomically(params: {
  projectId: string;
  ownerUid: string;
  changeRequest: ChangeRequestRecord;
  nextScopeVersion: ScopeVersion;
  approvedBy: string;
  clientFeedback?: string | null;
}): Promise<void> {
  const {
    projectId,
    ownerUid,
    changeRequest,
    nextScopeVersion,
    approvedBy,
    clientFeedback = null,
  } = params;
  const path = `projects/${projectId}/changeRequests/${changeRequest.id}`;

  try {
    await runTransaction(db, async (tx) => {
      const projRef = doc(db, 'projects', projectId);
      const crRef = doc(db, 'projects', projectId, 'changeRequests', changeRequest.id);
      const nextVerRef = doc(db, 'projects', projectId, 'scopeVersions', nextScopeVersion.id);

      const [projSnap, crSnap, verSnap] = await Promise.all([
        tx.get(projRef),
        tx.get(crRef),
        tx.get(nextVerRef),
      ]);

      const projData = projSnap.data() ?? {};
      const existingVersions = Array.isArray(projData.scopeVersions)
        ? (projData.scopeVersions as ScopeVersion[])
        : [];
      const existingCrs = Array.isArray(projData.changeRequests)
        ? (projData.changeRequests as ChangeRequestRecord[])
        : [];

      assertApproveChangeRequestPreconditions({
        projExists: projSnap.exists(),
        projOwnerUid: projData.ownerUid ? String(projData.ownerUid) : undefined,
        ownerUid,
        verExists: verSnap.exists(),
        crDocStatus: crSnap.exists() ? String(crSnap.data().status ?? '') : undefined,
        existingVersions,
        existingCrs,
        activeApprovedVersion:
          typeof projData.activeApprovedVersion === 'string'
            ? projData.activeApprovedVersion
            : null,
        changeRequest,
        nextScopeVersion,
      });

      const nowIso = nextScopeVersion.approvedAt;
      const updatedCr: ChangeRequestRecord = {
        ...changeRequest,
        status: 'approved',
        decidedAt: nowIso,
        decidedBy: approvedBy,
        clientFeedback,
        resultingVersionId: nextScopeVersion.id,
        resultingVersion: nextScopeVersion.version,
        updatedAt: nowIso,
      };

      tx.set(nextVerRef, {
        ...stripUndefined(nextScopeVersion),
        ownerUid,
        immutable: true as const,
        createdAt: serverTimestamp(),
      });

      tx.set(crRef, {
        ...stripUndefined(updatedCr),
        ownerUid,
      });

      const nextVersionsList = [
        ...existingVersions.filter((v) => v.id !== nextScopeVersion.id),
        stripUndefined(nextScopeVersion),
      ].slice(-25);

      const nextCrsList = [
        ...existingCrs.filter((c) => c.id !== updatedCr.id),
        stripUndefined(updatedCr),
      ].slice(-40);

      tx.update(projRef, {
        scopeVersions: nextVersionsList,
        changeRequests: nextCrsList,
        activeApprovedVersion: nextScopeVersion.version,
        updatedAt: serverTimestamp(),
      });

      const evCrId = makeSafeId('ev');
      tx.set(doc(db, 'projects', projectId, 'history', evCrId), {
        projectId,
        ownerUid,
        eventType: 'change_request_approved',
        actorType: 'client',
        description: `Approved Change Request "${updatedCr.title}" (${approvedBy})`.slice(0, 320),
        action: 'Change Request Approved',
        field: 'changeRequests',
        previousValue: `v${updatedCr.baseVersion}`,
        newValue: `v${nextScopeVersion.version}`,
        createdAt: serverTimestamp(),
      });

      const evVerId = makeSafeId('ev');
      tx.set(doc(db, 'projects', projectId, 'history', evVerId), {
        projectId,
        ownerUid,
        eventType: 'scope_version_created',
        actorType: 'system',
        description: `Created immutable Scope Version v${nextScopeVersion.version} from Change Request ${updatedCr.id}`.slice(
          0,
          320
        ),
        action: 'Scope Version Created',
        field: 'scopeVersions',
        previousValue: `v${updatedCr.baseVersion}`,
        newValue: `v${nextScopeVersion.version}`,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.startsWith('CONFLICT:') || error.message.startsWith('PERMISSION_DENIED:'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rejectChangeRequestTransaction(params: {
  projectId: string;
  ownerUid: string;
  changeRequest: ChangeRequestRecord;
  rejectedBy: string;
  clientFeedback?: string | null;
}): Promise<void> {
  const { projectId, ownerUid, changeRequest, rejectedBy, clientFeedback = null } = params;
  const path = `projects/${projectId}/changeRequests/${changeRequest.id}`;

  try {
    await runTransaction(db, async (tx) => {
      const projRef = doc(db, 'projects', projectId);
      const crRef = doc(db, 'projects', projectId, 'changeRequests', changeRequest.id);
      const [projSnap, crSnap] = await Promise.all([tx.get(projRef), tx.get(crRef)]);

      const projData = projSnap.data() ?? {};
      const existingCrs = Array.isArray(projData.changeRequests)
        ? (projData.changeRequests as ChangeRequestRecord[])
        : [];

      assertRejectChangeRequestPreconditions({
        projExists: projSnap.exists(),
        projOwnerUid: projData.ownerUid ? String(projData.ownerUid) : undefined,
        ownerUid,
        crDocStatus: crSnap.exists() ? String(crSnap.data().status ?? '') : undefined,
        existingCrs,
        changeRequestId: changeRequest.id,
      });

      const nowIso = new Date().toISOString();
      const updatedCr: ChangeRequestRecord = {
        ...changeRequest,
        status: 'rejected',
        decidedAt: nowIso,
        decidedBy: rejectedBy,
        clientFeedback,
        updatedAt: nowIso,
      };

      tx.set(crRef, {
        ...stripUndefined(updatedCr),
        ownerUid,
      });

      const nextCrsList = [
        ...existingCrs.filter((c) => c.id !== updatedCr.id),
        stripUndefined(updatedCr),
      ].slice(-40);

      tx.update(projRef, {
        changeRequests: nextCrsList,
        updatedAt: serverTimestamp(),
      });

      const evId = makeSafeId('ev');
      tx.set(doc(db, 'projects', projectId, 'history', evId), {
        projectId,
        ownerUid,
        eventType: 'change_request_rejected',
        actorType: 'client',
        description: `Rejected Change Request "${updatedCr.title}" (${rejectedBy}) — baseline v${updatedCr.baseVersion} unchanged`.slice(
          0,
          320
        ),
        action: 'Change Request Rejected',
        field: 'changeRequests',
        previousValue: updatedCr.status,
        newValue: 'rejected',
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.startsWith('CONFLICT:') || error.message.startsWith('PERMISSION_DENIED:'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Recursively deletes a project, its entire `/history` subcollection (paginated batches),
 * and any linked `/reviewLinks`.
 */
export async function deleteProjectRecursively(
  projectId: string,
  ownerUid: string,
  reviewRequests?: ReviewRequestRecord[]
): Promise<void> {
  if (reviewRequests && reviewRequests.length > 0) {
    for (const req of reviewRequests) {
      await deleteReviewLinkByHash(req.tokenHash);
    }
  }

  for (const subcol of ['history', 'conversations', 'scopeVersions', 'changeRequests'] as const) {
    const subPath = `projects/${projectId}/${subcol}`;
    try {
      while (true) {
        const q = query(
          collection(db, 'projects', projectId, subcol),
          where('ownerUid', '==', ownerUid),
          limit(200)
        );
        const subSnap = await getDocs(q);
        if (subSnap.empty) break;
        const batch = writeBatch(db);
        subSnap.docs.forEach((docSnap) => {
          batch.delete(docSnap.ref);
        });
        await batch.commit();
        if (subSnap.size < 200) break;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, subPath);
    }
  }

  const projectPath = `projects/${projectId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, projectPath);
  }
}

/**
 * Deletes ALL saved projects, review links, and subcollection history for the authenticated user.
 */
export async function deleteAllUserProjects(uid: string): Promise<number> {
  let deletedCount = 0;
  while (true) {
    const projects = await listUserProjects(uid);
    if (projects.length === 0) break;
    for (const project of projects) {
      await deleteProjectRecursively(project.id, uid, project.reviewRequests);
      deletedCount++;
    }
    if (projects.length < 100) break;
  }
  return deletedCount;
}

/**
 * Exports all personal data stored in Firestore for the authenticated user as JSON.
 */
export async function exportAllUserData(uid: string): Promise<Record<string, unknown>> {
  const profile = await getUserProfile(uid);
  const projects = await listUserProjects(uid);
  const projectsWithDetails = await Promise.all(
    projects.map(async (p) => ({
      ...p,
      history: await listProjectHistory(p.id, uid),
      scopeVersions:
        p.scopeVersions && p.scopeVersions.length > 0
          ? p.scopeVersions
          : await listProjectScopeVersions(p.id, uid).catch(() => []),
      changeRequests:
        p.changeRequests && p.changeRequests.length > 0
          ? p.changeRequests
          : await listProjectChangeRequests(p.id, uid).catch(() => []),
    }))
  );
  return {
    exportedAt: new Date().toISOString(),
    service: 'BriefReady',
    user: profile,
    projects: projectsWithDetails,
  };
}

async function deleteAllUserAvatarsFromStorage(uid: string): Promise<void> {
  clearLocalAvatarFallback(uid);
  if (!storage) return;
  for (const ext of ['jpg', 'png', 'webp'] as const) {
    try {
      await deleteObject(ref(storage, `users/${uid}/profile_avatar.${ext}`));
    } catch {
      // Ignore if file does not exist or bucket is unavailable
    }
  }
}

/**
 * Complete recursive account deletion:
 * 1. Verifies recent login (re-authenticating Google accounts when needed) BEFORE destructive wipe.
 * 2. Deletes any stored Storage avatar + local browser avatar preview.
 * 3. Deletes every project, review link, and `/history` subcollection.
 * 4. Deletes `/users/{uid}` profile document.
 * 5. Deletes the Firebase Auth user record.
 */
export async function deleteAccountAndAllData(user: User): Promise<void> {
  const uid = user.uid;

  // Verify recent authentication BEFORE wiping user data to prevent orphaned half-deleted accounts
  try {
    const tokenRes = await user.getIdTokenResult();
    const authAgeMs = Date.now() - Date.parse(tokenRes.authTime);
    if (Number.isFinite(authAgeMs) && authAgeMs > 4 * 60 * 1000) {
      const hasGoogle = user.providerData.some((p) => p.providerId === 'google.com');
      if (hasGoogle) {
        await reauthenticateWithPopup(user, googleProvider);
      } else {
        throw new Error(
          'For security, please sign out and sign back in before deleting your account (auth/requires-recent-login).'
        );
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('requires-recent-login')) {
      throw err;
    }
    // If token metadata check itself cannot determine authTime, continue carefully
  }

  await deleteAllUserAvatarsFromStorage(uid);

  // Prefer server-side cascade endpoint (/api/account/delete) with verified ID token
  let serverEndpointHandled = false;
  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/account/delete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
    });
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      code?: string;
      message?: string;
    } | null;

    if (res.ok && json?.ok) {
      serverEndpointHandled = true;
    } else if (json?.code === 'REQUIRES_RECENT_LOGIN') {
      throw new Error(
        json.message ||
          'For security, please sign out and sign back in before deleting your account (auth/requires-recent-login).'
      );
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('requires-recent-login')) {
      throw err;
    }
    // Fall back to client-side SDK cascade only if backend route is unreachable
  }

  if (serverEndpointHandled) {
    try {
      await auth.signOut();
    } catch {
      // Account has already been deleted server-side
    }
    return;
  }

  await deleteAllUserProjects(uid);
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
  }
  await deleteUser(user);
}
