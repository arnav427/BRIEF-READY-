import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { MotionConfig } from 'motion/react';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import { AI_CONFIG } from './config/ai';
import {
  buildActiveRisks,
  buildApprovalSnapshot,
  buildProjectSyncFingerprint,
  calculateClarityScore,
  detectScopeDrift,
  downloadBriefAsPdf,
  evaluateProjectReadiness,
  generateReviewToken,
  mergeVerifiedAiResults,
  mergeVerifiedScopeDriftAiResults,
  resolveCloudSyncInfo,
  resolveScopeDriftBaseline,
  runLocalAnalysisPipeline,
  sha256HexSync,
  type ActorType,
  type AnalysisLanguage,
  type AnalysisState,
  type BriefSectionItem,
  type BriefSections,
  type Category,
  type ChangeLogEntry,
  type Classification,
  type CoreDecision,
  type DecisionEventType,
  type Priority,
  type ProjectDecisionEvent,
  type ProjectStatus,
  type ProjectType,
  type Requirement,
  type ReviewRequestRecord,
  type SavedProject,
  type ScopeChangeRecord,
  type ScopeDriftDecision,
  type SupportedUiLanguage,
  type UserProfile,
} from './engine';
import { auth, testFirestoreConnection } from './firebase/firebase';
import {
  createPublicReviewLink,
  createSavedProject,
  deleteAccountAndAllData,
  deleteAllUserProjects,
  deleteProjectRecursively,
  deleteReviewLinkByHash,
  duplicateSavedProject,
  exportAllUserData,
  fetchReviewLinkStatus,
  getLocalAvatarFallback,
  getUserProfile,
  listProjectDecisionHistory,
  listProjectHistory,
  listUserProjects,
  renameOrUpdateProjectStatus,
  revokePublicReviewLink,
  saveUserProfile,
  updateSavedProject,
} from './firebase/projectStore';
import { getDictionary, getTextDirection } from './i18n';
import {
  AppShell,
  type PrivacyAnchorSection,
  type RealNotificationItem,
  type WorkspacePageId,
} from './components/AppShell';
import { AuthModal, OnboardingModal } from './components/AuthModal';
import { BrandLoadingScreen } from './components/BrandMark';
import { ClarityBar } from './components/ClarityBar';
import { ClientApprovalsView } from './components/ClientApprovalsView';
import { ClientCommunicationPageView } from './components/ClientCommunicationPageView';
import { AiConsentModal, SaveProjectModal } from './components/ConsentAndSaveModals';
import { HelpDocsModal } from './components/HelpDocsModal';
import { type ReplyFocusSeed } from './components/OfficialReplyComposer';
import { EXAMPLE_REQUESTS, OriginalRequestPanel } from './components/OriginalRequestPanel';
import { OverviewView } from './components/OverviewView';
import { PrivacySettingsView, type ThemeMode } from './components/PrivacySettingsView';
import { ProjectsView } from './components/ProjectsView';
import { PublicClientReviewView } from './components/PublicClientReviewView';
import { ReadinessReportModal } from './components/ReadinessReportModal';
import { ReviewPanel, type ReviewTabId } from './components/ReviewPanel';
import { SavedBriefsView } from './components/SavedBriefsView';
import { ScopeDriftView } from './components/ScopeDriftView';
import { ScopeGapRadarView } from './components/ScopeGapRadarView';
import { TimelinePageView } from './components/TimelinePageView';
import { TraceabilityPageView } from './components/TraceabilityPageView';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';
import { CinematicIntroExperience } from './components/intro';
import { useGlobalHotkeys } from './hooks/useGlobalHotkeys';

const INTRO_SKIPPED_STORAGE_KEY = 'briefready_intro_skipped';

function makeLogEntry(
  action: string,
  field: string,
  previousValue: string,
  newValue: string
): ChangeLogEntry {
  return {
    id: `chg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    action,
    field,
    previousValue,
    newValue,
  };
}

function makeDecisionEvent(
  projectId: string | null,
  eventType: DecisionEventType,
  actorType: ActorType,
  description: string,
  opts?: {
    relatedRequirementId?: string | null;
    previousValue?: string;
    newValue?: string;
  }
): ProjectDecisionEvent {
  return {
    id: `dec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    projectId: projectId ?? 'local',
    eventType,
    actorType,
    description,
    timestamp: new Date().toISOString(),
    relatedRequirementId: opts?.relatedRequirementId ?? null,
    previousValue: opts?.previousValue,
    newValue: opts?.newValue,
  };
}

function markReapprovalIfNeeded(
  requests?: ReviewRequestRecord[]
): ReviewRequestRecord[] | undefined {
  if (!requests || requests.length === 0) return requests;
  let mutated = false;
  const next = requests.map((req, idx) => {
    if (
      idx === requests.length - 1 &&
      (req.status === 'approved' || req.status === 'awaiting_client_review') &&
      !req.requiresReapproval
    ) {
      mutated = true;
      return { ...req, requiresReapproval: true };
    }
    return req;
  });
  return mutated ? next : requests;
}

function extractPublicReviewToken(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const queryToken = params.get('review');
  if (queryToken && /^[a-f0-9]{16,128}$/i.test(queryToken.trim())) {
    return queryToken.trim();
  }
  const pathMatch = window.location.pathname.match(/^\/review\/([a-f0-9]{16,128})\/?$/i);
  return pathMatch ? pathMatch[1] : null;
}

function recalculateAnalysis(state: AnalysisState, snapshotNote?: string): AnalysisState {
  const risks = buildActiveRisks(state.requirements, state.questions);
  const clarity = calculateClarityScore({
    projectType: state.projectType,
    requirements: state.requirements,
    questions: state.questions,
    naDecisions: state.naDecisions,
  });

  const nextHistory = snapshotNote
    ? [
        ...state.clarityHistory,
        {
          timestamp: new Date().toISOString(),
          score: clarity.score,
          settledCount: clarity.settledCount,
          applicableCount: clarity.applicableCount,
          note: snapshotNote,
        },
      ].slice(-25)
    : state.clarityHistory;

  return {
    ...state,
    risks,
    clarity,
    clarityHistory: nextHistory,
  };
}

export default function App() {
  const publicReviewToken = extractPublicReviewToken();
  if (publicReviewToken) {
    return (
      <MotionConfig reducedMotion="user">
        <PublicClientReviewView token={publicReviewToken} />
      </MotionConfig>
    );
  }
  return <WorkspaceApp />;
}

function WorkspaceApp() {
  // Navigation, Theme, Language & Modals
  const [activeView, setActiveView] = useState<WorkspacePageId>('overview');
  const [mobilePane, setMobilePane] = useState<'input' | 'review'>('input');
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    const stored = typeof window !== 'undefined' ? window.localStorage.getItem('briefready_theme') : null;
    return stored === 'dark' || stored === 'light' || stored === 'system' ? stored : 'light';
  });
  const [uiLanguage, setUiLanguage] = useState<SupportedUiLanguage>(() => {
    const stored = typeof window !== 'undefined' ? window.localStorage.getItem('briefready_lang') : null;
    return stored === 'en' || stored === 'hi' || stored === 'ar' ? stored : 'en';
  });

  // Firebase Auth, Profile, Avatar & Saved Workspace State
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showIntro, setShowIntro] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(INTRO_SKIPPED_STORAGE_KEY) !== '1';
  });
  const [introReplayReveal, setIntroReplayReveal] = useState(true);
  const [showHelpDocs, setShowHelpDocs] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchFocusNonce, setSearchFocusNonce] = useState(0);
  const [inputFocusNonce, setInputFocusNonce] = useState(0);
  const [escapeNonce, setEscapeNonce] = useState(0);
  const [goChordActive, setGoChordActive] = useState(false);
  const [projects, setProjects] = useState<SavedProject[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);

  // Active Analysis State (kept in browser memory until user explicitly saves)
  const [rawText, setRawText] = useState('');
  const [projectType, setProjectType] = useState<ProjectType>('website');
  const [sourceLanguage, setSourceLanguage] = useState<AnalysisLanguage>('en');
  const [outputLanguage, setOutputLanguage] = useState<SupportedUiLanguage>('en');
  const [enhanceWithAi, setEnhanceWithAi] = useState(false);
  const [isExampleLoaded, setIsExampleLoaded] = useState(false);
  const [isEditingOriginal, setIsEditingOriginal] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisState | null>(null);
  const [selectedRequirementId, setSelectedRequirementId] = useState<string | null>(null);

  // Cross-view deep-link triggers
  const [privacyAnchor, setPrivacyAnchor] = useState<{
    section: PrivacyAnchorSection;
    nonce: number;
  } | null>(null);
  const [reviewTabRequest, setReviewTabRequest] = useState<{
    tab: ReviewTabId;
    nonce: number;
  } | null>(null);
  const [reviewReplySeed, setReviewReplySeed] = useState<ReplyFocusSeed | null>(null);

  // Active Saved Project Metadata (null when in Temporary Analysis mode)
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeProjectTitle, setActiveProjectTitle] = useState('');
  const [activeProjectStatus, setActiveProjectStatus] = useState<ProjectStatus>('draft');
  const [activeProjectVersion, setActiveProjectVersion] = useState(1);
  const [lastSyncedFingerprint, setLastSyncedFingerprint] = useState<string | null>(null);
  const [persistedHistoryEvents, setPersistedHistoryEvents] = useState<ProjectDecisionEvent[]>([]);
  const [pendingDecisionEvents, setPendingDecisionEvents] = useState<ProjectDecisionEvent[]>([]);

  // Scope Drift & Readiness Preview State
  const [scopeDriftMessage, setScopeDriftMessage] = useState('');
  const [scopeDriftAiLoading, setScopeDriftAiLoading] = useState(false);
  const [readinessModalOpen, setReadinessModalOpen] = useState(false);

  // Modals & Async feedback
  const [showAiConsent, setShowAiConsent] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiBudgetNotice, setAiBudgetNotice] = useState<string | null>(null);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [savingProject, setSavingProject] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const dict = getDictionary(uiLanguage);

  // Apply light/dark class on <html>
  useEffect(() => {
    window.localStorage.setItem('briefready_theme', themeMode);
    const applyTheme = () => {
      const prefersDark =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      const shouldBeDark = themeMode === 'dark' || (themeMode === 'system' && prefersDark);
      document.documentElement.classList.toggle('dark', shouldBeDark);
    };
    applyTheme();
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => {
      if (themeMode === 'system') applyTheme();
    };
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [themeMode]);

  // Apply language & RTL direction
  useEffect(() => {
    window.localStorage.setItem('briefready_lang', uiLanguage);
    document.documentElement.lang = uiLanguage;
    document.documentElement.dir = getTextDirection(uiLanguage);
  }, [uiLanguage]);

  // Startup Firestore connectivity check
  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  const refreshProjects = useCallback(async (uid: string) => {
    setProjectsLoading(true);
    try {
      const list = await listUserProjects(uid);
      setProjects(list);
    } catch (err) {
      console.error('Failed to load projects:', err);
    } finally {
      setProjectsLoading(false);
    }
  }, []);

  // Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        try {
          const existingProfile = await getUserProfile(currentUser.uid);
          if (existingProfile) {
            setProfile(existingProfile);
            setUiLanguage(existingProfile.preferredLanguage);
            setProjectType(existingProfile.defaultProjectType);
            setAvatarUrl(
              existingProfile.photoUrl ??
                currentUser.photoURL ??
                getLocalAvatarFallback(currentUser.uid)
            );
          } else {
            const draftProfile: UserProfile = {
              uid: currentUser.uid,
              displayName: currentUser.displayName || 'BriefReady User',
              email: currentUser.email || '',
              preferredLanguage: uiLanguage,
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
              professionalRole: 'Freelancer',
              defaultProjectType: projectType,
              photoUrl: currentUser.photoURL ?? null,
              onboardingCompleted: false,
            };
            setProfile(draftProfile);
            setAvatarUrl(currentUser.photoURL ?? getLocalAvatarFallback(currentUser.uid));
            if (currentUser.emailVerified) {
              setShowOnboarding(true);
            }
          }
          await refreshProjects(currentUser.uid);
        } catch (err) {
          console.error('Profile initialization note:', err);
        }
      } else {
        setProfile(null);
        setAvatarUrl(null);
        setProjects([]);
        setShowOnboarding(false);
      }
    });
    return unsubscribe;
  }, [refreshProjects]);

  const showToast = (msg: string) => {
    setBannerMessage(msg);
    setTimeout(() => setBannerMessage((prev) => (prev === msg ? null : prev)), 4000);
  };

  // Run local browser-first analysis (zero network calls)
  const executeLocalAnalysis = useCallback((): AnalysisState | null => {
    setValidationError(null);
    setAiError(null);

    const trimmed = rawText.trim();
    if (!trimmed) {
      setValidationError(dict.input.emptyError);
      return null;
    }
    if (rawText.length > AI_CONFIG.maxInputChars) {
      setValidationError(dict.input.tooLongError);
      return null;
    }

    const result = runLocalAnalysisPipeline({
      originalText: rawText,
      projectType,
      sourceLanguage,
      outputLanguage,
      previousState: analysis ?? undefined,
    });

    const analyseEvent = makeDecisionEvent(
      activeProjectId,
      'request_analysed',
      'system',
      `Ran deterministic scope verification (${result.requirements.filter((r) => !r.dismissed && r.classification === 'confirmed').length} confirmed, ${result.questions.filter((q) => q.status === 'open').length} open questions)`
    );
    const enrichedResult: AnalysisState = {
      ...result,
      scopeChanges: analysis?.scopeChanges,
      scopeDriftDraftMessage: analysis?.scopeDriftDraftMessage,
      approvalSnapshots: analysis?.approvalSnapshots,
      reviewRequests: analysis?.reviewRequests,
      decisionEvents: [...(analysis?.decisionEvents ?? []), analyseEvent],
    };

    setAnalysis(enrichedResult);
    setPendingDecisionEvents((prev) => [...prev, analyseEvent]);
    setIsEditingOriginal(false);
    setMobilePane('review');
    return enrichedResult;
  }, [rawText, projectType, sourceLanguage, outputLanguage, analysis, activeProjectId, dict]);

  const handleAnalyseClick = () => {
    const localResult = executeLocalAnalysis();
    if (!localResult) return;

    if (enhanceWithAi) {
      if (!user) {
        return;
      }
      setShowAiConsent(true);
    }
  };

  // Opt-in server-side Gemini AI Assist after explicit user consent
  const handleConfirmSendToAi = async () => {
    const baseState = analysis ?? executeLocalAnalysis();
    if (!baseState) return;
    if (!user) {
      setShowAiConsent(false);
      return;
    }

    setAiLoading(true);
    setAiError(null);
    setAiBudgetNotice(null);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      try {
        const idToken = await user.getIdToken();
        headers['Authorization'] = `Bearer ${idToken}`;
      } catch {
        // Proceed without token; server will reject cleanly with 401 SIGN_IN_REQUIRED
      }

      const response = await fetch('/api/ai-assist', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          text: baseState.originalText,
          projectType: baseState.projectType,
          sourceLanguage: baseState.sourceLanguage,
          outputLanguage: baseState.outputLanguage,
          consentConfirmed: true,
        }),
      });

      const json = await response.json().catch(() => null);
      if (!response.ok || !json || !json.ok) {
        if (response.status === 503 || json?.code === 'AI_BUDGET_REACHED') {
          setAiBudgetNotice(
            json?.message || 'AI assistance is paused for today. The rule-based analysis still works.'
          );
          return;
        }
        if (response.status === 401 && json?.code === 'SIGN_IN_REQUIRED') {
          showToast(
            json?.message || 'Sign in to use AI assistance. The rule-based analysis works without an account.'
          );
          return;
        }
        const msg =
          json?.message || 'AI assist could not be completed due to a network or server error.';
        const nextStep =
          json?.nextStep ||
          'Your browser-based deterministic results remain intact and ready to edit.';
        setAiError(`${msg} ${nextStep}`);
        return;
      }

      const merged = mergeVerifiedAiResults(baseState, {
        requirements: json.data.requirements,
        questions: json.data.questions,
        contradictions: json.data.contradictions,
      });

      const aiEvent = makeDecisionEvent(
        activeProjectId,
        'request_analysed',
        'ai_assistant',
        `Verified optional AI assist (${json.data.requirements.length} candidate items checked against source quotes)`
      );
      setAnalysis({
        ...merged,
        decisionEvents: [...(merged.decisionEvents ?? []), aiEvent],
      });
      setPendingDecisionEvents((prev) => [...prev, aiEvent]);
      showToast(
        `AI assist verified and merged (${json.data.requirements.length} items checked against original quotes).`
      );
    } catch {
      setAiError(
        'Could not reach the AI assist service. Your browser-based deterministic results remain intact.'
      );
    } finally {
      setAiLoading(false);
      setShowAiConsent(false);
      setEnhanceWithAi(false);
    }
  };

  const handleClear = () => {
    setRawText('');
    setAnalysis(null);
    setSelectedRequirementId(null);
    setValidationError(null);
    setAiError(null);
    setAiBudgetNotice(null);
    setIsExampleLoaded(false);
    setIsEditingOriginal(false);
    setEnhanceWithAi(false);
    setActiveProjectId(null);
    setActiveProjectTitle('');
    setActiveProjectStatus('draft');
    setActiveProjectVersion(1);
    setLastSyncedFingerprint(null);
    setPersistedHistoryEvents([]);
    setPendingDecisionEvents([]);
    setScopeDriftMessage('');
    setMobilePane('input');
  };

  const handleLoadExample = (key: keyof typeof EXAMPLE_REQUESTS) => {
    const ex = EXAMPLE_REQUESTS[key];
    setRawText(ex.text);
    setProjectType(ex.projectType);
    setSourceLanguage(ex.sourceLanguage);
    setIsExampleLoaded(true);
    setIsEditingOriginal(false);
    setAnalysis(null);
    setSelectedRequirementId(null);
    setValidationError(null);
    setAiError(null);
    setEnhanceWithAi(false);
    setActiveProjectId(null);
    setActiveProjectTitle('');
    setLastSyncedFingerprint(null);
  };

  const handleLoadSampleAndOpen = () => {
    const ex = EXAMPLE_REQUESTS.enBakery;
    setRawText(ex.text);
    setProjectType(ex.projectType);
    setSourceLanguage(ex.sourceLanguage);
    setIsExampleLoaded(true);
    setIsEditingOriginal(false);
    setValidationError(null);
    setAiError(null);
    setEnhanceWithAi(false);
    setActiveProjectId(null);
    setActiveProjectTitle('');
    setLastSyncedFingerprint(null);
    setSelectedRequirementId(null);

    const result = runLocalAnalysisPipeline({
      originalText: ex.text,
      projectType: ex.projectType,
      sourceLanguage: ex.sourceLanguage,
      outputLanguage,
    });
    setAnalysis(result);
    setReviewTabRequest({ tab: 'review', nonce: Date.now() });
    setActiveView('analyse');
    setMobilePane('review');
  };

  // Requirement & Question refinement mutations (recorded in Change Log & Unified Decision Timeline)
  const handleApproveNeedsReview = (reqId: string) => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'requirement_verified',
      'user',
      'Approved approximate quote match into confirmed scope',
      { relatedRequirementId: reqId, previousValue: 'needs_review', newValue: 'confirmed' }
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      const target = prev.requirements.find((r) => r.id === reqId);
      if (!target) return prev;
      const nextReqs = prev.requirements.map((r) =>
        r.id === reqId
          ? {
              ...r,
              classification: 'confirmed' as const,
              userApproved: true,
              quote: r.matchedSourceSnippet ?? r.quote,
            }
          : r
      );
      const nextQs = prev.questions.map((q) =>
        q.relatedRequirementId === reqId && q.status === 'open'
          ? { ...q, status: 'answered' as const, answer: 'Approved from approximate match review.' }
          : q
      );
      return recalculateAnalysis(
        {
          ...prev,
          requirements: nextReqs,
          questions: nextQs,
          reviewRequests: markReapprovalIfNeeded(prev.reviewRequests),
          decisionEvents: [
            ...(prev.decisionEvents ?? []),
            { ...ev, description: `Approved approximate match: ${target.description}` },
          ],
          changeLog: [
            ...prev.changeLog,
            makeLogEntry('Approved approximate quote', target.description, 'needs_review', 'confirmed'),
          ],
        },
        'Approved approximate quote'
      );
    });
  };

  const handleUpdateRequirement = (
    reqId: string,
    updates: Partial<Pick<Requirement, 'description' | 'classification' | 'dismissed'>>
  ) => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'requirement_edited',
      'user',
      `Updated requirement ${reqId}`,
      { relatedRequirementId: reqId }
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      const target = prev.requirements.find((r) => r.id === reqId);
      if (!target) return prev;

      const nextReqs = prev.requirements.map((r) =>
        r.id === reqId
          ? {
              ...r,
              ...updates,
              userApproved:
                updates.description !== undefined || updates.classification === 'confirmed'
                  ? true
                  : r.userApproved,
            }
          : r
      );

      const nextQs =
        updates.dismissed !== undefined
          ? prev.questions.map((q) =>
              q.relatedRequirementId === reqId
                ? { ...q, status: updates.dismissed ? ('dismissed' as const) : ('open' as const) }
                : q
            )
          : prev.questions;

      const field =
        updates.description !== undefined
          ? 'description'
          : updates.classification !== undefined
            ? 'classification'
            : 'dismissed';
      const oldVal = String(target[field as keyof Requirement] ?? '');
      const newVal = String(updates[field as keyof typeof updates] ?? '');

      return recalculateAnalysis(
        {
          ...prev,
          requirements: nextReqs,
          questions: nextQs,
          reviewRequests: markReapprovalIfNeeded(prev.reviewRequests),
          decisionEvents: [
            ...(prev.decisionEvents ?? []),
            {
              ...ev,
              description: `Edited ${field} on "${target.description.slice(0, 64)}" (${oldVal} -> ${newVal})`,
              previousValue: oldVal,
              newValue: newVal,
            },
          ],
          changeLog: [...prev.changeLog, makeLogEntry('Edited requirement', field, oldVal, newVal)],
        },
        updates.classification ? `Changed status to ${updates.classification}` : undefined
      );
    });
  };

  const handleDeleteRequirement = (reqId: string) => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'requirement_edited',
      'user',
      `Removed requirement ${reqId}`,
      { relatedRequirementId: reqId, newValue: '(removed)' }
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      const target = prev.requirements.find((r) => r.id === reqId);
      if (!target) return prev;
      return recalculateAnalysis(
        {
          ...prev,
          requirements: prev.requirements.filter((r) => r.id !== reqId),
          questions: prev.questions.filter((q) => q.relatedRequirementId !== reqId),
          reviewRequests: markReapprovalIfNeeded(prev.reviewRequests),
          decisionEvents: [
            ...(prev.decisionEvents ?? []),
            {
              ...ev,
              description: `Removed requirement: ${target.description}`,
              previousValue: target.description,
            },
          ],
          changeLog: [
            ...prev.changeLog,
            makeLogEntry('Deleted requirement', target.id, target.description, '(removed)'),
          ],
        },
        'Removed requirement'
      );
    });
  };

  const handleAddManualRequirement = (params: {
    description: string;
    category: Category;
    classification: Classification;
  }) => {
    const id = `usr_${Date.now().toString(36)}`;
    const ev = makeDecisionEvent(
      activeProjectId,
      'requirement_added',
      'user',
      `Added manual ${params.category} requirement: ${params.description}`,
      { relatedRequirementId: id, newValue: params.description }
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      const coreMap: Record<Category, CoreDecision> = {
        deliverable: 'scope',
        constraint: 'scope',
        feature: 'features',
        functional: 'features',
        non_functional: 'features',
        responsibility: 'content_owner',
        content_ownership: 'content_owner',
        deadline: 'deadline',
        budget: 'budget',
        platform: 'platform',
        integration: 'integrations',
        revision: 'acceptance',
        acceptance: 'acceptance',
      };
      const newReq: Requirement = {
        id,
        description: params.description,
        category: params.category,
        classification: params.classification,
        quote: null,
        start: null,
        end: null,
        verification: 'not_applicable',
        userApproved: params.classification === 'confirmed',
        source: 'user',
        coreDecision: coreMap[params.category],
      };
      return recalculateAnalysis(
        {
          ...prev,
          requirements: [newReq, ...prev.requirements],
          reviewRequests: markReapprovalIfNeeded(prev.reviewRequests),
          decisionEvents: [...(prev.decisionEvents ?? []), ev],
          changeLog: [
            ...prev.changeLog,
            makeLogEntry('Added manual item', params.category, '(none)', params.description),
          ],
        },
        'Added manual requirement'
      );
    });
  };

  const handleAnswerQuestion = (questionId: string, answer: string) => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'question_answered',
      'user',
      `Answered clarification question: ${answer}`,
      { previousValue: 'open', newValue: answer }
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      const targetQ = prev.questions.find((q) => q.id === questionId);
      if (!targetQ) return prev;

      const nextQs = prev.questions.map((q) =>
        q.id === questionId ? { ...q, status: 'answered' as const, answer } : q
      );

      let nextReqs = prev.requirements;
      if (targetQ.relatedRequirementId) {
        nextReqs = prev.requirements.map((r) =>
          r.id === targetQ.relatedRequirementId
            ? {
                ...r,
                description: `${r.description.replace(/^Missing:\s*not stated by the client\s*—\s*/i, '')}: ${answer}`,
                classification: 'confirmed' as const,
                userApproved: true,
                source: 'user' as const,
              }
            : r
        );
      } else {
        nextReqs = [
          ...prev.requirements,
          {
            id: `ans_${Date.now().toString(36)}`,
            description: `${targetQ.text} — ${answer}`,
            category: 'functional',
            classification: 'confirmed',
            quote: null,
            start: null,
            end: null,
            verification: 'not_applicable',
            userApproved: true,
            source: 'user',
            coreDecision: targetQ.coreDecision,
            questionId: targetQ.id,
          },
        ];
      }

      return recalculateAnalysis(
        {
          ...prev,
          requirements: nextReqs,
          questions: nextQs,
          reviewRequests: markReapprovalIfNeeded(prev.reviewRequests),
          decisionEvents: [
            ...(prev.decisionEvents ?? []),
            {
              ...ev,
              description: `Resolved "${targetQ.text.slice(0, 60)}" -> ${answer}`,
              relatedRequirementId: targetQ.relatedRequirementId ?? null,
            },
          ],
          changeLog: [
            ...prev.changeLog,
            makeLogEntry('Approved client answer', targetQ.text.slice(0, 60), 'open', answer),
          ],
        },
        'Answered clarification'
      );
    });
  };

  const handleUpdateQuestion = (questionId: string, text: string) => {
    setAnalysis((prev) => {
      if (!prev) return prev;
      const target = prev.questions.find((q) => q.id === questionId);
      if (!target) return prev;
      return {
        ...prev,
        questions: prev.questions.map((q) => (q.id === questionId ? { ...q, text } : q)),
        changeLog: [...prev.changeLog, makeLogEntry('Edited question', questionId, target.text, text)],
      };
    });
  };

  const handleRegenerateQuestion = (questionId: string) => {
    setAnalysis((prev) => {
      if (!prev) return prev;
      const target = prev.questions.find((q) => q.id === questionId);
      if (!target || !target.defaultTemplate) return prev;
      return {
        ...prev,
        questions: prev.questions.map((q) =>
          q.id === questionId ? { ...q, text: target.defaultTemplate! } : q
        ),
        changeLog: [
          ...prev.changeLog,
          makeLogEntry('Regenerated question', questionId, target.text, target.defaultTemplate),
        ],
      };
    });
  };

  const handleDismissOrDeleteQuestion = (
    questionId: string,
    mode: 'dismiss' | 'delete' | 'reopen',
    reason?: string
  ) => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'question_answered',
      'user',
      mode === 'dismiss'
        ? `Dismissed question${reason ? `: ${reason}` : ''}`
        : mode === 'reopen'
          ? 'Reopened clarification question'
          : 'Removed clarification question',
      { newValue: reason || mode }
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      const target = prev.questions.find((q) => q.id === questionId);
      if (!target) return prev;
      const nextQs =
        mode === 'delete'
          ? prev.questions.filter((q) => q.id !== questionId)
          : prev.questions.map((q) =>
              q.id === questionId
                ? {
                    ...q,
                    status: mode === 'dismiss' ? ('dismissed' as const) : ('open' as const),
                    dismissReason: mode === 'dismiss' ? reason : undefined,
                  }
                : q
            );
      const nextReqs =
        mode === 'dismiss' && target.relatedRequirementId
          ? prev.requirements.map((r) =>
              r.id === target.relatedRequirementId && r.classification === 'missing'
                ? { ...r, dismissed: true }
                : r
            )
          : mode === 'reopen' && target.relatedRequirementId
            ? prev.requirements.map((r) =>
                r.id === target.relatedRequirementId ? { ...r, dismissed: false } : r
              )
            : prev.requirements;

      return recalculateAnalysis(
        {
          ...prev,
          requirements: nextReqs,
          questions: nextQs,
          decisionEvents: [...(prev.decisionEvents ?? []), ev],
          changeLog: [
            ...prev.changeLog,
            makeLogEntry(`Question ${mode}`, questionId, target.status, reason || mode),
          ],
        },
        `Question ${mode}`
      );
    });
  };

  const handleAddCustomQuestion = (params: {
    text: string;
    priority: Priority;
    reason: string;
  }) => {
    setAnalysis((prev) => {
      if (!prev) return prev;
      const newQ = {
        id: `q_usr_${Date.now().toString(36)}`,
        text: params.text,
        priority: params.priority,
        relatedRequirementId: null,
        reason: params.reason,
        expectedAnswer: 'free_text' as const,
        status: 'open' as const,
        source: 'user' as const,
      };
      return recalculateAnalysis({
        ...prev,
        questions: [newQ, ...prev.questions],
        changeLog: [
          ...prev.changeLog,
          makeLogEntry('Added custom question', params.priority, '(none)', params.text),
        ],
      });
    });
  };

  const handleToggleNaDecision = (decision: CoreDecision) => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'decision_na',
      'user',
      `Toggled Not Applicable for ${decision}`
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      const exists = prev.naDecisions.includes(decision);
      const nextNa = exists
        ? prev.naDecisions.filter((d) => d !== decision)
        : [...prev.naDecisions, decision];
      return recalculateAnalysis(
        {
          ...prev,
          naDecisions: nextNa,
          decisionEvents: [
            ...(prev.decisionEvents ?? []),
            {
              ...ev,
              description: exists
                ? `Restored ${decision} as applicable`
                : `Marked ${decision} as Not Applicable`,
            },
          ],
          changeLog: [
            ...prev.changeLog,
            makeLogEntry(
              exists ? 'Restored decision' : 'Marked decision N/A',
              decision,
              exists ? 'not_applicable' : 'applicable',
              exists ? 'applicable' : 'not_applicable'
            ),
          ],
        },
        exists ? `Restored ${decision}` : `Marked ${decision} N/A`
      );
    });
  };

  const handleDismissContradiction = (contradictionId: string) => {
    setAnalysis((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        contradictions: prev.contradictions.map((c) =>
          c.id === contradictionId ? { ...c, dismissed: true } : c
        ),
      };
    });
  };

  const handleUpdateBriefOverride = (
    section: keyof BriefSections,
    value: BriefSectionItem[] | string
  ) => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'brief_updated',
      'user',
      `Updated brief section: ${String(section)}`
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        manualBriefOverrides: {
          ...prev.manualBriefOverrides,
          [section]: value,
        },
        reviewRequests: markReapprovalIfNeeded(prev.reviewRequests),
        decisionEvents: [...(prev.decisionEvents ?? []), ev],
      };
    });
  };

  const handleToggleDeliverableCheck = (itemId: string) => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'brief_updated',
      'user',
      `Toggled deliverable checklist item ${itemId}`
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        deliverableChecks: {
          ...prev.deliverableChecks,
          [itemId]: !prev.deliverableChecks[itemId],
        },
        decisionEvents: [...(prev.decisionEvents ?? []), ev],
      };
    });
  };

  const handleResetBriefOverrides = () => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'brief_updated',
      'user',
      'Reset manual brief overrides to verified requirements'
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) =>
      prev
        ? {
            ...prev,
            manualBriefOverrides: {},
            reviewRequests: markReapprovalIfNeeded(prev.reviewRequests),
            decisionEvents: [...(prev.decisionEvents ?? []), ev],
          }
        : prev
    );
  };

  // Scope Drift Comparison & Decision Handlers
  const handleCompareScopeDrift = async (newMessage: string, useAiAssist: boolean) => {
    if (!analysis) return;
    setScopeDriftMessage(newMessage);

    const baseline = resolveScopeDriftBaseline(analysis);
    let detected = detectScopeDrift({
      baselineRequirements: baseline.baselineRequirements,
      baselineOriginalText: baseline.baselineOriginalText,
      newMessage,
      projectType: analysis.projectType,
      sourceLanguage: analysis.sourceLanguage,
      existingChanges: analysis.scopeChanges ?? [],
    });

    let actor: ActorType = 'system';
    if (useAiAssist && user) {
      setScopeDriftAiLoading(true);
      setAiBudgetNotice(null);
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        try {
          const idToken = await user.getIdToken();
          headers['Authorization'] = `Bearer ${idToken}`;
        } catch {
          // Proceed; server rejects unverified tokens cleanly
        }
        const response = await fetch('/api/scope-drift-assist', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            baselineRequirements: baseline.baselineRequirements.slice(0, 120).map((r) => ({
              id: r.id.slice(0, 128),
              description: r.description.slice(0, 400),
              category: r.category.slice(0, 40),
              quote: r.quote ? r.quote.slice(0, 600) : null,
            })),
            newMessage: newMessage.slice(0, AI_CONFIG.maxInputChars),
            consentConfirmed: true,
          }),
        });
        const json = await response.json().catch(() => null);
        if (response.ok && json?.ok && Array.isArray(json.data?.changes)) {
          detected = mergeVerifiedScopeDriftAiResults(detected, json.data.changes);
          actor = 'ai_assistant';
          showToast(
            `Scope drift comparison verified (${detected.length} change item(s) ready for review).`
          );
        } else if (response.status === 503 || json?.code === 'AI_BUDGET_REACHED') {
          setAiBudgetNotice(
            json?.message || 'AI assistance is paused for today. The rule-based analysis still works.'
          );
        } else {
          showToast(
            json?.message ||
              'AI drift assist unavailable — deterministic rule comparison results shown.'
          );
        }
      } catch {
        showToast('Network error contacting AI drift assist — deterministic results shown.');
      } finally {
        setScopeDriftAiLoading(false);
      }
    } else {
      showToast(
        baseline.isClientApprovedBaseline
          ? `Compared against Approved Snapshot v${baseline.approvedSnapshotVersion}: ${detected.length} item(s) detected.`
          : `Detected ${detected.length} scope comparison item(s). Review each decision below.`
      );
    }

    const driftEvent = makeDecisionEvent(
      activeProjectId,
      'scope_change_detected',
      actor,
      `Compared new client message against baseline (${detected.length} item(s) detected)`
    );
    setPendingDecisionEvents((prev) => [...prev, driftEvent]);

    setAnalysis((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        scopeDriftDraftMessage: newMessage,
        scopeChanges: detected,
        decisionEvents: [...(prev.decisionEvents ?? []), driftEvent],
        changeLog: [
          ...prev.changeLog,
          makeLogEntry(
            'Scope drift detected',
            'scopeChanges',
            String(prev.scopeChanges?.length ?? 0),
            String(detected.length)
          ),
        ],
      };
    });
  };

  const handleDecideScopeChange = (
    changeId: string,
    decision: ScopeDriftDecision,
    dismissReason?: string
  ) => {
    setAnalysis((prev) => {
      if (!prev) return prev;
      const target = (prev.scopeChanges ?? []).find((c) => c.id === changeId);
      if (!target) return prev;
      const now = new Date().toISOString();

      const updatedChanges: ScopeChangeRecord[] = (prev.scopeChanges ?? []).map((c) =>
        c.id === changeId
          ? {
              ...c,
              decision,
              dismissReason: dismissReason || c.dismissReason,
              updatedAt: now,
            }
          : c
      );

      let nextReqs = prev.requirements;
      let nextReviewRequests = prev.reviewRequests;
      let eventType: DecisionEventType = 'scope_change_detected';
      let eventDesc = `Marked scope change "${target.title}" as ${decision}`;

      if (decision === 'accepted_addition') {
        eventType = 'scope_change_accepted';
        eventDesc = `Accepted scope change addition: ${target.title}`;
        const derivedId = `sc_${changeId}`;
        if (!nextReqs.some((r) => r.id === derivedId)) {
          nextReqs = [
            {
              id: derivedId,
              description: target.title,
              category: 'feature',
              classification: 'confirmed',
              quote: target.newQuote,
              start: null,
              end: null,
              verification: target.newQuote ? 'verified' : 'not_applicable',
              userApproved: true,
              source: 'user',
              coreDecision: 'features',
            },
            ...nextReqs,
          ];
        }
        nextReviewRequests = markReapprovalIfNeeded(prev.reviewRequests);
      } else if (decision === 'rejected_already_included' || decision === 'dismissed') {
        eventType = 'scope_change_rejected';
        eventDesc = `Rejected/dismissed scope change "${target.title}"${dismissReason ? ` (${dismissReason})` : ''}`;
      } else if (decision === 'clarification_required' || decision === 'client_confirmation_requested') {
        eventType = 'scope_change_detected';
        eventDesc = `Flagged scope change "${target.title}" for client clarification`;
      }

      const ev = makeDecisionEvent(activeProjectId, eventType, 'user', eventDesc, {
        previousValue: target.decision,
        newValue: decision,
      });
      setPendingDecisionEvents((old) => [...old, ev]);

      return recalculateAnalysis(
        {
          ...prev,
          requirements: nextReqs,
          scopeChanges: updatedChanges,
          reviewRequests: nextReviewRequests,
          decisionEvents: [...(prev.decisionEvents ?? []), ev],
          changeLog: [
            ...prev.changeLog,
            makeLogEntry('Scope change decision', target.title.slice(0, 60), target.decision, decision),
          ],
        },
        decision === 'accepted_addition' ? 'Accepted scope change addition' : undefined
      );
    });
  };

  // Client Approval & Public Review Link Handlers
  const handlePrepareClientApproval = async (params: {
    recipientLabel: string;
    expiresInDays: number;
  }) => {
    if (!user || !user.emailVerified || !activeProjectId || !analysis) {
      showToast('Save the project with a verified account before creating a client review link.');
      return;
    }
    const readiness = evaluateProjectReadiness({
      analysis,
      projectStatus: activeProjectStatus,
      scopeChanges: analysis.scopeChanges,
      reviewRequests: analysis.reviewRequests,
    });
    const nextVersion = activeProjectVersion + 1;
    const projectTitleValue = activeProjectTitle || 'Untitled Project';
    const token = generateReviewToken();
    const tokenHash = sha256HexSync(token);
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(
      Date.now() + Math.max(1, params.expiresInDays) * 86_400_000
    ).toISOString();

    const snapshot = buildApprovalSnapshot({
      projectId: activeProjectId,
      projectTitle: projectTitleValue,
      analysis,
      readiness,
      version: nextVersion,
      confirmedByFreelancer: true,
    });

    const shareUrl = `${window.location.origin}/?review=${token}`;
    const request: ReviewRequestRecord = {
      id: `rev_${Date.now().toString(36)}`,
      projectId: activeProjectId,
      snapshotId: snapshot.id,
      version: nextVersion,
      tokenHash,
      shareUrl,
      recipientLabel: params.recipientLabel,
      status: 'awaiting_client_review',
      createdAt: nowIso,
      expiresAt,
      revokedAt: null,
      respondedAt: null,
      clientName: null,
      clientFeedback: null,
      requiresReapproval: false,
    };

    // Clean up any retired review links that would exceed the 25-item Firestore document cap
    const currentRequests = analysis.reviewRequests ?? [];
    if (currentRequests.length >= 25) {
      const overflow = currentRequests.slice(0, currentRequests.length - 24);
      for (const oldReq of overflow) {
        await deleteReviewLinkByHash(oldReq.tokenHash);
      }
    }

    await createPublicReviewLink({
      ownerUid: user.uid,
      projectId: activeProjectId,
      snapshot,
      request,
    });

    const approvalReqEvent = makeDecisionEvent(
      activeProjectId,
      'client_approval_requested',
      'user',
      `Prepared v${nextVersion} scope snapshot and generated review link for ${params.recipientLabel}`,
      { newValue: snapshot.id }
    );

    const updatedState: AnalysisState = {
      ...analysis,
      approvalSnapshots: [...(analysis.approvalSnapshots ?? []), snapshot],
      reviewRequests: [...currentRequests, request],
      decisionEvents: [...(analysis.decisionEvents ?? []), approvalReqEvent],
      changeLog: [
        ...analysis.changeLog,
        makeLogEntry('Prepared client approval', `v${nextVersion}`, activeProjectStatus, 'ready_for_review'),
      ],
    };

    try {
      await updateSavedProject({
        projectId: activeProjectId,
        ownerUid: user.uid,
        title: projectTitleValue,
        status: 'ready_for_review',
        state: updatedState,
        nextVersion,
        newDecisionEvents: [...pendingDecisionEvents, approvalReqEvent],
      });
    } catch (err) {
      // Roll back the orphaned public review link if saving the project fails
      await deleteReviewLinkByHash(tokenHash);
      throw err;
    }

    setAnalysis(updatedState);
    setActiveProjectVersion(nextVersion);
    setActiveProjectStatus('ready_for_review');
    setPendingDecisionEvents([]);
    setLastSyncedFingerprint(
      buildProjectSyncFingerprint({
        rawText: updatedState.originalText,
        projectType: updatedState.projectType,
        sourceLanguage: updatedState.sourceLanguage,
        outputLanguage: updatedState.outputLanguage,
        analysis: updatedState,
      })
    );
    await refreshProjects(user.uid);
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast(`Review link v${nextVersion} created and copied to clipboard.`);
    } catch {
      showToast(`Review link v${nextVersion} created and saved.`);
    }
  };

  const handleRevokeClientReviewLink = async (request: ReviewRequestRecord) => {
    if (!user || !activeProjectId || !analysis) return;
    await revokePublicReviewLink(request.tokenHash);
    const nowIso = new Date().toISOString();
    const revokeEvent = makeDecisionEvent(
      activeProjectId,
      'client_approval_requested',
      'user',
      `Revoked client review link v${request.version} (${request.recipientLabel})`,
      { previousValue: request.status, newValue: 'revoked' }
    );
    const nextVersion = activeProjectVersion + 1;
    const updatedState: AnalysisState = {
      ...analysis,
      reviewRequests: (analysis.reviewRequests ?? []).map((r) =>
        r.id === request.id ? { ...r, status: 'revoked', revokedAt: nowIso } : r
      ),
      decisionEvents: [...(analysis.decisionEvents ?? []), revokeEvent],
    };
    await updateSavedProject({
      projectId: activeProjectId,
      ownerUid: user.uid,
      title: activeProjectTitle || 'Untitled Project',
      status: activeProjectStatus,
      state: updatedState,
      nextVersion,
      newDecisionEvents: [revokeEvent],
    });
    setAnalysis(updatedState);
    setActiveProjectVersion(nextVersion);
    setLastSyncedFingerprint(
      buildProjectSyncFingerprint({
        rawText: updatedState.originalText,
        projectType: updatedState.projectType,
        sourceLanguage: updatedState.sourceLanguage,
        outputLanguage: updatedState.outputLanguage,
        analysis: updatedState,
      })
    );
    await refreshProjects(user.uid);
    showToast(`Revoked review link v${request.version}.`);
  };

  const handleSyncClientReviewStatuses = async () => {
    if (!user || !activeProjectId || !analysis) return;
    const requests = analysis.reviewRequests ?? [];
    if (requests.length === 0) {
      showToast('No client review requests exist yet for this project.');
      return;
    }

    let changedCount = 0;
    let nextProjectStatus: ProjectStatus = activeProjectStatus;
    const newEvents: ProjectDecisionEvent[] = [];
    const updatedRequests: ReviewRequestRecord[] = [];

    for (const req of requests) {
      try {
        const remote = await fetchReviewLinkStatus(req.tokenHash);
        if (
          remote &&
          (remote.status !== req.status ||
            remote.respondedAt !== (req.respondedAt ?? null) ||
            remote.clientFeedback !== (req.clientFeedback ?? null))
        ) {
          changedCount += 1;
          const updatedReq: ReviewRequestRecord = {
            ...req,
            status: remote.revoked ? 'revoked' : remote.status,
            respondedAt: remote.respondedAt,
            clientName: remote.clientName,
            clientFeedback: remote.clientFeedback,
            requiresReapproval: remote.status === 'approved' ? false : req.requiresReapproval,
          };
          updatedRequests.push(updatedReq);
          if (remote.status === 'approved') {
            nextProjectStatus = 'scope_confirmed';
            newEvents.push(
              makeDecisionEvent(
                activeProjectId,
                'client_approval_received',
                'client',
                `Client approved scope v${req.version}${remote.clientName ? ` (${remote.clientName})` : ''}`,
                { previousValue: req.status, newValue: 'approved' }
              )
            );
          } else if (remote.status === 'changes_requested') {
            nextProjectStatus = 'awaiting_clarification';
            newEvents.push(
              makeDecisionEvent(
                activeProjectId,
                'client_approval_received',
                'client',
                `Client requested changes on v${req.version}${remote.clientName ? ` (${remote.clientName})` : ''}`,
                { previousValue: req.status, newValue: 'changes_requested' }
              )
            );
          }
        } else {
          updatedRequests.push(req);
        }
      } catch {
        updatedRequests.push(req);
      }
    }

    if (changedCount === 0) {
      showToast('Client review statuses are already up to date.');
      return;
    }

    const nextVersion = activeProjectVersion + 1;
    const updatedState: AnalysisState = {
      ...analysis,
      reviewRequests: updatedRequests,
      decisionEvents: [...(analysis.decisionEvents ?? []), ...newEvents],
    };

    await updateSavedProject({
      projectId: activeProjectId,
      ownerUid: user.uid,
      title: activeProjectTitle || 'Untitled Project',
      status: nextProjectStatus,
      state: updatedState,
      nextVersion,
      newDecisionEvents: newEvents,
    });
    setAnalysis(updatedState);
    setActiveProjectStatus(nextProjectStatus);
    setActiveProjectVersion(nextVersion);
    setLastSyncedFingerprint(
      buildProjectSyncFingerprint({
        rawText: updatedState.originalText,
        projectType: updatedState.projectType,
        sourceLanguage: updatedState.sourceLanguage,
        outputLanguage: updatedState.outputLanguage,
        analysis: updatedState,
      })
    );
    await refreshProjects(user.uid);
    showToast(`Synced ${changedCount} client review response(s).`);
  };

  // Explicit Save Project to Cloud Firestore
  const handleOpenSaveDialog = async () => {
    setSaveError(null);
    if (!user) {
      setShowAuthModal(true);
      return;
    }
    if (!user.emailVerified) {
      try {
        await user.reload();
        await user.getIdToken(true);
      } catch {
        // Ignore network errors on reload; fall back to current verified state
      }
    }
    if (!user.emailVerified) {
      showToast(
        'Verify your email address in Settings & Privacy (or sign in with Google) before saving to Cloud Firestore.'
      );
      return;
    }
    setShowSaveModal(true);
  };

  const handleConfirmSaveProject = async (title: string, status: ProjectStatus) => {
    if (!user || !analysis) return;
    setSavingProject(true);
    setSaveError(null);

    try {
      if (activeProjectId) {
        if (activeProjectStatus === 'archived' && status === 'archived') {
          setSaveError(
            'Archived projects are locked against full edits. Choose an active status (such as Draft or Ready for review) to save changes.'
          );
          return;
        }
        if (activeProjectStatus === 'archived' && status !== 'archived') {
          // Firestore Action 1 unarchives status before Action 2 saves full brief edits
          await renameOrUpdateProjectStatus(activeProjectId, title, status);
          setActiveProjectStatus(status);
        }
        const nextVersion = activeProjectVersion + 1;
        await updateSavedProject({
          projectId: activeProjectId,
          ownerUid: user.uid,
          title,
          status,
          state: analysis,
          nextVersion,
          newAuditEntries: analysis.changeLog.slice(-5),
          newDecisionEvents: pendingDecisionEvents,
        });
        setActiveProjectTitle(title);
        setActiveProjectStatus(status);
        setActiveProjectVersion(nextVersion);
        setPendingDecisionEvents([]);
        setLastSyncedFingerprint(
          buildProjectSyncFingerprint({
            rawText: analysis.originalText,
            projectType: analysis.projectType,
            sourceLanguage: analysis.sourceLanguage,
            outputLanguage: analysis.outputLanguage,
            analysis,
          })
        );
        showToast(`Project “${title}” updated (v${nextVersion}).`);
      } else {
        const newId = await createSavedProject({
          ownerUid: user.uid,
          title,
          status,
          state: analysis,
        });
        setActiveProjectId(newId);
        setActiveProjectTitle(title);
        setActiveProjectStatus(status);
        setActiveProjectVersion(1);
        setPendingDecisionEvents([]);
        setLastSyncedFingerprint(
          buildProjectSyncFingerprint({
            rawText: analysis.originalText,
            projectType: analysis.projectType,
            sourceLanguage: analysis.sourceLanguage,
            outputLanguage: analysis.outputLanguage,
            analysis,
          })
        );
        showToast(`Project “${title}” saved to your private workspace.`);
      }
      setShowSaveModal(false);
      await refreshProjects(user.uid);
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Could not save the project. Check your connection and try again.'
      );
    } finally {
      setSavingProject(false);
    }
  };

  // Reopen a saved project with exact highlights, requirements, edits, and history
  const handleReopenProject = async (
    project: SavedProject,
    targetTab: ReviewTabId = 'review'
  ) => {
    let history: ChangeLogEntry[] = [];
    let decisionHistory: ProjectDecisionEvent[] = [];
    if (user) {
      try {
        [history, decisionHistory] = await Promise.all([
          listProjectHistory(project.id, user.uid),
          listProjectDecisionHistory(project.id, user.uid),
        ]);
      } catch {
        history = [];
        decisionHistory = [];
      }
    }

    const clarity = calculateClarityScore({
      projectType: project.projectType,
      requirements: project.requirements,
      questions: project.questions,
      naDecisions: project.naDecisions,
    });
    const risks = buildActiveRisks(project.requirements, project.questions);

    const reopenedAnalysis: AnalysisState = {
      originalText: project.originalText,
      projectType: project.projectType,
      sourceLanguage: project.sourceLanguage,
      outputLanguage: project.outputLanguage,
      requirements: project.requirements,
      questions: project.questions,
      contradictions: project.contradictions,
      risks,
      naDecisions: project.naDecisions,
      clarity,
      clarityHistory: project.clarityHistory,
      changeLog: history,
      decisionEvents: decisionHistory,
      scopeChanges: project.scopeChanges ?? [],
      approvalSnapshots: project.approvalSnapshots ?? [],
      reviewRequests: project.reviewRequests ?? [],
      manualBriefOverrides: project.manualBriefOverrides ?? {},
      deliverableChecks: project.deliverableChecks ?? {},
      aiUsed: project.aiUsed,
      aiNotice: null,
      analysedAt: project.updatedAt,
    };

    setRawText(project.originalText);
    setProjectType(project.projectType);
    setSourceLanguage(project.sourceLanguage);
    setOutputLanguage(project.outputLanguage);
    setIsExampleLoaded(false);
    setIsEditingOriginal(false);
    setEnhanceWithAi(false);
    setActiveProjectId(project.id);
    setActiveProjectTitle(project.title);
    setActiveProjectStatus(project.status);
    setActiveProjectVersion(project.version);
    setPersistedHistoryEvents(decisionHistory);
    setPendingDecisionEvents([]);
    setScopeDriftMessage('');
    setSelectedRequirementId(null);
    setAnalysis(reopenedAnalysis);
    setLastSyncedFingerprint(
      buildProjectSyncFingerprint({
        rawText: project.originalText,
        projectType: project.projectType,
        sourceLanguage: project.sourceLanguage,
        outputLanguage: project.outputLanguage,
        analysis: reopenedAnalysis,
      })
    );
    setReviewTabRequest({ tab: targetTab, nonce: Date.now() });
    setActiveView('analyse');
    setMobilePane('review');
  };

  const handleNavigate = (page: WorkspacePageId, anchor?: PrivacyAnchorSection) => {
    setActiveView(page);
    if (page === 'privacy' && anchor) {
      setPrivacyAnchor({ section: anchor, nonce: Date.now() });
    }
  };

  const handleJumpToRequirement = (reqId: string) => {
    setSelectedRequirementId(reqId);
    setReviewTabRequest({ tab: 'review', nonce: Date.now() });
    setActiveView('analyse');
    setMobilePane('review');
  };

  // Real notifications computed solely from genuine workspace conditions
  const notifications = useMemo<RealNotificationItem[]>(() => {
    const items: RealNotificationItem[] = [];

    if (user && !user.emailVerified) {
      items.push({
        id: 'notif-verify-email',
        title: 'Email verification required for cloud saving',
        detail: 'Verify your email in Privacy & Settings to save projects to Cloud Firestore.',
        severity: 'warning',
        targetPage: 'privacy',
      });
    }

    if (analysis) {
      const openBlockers = analysis.questions.filter(
        (q) => q.status === 'open' && q.priority === 'blocker'
      );
      if (openBlockers.length > 0) {
        items.push({
          id: 'notif-open-blockers',
          title: `${openBlockers.length} critical blocker question(s) open`,
          detail: openBlockers[0].text,
          severity: 'danger',
          targetPage: 'radar',
        });
      }

      const activeConflicts = analysis.contradictions.filter((c) => !c.dismissed);
      if (activeConflicts.length > 0) {
        items.push({
          id: 'notif-contradictions',
          title: `${activeConflicts.length} contradiction(s) detected in request`,
          detail: activeConflicts[0].note,
          severity: 'warning',
          targetPage: 'radar',
        });
      }

      const pendingReview = analysis.requirements.filter(
        (r) => !r.dismissed && r.verification === 'needs_review' && !r.userApproved
      );
      if (pendingReview.length > 0) {
        items.push({
          id: 'notif-needs-review',
          title: `${pendingReview.length} approximate quote match(es) need review`,
          detail: pendingReview[0].description,
          severity: 'info',
          targetPage: 'analyse',
          targetRequirementId: pendingReview[0].id,
        });
      }
    }

    return items;
  }, [user, analysis]);

  const isDarkActive =
    themeMode === 'dark' ||
    (themeMode === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const effectiveDisplayName =
    profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Guest Session';

  const currentSyncFingerprint = useMemo(
    () =>
      buildProjectSyncFingerprint({
        rawText,
        projectType,
        sourceLanguage,
        outputLanguage,
        analysis,
      }),
    [rawText, projectType, sourceLanguage, outputLanguage, analysis]
  );

  const cloudSyncInfo = useMemo(
    () =>
      resolveCloudSyncInfo({
        activeProjectId,
        activeProjectVersion,
        rawText,
        analysis,
        currentFingerprint: currentSyncFingerprint,
        lastSyncedFingerprint,
        savingProject,
        saveError,
      }),
    [
      activeProjectId,
      activeProjectVersion,
      rawText,
      analysis,
      currentSyncFingerprint,
      lastSyncedFingerprint,
      savingProject,
      saveError,
    ]
  );

  const hasBlockingModal =
    showIntro ||
    showAuthModal ||
    showOnboarding ||
    showAiConsent ||
    showSaveModal ||
    showHelpDocs ||
    showShortcutsModal ||
    readinessModalOpen;

  useGlobalHotkeys({
    hasBlockingModal,
    onSearch: () => {
      setSearchFocusNonce((n) => n + 1);
    },
    onAnalyse: () => {
      if (hasBlockingModal) return;
      if (activeView !== 'analyse') {
        setActiveView('analyse');
      }
      if (!rawText.trim()) {
        setMobilePane('input');
        setInputFocusNonce((n) => n + 1);
        showToast('Paste a client request, then press Cmd/Ctrl+Enter to analyse.');
        return;
      }
      handleAnalyseClick();
    },
    onSave: () => {
      if (showSaveModal || showAuthModal || showAiConsent || showOnboarding) return;
      if (!analysis) {
        showToast('Run an analysis before saving a project.');
        return;
      }
      handleOpenSaveDialog();
    },
    onExportPdf: () => {
      if (hasBlockingModal) return;
      if (!analysis) {
        showToast('Analyse a request first to download a PDF brief.');
        return;
      }
      const title =
        activeProjectTitle || `${projectType.replace('_', ' ')} Scope Brief`;
      downloadBriefAsPdf({ title, analysis });
      showToast(`PDF downloaded for “${title}”.`);
    },
    onToggleSidebar: () => {
      setSidebarCollapsed((c) => !c);
    },
    onToggleShortcuts: () => {
      setShowHelpDocs(false);
      setShowShortcutsModal((v) => !v);
    },
    onEscape: () => {
      if (readinessModalOpen) {
        setReadinessModalOpen(false);
        return;
      }
      if (showShortcutsModal) {
        setShowShortcutsModal(false);
        return;
      }
      if (showHelpDocs) {
        setShowHelpDocs(false);
        return;
      }
      if (showAiConsent && !aiLoading) {
        setShowAiConsent(false);
        return;
      }
      if (showSaveModal && !savingProject) {
        setShowSaveModal(false);
        return;
      }
      if (showAuthModal) {
        setShowAuthModal(false);
        return;
      }
      setEscapeNonce((n) => n + 1);
    },
    onNavigate: (page) => {
      setActiveView(page);
    },
    onGoChordStateChange: setGoChordActive,
  });

  const handleEnterWorkspaceFromIntro = useCallback(
    (options?: { openAuthIfSignedOut?: boolean; openExploreTab?: boolean }) => {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(INTRO_SKIPPED_STORAGE_KEY, '1');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      setShowIntro(false);
      setActiveView('overview');
      if (options?.openExploreTab) {
        setBannerMessage('Welcome to Explore BriefReady — start a new project brief or inspect the interactive lifecycle below.');
      }
      if (options?.openAuthIfSignedOut && !user) {
        setShowAuthModal(true);
      }
    },
    [user]
  );

  const handleReplayIntro = useCallback(() => {
    setIntroReplayReveal(true);
    setShowIntro(true);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  if (!authReady) {
    return (
      <MotionConfig reducedMotion="user">
        <BrandLoadingScreen />
      </MotionConfig>
    );
  }

  if (showIntro) {
    return (
      <MotionConfig reducedMotion="user">
        <CinematicIntroExperience
          isSignedIn={Boolean(user)}
          userDisplayName={effectiveDisplayName}
          playRevealCurtain={introReplayReveal}
          onSkipIntro={() => handleEnterWorkspaceFromIntro({ openExploreTab: true })}
          onGetStarted={() => handleEnterWorkspaceFromIntro({ openAuthIfSignedOut: true })}
          onExploreWorkspace={() => handleEnterWorkspaceFromIntro({ openExploreTab: true })}
          onSignIn={() => setShowAuthModal(true)}
        />
        <AuthModal
          open={showAuthModal}
          onClose={() => setShowAuthModal(false)}
          onAuthenticated={() => {
            if (typeof window !== 'undefined') {
              window.localStorage.setItem(INTRO_SKIPPED_STORAGE_KEY, '1');
            }
            setShowIntro(false);
            setActiveView('overview');
            showToast('Signed in to BriefReady.');
          }}
        />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <AppShell
        dict={dict}
        activePage={activeView}
        onNavigate={handleNavigate}
        user={user}
        authReady={authReady}
        profile={profile}
        avatarUrl={avatarUrl}
        uiLanguage={uiLanguage}
        onUiLanguageChange={setUiLanguage}
        isDarkActive={isDarkActive}
        onToggleTheme={() => setThemeMode(isDarkActive ? 'light' : 'dark')}
        projects={projects}
        activeAnalysis={analysis}
        activeProjectTitle={activeProjectTitle}
        onReopenProject={(project) => void handleReopenProject(project)}
        onJumpToRequirement={handleJumpToRequirement}
        onOpenAuth={() => setShowAuthModal(true)}
        onSignOut={async () => {
          await signOut(auth);
          showToast('Signed out.');
        }}
        onOpenHelpDocs={() => setShowHelpDocs(true)}
        onOpenShortcuts={() => setShowShortcutsModal(true)}
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={() => setSidebarCollapsed((c) => !c)}
        searchFocusNonce={searchFocusNonce}
        escapeNonce={escapeNonce}
        goChordActive={goChordActive}
        syncInfo={cloudSyncInfo}
        onSyncStatusClick={() => {
          if (analysis) {
            handleOpenSaveDialog();
          } else {
            setActiveView('analyse');
            setInputFocusNonce((n) => n + 1);
          }
        }}
        notifications={notifications}
      >
        <div className="space-y-4">
          {/* Global transient banner */}
          {bannerMessage && (
            <div
              role="status"
              className="px-4 py-2.5 rounded-xl bg-[#2563EB]/10 dark:bg-[#2563EB]/20 border border-[#2563EB]/30 text-xs text-[#14243A] dark:text-slate-100 flex items-center justify-between gap-3"
            >
              <span>{bannerMessage}</span>
              <button
                type="button"
                onClick={() => setBannerMessage(null)}
                className="text-xs font-medium text-[#2563EB] dark:text-[#22D3EE] hover:underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* AI Error Banner (honest error while preserving deterministic rule results) */}
          {aiError && activeView === 'analyse' && (
            <div
              role="alert"
              className="px-4 py-3 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-200 flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{aiError}</span>
              </div>
              <button
                type="button"
                onClick={() => setAiError(null)}
                className="underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* PAGE 1: OVERVIEW */}
          {activeView === 'overview' && (
            <OverviewView
              isSignedIn={Boolean(user)}
              displayName={effectiveDisplayName}
              profile={profile}
              projects={projects}
              activeAnalysis={analysis}
              activeProjectTitle={activeProjectTitle}
              onNavigate={(page) => setActiveView(page)}
              onStartNewAnalysis={() => {
                handleClear();
                setActiveView('analyse');
              }}
              onLoadSampleAndOpen={handleLoadSampleAndOpen}
              onReopenProject={(project) => void handleReopenProject(project)}
              onOpenAuth={() => setShowAuthModal(true)}
            />
          )}

          {/* PAGE 2: ANALYSE REQUEST (Main Split Workspace) */}
          {activeView === 'analyse' && (
            <div className="space-y-5">
              {/* Standardized Workspace Header */}
              <div className="rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#10243A] dark:text-white">
                    Create Project Brief
                  </h1>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>{dict.tagline} Never present an assumption as a confirmed requirement.</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-[#2563EB] dark:text-[#22D3EE] font-semibold">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {activeProjectId
                        ? 'Saved Project Mode'
                        : 'Temporary Analysis Mode (local browser rules)'}
                    </span>
                  </p>
                </div>
              </div>

              {/* Clarity Score Bar (shown once an analysis exists) */}
              {analysis && (
                <ClarityBar
                  dict={dict}
                  clarity={analysis.clarity}
                  history={analysis.clarityHistory}
                  onToggleNa={handleToggleNaDecision}
                />
              )}

              {/* Mobile Panel Switcher */}
              {analysis && (
                <div className="flex lg:hidden items-center gap-1 p-1 bg-[#F5F8FD] dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-xl">
                  <button
                    type="button"
                    onClick={() => setMobilePane('input')}
                    className={`flex-1 py-2 text-xs font-medium rounded-lg transition-colors ${
                      mobilePane === 'input'
                        ? 'bg-white dark:bg-[#13325C] text-[#10243A] dark:text-white shadow-xs'
                        : 'text-[#64748B] dark:text-slate-400'
                    }`}
                  >
                    {dict.input.heading}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobilePane('review')}
                    className={`flex-1 py-2 text-xs font-medium rounded-lg transition-colors ${
                      mobilePane === 'review'
                        ? 'bg-white dark:bg-[#13325C] text-[#10243A] dark:text-white shadow-xs'
                        : 'text-[#64748B] dark:text-slate-400'
                    }`}
                  >
                    {dict.tabs.review} &amp; {dict.tabs.brief}
                  </button>
                </div>
              )}

              {/* Two-column Analysis Workspace */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div
                  className={`lg:col-span-5 ${
                    analysis && mobilePane === 'review' ? 'hidden lg:block' : 'block'
                  }`}
                >
                  <OriginalRequestPanel
                    dict={dict}
                    rawText={rawText}
                    onRawTextChange={(val) => {
                      setRawText(val);
                      if (validationError) setValidationError(null);
                    }}
                    projectType={projectType}
                    onProjectTypeChange={setProjectType}
                    sourceLanguage={sourceLanguage}
                    onSourceLanguageChange={setSourceLanguage}
                    outputLanguage={outputLanguage}
                    onOutputLanguageChange={setOutputLanguage}
                    enhanceWithAi={enhanceWithAi}
                    onEnhanceWithAiChange={setEnhanceWithAi}
                    isAnalysed={Boolean(analysis)}
                    isEditingOriginal={isEditingOriginal}
                    onToggleEditOriginal={setIsEditingOriginal}
                    isExampleLoaded={isExampleLoaded}
                    onLoadExample={handleLoadExample}
                    requirements={analysis?.requirements ?? []}
                    selectedRequirementId={selectedRequirementId}
                    onSelectRequirement={(id) => {
                      setSelectedRequirementId(id);
                      setMobilePane('review');
                    }}
                    validationError={validationError}
                    aiLoading={aiLoading}
                    onAnalyse={handleAnalyseClick}
                    onClear={handleClear}
                    onOpenSave={handleOpenSaveDialog}
                    savedProjectTitle={activeProjectTitle || null}
                    focusInputNonce={inputFocusNonce}
                    isSignedIn={Boolean(user)}
                    onOpenAuth={() => setShowAuthModal(true)}
                    aiBudgetNotice={aiBudgetNotice}
                  />
                </div>

                <div
                  className={`lg:col-span-7 ${
                    analysis && mobilePane === 'input' ? 'hidden lg:block' : 'block'
                  }`}
                >
                  {analysis ? (
                    <ReviewPanel
                      dict={dict}
                      analysis={analysis}
                      projectTitle={activeProjectTitle}
                      defaultPersonName={profile?.displayName || user?.displayName || ''}
                      selectedRequirementId={selectedRequirementId}
                      externalTabRequest={reviewTabRequest}
                      externalReplySeed={reviewReplySeed}
                      onSelectRequirement={setSelectedRequirementId}
                      onApproveNeedsReview={handleApproveNeedsReview}
                      onUpdateRequirement={handleUpdateRequirement}
                      onDeleteRequirement={handleDeleteRequirement}
                      onAddManualRequirement={handleAddManualRequirement}
                      onAnswerQuestion={handleAnswerQuestion}
                      onUpdateQuestion={handleUpdateQuestion}
                      onRegenerateQuestion={handleRegenerateQuestion}
                      onDismissOrDeleteQuestion={handleDismissOrDeleteQuestion}
                      onAddCustomQuestion={handleAddCustomQuestion}
                      onDismissContradiction={handleDismissContradiction}
                      onUpdateBriefOverride={handleUpdateBriefOverride}
                      onToggleDeliverableCheck={handleToggleDeliverableCheck}
                      onResetBriefOverrides={handleResetBriefOverrides}
                      onOpenReadinessReport={() => setReadinessModalOpen(true)}
                    />
                  ) : (
                    <div className="bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-2xl p-6 sm:p-8 space-y-5 shadow-xs">
                      <div className="space-y-2">
                        <h2 className="text-base sm:text-lg font-bold text-[#10243A] dark:text-white">
                          Paste a client request to begin evidence-verified analysis
                        </h2>
                        <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-300 leading-relaxed max-w-xl">
                          BriefReady inspects the original message directly in your browser—no login and no external AI calls required. Every confirmed item links back to its exact source quote and UTF-16 offset.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-4 border-t border-[#E2E8F0] dark:border-[#1E3A5F] text-xs">
                        <div className="p-4 rounded-xl bg-emerald-50/55 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/50 space-y-1">
                          <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                            Confirmed (Verified)
                          </div>
                          <p className="text-[#64748B] dark:text-slate-400 leading-relaxed">
                            Explicitly stated by the client and verified deterministically against the immutable original text.
                          </p>
                        </div>
                        <div className="p-4 rounded-xl bg-amber-50/55 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/50 space-y-1">
                          <div className="font-semibold text-amber-700 dark:text-amber-400">
                            Unclear
                          </div>
                          <p className="text-[#64748B] dark:text-slate-400 leading-relaxed">
                            Mentioned in the message, but vague, relative, or subjective (such as “modern”, “quickly”, or “later”).
                          </p>
                        </div>
                        <div className="p-4 rounded-xl bg-rose-50/55 dark:bg-rose-950/20 border border-rose-200/70 dark:border-rose-900/50 space-y-1">
                          <div className="font-semibold text-rose-700 dark:text-rose-400">
                            Missing (Readiness Check)
                          </div>
                          <p className="text-[#64748B] dark:text-slate-400 leading-relaxed">
                            Project-type checklist decisions not stated by the client—never presented as assumed requirements.
                          </p>
                        </div>
                        <div className="p-4 rounded-xl bg-[#2563EB]/[0.05] dark:bg-[#2563EB]/[0.1] border border-blue-200/70 dark:border-[#1E3A5F] space-y-1">
                          <div className="font-semibold text-[#2563EB] dark:text-[#38BDF8]">
                            Suggested (Optional)
                          </div>
                          <p className="text-[#64748B] dark:text-slate-400 leading-relaxed">
                            Optional AI or checklist recommendations that remain dismissible until you approve them.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* PAGE 3: MY PROJECTS */}
          {activeView === 'projects' && (
            <ProjectsView
              dict={dict}
              isSignedIn={Boolean(user)}
              loading={projectsLoading}
              projects={projects}
              onSignInClick={() => setShowAuthModal(true)}
              onStartNewAnalysis={() => {
                handleClear();
                setActiveView('analyse');
              }}
              onReopenProject={(project) => void handleReopenProject(project)}
              onRenameOrStatus={async (id, title, status) => {
                await renameOrUpdateProjectStatus(id, title, status);
                if (id === activeProjectId) {
                  setActiveProjectTitle(title);
                  setActiveProjectStatus(status);
                }
                if (user) await refreshProjects(user.uid);
                showToast('Project updated.');
              }}
              onDuplicateProject={async (project) => {
                await duplicateSavedProject(project);
                if (user) await refreshProjects(user.uid);
                showToast(`Duplicated “${project.title}”.`);
              }}
              onDeleteProject={async (project) => {
                if (!user) return;
                await deleteProjectRecursively(project.id, user.uid, project.reviewRequests);
                if (activeProjectId === project.id) {
                  setActiveProjectId(null);
                  setActiveProjectTitle('');
                  setLastSyncedFingerprint(null);
                }
                await refreshProjects(user.uid);
                showToast(`Deleted “${project.title}” and its audit history.`);
              }}
            />
          )}

          {/* PAGE 4: SAVED BRIEFS */}
          {activeView === 'briefs' && (
            <SavedBriefsView
              isSignedIn={Boolean(user)}
              projects={projects}
              activeAnalysis={analysis}
              activeProjectId={activeProjectId}
              activeProjectTitle={activeProjectTitle}
              onReopenProjectToBrief={(project) => void handleReopenProject(project, 'brief')}
              onOpenActiveBrief={() => {
                setReviewTabRequest({ tab: 'brief', nonce: Date.now() });
                setActiveView('analyse');
                setMobilePane('review');
              }}
              onStartNewAnalysis={() => {
                handleClear();
                setActiveView('analyse');
              }}
              onSignInClick={() => setShowAuthModal(true)}
              onNotify={showToast}
            />
          )}

          {/* PAGE 5: SCOPE GAP RADAR */}
          {activeView === 'radar' && (
            <ScopeGapRadarView
              analysis={analysis}
              projectTitle={activeProjectTitle}
              projects={projects}
              onStartNewAnalysis={() => {
                handleClear();
                setActiveView('analyse');
              }}
              onReopenProject={(project) => void handleReopenProject(project)}
              onAnswerQuestion={handleAnswerQuestion}
              onDismissOrDeleteQuestion={handleDismissOrDeleteQuestion}
              onDismissContradiction={handleDismissContradiction}
              onToggleNaDecision={handleToggleNaDecision}
              onNavigateToRequirement={handleJumpToRequirement}
              onOpenReplyForQuestion={(q) => {
                setReviewReplySeed({
                  itemId: q.id,
                  quoteExcerpt: q.text,
                  nonce: Date.now(),
                  templateId: 'initial_clarification',
                });
                setActiveView('communication');
              }}
              onOpenAnalyseWorkspace={() => setActiveView('analyse')}
            />
          )}

          {/* PAGE 6: SCOPE DRIFT DETECTION */}
          {activeView === 'scope_drift' && (
            <ScopeDriftView
              analysis={analysis}
              projectTitle={activeProjectTitle}
              projects={projects}
              newMessageText={scopeDriftMessage}
              onNewMessageTextChange={setScopeDriftMessage}
              onCompareMessage={handleCompareScopeDrift}
              comparingAi={scopeDriftAiLoading}
              onDecideScopeChange={handleDecideScopeChange}
              onSendToCommunication={(changes) => {
                setReviewReplySeed({
                  itemId: null,
                  quoteExcerpt: changes.map((c) => c.newQuote || c.description).join('\n'),
                  nonce: Date.now(),
                  templateId: 'scope_change_notification',
                  scopeChangeIds: changes.map((c) => c.id),
                });
                setActiveView('communication');
              }}
              onStartNewAnalysis={() => {
                handleClear();
                setActiveView('analyse');
              }}
              onReopenProject={(project) => void handleReopenProject(project)}
              onOpenAnalyseWorkspace={() => setActiveView('analyse')}
              isSignedIn={Boolean(user)}
              onOpenAuth={() => setShowAuthModal(true)}
              aiBudgetNotice={aiBudgetNotice}
            />
          )}

          {/* PAGE 7: CLIENT COMMUNICATION */}
          {activeView === 'communication' && (
            <ClientCommunicationPageView
              analysis={analysis}
              projectTitle={activeProjectTitle}
              defaultPersonName={profile?.displayName || user?.displayName || ''}
              focusSeed={reviewReplySeed}
              onGoToAnalyse={() => setActiveView('analyse')}
              onLoadSample={handleLoadSampleAndOpen}
            />
          )}

          {/* PAGE 8: TIMELINE */}
          {activeView === 'timeline' && (
            <TimelinePageView
              analysis={analysis}
              projectId={activeProjectId}
              projectTitle={activeProjectTitle}
              projects={projects}
              persistedHistory={persistedHistoryEvents}
              selectedRequirementId={selectedRequirementId}
              onSelectRequirement={setSelectedRequirementId}
              onStartNewAnalysis={() => {
                handleClear();
                setActiveView('analyse');
              }}
              onReopenProject={(project) => void handleReopenProject(project)}
              onOpenAnalyseWorkspace={() => setActiveView('analyse')}
            />
          )}

          {/* PAGE 9: TRACEABILITY */}
          {activeView === 'traceability' && (
            <TraceabilityPageView
              dict={dict}
              analysis={analysis}
              projectTitle={activeProjectTitle}
              projects={projects}
              selectedRequirementId={selectedRequirementId}
              onSelectRequirement={setSelectedRequirementId}
              onStartNewAnalysis={() => {
                handleClear();
                setActiveView('analyse');
              }}
              onReopenProject={(project) => void handleReopenProject(project)}
              onOpenAnalyseWorkspace={() => setActiveView('analyse')}
            />
          )}

          {/* PAGE 10: CLIENT APPROVALS */}
          {activeView === 'approvals' && (
            <ClientApprovalsView
              analysis={analysis}
              projectTitle={activeProjectTitle}
              projectId={activeProjectId}
              projectStatus={activeProjectStatus}
              projectVersion={activeProjectVersion}
              projects={projects}
              isSignedIn={Boolean(user && user.emailVerified)}
              onStartNewAnalysis={() => {
                handleClear();
                setActiveView('analyse');
              }}
              onReopenProject={(project) => void handleReopenProject(project)}
              onOpenSaveProject={handleOpenSaveDialog}
              onOpenRadar={() => setActiveView('radar')}
              onOpenReadinessReport={() => setReadinessModalOpen(true)}
              onPrepareApproval={handlePrepareClientApproval}
              onRevokeReviewLink={handleRevokeClientReviewLink}
              onSyncReviewStatuses={handleSyncClientReviewStatuses}
              onNotify={showToast}
            />
          )}

          {/* PAGE 8: PRIVACY & SETTINGS */}
          {activeView === 'privacy' && (
            <PrivacySettingsView
              dict={dict}
              user={user}
              profile={profile}
              avatarUrl={avatarUrl}
              projects={projects}
              themeMode={themeMode}
              onThemeModeChange={setThemeMode}
              uiLanguage={uiLanguage}
              onUiLanguageChange={setUiLanguage}
              anchorRequest={privacyAnchor}
              onAvatarUpdated={(nextUrl) => {
                setAvatarUrl(nextUrl);
                setProfile((prev) =>
                  prev
                    ? {
                        ...prev,
                        photoUrl: nextUrl && nextUrl.startsWith('https://') ? nextUrl : null,
                      }
                    : prev
                );
              }}
              onSaveProfile={async (updated) => {
                const isNew = !profile?.createdAt;
                await saveUserProfile(updated, isNew);
                setProfile({ ...updated, createdAt: profile?.createdAt ?? new Date().toISOString() });
              }}
              onExportPersonalData={async () => {
                if (!user) return;
                const data = await exportAllUserData(user.uid);
                const blob = new Blob([JSON.stringify(data, null, 2)], {
                  type: 'application/json;charset=utf-8',
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `briefready-personal-data-${new Date().toISOString().slice(0, 10)}.json`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
              }}
              onDeleteAllProjects={async () => {
                if (!user) return;
                await deleteAllUserProjects(user.uid);
                setProjects([]);
                setActiveProjectId(null);
                setActiveProjectTitle('');
                setLastSyncedFingerprint(null);
              }}
              onDeleteAccount={async () => {
                if (!user) return;
                await deleteAccountAndAllData(user);
                setProjects([]);
                setProfile(null);
                setAvatarUrl(null);
                handleClear();
              }}
              onSignInClick={() => setShowAuthModal(true)}
              onSignOut={async () => {
                await signOut(auth);
                showToast('Signed out.');
              }}
              onReplayIntro={handleReplayIntro}
            />
          )}
        </div>
      </AppShell>

      {/* Modals */}
      <AuthModal
        open={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onAuthenticated={() => {
          showToast('Signed in to BriefReady.');
        }}
      />

      {profile && (
        <OnboardingModal
          open={showOnboarding}
          initialProfile={profile}
          onComplete={async (updated) => {
            try {
              await saveUserProfile(updated, !profile.createdAt);
              setProfile({ ...updated, createdAt: new Date().toISOString() });
              setUiLanguage(updated.preferredLanguage);
              setProjectType(updated.defaultProjectType);
            } finally {
              setShowOnboarding(false);
            }
          }}
          onSkip={() => setShowOnboarding(false)}
        />
      )}

      <AiConsentModal
        open={showAiConsent}
        textToSend={rawText}
        projectType={projectType}
        loading={aiLoading}
        onConfirmSend={handleConfirmSendToAi}
        onSkipAi={() => {
          setShowAiConsent(false);
          setEnhanceWithAi(false);
        }}
        onClose={() => setShowAiConsent(false)}
      />

      <SaveProjectModal
        open={showSaveModal}
        isUpdating={Boolean(activeProjectId)}
        initialTitle={
          activeProjectTitle ||
          (analysis
            ? `${projectType.replace('_', ' ')} scope (${new Date().toLocaleDateString()})`
            : '')
        }
        initialStatus={activeProjectStatus}
        originalLength={analysis?.originalText.length ?? 0}
        requirementsCount={analysis?.requirements.length ?? 0}
        questionsCount={analysis?.questions.length ?? 0}
        saving={savingProject}
        error={saveError}
        onConfirmSave={handleConfirmSaveProject}
        onClose={() => setShowSaveModal(false)}
      />

      <HelpDocsModal open={showHelpDocs} onClose={() => setShowHelpDocs(false)} />

      <KeyboardShortcutsModal
        open={showShortcutsModal}
        onClose={() => setShowShortcutsModal(false)}
      />

      {analysis && (
        <ReadinessReportModal
          open={readinessModalOpen}
          onClose={() => setReadinessModalOpen(false)}
          projectTitle={activeProjectTitle || `${projectType.replace('_', ' ')} Scope Brief`}
          projectStatus={activeProjectStatus}
          projectVersion={activeProjectVersion}
          ownerName={effectiveDisplayName}
          analysis={analysis}
          onNotify={showToast}
        />
      )}
    </MotionConfig>
  );
}
