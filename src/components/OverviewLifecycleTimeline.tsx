import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileSearch,
  FileText,
  GitCompareArrows,
  MailCheck,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  PROJECT_TYPE_LABELS,
  type AnalysisState,
  type ProjectStatus,
  type SavedProject,
} from '../engine/core';
import type { WorkspacePageId } from './AppShell';
import { Button, Card } from './ui';

interface OverviewLifecycleTimelineProps {
  activeAnalysis: AnalysisState | null;
  activeProjectTitle: string;
  projects: SavedProject[];
  onNavigate: (page: WorkspacePageId) => void;
  onStartNewAnalysis: () => void;
  onLoadSampleAndOpen: () => void;
  onReopenProject: (project: SavedProject) => void;
}

type MilestoneStatus = 'completed' | 'current' | 'attention' | 'upcoming';

interface LifecycleMilestone {
  id: string;
  stepIndex: number;
  stepNumber: string;
  shortTitle: string;
  stageCaption: string;
  title: string;
  clarityPrinciple: string;
  status: MilestoneStatus;
  statusLabel: string;
  metricSummary: string;
  detailDescription: string;
  targetPage: WorkspacePageId;
  actionLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NormalizedLifecycleSource {
  sourceKey: string;
  isPreviewMode: boolean;
  label: string;
  projectTypeLabel: string;
  clarityScore: number | null;
  originalLength: number;
  confirmedCount: number;
  unclearCount: number;
  totalRequirements: number;
  answeredQuestions: number;
  openQuestions: number;
  openBlockers: number;
  scopeChangesTotal: number;
  pendingScopeChanges: number;
  hasApprovalSnapshot: boolean;
  approvalState: 'approved' | 'awaiting' | 'changes_requested' | 'none';
  approvedVersion: number | null;
  decisionEventsCount: number;
  savedProjectRef: SavedProject | null;
}

function buildSourceFromAnalysis(
  analysis: AnalysisState,
  title: string
): NormalizedLifecycleSource {
  const activeReqs = analysis.requirements.filter(
    (r) => !r.dismissed && r.verification !== 'unverified'
  );
  const confirmedCount = activeReqs.filter((r) => r.classification === 'confirmed').length;
  const unclearCount = activeReqs.filter((r) => r.classification === 'unclear').length;
  const answeredQuestions = analysis.questions.filter((q) => q.status === 'answered').length;
  const openQuestions = analysis.questions.filter((q) => q.status === 'open').length;
  const openBlockers = analysis.questions.filter(
    (q) => q.status === 'open' && q.priority === 'blocker'
  ).length;
  const scopeChanges = analysis.scopeChanges ?? [];
  const pendingScopeChanges = scopeChanges.filter(
    (c) => c.needsReview || c.decision === 'pending_review'
  ).length;
  const reviews = analysis.reviewRequests ?? [];
  const approvedReview = reviews.find((r) => r.status === 'approved');
  const pendingReview = reviews.find((r) => r.status === 'awaiting_client_review');
  const changesRequestedReview = reviews.find((r) => r.status === 'changes_requested');

  return {
    sourceKey: 'active_session',
    isPreviewMode: false,
    label: title || `${PROJECT_TYPE_LABELS[analysis.projectType]} Session`,
    projectTypeLabel: PROJECT_TYPE_LABELS[analysis.projectType],
    clarityScore: analysis.clarity.score,
    originalLength: analysis.originalText.trim().length,
    confirmedCount,
    unclearCount,
    totalRequirements: activeReqs.length,
    answeredQuestions,
    openQuestions,
    openBlockers,
    scopeChangesTotal: scopeChanges.length,
    pendingScopeChanges,
    hasApprovalSnapshot: (analysis.approvalSnapshots?.length ?? 0) > 0,
    approvalState: approvedReview
      ? 'approved'
      : changesRequestedReview
        ? 'changes_requested'
        : pendingReview
          ? 'awaiting'
          : 'none',
    approvedVersion: approvedReview?.version ?? null,
    decisionEventsCount: analysis.decisionEvents?.length ?? 0,
    savedProjectRef: null,
  };
}

function buildSourceFromProject(project: SavedProject): NormalizedLifecycleSource {
  const activeReqs = project.requirements.filter(
    (r) => !r.dismissed && r.verification !== 'unverified'
  );
  const confirmedCount = activeReqs.filter((r) => r.classification === 'confirmed').length;
  const unclearCount = activeReqs.filter((r) => r.classification === 'unclear').length;
  const answeredQuestions = project.questions.filter((q) => q.status === 'answered').length;
  const openQuestions = project.questions.filter((q) => q.status === 'open').length;
  const openBlockers = project.questions.filter(
    (q) => q.status === 'open' && q.priority === 'blocker'
  ).length;
  const scopeChanges = project.scopeChanges ?? [];
  const pendingScopeChanges = scopeChanges.filter(
    (c) => c.needsReview || c.decision === 'pending_review'
  ).length;
  const reviews = project.reviewRequests ?? [];
  const approvedReview = reviews.find((r) => r.status === 'approved');
  const pendingReview = reviews.find((r) => r.status === 'awaiting_client_review');
  const changesRequestedReview = reviews.find((r) => r.status === 'changes_requested');

  const isConfirmedStatus: ProjectStatus = 'scope_confirmed';

  return {
    sourceKey: `project:${project.id}`,
    isPreviewMode: false,
    label: project.title,
    projectTypeLabel: PROJECT_TYPE_LABELS[project.projectType],
    clarityScore: project.clarityScore,
    originalLength: project.originalText.trim().length,
    confirmedCount,
    unclearCount,
    totalRequirements: activeReqs.length,
    answeredQuestions,
    openQuestions,
    openBlockers,
    scopeChangesTotal: scopeChanges.length,
    pendingScopeChanges,
    hasApprovalSnapshot: (project.approvalSnapshots?.length ?? 0) > 0,
    approvalState:
      approvedReview || project.status === isConfirmedStatus
        ? 'approved'
        : changesRequestedReview
          ? 'changes_requested'
          : pendingReview
            ? 'awaiting'
            : 'none',
    approvedVersion:
      approvedReview?.version ?? (project.status === isConfirmedStatus ? project.version : null),
    decisionEventsCount: project.clarityHistory.length,
    savedProjectRef: project,
  };
}

function buildPreviewPlaceholderSource(): NormalizedLifecycleSource {
  return {
    sourceKey: 'walkthrough_preview',
    isPreviewMode: true,
    label: 'Lifecycle Walkthrough',
    projectTypeLabel: 'Interactive Guide',
    clarityScore: null,
    originalLength: 0,
    confirmedCount: 0,
    unclearCount: 0,
    totalRequirements: 0,
    answeredQuestions: 0,
    openQuestions: 0,
    openBlockers: 0,
    scopeChangesTotal: 0,
    pendingScopeChanges: 0,
    hasApprovalSnapshot: false,
    approvalState: 'none',
    approvedVersion: null,
    decisionEventsCount: 0,
    savedProjectRef: null,
  };
}

function deriveMilestones(source: NormalizedLifecycleSource): LifecycleMilestone[] {
  if (source.isPreviewMode) {
    return [
      {
        id: 'intake',
        stepIndex: 1,
        stepNumber: '01',
        shortTitle: 'Ingest & Analyse',
        stageCaption: 'Capture client request',
        title: '1. Ingest & Analyse — Capture client request',
        clarityPrinciple: 'Preserve the original client words before interpreting scope.',
        status: 'current',
        statusLabel: 'Start here',
        metricSummary: 'Immutable source capture',
        detailDescription:
          'Paste a client email, brief, or chat thread. BriefReady keeps the raw wording locked while extracting deliverables, timelines, and ambiguous phrases.',
        targetPage: 'analyse',
        actionLabel: 'Create project brief',
        icon: FileText,
      },
      {
        id: 'evidence',
        stepIndex: 2,
        stepNumber: '02',
        shortTitle: 'Discover & Extract',
        stageCaption: 'Find all requirements',
        title: '2. Discover & Extract — Find all requirements',
        clarityPrinciple: 'Never treat an unverified assumption as a confirmed requirement.',
        status: 'upcoming',
        statusLabel: 'Stage 2',
        metricSummary: 'Quote & UTF-16 offset links',
        detailDescription:
          'Inspect every extracted requirement side-by-side with its verbatim client quote and exact character offset so teams and clients share one source of truth.',
        targetPage: 'traceability',
        actionLabel: 'View Evidence & Sources',
        icon: FileSearch,
      },
      {
        id: 'readiness',
        stepIndex: 3,
        stepNumber: '03',
        shortTitle: 'Clarify & Validate',
        stageCaption: 'Resolve unclear items',
        title: '3. Clarify & Validate — Resolve unclear items',
        clarityPrinciple: 'Spot unstated access, hosting, and handover gaps early.',
        status: 'upcoming',
        statusLabel: 'Stage 3',
        metricSummary: 'Priority gap checklist',
        detailDescription:
          'BriefReady evaluates project-type readiness dimensions and flags open blockers or vague wording before you quote timelines or start implementation.',
        targetPage: 'radar',
        actionLabel: 'Open Readiness Check',
        icon: ClipboardCheck,
      },
      {
        id: 'clarify',
        stepIndex: 4,
        stepNumber: '04',
        shortTitle: 'Scope & Baseline',
        stageCaption: 'Lock the agreed scope',
        title: '4. Scope & Baseline — Lock the agreed scope',
        clarityPrinciple: 'Turn open gaps into respectful, structured alignment.',
        status: 'upcoming',
        statusLabel: 'Stage 4',
        metricSummary: 'Structured clarifications & scope versions',
        detailDescription:
          'Draft concise clarification messages grounded in your open checklist questions and prepare versioned scope baselines before delivery begins.',
        targetPage: 'communication',
        actionLabel: 'Open Client Messages',
        icon: MailCheck,
      },
      {
        id: 'signoff',
        stepIndex: 5,
        stepNumber: '05',
        shortTitle: 'Approve & Share',
        stageCaption: 'Client approval',
        title: '5. Approve & Share — Client approval',
        clarityPrinciple: 'Make deliverables, exclusions, and expectations mutually visible.',
        status: 'upcoming',
        statusLabel: 'Stage 5',
        metricSummary: 'Versioned review link',
        detailDescription:
          'Publish a read-only, versioned scope snapshot for client review so both sides agree on confirmed requirements and out-of-scope boundaries prior to kickoff.',
        targetPage: 'approvals',
        actionLabel: 'Open Client Sign-off',
        icon: ShieldCheck,
      },
      {
        id: 'guard',
        stepIndex: 6,
        stepNumber: '06',
        shortTitle: 'Track & Control',
        stageCaption: 'Manage scope changes',
        title: '6. Track & Control — Manage scope changes',
        clarityPrinciple: 'Evaluate follow-up asks against your approved baseline.',
        status: 'upcoming',
        statusLabel: 'Stage 6',
        metricSummary: 'Baseline diff & history',
        detailDescription:
          'Compare new follow-up messages against your signed-off baseline to catch additions early and maintain a chronological decision record.',
        targetPage: 'scope_drift',
        actionLabel: 'Inspect Scope Changes',
        icon: GitCompareArrows,
      },
    ];
  }

  const hasAnalysis = source.totalRequirements > 0 || source.originalLength > 0;
  const evidenceStatus: MilestoneStatus = !hasAnalysis
    ? 'upcoming'
    : source.confirmedCount > 0 && source.unclearCount === 0
      ? 'completed'
      : source.unclearCount > 0
        ? 'attention'
        : 'current';

  const readinessStatus: MilestoneStatus = !hasAnalysis
    ? 'upcoming'
    : source.openQuestions === 0
      ? 'completed'
      : source.openBlockers > 0
        ? 'attention'
        : 'current';

  const clarifyStatus: MilestoneStatus = !hasAnalysis
    ? 'upcoming'
    : source.answeredQuestions > 0 && source.openQuestions === 0 && source.unclearCount === 0
      ? 'completed'
      : source.openQuestions > 0 || source.unclearCount > 0
        ? 'current'
        : 'completed';

  const signoffStatus: MilestoneStatus =
    source.approvalState === 'approved'
      ? 'completed'
      : source.approvalState === 'changes_requested'
        ? 'attention'
        : source.approvalState === 'awaiting' ||
            source.hasApprovalSnapshot ||
            (hasAnalysis && source.openQuestions === 0)
          ? 'current'
          : 'upcoming';

  const guardStatus: MilestoneStatus =
    source.pendingScopeChanges > 0
      ? 'attention'
      : source.scopeChangesTotal > 0
        ? 'completed'
        : source.approvalState === 'approved'
          ? 'current'
          : 'upcoming';

  const STATUS_TEXT: Record<MilestoneStatus, string> = {
    completed: 'Completed',
    current: 'In progress',
    attention: 'Needs review',
    upcoming: 'Upcoming',
  };

  return [
    {
      id: 'intake',
      stepIndex: 1,
      stepNumber: '01',
      shortTitle: 'Ingest & Analyse',
      stageCaption: 'Capture client request',
      title: '1. Ingest & Analyse — Initial Request & Extraction',
      clarityPrinciple: 'Original wording stays immutable while requirements are extracted.',
      status: hasAnalysis ? 'completed' : 'current',
      statusLabel: hasAnalysis ? 'Completed' : 'Ready to start',
      metricSummary: hasAnalysis
        ? `${source.totalRequirements} requirements extracted`
        : 'No request text yet',
      detailDescription: hasAnalysis
        ? `Extracted ${source.totalRequirements} structured items from ${source.originalLength.toLocaleString()} source characters while preserving the original client text.`
        : 'Add a client message or brief in New Brief to begin structured requirement extraction.',
      targetPage: 'analyse',
      actionLabel: hasAnalysis ? 'Review Request Brief' : 'Create project brief',
      icon: FileText,
    },
    {
      id: 'evidence',
      stepIndex: 2,
      stepNumber: '02',
      shortTitle: 'Discover & Extract',
      stageCaption: 'Find all requirements',
      title: '2. Discover & Extract — Evidence & Source Verification',
      clarityPrinciple: 'Confirmed scope points trace to verbatim quotes and offsets.',
      status: evidenceStatus,
      statusLabel: STATUS_TEXT[evidenceStatus],
      metricSummary: `${source.confirmedCount} verified · ${source.unclearCount} unclear`,
      detailDescription:
        source.unclearCount > 0
          ? `${source.confirmedCount} confirmed item${source.confirmedCount === 1 ? '' : 's'} linked to verbatim quotes, with ${source.unclearCount} vague phrase${source.unclearCount === 1 ? '' : 's'} flagged for verification.`
          : `${source.confirmedCount} confirmed requirement${source.confirmedCount === 1 ? '' : 's'} anchored to source excerpts and UTF-16 offsets.`,
      targetPage: 'traceability',
      actionLabel: 'Inspect Evidence & Sources',
      icon: FileSearch,
    },
    {
      id: 'readiness',
      stepIndex: 3,
      stepNumber: '03',
      shortTitle: 'Clarify & Validate',
      stageCaption: 'Resolve unclear items',
      title: '3. Clarify & Validate — Readiness & Missing Decisions',
      clarityPrinciple: 'Resolve blockers before quoting effort or delivery milestones.',
      status: readinessStatus,
      statusLabel:
        source.openBlockers > 0
          ? `${source.openBlockers} blocker${source.openBlockers === 1 ? '' : 's'}`
          : STATUS_TEXT[readinessStatus],
      metricSummary:
        source.clarityScore !== null
          ? `${source.clarityScore}% clarity · ${source.openQuestions} open`
          : `${source.answeredQuestions} answered · ${source.openQuestions} open`,
      detailDescription:
        source.openQuestions > 0
          ? `${source.openQuestions} checklist decision${source.openQuestions === 1 ? '' : 's'} remain open${source.openBlockers > 0 ? ` (${source.openBlockers} critical blocker${source.openBlockers === 1 ? '' : 's'})` : ''}. Resolve or mark N/A to raise project readiness.`
          : 'All applicable readiness decisions are settled—your scope checklist is ready for alignment.',
      targetPage: 'radar',
      actionLabel: 'Open Readiness Check',
      icon: ClipboardCheck,
    },
    {
      id: 'clarify',
      stepIndex: 4,
      stepNumber: '04',
      shortTitle: 'Scope & Baseline',
      stageCaption: 'Lock the agreed scope',
      title: '4. Scope & Baseline — Client Alignment & Baseline',
      clarityPrinciple: 'Send structured clarification notes grounded in real source quotes.',
      status: clarifyStatus,
      statusLabel: STATUS_TEXT[clarifyStatus],
      metricSummary: `${source.answeredQuestions} clarified · ${source.openQuestions + source.unclearCount} pending`,
      detailDescription:
        source.openQuestions + source.unclearCount > 0
          ? `Prepared ${source.openQuestions + source.unclearCount} open item${source.openQuestions + source.unclearCount === 1 ? '' : 's'} to share cleanly with your client via Email, WhatsApp, or Slack.`
          : 'Client clarifications are resolved and reflected inside the active brief.',
      targetPage: 'communication',
      actionLabel: 'Open Client Messages',
      icon: MailCheck,
    },
    {
      id: 'signoff',
      stepIndex: 5,
      stepNumber: '05',
      shortTitle: 'Approve & Share',
      stageCaption: 'Client approval',
      title: '5. Approve & Share — Versioned Client Sign-off',
      clarityPrinciple: 'Lock shared expectations visibly before committing to build.',
      status: signoffStatus,
      statusLabel:
        source.approvalState === 'approved'
          ? `Approved${source.approvedVersion ? ` v${source.approvedVersion}` : ''}`
          : source.approvalState === 'awaiting'
            ? 'Awaiting client'
            : source.approvalState === 'changes_requested'
              ? 'Changes requested'
              : STATUS_TEXT[signoffStatus],
      metricSummary:
        source.approvalState === 'approved'
          ? 'Client approved baseline'
          : source.approvalState === 'awaiting'
            ? 'Review link shared'
            : source.approvalState === 'changes_requested'
              ? 'Client feedback received'
              : 'Snapshot not shared yet',
      detailDescription:
        source.approvalState === 'approved'
          ? 'Client sign-off is recorded on a versioned snapshot—giving your team a clear, shared baseline.'
          : source.approvalState === 'awaiting'
            ? 'A protected Client Review portal link is active and awaiting client confirmation.'
            : source.approvalState === 'changes_requested'
              ? 'Your client requested updates on the review snapshot. Address feedback and issue a fresh version.'
              : 'Generate a read-only Client Review link once blockers are clear so stakeholders can approve visibly.',
      targetPage: 'approvals',
      actionLabel: 'Manage Client Sign-off',
      icon: ShieldCheck,
    },
    {
      id: 'guard',
      stepIndex: 6,
      stepNumber: '06',
      shortTitle: 'Track & Control',
      stageCaption: 'Manage scope changes',
      title: '6. Track & Control — Baseline Monitoring & History',
      clarityPrinciple: 'Detect follow-up additions before they become unbilled rework.',
      status: guardStatus,
      statusLabel:
        source.pendingScopeChanges > 0
          ? `${source.pendingScopeChanges} pending change${source.pendingScopeChanges === 1 ? '' : 's'}`
          : STATUS_TEXT[guardStatus],
      metricSummary: `${source.scopeChangesTotal} change${source.scopeChangesTotal === 1 ? '' : 's'} · ${source.decisionEventsCount} timeline log${source.decisionEventsCount === 1 ? '' : 's'}`,
      detailDescription:
        source.pendingScopeChanges > 0
          ? `${source.pendingScopeChanges} follow-up scope change${source.pendingScopeChanges === 1 ? '' : 's'} detected against your baseline awaiting accept or defer decisions.`
          : source.scopeChangesTotal > 0
            ? `${source.scopeChangesTotal} follow-up comparison${source.scopeChangesTotal === 1 ? '' : 's'} reviewed and logged cleanly alongside your decision history.`
            : 'Paste any future client email or message into Scope Control to compare it against your confirmed baseline.',
      targetPage: 'scope_drift',
      actionLabel: 'Inspect Scope Changes',
      icon: GitCompareArrows,
    },
  ];
}

const NODE_RING_CLASS: Record<MilestoneStatus, string> = {
  completed:
    'bg-emerald-600 dark:bg-emerald-500 text-white border-emerald-600 dark:border-emerald-400 shadow-xs',
  current:
    'bg-gradient-to-br from-[#2563EB] to-[#3B82F6] text-white border-[#2563EB] dark:border-[#38BDF8] ring-4 ring-[#2563EB]/15 dark:ring-[#38BDF8]/20 shadow-[0_6px_14px_-4px_rgba(37,99,235,0.5)]',
  attention:
    'bg-amber-500 text-white border-amber-500 ring-4 ring-amber-500/15 shadow-xs',
  upcoming:
    'bg-[#F8FAFC] dark:bg-[#0B2545] text-[#475569] dark:text-slate-300 border-[#CBD5E1] dark:border-[#1E3A5F]',
};

const STATUS_TEXT_CLASS: Record<MilestoneStatus, string> = {
  completed: 'text-emerald-700 dark:text-emerald-400',
  current: 'text-[#2563EB] dark:text-[#60A5FA]',
  attention: 'text-amber-700 dark:text-amber-300',
  upcoming: 'text-[#475569] dark:text-slate-400',
};

export const OverviewLifecycleTimeline: React.FC<OverviewLifecycleTimelineProps> = ({
  activeAnalysis,
  activeProjectTitle,
  projects,
  onNavigate,
  onStartNewAnalysis,
  onLoadSampleAndOpen,
  onReopenProject,
}) => {
  const prefersReduced = useReducedMotion();

  const availableSources = useMemo<NormalizedLifecycleSource[]>(() => {
    const list: NormalizedLifecycleSource[] = [];
    if (activeAnalysis) {
      list.push(buildSourceFromAnalysis(activeAnalysis, activeProjectTitle));
    }
    for (const p of projects.slice(0, 5)) {
      list.push(buildSourceFromProject(p));
    }
    if (list.length === 0) {
      list.push(buildPreviewPlaceholderSource());
    }
    return list;
  }, [activeAnalysis, activeProjectTitle, projects]);

  const [selectedSourceKey, setSelectedSourceKey] = useState<string>(
    availableSources[0].sourceKey
  );

  useEffect(() => {
    if (!availableSources.some((s) => s.sourceKey === selectedSourceKey)) {
      setSelectedSourceKey(availableSources[0].sourceKey);
    }
  }, [availableSources, selectedSourceKey]);

  const currentSource =
    availableSources.find((s) => s.sourceKey === selectedSourceKey) ?? availableSources[0];

  const milestones = useMemo(() => deriveMilestones(currentSource), [currentSource]);

  const defaultFocusedIdx = useMemo(() => {
    const attentionIdx = milestones.findIndex((m) => m.status === 'attention');
    if (attentionIdx !== -1) return attentionIdx;
    const currentIdx = milestones.findIndex((m) => m.status === 'current');
    if (currentIdx !== -1) return currentIdx;
    const lastCompleted = [...milestones].reverse().findIndex((m) => m.status === 'completed');
    if (lastCompleted !== -1) return milestones.length - 1 - lastCompleted;
    return 0;
  }, [milestones]);

  const [selectedStageIdx, setSelectedStageIdx] = useState<number>(defaultFocusedIdx);
  const stageButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    setSelectedStageIdx(defaultFocusedIdx);
  }, [currentSource.sourceKey, defaultFocusedIdx]);

  const handleStageKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (idx + 1) % milestones.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (idx - 1 + milestones.length) % milestones.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = milestones.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      setSelectedStageIdx(nextIdx);
      stageButtonRefs.current[nextIdx]?.focus();
    }
  };

  const completedCount = milestones.filter((m) => m.status === 'completed').length;
  const activeStage = milestones[selectedStageIdx] ?? milestones[0];
  const ActiveStageIcon = activeStage.icon;

  const progressSegments = currentSource.isPreviewMode
    ? 0
    : Math.max(
        0,
        Math.min(
          5,
          milestones.reduce((highestIdx, m, idx) => {
            if (m.status === 'completed' || m.status === 'current' || m.status === 'attention') {
              return idx;
            }
            return highestIdx;
          }, 0)
        )
      );
  const trackFillPercent = (progressSegments / (milestones.length - 1)) * 100;

  const handleOpenStageWorkspace = () => {
    if (currentSource.savedProjectRef) {
      onReopenProject(currentSource.savedProjectRef);
      return;
    }
    onNavigate(activeStage.targetPage);
  };

  return (
    <section aria-label="Project lifecycle timeline">
      <Card className="space-y-5">
        {/* Card Header matching enterprise reference */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <h2 className="text-[15px] sm:text-base font-bold text-[#10213D] dark:text-white tracking-tight">
              Project Lifecycle{' '}
              <span className="font-normal text-[#475569] dark:text-slate-300">
                — Make the scope clear before the work begins.
              </span>
            </h2>
            <p className="text-xs text-[#475569] dark:text-slate-300">
              {currentSource.isPreviewMode
                ? 'Interactive six-stage map from raw request to approved scope baseline.'
                : `${currentSource.label} · ${currentSource.projectTypeLabel}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!currentSource.isPreviewMode && (
              <span className="text-xs font-medium text-[#475569] dark:text-slate-300 tabular-nums">
                {completedCount} of {milestones.length} complete
                {currentSource.clarityScore !== null && (
                  <>
                    {' '}
                    <span aria-hidden="true">·</span> {currentSource.clarityScore}% clarity
                  </>
                )}
              </span>
            )}

            {availableSources.length > 1 && (
              <select
                aria-label="Select project lifecycle to preview"
                value={currentSource.sourceKey}
                onChange={(e) => setSelectedSourceKey(e.target.value)}
                className="max-w-[220px] sm:max-w-[260px] truncate text-xs font-medium rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] text-[#10213D] dark:text-slate-100 px-2.5 py-1.5 min-h-[34px] cursor-pointer"
              >
                {availableSources.map((src) => (
                  <option key={src.sourceKey} value={src.sourceKey}>
                    {src.sourceKey === 'active_session' ? `Active: ${src.label}` : src.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Connected 6-Stage Track */}
        <div className="relative pt-1">
          {/* Desktop Horizontal Connecting Rail */}
          <div
            aria-hidden="true"
            className="hidden lg:block absolute top-[26px] left-[8.33%] right-[8.33%] h-[2px] rounded-full bg-[#E2E8F0] dark:bg-[#1E3A5F] overflow-hidden"
          >
            {trackFillPercent > 0 && (
              <div
                className={`h-full rounded-full bg-gradient-to-r from-[#2563EB] via-[#3B82F6] to-[#06B6D4] origin-left ${
                  prefersReduced ? '' : 'transition-transform duration-300'
                }`}
                style={{
                  transform: `scaleX(${Math.min(1, trackFillPercent / 100)})`,
                }}
              />
            )}
          </div>

          {/* Mobile Vertical Connecting Rail */}
          <div
            aria-hidden="true"
            className="sm:hidden absolute left-[28px] top-7 bottom-7 w-[2px] rounded-full bg-[#E2E8F0] dark:bg-[#1E3A5F]"
          />

          <div
            role="group"
            aria-label="Lifecycle stages (use arrow keys to navigate)"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 lg:gap-2 relative"
          >
            {milestones.map((milestone, idx) => {
              const Icon = milestone.icon;
              const isSelected = idx === selectedStageIdx;

              return (
                <button
                  key={milestone.id}
                  ref={(el) => {
                    stageButtonRefs.current[idx] = el;
                  }}
                  type="button"
                  onClick={() => setSelectedStageIdx(idx)}
                  onKeyDown={(e) => handleStageKeyDown(e, idx)}
                  aria-pressed={isSelected}
                  aria-current={isSelected ? 'step' : undefined}
                  aria-label={`Stage ${milestone.stepIndex}: ${milestone.shortTitle}, ${milestone.statusLabel}`}
                  className={`group text-left lg:text-center flex lg:flex-col items-center gap-3 lg:gap-2 p-2.5 lg:p-2 rounded-xl border transition-colors min-h-[44px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                    isSelected
                      ? 'bg-[#EFF6FF]/75 dark:bg-[#13325C]/65 border-[#2563EB]/35 dark:border-[#38BDF8]/45'
                      : 'border-transparent hover:bg-[#F5F8FD] dark:hover:bg-[#13325C]/35 hover:border-[#E2E8F0] dark:hover:border-[#1E3A5F]'
                  }`}
                >
                  {/* Numbered Circular Node */}
                  <span
                    className={`relative z-10 w-9 h-9 rounded-full border-2 flex items-center justify-center text-xs font-bold tabular-nums shrink-0 ${
                      prefersReduced ? '' : 'transition-transform duration-150 group-hover:scale-105'
                    } ${NODE_RING_CLASS[milestone.status]}`}
                  >
                    {milestone.status === 'completed' ? (
                      <Check className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                    ) : milestone.status === 'attention' ? (
                      <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <span>{milestone.stepIndex}</span>
                    )}
                  </span>

                  {/* Stage Label + Caption */}
                  <div className="min-w-0 flex-1 lg:flex-initial space-y-0.5">
                    <div className="inline-flex items-center lg:justify-center gap-1 max-w-full">
                      <Icon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          milestone.status === 'current' || isSelected
                            ? 'text-[#2563EB] dark:text-[#60A5FA]'
                            : 'text-[#64748B] dark:text-slate-400'
                        }`}
                        aria-hidden="true"
                      />
                      <span
                        className={`text-xs font-bold leading-snug truncate lg:whitespace-normal ${
                          milestone.status === 'current' || isSelected
                            ? 'text-[#2563EB] dark:text-[#60A5FA]'
                            : 'text-[#10213D] dark:text-white'
                        }`}
                      >
                        {milestone.shortTitle}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#475569] dark:text-slate-300 leading-tight">
                      {milestone.stageCaption}
                    </div>
                    {!currentSource.isPreviewMode && (
                      <div
                        className={`text-[10px] font-semibold ${STATUS_TEXT_CLASS[milestone.status]}`}
                      >
                        {milestone.statusLabel}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Hairline-Separated Interactive Stage Inspector */}
        <motion.div
          key={`${currentSource.sourceKey}:${activeStage.id}`}
          initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="pt-4 border-t border-[#E2E8F0] dark:border-[#1E3A5F] flex flex-col lg:flex-row lg:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3 min-w-0 max-w-2xl">
            <span className="w-9 h-9 rounded-xl bg-[#EFF6FF] dark:bg-[#13325C] text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center shrink-0 mt-0.5">
              <ActiveStageIcon className="w-4 h-4" aria-hidden="true" />
            </span>

            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#475569] dark:text-slate-300 tabular-nums">
                <span className={`font-semibold ${STATUS_TEXT_CLASS[activeStage.status]}`}>
                  {activeStage.statusLabel}
                </span>
                <span aria-hidden="true">·</span>
                <span>{activeStage.metricSummary}</span>
              </div>

              <h3 className="text-sm font-bold text-[#10213D] dark:text-white">
                {activeStage.title}
              </h3>

              <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
                {activeStage.detailDescription}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous lifecycle stage"
                disabled={selectedStageIdx === 0}
                onClick={() => setSelectedStageIdx((i) => Math.max(0, i - 1))}
                className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] text-[#475569] dark:text-slate-300 hover:text-[#10213D] dark:hover:text-white hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Next lifecycle stage"
                disabled={selectedStageIdx === milestones.length - 1}
                onClick={() =>
                  setSelectedStageIdx((i) => Math.min(milestones.length - 1, i + 1))
                }
                className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] text-[#475569] dark:text-slate-300 hover:text-[#10213D] dark:hover:text-white hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {currentSource.isPreviewMode ? (
              <>
                <Button
                  variant="primary"
                  size="xs"
                  trailingIcon={ArrowRight}
                  onClick={onStartNewAnalysis}
                  className="min-h-[34px] cursor-pointer"
                >
                  Create project brief
                </Button>
                <Button
                  variant="outline"
                  size="xs"
                  leadingIcon={Sparkles}
                  onClick={onLoadSampleAndOpen}
                  className="min-h-[34px] cursor-pointer"
                >
                  Try sample
                </Button>
              </>
            ) : (
              <Button
                variant="primary"
                size="xs"
                trailingIcon={ArrowRight}
                onClick={handleOpenStageWorkspace}
                title={
                  currentSource.savedProjectRef
                    ? `Open ${currentSource.label}`
                    : activeStage.actionLabel
                }
                className="min-h-[34px] max-w-full cursor-pointer"
              >
                <span className="inline-block max-w-[190px] sm:max-w-[240px] truncate align-bottom">
                  {currentSource.savedProjectRef
                    ? `Open ${currentSource.label}`
                    : activeStage.actionLabel}
                </span>
              </Button>
            )}
          </div>
        </motion.div>
      </Card>
    </section>
  );
};
