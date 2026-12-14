import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCircle2,
  Clock,
  Eye,
  FolderOpen,
  Radar,
  Reply,
  RotateCcw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  buildEnrichedRadarDecisions,
  CORE_DECISION_LABELS,
  PROJECT_TYPE_LABELS,
  type AnalysisState,
  type CoreDecision,
  type EnrichedRadarDecision,
  type Priority,
  type Question,
  type SavedProject,
} from '../engine/core';
import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  EmptyState,
  ExpandablePanel,
  Input,
  PageHeader,
  SectionHeader,
  StatCard,
  Tabs,
} from './ui';

interface ScopeGapRadarViewProps {
  analysis: AnalysisState | null;
  projectTitle: string;
  projects: SavedProject[];
  onStartNewAnalysis: () => void;
  onReopenProject: (project: SavedProject) => void;
  onAnswerQuestion: (questionId: string, answer: string) => void;
  onDismissOrDeleteQuestion: (
    questionId: string,
    mode: 'dismiss' | 'delete' | 'reopen',
    reason?: string
  ) => void;
  onDismissContradiction: (contradictionId: string) => void;
  onToggleNaDecision?: (decision: CoreDecision) => void;
  onNavigateToRequirement?: (reqId: string) => void;
  onOpenReplyForQuestion: (q: Question) => void;
  onOpenProjects?: () => void;
  onOpenAnalyseWorkspace: () => void;
}

const PRIORITY_META: Record<
  Priority,
  {
    title: string;
    subtitle: string;
    tone: BadgeTone;
    badgeLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  blocker: {
    title: 'Critical Blockers',
    subtitle:
      'Missing core decisions that block scope locking, accurate pricing, or delivery feasibility.',
    tone: 'danger',
    badgeLabel: 'Blocker',
    icon: ShieldAlert,
  },
  important: {
    title: 'Important Decisions',
    subtitle: 'Details needed before finalizing milestones, handoffs, and revisions.',
    tone: 'warning',
    badgeLabel: 'Important',
    icon: Clock,
  },
  optional: {
    title: 'Optional Clarifications',
    subtitle: 'Helpful context that can be clarified, dismissed with a reason, or marked N/A.',
    tone: 'info',
    badgeLabel: 'Optional',
    icon: Sparkles,
  },
};

export const ScopeGapRadarView: React.FC<ScopeGapRadarViewProps> = ({
  analysis,
  projectTitle,
  projects,
  onStartNewAnalysis,
  onReopenProject,
  onAnswerQuestion,
  onDismissOrDeleteQuestion,
  onDismissContradiction,
  onToggleNaDecision,
  onNavigateToRequirement,
  onOpenReplyForQuestion,
  onOpenProjects,
  onOpenAnalyseWorkspace,
}) => {
  const [answeringId, setAnsweringId] = useState<string | null>(null);
  const [draftAnswer, setDraftAnswer] = useState('');
  const [dismissingId, setDismissingId] = useState<string | null>(null);
  const [dismissReason, setDismissReason] = useState('');
  const [stateFilter, setStateFilter] = useState<
    'all' | EnrichedRadarDecision['resolutionState']
  >('all');

  const enrichedDecisions = useMemo(
    () => (analysis ? buildEnrichedRadarDecisions(analysis) : []),
    [analysis]
  );

  const filteredDecisions = useMemo(() => {
    if (stateFilter === 'all') return enrichedDecisions;
    return enrichedDecisions.filter((d) => d.resolutionState === stateFilter);
  }, [enrichedDecisions, stateFilter]);

  const activeContradictions = useMemo(
    () => (analysis ? analysis.contradictions.filter((c) => !c.dismissed) : []),
    [analysis]
  );

  if (!analysis) {
    return (
      <div className="space-y-6">
        <PageHeader
          icon={Radar}
          title="Readiness Check"
          subtitle="Priority-ranked missing project decisions, impact reasons, suggested client questions, and contradictions."
        />

        <EmptyState
          icon={Radar}
          title="No active project loaded for Readiness Check"
          description="Create a brief from a client request or open a saved project to inspect unresolved blockers and missing scope decisions."
          action={
            <Button variant="primary" size="md" onClick={onStartNewAnalysis}>
              Create a brief
            </Button>
          }
          secondaryAction={
            onOpenProjects ? (
              <Button variant="outline" size="md" onClick={onOpenProjects}>
                Open a project
              </Button>
            ) : undefined
          }
        />

        {projects.length > 0 && (
          <Card className="max-w-xl mx-auto space-y-3">
            <SectionHeader
              title="Open a saved project"
              subtitle="Load any saved cloud project directly into Readiness Check."
            />
            <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E3A5F] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-xl overflow-hidden">
              {projects.slice(0, 4).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onReopenProject(p)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors"
                >
                  <span className="font-semibold text-[#10243A] dark:text-white truncate">
                    {p.title}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[#2563EB] dark:text-[#38BDF8] font-medium shrink-0">
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Load</span>
                  </span>
                </button>
              ))}
            </div>
          </Card>
        )}
      </div>
    );
  }

  const groups: Priority[] = ['blocker', 'important', 'optional'];

  const openBlockers = enrichedDecisions.filter(
    (d) => d.resolutionState === 'unresolved' && d.priority === 'blocker'
  ).length;
  const openImportant = enrichedDecisions.filter(
    (d) => d.resolutionState === 'unresolved' && d.priority === 'important'
  ).length;
  const answeredCount = enrichedDecisions.filter((d) => d.resolutionState === 'answered').length;

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Radar}
        title="Readiness Check"
        subtitle="Missing decisions ranked by Scope, Cost, Delivery, and Technical impact."
        meta={[
          projectTitle || PROJECT_TYPE_LABELS[analysis.projectType],
          `${openBlockers} blocker${openBlockers === 1 ? '' : 's'}`,
          `${answeredCount} resolved`,
        ]}
        actions={
          <Button
            variant="outline"
            trailingIcon={ArrowRight}
            onClick={onOpenAnalyseWorkspace}
          >
            Back to Split Workspace
          </Button>
        }
      />

      {/* Readiness Counters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <StatCard
          label="Open Blockers"
          value={openBlockers}
          icon={ShieldAlert}
          tone={openBlockers > 0 ? 'danger' : 'success'}
        />
        <StatCard
          label="Open Important"
          value={openImportant}
          icon={Clock}
          tone={openImportant > 0 ? 'warning' : 'default'}
        />
        <StatCard
          label="Resolved Answers"
          value={answeredCount}
          icon={CheckCircle2}
          tone="success"
        />
        <StatCard
          label="Contradictions"
          value={activeContradictions.length}
          icon={AlertTriangle}
          tone={activeContradictions.length > 0 ? 'warning' : 'brand'}
        />
      </div>

      {/* Filter Bar */}
      <div className="w-fit max-w-full">
        <Tabs
          ariaLabel="Filter readiness check items"
          activeId={stateFilter}
          onChange={setStateFilter}
          items={[
            { id: 'all', label: 'All', count: enrichedDecisions.length },
            { id: 'unresolved', label: 'Unresolved' },
            { id: 'answered', label: 'Answered' },
            { id: 'not_applicable', label: 'Marked N/A' },
            { id: 'dismissed', label: 'Dismissed' },
          ]}
        />
      </div>

      {/* Active Contradictions */}
      {activeContradictions.length > 0 && (
        <Card className="bg-amber-50/60 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/60 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Contradictions Detected in Client Request ({activeContradictions.length})
            </span>
          </div>
          <div className="space-y-2.5">
            {activeContradictions.map((c) => (
              <div
                key={c.id}
                className="p-3.5 rounded-xl bg-white dark:bg-[#071A33] border border-amber-200/80 dark:border-amber-900/50 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                  <span className="px-2 py-0.5 rounded bg-amber-100/70 dark:bg-amber-900/40 text-amber-950 dark:text-amber-100">
                    “{c.quoteA}”
                  </span>
                  <span className="text-amber-700 dark:text-amber-400 font-sans font-semibold">
                    conflicts with
                  </span>
                  <span className="px-2 py-0.5 rounded bg-amber-100/70 dark:bg-amber-900/40 text-amber-950 dark:text-amber-100">
                    “{c.quoteB}”
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[#10243A] dark:text-slate-200">{c.note}</p>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => onDismissContradiction(c.id)}
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Priority Groups */}
      <div className="space-y-5">
        {groups.map((priorityKey) => {
          const meta = PRIORITY_META[priorityKey];
          const PriorityIcon = meta.icon;
          const items = filteredDecisions.filter((d) => d.priority === priorityKey);
          if (items.length === 0) return null;

          return (
            <Card key={priorityKey} className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#E2E8F0] dark:border-[#1E3A5F]">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Badge tone={meta.tone} icon={PriorityIcon}>
                      {meta.badgeLabel}
                    </Badge>
                    <h2 className="text-sm font-bold text-[#10243A] dark:text-white">
                      {meta.title}
                    </h2>
                    <span className="text-xs font-mono text-[#475569] dark:text-slate-400 tabular-nums">
                      ({items.length})
                    </span>
                  </div>
                  <p className="text-xs text-[#475569] dark:text-slate-400">
                    {meta.subtitle}
                  </p>
                </div>
              </div>

              <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E3A5F]">
                {items.map((item) => {
                  const q = item.linkedQuestion;
                  const stateLabel =
                    item.resolutionState === 'not_applicable'
                      ? 'Marked N/A'
                      : item.resolutionState === 'answered'
                        ? 'Answered'
                        : item.resolutionState === 'dismissed'
                          ? 'Dismissed'
                          : 'Unresolved';

                  const stateTone: BadgeTone =
                    item.resolutionState === 'answered'
                      ? 'success'
                      : item.resolutionState === 'unresolved'
                        ? meta.tone
                        : 'neutral';

                  return (
                    <div
                      key={item.decisionId}
                      className={`py-4 first:pt-1 last:pb-1 space-y-2.5 transition-opacity ${
                        item.resolutionState === 'dismissed' ||
                        item.resolutionState === 'not_applicable'
                          ? 'opacity-65'
                          : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1 flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#475569] dark:text-slate-400">
                            <span className="font-semibold text-[#10243A] dark:text-slate-200">
                              {CORE_DECISION_LABELS[item.coreDecision]}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{PROJECT_TYPE_LABELS[item.projectCategory]}</span>
                            <Badge tone={stateTone}>{stateLabel}</Badge>
                          </div>

                          <div className="text-sm font-semibold text-[#10243A] dark:text-white leading-snug">
                            {item.description}
                          </div>

                          <div className="text-xs text-[#2563EB] dark:text-[#38BDF8] font-medium">
                            Suggested question: “{item.suggestedQuestion}”
                          </div>

                          <ExpandablePanel title="Why it matters & potential impact">
                            <p>
                              <strong className="text-[#10243A] dark:text-slate-200">
                                Why it matters:
                              </strong>{' '}
                              {item.reason}
                            </p>
                            <p>
                              <strong className="text-[#10243A] dark:text-slate-200">
                                Potential impact:
                              </strong>{' '}
                              {item.potentialImpact}
                            </p>
                          </ExpandablePanel>
                        </div>
                      </div>

                      {item.resolutionState === 'answered' && item.answer ? (
                        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 text-emerald-900 dark:text-emerald-200">
                            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            <span>
                              <strong>Approved answer:</strong> {item.answer}
                            </span>
                          </div>
                          {q && (
                            <Button
                              variant="ghost"
                              size="xs"
                              leadingIcon={RotateCcw}
                              onClick={() => onDismissOrDeleteQuestion(q.id, 'reopen')}
                            >
                              Reopen
                            </Button>
                          )}
                        </div>
                      ) : q && answeringId === q.id ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            type="text"
                            value={draftAnswer}
                            onChange={(e) => setDraftAnswer(e.target.value)}
                            placeholder="Record the confirmed answer from your client..."
                            className="flex-1 min-w-[220px]"
                          />
                          <Button
                            variant="primary"
                            size="xs"
                            onClick={() => {
                              if (draftAnswer.trim()) {
                                onAnswerQuestion(q.id, draftAnswer.trim());
                                setAnsweringId(null);
                                setDraftAnswer('');
                              }
                            }}
                          >
                            Approve Answer
                          </Button>
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => {
                              setAnsweringId(null);
                              setDraftAnswer('');
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : q && dismissingId === q.id ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            type="text"
                            value={dismissReason}
                            onChange={(e) => setDismissReason(e.target.value)}
                            placeholder="Optional reason for dismissing this gap..."
                            className="flex-1 min-w-[200px]"
                          />
                          <Button
                            variant="secondary"
                            size="xs"
                            onClick={() => {
                              onDismissOrDeleteQuestion(
                                q.id,
                                'dismiss',
                                dismissReason.trim() || undefined
                              );
                              setDismissingId(null);
                              setDismissReason('');
                            }}
                          >
                            Confirm Dismiss
                          </Button>
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => {
                              setDismissingId(null);
                              setDismissReason('');
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {q && (
                            <Button
                              variant="primary"
                              size="xs"
                              onClick={() => {
                                setAnsweringId(q.id);
                                setDraftAnswer(q.answer ?? '');
                              }}
                            >
                              Answer
                            </Button>
                          )}
                          {onToggleNaDecision && (
                            <Button
                              variant="outline"
                              size="xs"
                              leadingIcon={Ban}
                              onClick={() => onToggleNaDecision(item.coreDecision)}
                            >
                              {item.resolutionState === 'not_applicable'
                                ? 'Restore Decision'
                                : 'Mark N/A'}
                            </Button>
                          )}
                          {item.linkedRequirementId && onNavigateToRequirement && (
                            <Button
                              variant="outline"
                              size="xs"
                              leadingIcon={Eye}
                              onClick={() => onNavigateToRequirement(item.linkedRequirementId!)}
                            >
                              Inspect Evidence
                            </Button>
                          )}
                          {q && (
                            <Button
                              variant="outline"
                              size="xs"
                              leadingIcon={Reply}
                              onClick={() => onOpenReplyForQuestion(q)}
                            >
                              Draft Client Message
                            </Button>
                          )}
                          {q && (
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={() => {
                                if (q.status === 'dismissed') {
                                  onDismissOrDeleteQuestion(q.id, 'reopen');
                                } else {
                                  setDismissingId(q.id);
                                }
                              }}
                            >
                              {q.status === 'dismissed' ? 'Reopen' : 'Dismiss'}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
};
