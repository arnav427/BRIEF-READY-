import type { User } from 'firebase/auth';
import {
  buildActiveRisks,
  calculateClarityScore,
  type ActorType,
  type AnalysisState,
  type ChangeLogEntry,
  type DecisionEventType,
  type ProjectDecisionEvent,
  type ReviewRequestRecord,
} from '../engine/core';
import type { RealNotificationItem } from '../components/AppShell';

export function makeLogEntry(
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

export function makeDecisionEvent(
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

export function markReapprovalIfNeeded(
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

export interface PublicReviewRouteMatch {
  present: boolean;
  token: string;
}

export function extractPublicReviewRequest(
  searchStr?: string,
  pathnameStr?: string
): PublicReviewRouteMatch | null {
  const search =
    typeof searchStr === 'string'
      ? searchStr
      : typeof window !== 'undefined'
        ? window.location.search
        : '';
  const pathname =
    typeof pathnameStr === 'string'
      ? pathnameStr
      : typeof window !== 'undefined'
        ? window.location.pathname
        : '';

  if (!search && !pathname) return null;

  const params = new URLSearchParams(search);
  if (params.has('review')) {
    return {
      present: true,
      token: (params.get('review') ?? '').trim(),
    };
  }
  const pathMatch = pathname.match(/^\/review(?:\/(.*))?$/i);
  if (pathMatch) {
    const rawSeg = (pathMatch[1] ?? '').replace(/\/+$/, '').trim();
    return {
      present: true,
      token: rawSeg,
    };
  }
  return null;
}

export function extractPublicReviewToken(): string | null {
  const match = extractPublicReviewRequest();
  return match && /^[a-f0-9]{16,128}$/i.test(match.token) ? match.token : null;
}

export function recalculateAnalysis(state: AnalysisState, snapshotNote?: string): AnalysisState {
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

export function buildWorkspaceNotifications(
  user: User | null,
  analysis: AnalysisState | null
): RealNotificationItem[] {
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
}
