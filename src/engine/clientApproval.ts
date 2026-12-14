import { buildStructuredBrief, TBC_TEXT } from './brief';
import { sha256HexSync } from './hash';
import { buildTimelineModel } from './timeline';
import type {
  AnalysisState,
  ApprovalSnapshot,
  ProjectReadinessResult,
  PublicReviewSnapshot,
  ReviewApprovalStatus,
  ReviewRequestRecord,
} from './types';

export { sha256HexSync };

export const CLIENT_APPROVAL_DISCLAIMER =
  'Structured scope confirmation record created in BriefReady — not a legally certified e-signature.';

export interface ApprovalGateEvaluation {
  canPrepare: boolean;
  blockingReasons: string[];
  warnings: string[];
}

export function generateReviewToken(): string {
  const bytes = new Uint8Array(24);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    throw new Error('Cryptographic random generator is unavailable in this runtime.');
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Evaluates whether a project passes the strict approval gate:
 * zero open critical blockers, zero unresolved contradictions, and at least 1 confirmed requirement.
 */
export function evaluateApprovalGate(
  analysis: AnalysisState,
  readiness: ProjectReadinessResult
): ApprovalGateEvaluation {
  const blockingReasons: string[] = [];
  const warnings: string[] = [];

  if (readiness.confirmedCount === 0) {
    blockingReasons.push('At least one verified or user-approved requirement is required.');
  }
  if (readiness.activeContradictionsCount > 0) {
    blockingReasons.push(
      `${readiness.activeContradictionsCount} unresolved contradiction(s) must be resolved or dismissed.`
    );
  }
  if (readiness.openBlockersCount > 0) {
    blockingReasons.push(
      `${readiness.openBlockersCount} critical blocker(s) in Scope Gap Radar must be resolved or marked N/A.`
    );
  }

  if (readiness.unclearCount > 0) {
    warnings.push(`${readiness.unclearCount} unclear phrase(s) remain unconfirmed.`);
  }
  if (readiness.openImportantCount > 0) {
    warnings.push(`${readiness.openImportantCount} important clarification question(s) are still open.`);
  }
  if (readiness.pendingScopeChangesCount > 0) {
    warnings.push(`${readiness.pendingScopeChangesCount} pending scope change(s) have not been decided.`);
  }

  const hasMilestones = analysis.requirements.some(
    (r) => !r.dismissed && (r.category === 'deadline' || r.category === 'revision')
  );
  if (!hasMilestones) {
    warnings.push('No explicit deadline or revision milestones stated yet.');
  }

  return {
    canPrepare: blockingReasons.length === 0,
    blockingReasons,
    warnings,
  };
}

/**
 * Computes a deterministic hash of the confirmed scope state so any subsequent edit
 * triggers re-approval awareness cleanly.
 */
export function computeDeterministicScopeHash(analysis: AnalysisState): string {
  const confirmedPayload = analysis.requirements
    .filter(
      (r) =>
        !r.dismissed &&
        r.polarity !== 'exclude' &&
        r.classification === 'confirmed' &&
        (r.verification === 'verified' || r.userApproved)
    )
    .map((r) => ({
      id: r.id,
      description: r.description,
      category: r.category,
      quote: r.quote,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  const scopeChangesPayload = (analysis.scopeChanges ?? [])
    .filter((sc) => sc.decision !== 'dismissed')
    .map((sc) => ({
      id: sc.id,
      classification: sc.classification,
      decision: sc.decision,
      title: sc.title,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  const canonical = JSON.stringify({
    projectType: analysis.projectType,
    confirmedPayload,
    scopeChangesPayload,
    manualBriefOverrides: analysis.manualBriefOverrides ?? {},
  });

  return sha256HexSync(canonical);
}

/**
 * Builds an immutable versioned ApprovalSnapshot from the verified project state.
 */
export function buildApprovalSnapshot(params: {
  projectId: string;
  projectTitle: string;
  analysis: AnalysisState;
  readiness: ProjectReadinessResult;
  version: number;
  confirmedByFreelancer: boolean;
}): ApprovalSnapshot {
  const { projectId, projectTitle, analysis, readiness, version, confirmedByFreelancer } = params;

  const brief = buildStructuredBrief({
    projectType: analysis.projectType,
    requirements: analysis.requirements,
    questions: analysis.questions,
    manualOverrides: analysis.manualBriefOverrides,
    deliverableChecks: analysis.deliverableChecks,
  });

  const confirmedRequirements = analysis.requirements
    .filter(
      (r) =>
        !r.dismissed &&
        r.polarity !== 'exclude' &&
        r.classification === 'confirmed' &&
        (r.verification === 'verified' || r.userApproved)
    )
    .slice(0, 60)
    .map((r) => ({
      id: r.id,
      description: r.description,
      category: r.category,
      quote: r.quote,
      start: r.start,
      end: r.end,
      verification: r.verification,
      userApproved: r.userApproved,
    }));

  const timeline = buildTimelineModel(analysis.requirements, analysis.analysedAt);
  const timelineMilestones = [
    ...timeline.scheduled.map((item) => ({
      label: item.label,
      dateLabel: item.dateLabel,
      category: item.category,
    })),
    ...timeline.unscheduled.map((item) => ({
      label: item.label,
      dateLabel: item.dateLabel,
      category: item.category,
    })),
  ].slice(0, 20);

  const scopeChangesSummary = (analysis.scopeChanges ?? [])
    .filter((sc) => sc.classification !== 'existing' && sc.decision !== 'dismissed')
    .slice(0, 20)
    .map((sc) => ({
      id: sc.id,
      title: sc.title,
      classification: sc.classification,
      decision: sc.decision,
    }));

  const acceptanceCriteria =
    brief.acceptanceCriteria.length > 0
      ? brief.acceptanceCriteria.slice(0, 15)
      : [{ id: 'ac_tbc', text: TBC_TEXT }];

  return {
    id: `snap_${Date.now().toString(36)}_v${version}`,
    projectId,
    version,
    createdAt: new Date().toISOString(),
    projectTitle: projectTitle.trim() || 'Untitled Project',
    projectType: analysis.projectType,
    clarityScore: analysis.clarity.score,
    readinessStatus: readiness.status,
    scopeSummary: brief.overview || TBC_TEXT,
    confirmedRequirements,
    deliverables: brief.deliverables.slice(0, 30),
    openQuestionsCount: analysis.questions.filter((q) => q.status === 'open').length,
    openBlockersCount: readiness.openBlockersCount,
    scopeChangesSummary,
    timelineMilestones,
    acceptanceCriteria,
    scopeHash: computeDeterministicScopeHash(analysis),
    confirmedByFreelancer,
    disclaimer: CLIENT_APPROVAL_DISCLAIMER,
  };
}

export function getEffectiveApprovalStatus(
  request: ReviewRequestRecord,
  nowMs = Date.now()
): ReviewApprovalStatus {
  if (request.revokedAt || request.status === 'revoked') return 'revoked';
  if (
    request.status === 'awaiting_client_review' &&
    new Date(request.expiresAt).getTime() <= nowMs
  ) {
    return 'expired';
  }
  return request.status;
}

export function hasScopeChangedSinceApproval(
  analysis: AnalysisState,
  snapshots: ApprovalSnapshot[] | undefined,
  requests: ReviewRequestRecord[] | undefined
): boolean {
  if (!requests || requests.length === 0) return false;
  const latestReq = requests[requests.length - 1];
  if (latestReq.requiresReapproval) return true;
  if (!snapshots || snapshots.length === 0) return false;
  const matchedSnap = snapshots.find((s) => s.id === latestReq.snapshotId);
  if (!matchedSnap) return false;
  if (latestReq.status !== 'approved' && latestReq.status !== 'awaiting_client_review') {
    return false;
  }
  return computeDeterministicScopeHash(analysis) !== matchedSnap.scopeHash;
}

export function buildPublicReviewSnapshot(
  snapshot: ApprovalSnapshot,
  request: ReviewRequestRecord
): PublicReviewSnapshot {
  return {
    requestId: request.id,
    projectTitle: snapshot.projectTitle,
    projectType: snapshot.projectType,
    version: snapshot.version,
    status: getEffectiveApprovalStatus(request),
    createdAt: request.createdAt,
    expiresAt: request.expiresAt,
    respondedAt: request.respondedAt ?? null,
    clientName: request.clientName ?? null,
    clientFeedback: request.clientFeedback ?? null,
    recipientLabel: request.recipientLabel,
    clarityScore: snapshot.clarityScore,
    readinessStatus: snapshot.readinessStatus,
    scopeSummary: snapshot.scopeSummary,
    confirmedRequirements: snapshot.confirmedRequirements,
    deliverables: snapshot.deliverables,
    scopeChangesSummary: snapshot.scopeChangesSummary,
    timelineMilestones: snapshot.timelineMilestones,
    acceptanceCriteria: snapshot.acceptanceCriteria,
    openQuestionsCount: snapshot.openQuestionsCount,
    disclaimer: snapshot.disclaimer || CLIENT_APPROVAL_DISCLAIMER,
  };
}
