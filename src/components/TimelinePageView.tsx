import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Calendar,
  Cpu,
  FolderOpen,
  History,
  User,
  UserCheck,
} from 'lucide-react';
import {
  buildUnifiedDecisionTimeline,
  DECISION_EVENT_LABELS,
  filterDecisionTimeline,
  PROJECT_TYPE_LABELS,
  type ActorType,
  type AnalysisState,
  type ProjectDecisionEvent,
  type SavedProject,
  type TimelineEventCategoryFilter,
} from '../engine/core';
import { TimelineVisualization } from './TimelineVisualization';
import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  EmptyState,
  ExpandablePanel,
  PageHeader,
  SectionHeader,
  Tabs,
} from './ui';

interface TimelinePageViewProps {
  analysis: AnalysisState | null;
  projectId?: string | null;
  projectTitle: string;
  projects: SavedProject[];
  persistedHistory?: ProjectDecisionEvent[];
  selectedRequirementId: string | null;
  onSelectRequirement: (id: string) => void;
  onStartNewAnalysis: () => void;
  onReopenProject: (project: SavedProject) => void;
  onOpenProjects?: () => void;
  onOpenAnalyseWorkspace: () => void;
}

const ACTOR_LABELS: Record<ActorType, string> = {
  user: 'User',
  client: 'Client',
  system: 'System',
  ai_assistant: 'AI Assistant',
};

const ACTOR_TONE: Record<ActorType, BadgeTone> = {
  user: 'info',
  client: 'success',
  system: 'neutral',
  ai_assistant: 'purple',
};

const EVENT_FILTERS: Array<{ id: TimelineEventCategoryFilter; label: string }> = [
  { id: 'all', label: 'All activity' },
  { id: 'requirements', label: 'Requirements' },
  { id: 'clarifications', label: 'Clarifications' },
  { id: 'scope_changes', label: 'Scope changes' },
  { id: 'approvals', label: 'Approvals' },
  { id: 'user_edits', label: 'User edits' },
];

export const TimelinePageView: React.FC<TimelinePageViewProps> = ({
  analysis,
  projectId,
  projectTitle,
  projects,
  persistedHistory,
  selectedRequirementId,
  onSelectRequirement,
  onStartNewAnalysis,
  onReopenProject,
  onOpenProjects,
  onOpenAnalyseWorkspace,
}) => {
  const [filter, setFilter] = useState<TimelineEventCategoryFilter>('all');

  const unifiedEvents = useMemo(() => {
    if (!analysis) return [];
    return buildUnifiedDecisionTimeline({
      projectId,
      analysis,
      historyEvents: persistedHistory,
    });
  }, [analysis, persistedHistory, projectId]);

  const filteredEvents = useMemo(
    () => filterDecisionTimeline(unifiedEvents, filter),
    [filter, unifiedEvents]
  );

  if (!analysis) {
    return (
      <div className="space-y-6">
        <PageHeader
          icon={History}
          title="Project History"
          subtitle="Chronological decision log across requirements, clarifications, scope changes, and client sign-off, cleanly separated from estimated project deadlines."
        />

        <EmptyState
          icon={History}
          title="No active project history loaded"
          description="Create a brief or open a saved project to view the chronological audit trail and scheduled project milestones."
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
              subtitle="Inspect chronological decision logs and milestone schedules."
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
                    <span>Open</span>
                  </span>
                </button>
              ))}
            </div>
          </Card>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={History}
        title="Project History"
        subtitle="Verified decision history separated cleanly from estimated deadline schedules."
        meta={[
          projectTitle || PROJECT_TYPE_LABELS[analysis.projectType],
          `${unifiedEvents.length} recorded event${unifiedEvents.length === 1 ? '' : 's'}`,
        ]}
        actions={
          <Button
            variant="outline"
            trailingIcon={ArrowRight}
            onClick={onOpenAnalyseWorkspace}
          >
            Open Split Workspace
          </Button>
        }
      />

      {/* SECTION A: Chronological Project Decision Trail */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0] dark:border-[#1E3A5F]">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#2563EB] dark:text-[#22D3EE]" />
            <h2 className="text-sm font-bold text-[#10243A] dark:text-white tabular-nums">
              Recorded Decision &amp; Audit Events ({filteredEvents.length})
            </h2>
          </div>

          <div className="max-w-full overflow-x-auto">
            <Tabs
              ariaLabel="Filter project history events"
              activeId={filter}
              onChange={setFilter}
              items={EVENT_FILTERS}
            />
          </div>
        </div>

        {filteredEvents.length === 0 ? (
          <p className="text-xs text-[#475569] dark:text-slate-400 py-6 text-center">
            No recorded decision events match this filter yet.
          </p>
        ) : (
          <ol className="relative pl-6 space-y-3.5 before:content-[''] before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-px before:bg-[#E2E8F0] dark:before:bg-[#1E3A5F]">
            {filteredEvents.map((ev) => {
              const dotClass =
                ev.actorType === 'user'
                  ? 'bg-[#2563EB]'
                  : ev.actorType === 'client'
                    ? 'bg-[#10B981]'
                    : ev.actorType === 'ai_assistant'
                      ? 'bg-[#06B6D4]'
                      : 'bg-slate-400';

              const ActorIcon =
                ev.actorType === 'user'
                  ? UserCheck
                  : ev.actorType === 'client'
                    ? User
                    : ev.actorType === 'ai_assistant'
                      ? Bot
                      : Cpu;

              return (
                <li key={ev.id} className="relative">
                  <span
                    aria-hidden="true"
                    className={`absolute -left-6 top-3 w-3 h-3 rounded-full border-2 border-white dark:border-[#0B2545] ${dotClass}`}
                  />
                  <div className="p-3.5 rounded-xl bg-[#F5F8FD] dark:bg-[#071A33]/75 border border-[#E2E8F0] dark:border-[#1E3A5F] flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <Badge tone={ACTOR_TONE[ev.actorType]} icon={ActorIcon}>
                          {ACTOR_LABELS[ev.actorType]}
                        </Badge>
                        <span className="font-semibold text-[#10243A] dark:text-slate-200">
                          {DECISION_EVENT_LABELS[ev.eventType]}
                        </span>
                      </div>

                      <p className="text-xs font-medium text-[#10243A] dark:text-white break-words">
                        {ev.description}
                      </p>

                      {(ev.previousValue || ev.newValue) && (
                        <ExpandablePanel title="View change diff">
                          <p className="font-mono text-[11px] text-[#475569] dark:text-slate-300 break-words">
                            {ev.previousValue ? `“${ev.previousValue}” → ` : ''}
                            {ev.newValue ? `“${ev.newValue}”` : ''}
                          </p>
                        </ExpandablePanel>
                      )}
                    </div>

                    <div className="text-[11px] font-mono text-[#475569] dark:text-slate-400 tabular-nums shrink-0">
                      {new Date(ev.timestamp).toLocaleString()}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </Card>

      {/* SECTION B: Estimated Deadlines & Revision Schedule (strictly separated) */}
      <Card className="space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#475569] dark:text-slate-300 pb-2.5 border-b border-[#E2E8F0] dark:border-[#1E3A5F]">
          <Calendar className="w-4 h-4 text-[#06B6D4]" />
          <span>Estimated Deadlines &amp; Revision Milestones (Separated from Audit Log)</span>
        </div>
        <TimelineVisualization
          requirements={analysis.requirements}
          analysedAt={analysis.analysedAt}
          selectedRequirementId={selectedRequirementId}
          onSelectRequirement={(id) => {
            onSelectRequirement(id);
            onOpenAnalyseWorkspace();
          }}
        />
      </Card>
    </div>
  );
};
