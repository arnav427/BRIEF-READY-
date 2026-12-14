import { getChecklistPack } from './radar';
import type {
  AnalysisState,
  ClarityDecisionState,
  ClarityScoreResult,
  CoreDecision,
  ProjectReadinessResult,
  ProjectReadinessStatus,
  ProjectStatus,
  ProjectType,
  Question,
  Requirement,
  ReviewRequestRecord,
  SavedProject,
  ScopeChangeRecord,
} from './types';

export const CORE_DECISION_LABELS: Record<CoreDecision, string> = {
  scope: 'Scope & deliverables',
  features: 'Core features',
  content_owner: 'Content & responsibilities',
  deadline: 'Timeline & deadline',
  budget: 'Budget range',
  platform: 'Platform & hosting',
  integrations: 'Integrations & payments',
  acceptance: 'Acceptance & revisions',
};

/**
 * Transparent Clarity Score calculator.
 *
 * Rules:
 * - Does NOT use a fixed 8-decision denominator; starts from the applicable
 *   project-type checklist core decisions.
 * - Excludes user-approved Not Applicable (`naDecisions`) decisions from denominator.
 * - A decision counts as settled ONLY when:
 *   1. It has at least one verified confirmed requirement OR explicitly user-approved answer, AND
 *   2. It has NO remaining open blocker/important/unclear requirement or open question on that decision.
 * - Unclear, Missing, Suggested, and Needs Review items count as unsettled.
 * - If 0 applicable decisions remain, returns `score: null` and
 *   `"Not enough information to calculate"`. Never inflates or rounds up artificially.
 */
export function calculateClarityScore(params: {
  projectType: ProjectType;
  requirements: Requirement[];
  questions: Question[];
  naDecisions?: CoreDecision[];
  applicableOverride?: CoreDecision[];
}): ClarityScoreResult {
  const safeParams = params && typeof params === 'object' ? params : undefined;
  const rawProjectType = safeParams?.projectType;
  const safeProjectType: ProjectType = typeof rawProjectType === 'string' ? rawProjectType : 'general';
  const safeRequirements = Array.isArray(safeParams?.requirements) ? safeParams.requirements : [];
  const safeQuestions = Array.isArray(safeParams?.questions) ? safeParams.questions : [];
  const safeNaDecisions = Array.isArray(safeParams?.naDecisions) ? safeParams.naDecisions : [];
  const safeOverride = Array.isArray(safeParams?.applicableOverride)
    ? safeParams.applicableOverride
    : undefined;

  const pack = getChecklistPack(safeProjectType);
  const packDecisions = safeOverride ?? pack.applicableDecisions;
  const naSet = new Set<CoreDecision>(safeNaDecisions);

  const activeReqs = safeRequirements.filter((r) => r && !r.dismissed);
  const openQuestions = safeQuestions.filter((q) => q && q.status === 'open');

  const decisions: ClarityDecisionState[] = packDecisions.map((decision) => {
    if (naSet.has(decision)) {
      return {
        decision,
        applicable: false,
        markedNotApplicable: true,
        settled: false,
        reason: 'Marked Not Applicable by user (excluded from denominator).',
      };
    }

    const reqsForDecision = activeReqs.filter((r) => r.coreDecision === decision);
    const openQsForDecision = openQuestions.filter((q) => q.coreDecision === decision);

    // Check if there is any unsettled item on this decision
    const hasUnsettledItem = reqsForDecision.some(
      (r) =>
        r.classification === 'missing' ||
        r.classification === 'unclear' ||
        r.classification === 'suggested' ||
        (r.verification === 'needs_review' && !r.userApproved) ||
        (r.verification === 'unverified' && !r.userApproved)
    );

    // Check if there is verified evidence or an explicitly approved user answer
    const hasSettledEvidence = reqsForDecision.some(
      (r) =>
        r.classification === 'confirmed' &&
        (r.verification === 'verified' || r.userApproved)
    );

    const hasAnsweredQuestion = safeQuestions.some(
      (q) => q && q.coreDecision === decision && q.status === 'answered' && Boolean(q.answer?.trim())
    );

    const hasExcludeSettled = reqsForDecision.some(
      (r) =>
        r.polarity === 'exclude' &&
        r.classification === 'confirmed' &&
        (r.verification === 'verified' || r.userApproved)
    );
    const hasIncludeSettled = reqsForDecision.some(
      (r) =>
        r.polarity !== 'exclude' &&
        r.classification === 'confirmed' &&
        (r.verification === 'verified' || r.userApproved)
    );

    const settled =
      (hasSettledEvidence || hasAnsweredQuestion) &&
      !hasUnsettledItem &&
      openQsForDecision.length === 0;

    let reason = 'No verified evidence or approved answer yet.';
    if (settled) {
      if (hasExcludeSettled && !hasIncludeSettled && !hasAnsweredQuestion) {
        reason = 'Settled: client said it is not needed (verified source evidence).';
      } else {
        reason = hasAnsweredQuestion
          ? 'Settled via user-approved clarification answer.'
          : 'Settled with verified source evidence and no open questions.';
      }
    } else if (hasUnsettledItem || openQsForDecision.length > 0) {
      reason = 'Open clarification, vague term, or missing checklist item remains.';
    }

    return {
      decision,
      applicable: true,
      markedNotApplicable: false,
      settled,
      reason,
    };
  });

  const applicableDecisions = decisions.filter((d) => d.applicable);
  const applicableCount = applicableDecisions.length;
  const settledCount = applicableDecisions.filter((d) => d.settled).length;
  const notApplicableCount = decisions.filter((d) => d.markedNotApplicable).length;
  const assumptionsAvoided = Math.max(0, applicableCount - settledCount);

  if (applicableCount === 0) {
    return {
      score: null,
      settledCount: 0,
      applicableCount: 0,
      totalPackDecisions: packDecisions.length,
      notApplicableCount,
      assumptionsAvoided: 0,
      message: 'Not enough information to calculate',
      decisions,
    };
  }

  // Exact floor-safe percentage: never inflate (e.g. 99.6% stays 99%, not 100%, unless settled === applicable)
  const rawPercent = (settledCount / applicableCount) * 100;
  const score =
    settledCount === applicableCount ? 100 : Math.floor(rawPercent + 1e-9);

  return {
    score,
    settledCount,
    applicableCount,
    totalPackDecisions: packDecisions.length,
    notApplicableCount,
    assumptionsAvoided,
    message: `${settledCount} of ${applicableCount} applicable decisions settled`,
    decisions,
  };
}

export function formatAnalysisDurationLabel(durationMs?: number | null): string | null {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) {
    return null;
  }
  return `Analysed in ${(durationMs / 1000).toFixed(1)} seconds`;
}

export interface WorkspaceTimingStats {
  avgAnalysisDurationMs: number | null;
  avgManualEstimateMinutes: number | null;
  measuredCount: number;
  manualEstimateCount: number;
  hasData: boolean;
}

export function computeWorkspaceTimingStats(
  projects: SavedProject[],
  activeAnalysis?: AnalysisState | null
): WorkspaceTimingStats {
  const durationSamples: number[] = [];
  const manualSamples: number[] = [];

  for (const p of projects) {
    if (typeof p.lastAnalysisDurationMs === 'number' && Number.isFinite(p.lastAnalysisDurationMs) && p.lastAnalysisDurationMs >= 0) {
      durationSamples.push(p.lastAnalysisDurationMs);
    }
    if (typeof p.manualEstimateMinutes === 'number' && Number.isFinite(p.manualEstimateMinutes) && p.manualEstimateMinutes > 0) {
      manualSamples.push(p.manualEstimateMinutes);
    }
  }

  const activeIsUnsaved =
    activeAnalysis && !projects.some((p) => p.originalText === activeAnalysis.originalText);
  if (activeIsUnsaved && activeAnalysis) {
    if (
      typeof activeAnalysis.analysisDurationMs === 'number' &&
      Number.isFinite(activeAnalysis.analysisDurationMs) &&
      activeAnalysis.analysisDurationMs >= 0
    ) {
      durationSamples.push(activeAnalysis.analysisDurationMs);
    }
    if (
      typeof activeAnalysis.manualEstimateMinutes === 'number' &&
      Number.isFinite(activeAnalysis.manualEstimateMinutes) &&
      activeAnalysis.manualEstimateMinutes > 0
    ) {
      manualSamples.push(activeAnalysis.manualEstimateMinutes);
    }
  }

  const avgAnalysisDurationMs =
    durationSamples.length > 0
      ? durationSamples.reduce((sum, n) => sum + n, 0) / durationSamples.length
      : null;
  const avgManualEstimateMinutes =
    manualSamples.length > 0
      ? manualSamples.reduce((sum, n) => sum + n, 0) / manualSamples.length
      : null;

  return {
    avgAnalysisDurationMs,
    avgManualEstimateMinutes,
    measuredCount: durationSamples.length,
    manualEstimateCount: manualSamples.length,
    hasData: durationSamples.length > 0 || manualSamples.length > 0,
  };
}

export interface ReadinessEvaluationParams {
  analysis: AnalysisState;
  projectStatus?: ProjectStatus;
  scopeChanges?: ScopeChangeRecord[];
  reviewRequests?: ReviewRequestRecord[];
}

/**
 * Computes honest project readiness status without ever fabricating readiness:
 * critical blockers or unresolved contradictions strictly prevent "Ready for Client Review".
 */
export function evaluateProjectReadiness({
  analysis,
  projectStatus,
  scopeChanges,
  reviewRequests,
}: ReadinessEvaluationParams): ProjectReadinessResult {
  const activeReqs = analysis.requirements.filter(
    (r) => !r.dismissed && r.verification !== 'unverified'
  );
  const confirmedReqs = activeReqs.filter(
    (r) => r.classification === 'confirmed' && (r.verification === 'verified' || r.userApproved)
  );
  const userApprovedReqs = activeReqs.filter((r) => r.userApproved);
  const unclearReqs = activeReqs.filter((r) => r.classification === 'unclear');
  const missingReqs = activeReqs.filter((r) => r.classification === 'missing');

  const openQuestions = analysis.questions.filter((q) => q.status === 'open');
  const openBlockerQuestions = openQuestions.filter((q) => q.priority === 'blocker');
  const openImportantQuestions = openQuestions.filter((q) => q.priority === 'important');
  const activeContradictions = analysis.contradictions.filter((c) => !c.dismissed);

  const effectiveScopeChanges = scopeChanges ?? analysis.scopeChanges ?? [];
  const pendingScopeChanges = effectiveScopeChanges.filter(
    (sc) => sc.classification !== 'existing' && sc.decision === 'pending_review'
  );

  const blockers: string[] = [];
  if (confirmedReqs.length === 0) {
    blockers.push('No verified or user-approved confirmed requirements exist yet.');
  }
  if (activeContradictions.length > 0) {
    blockers.push(
      `${activeContradictions.length} unresolved contradiction${activeContradictions.length > 1 ? 's' : ''} between client statements.`
    );
  }
  if (openBlockerQuestions.length > 0) {
    blockers.push(
      `${openBlockerQuestions.length} critical blocker question${openBlockerQuestions.length > 1 ? 's' : ''} remain open.`
    );
  }

  const missingBlockerReqs = missingReqs.filter((r) => r.priority === 'blocker');
  if (missingBlockerReqs.length > 0 && openBlockerQuestions.length === 0) {
    blockers.push(
      `${missingBlockerReqs.length} critical missing decision${missingBlockerReqs.length > 1 ? 's' : ''} unresolved.`
    );
  }

  const openBlockersCount =
    openBlockerQuestions.length +
    activeContradictions.length +
    (openBlockerQuestions.length === 0 ? missingBlockerReqs.length : 0);

  const effectiveReviews = reviewRequests ?? analysis.reviewRequests ?? [];
  const latestReview = effectiveReviews[effectiveReviews.length - 1];
  const isClientApproved =
    latestReview?.status === 'approved' && !latestReview.requiresReapproval;

  let status: ProjectReadinessStatus;
  if (isClientApproved && openBlockersCount === 0 && activeContradictions.length === 0) {
    status = 'Client Approved';
  } else if (
    projectStatus === 'scope_confirmed' &&
    openBlockersCount === 0 &&
    !latestReview?.requiresReapproval &&
    effectiveReviews.some((r) => r.status === 'approved')
  ) {
    status = 'Client Approved';
  } else if (
    confirmedReqs.length === 0 ||
    (analysis.clarity.score !== null && analysis.clarity.score < 40 && openBlockersCount > 0)
  ) {
    status = 'Not Ready';
  } else if (
    openBlockersCount > 0 ||
    activeContradictions.length > 0 ||
    unclearReqs.length > 0 ||
    openImportantQuestions.length > 0 ||
    pendingScopeChanges.length > 0 ||
    (analysis.clarity.score !== null && analysis.clarity.score < 70)
  ) {
    status = 'Needs Clarification';
  } else {
    status = 'Ready for Client Review';
  }

  const canApproveForClient =
    openBlockersCount === 0 &&
    activeContradictions.length === 0 &&
    confirmedReqs.length > 0;

  let summary = '';
  if (status === 'Client Approved') {
    summary = 'Client confirmed the locked scope snapshot with zero open critical blockers.';
  } else if (status === 'Ready for Client Review') {
    summary =
      'Zero critical blockers or contradictions remain; structured scope is ready to share for client approval.';
  } else if (status === 'Not Ready') {
    summary =
      'Key verified requirements and foundational project decisions are missing before client review.';
  } else {
    summary =
      'Some scope decisions, unclear clauses, or pending changes still require client confirmation.';
  }

  return {
    status,
    canApproveForClient,
    clarityScore: analysis.clarity.score,
    confirmedCount: confirmedReqs.length,
    userApprovedCount: userApprovedReqs.length,
    unclearCount: unclearReqs.length,
    missingCount: missingReqs.length,
    openBlockersCount,
    openImportantCount: openImportantQuestions.length,
    activeContradictionsCount: activeContradictions.length,
    pendingScopeChangesCount: pendingScopeChanges.length,
    blockers,
    summary,
  };
}


