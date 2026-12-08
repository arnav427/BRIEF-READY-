import { getChecklistPack } from './radar';
import type {
  ClarityDecisionState,
  ClarityScoreResult,
  CoreDecision,
  ProjectType,
  Question,
  Requirement,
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
  naDecisions: CoreDecision[];
  applicableOverride?: CoreDecision[];
}): ClarityScoreResult {
  const pack = getChecklistPack(params.projectType);
  const packDecisions = params.applicableOverride ?? pack.applicableDecisions;
  const naSet = new Set<CoreDecision>(params.naDecisions);

  const activeReqs = params.requirements.filter((r) => !r.dismissed);
  const openQuestions = params.questions.filter((q) => q.status === 'open');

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

    const hasAnsweredQuestion = params.questions.some(
      (q) => q.coreDecision === decision && q.status === 'answered' && Boolean(q.answer?.trim())
    );

    const settled =
      (hasSettledEvidence || hasAnsweredQuestion) &&
      !hasUnsettledItem &&
      openQsForDecision.length === 0;

    let reason = 'No verified evidence or approved answer yet.';
    if (settled) {
      reason = hasAnsweredQuestion
        ? 'Settled via user-approved clarification answer.'
        : 'Settled with verified source evidence and no open questions.';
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

  if (applicableCount === 0) {
    return {
      score: null,
      settledCount: 0,
      applicableCount: 0,
      totalPackDecisions: packDecisions.length,
      notApplicableCount,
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
    message: `${settledCount} of ${applicableCount} applicable decisions settled`,
    decisions,
  };
}
