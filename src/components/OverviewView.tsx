import React, { useMemo } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Compass,
  FileCheck2,
  FilePlus2,
  FileSearch,
  FolderKanban,
  GitCompare,
  Lock,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  PROJECT_TYPE_LABELS,
  type AnalysisState,
  type ProjectStatus,
  type SavedProject,
  type UserProfile,
} from '../engine';
import type { WorkspacePageId } from './AppShell';
import { BRAND_NAME, BRAND_TAGLINE, BrandMark } from './BrandMark';
import { OverviewLifecycleTimeline } from './OverviewLifecycleTimeline';
import { Badge, Button, Card, SectionHeader, StatCard, type BadgeTone } from './ui';

interface OverviewViewProps {
  isSignedIn: boolean;
  displayName: string;
  profile: UserProfile | null;
  projects: SavedProject[];
  activeAnalysis: AnalysisState | null;
  activeProjectTitle: string;
  onNavigate: (page: WorkspacePageId) => void;
  onStartNewAnalysis: () => void;
  onLoadSampleAndOpen: () => void;
  onReopenProject: (project: SavedProject) => void;
  onOpenAuth: () => void;
}

const STATUS_LABELS: Record<ProjectStatus, string> = {
  draft: 'Draft',
  awaiting_clarification: 'Awaiting Clarification',
  ready_for_review: 'Ready for Review',
  scope_confirmed: 'Scope Confirmed',
  archived: 'Archived',
};

const STATUS_TONES: Record<ProjectStatus, BadgeTone> = {
  draft: 'neutral',
  awaiting_clarification: 'warning',
  ready_for_review: 'info',
  scope_confirmed: 'success',
  archived: 'neutral',
};

export const OverviewView: React.FC<OverviewViewProps> = ({
  isSignedIn,
  displayName,
  profile,
  projects,
  activeAnalysis,
  activeProjectTitle,
  onNavigate,
  onStartNewAnalysis,
  onLoadSampleAndOpen,
  onReopenProject,
  onOpenAuth,
}) => {
  const activeMetrics = useMemo(() => {
    if (!activeAnalysis) return null;
    const reqs = activeAnalysis.requirements.filter(
      (r) => !r.dismissed && r.verification !== 'unverified'
    );
    return {
      confirmed: reqs.filter((r) => r.classification === 'confirmed').length,
      unclear: reqs.filter((r) => r.classification === 'unclear').length,
      missing: reqs.filter((r) => r.classification === 'missing').length,
      openBlockers: activeAnalysis.questions.filter(
        (q) => q.status === 'open' && q.priority === 'blocker'
      ).length,
    };
  }, [activeAnalysis]);

  const workspaceStats = useMemo(() => {
    const scoredProjects = projects.filter((p) => typeof p.clarityScore === 'number');
    const activeUnsavedBrief =
      activeAnalysis && !projects.some((p) => p.originalText === activeAnalysis.originalText)
        ? 1
        : 0;
    const analysedBriefs = scoredProjects.length + activeUnsavedBrief;

    const projectOpenDecisions = projects.reduce(
      (sum, p) => sum + p.questions.filter((q) => q.status === 'open').length,
      0
    );
    const activeOpenDecisions =
      activeAnalysis && activeUnsavedBrief
        ? activeAnalysis.questions.filter((q) => q.status === 'open').length
        : 0;

    const projectAwaitingSignoff = projects.reduce(
      (sum, p) =>
        sum +
        (p.reviewRequests ?? []).filter((r) => r.status === 'awaiting_client_review').length,
      0
    );
    const activeAwaitingSignoff =
      activeAnalysis && activeUnsavedBrief
        ? (activeAnalysis.reviewRequests ?? []).filter(
            (r) => r.status === 'awaiting_client_review'
          ).length
        : 0;

    const avgClarity =
      scoredProjects.length > 0
        ? Math.round(
            scoredProjects.reduce((s, p) => s + (p.clarityScore ?? 0), 0) /
              scoredProjects.length
          )
        : null;

    return {
      totalSavedProjects: projects.length,
      analysedBriefs,
      pendingDecisions: projectOpenDecisions + activeOpenDecisions,
      awaitingSignoff: projectAwaitingSignoff + activeAwaitingSignoff,
      avgClarity,
    };
  }, [projects, activeAnalysis]);

  const recentEvents = useMemo(() => {
    if (!activeAnalysis?.decisionEvents?.length) return [];
    return [...activeAnalysis.decisionEvents].slice(-4).reverse();
  }, [activeAnalysis]);

  const scrollToFeatures = () => {
    document.getElementById('feature-highlights')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="space-y-6 sm:space-y-7">
      {/* 1. Hero Workspace Command Banner (Explore BriefReady Tab) */}
      <motion.section
        id="explore-briefready"
        data-testid="explore-briefready-tab"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="relative overflow-hidden rounded-2xl border border-[#1E3A5F] bg-gradient-to-br from-[#071A33] via-[#0B2545] to-[#0E315D] text-white p-6 sm:p-8 shadow-md"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-20 w-80 h-80 rounded-full bg-[#2563EB]/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 left-1/3 w-72 h-72 rounded-full bg-[#06B6D4]/15 blur-3xl"
        />

        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3.5 max-w-2xl">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-white/[0.08] border border-white/15 shrink-0">
                <BrandMark className="w-9 h-9" decorative={false} />
              </div>
              <div>
                <div className="text-sm font-bold tracking-tight text-white">
                  {BRAND_NAME}
                </div>
                <div className="text-xs font-medium text-[#38BDF8]">
                  {BRAND_TAGLINE}
                </div>
              </div>
            </div>

            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-white leading-tight">
              Make Every Project Start with Clarity.
            </h1>

            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-xl">
              Transform messy client requests into evidence-verified project scopes, surface missing decisions, monitor scope changes, and capture explicit client sign-off—anchored to verbatim quotations and exact source offsets.
            </p>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300 pt-0.5">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#38BDF8]">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {isSignedIn
                    ? `${profile?.professionalRole || 'Workspace'} · ${displayName}`
                    : 'Temporary Browser Session · Local Deterministic Engine'}
                </span>
              </span>
            </div>
          </div>

          <div className="relative flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-2.5 shrink-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onStartNewAnalysis}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] text-white shadow-sm hover:brightness-110 transition-all whitespace-nowrap shrink-0"
              >
                <FilePlus2 className="w-4 h-4 shrink-0" />
                <span>Create Project Brief</span>
              </button>

              <button
                type="button"
                onClick={scrollToFeatures}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-medium rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Compass className="w-4 h-4 text-[#38BDF8] shrink-0" />
                <span>Explore BriefReady</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onLoadSampleAndOpen}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg text-slate-200 hover:text-white hover:bg-white/10 transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#22D3EE]" />
                <span>Try Sample Request</span>
              </button>
              {!isSignedIn && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#38BDF8]/35 text-[#E0F2FE] hover:bg-[#38BDF8]/10 transition-colors whitespace-nowrap"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Sign In to Sync</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </motion.section>

      {/* 2. Quick Actions */}
      <section className="space-y-3">
        <SectionHeader
          title="Quick Actions"
          subtitle="Jump straight into brief creation, readiness review, or scope tracking."
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[
            {
              title: 'Create Project Brief',
              description: 'Paste a client email or brief and run local evidence verification.',
              icon: FilePlus2,
              accent: 'text-[#2563EB] dark:text-[#38BDF8] bg-[#2563EB]/10 dark:bg-[#2563EB]/15',
              onClick: onStartNewAnalysis,
            },
            {
              title: 'Open Projects',
              description: 'Browse saved client scopes, statuses, and versioned snapshots.',
              icon: FolderKanban,
              accent: 'text-[#06B6D4] bg-[#06B6D4]/10 dark:bg-[#06B6D4]/15',
              onClick: () => onNavigate('projects'),
            },
            {
              title: 'Review Scope Changes',
              description: 'Compare new client messages against your confirmed scope baseline.',
              icon: GitCompare,
              accent: 'text-[#F59E0B] bg-amber-500/10',
              onClick: () => onNavigate('scope_drift'),
            },
            {
              title: 'Check Project Readiness',
              description: 'Resolve missing checklist decisions and critical blockers.',
              icon: ClipboardCheck,
              accent: 'text-[#10B981] bg-emerald-500/10',
              onClick: () => onNavigate('radar'),
            },
          ].map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.title}
                type="button"
                onClick={action.onClick}
                className="group text-left rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] p-4 sm:p-5 shadow-xs hover:border-[#2563EB]/60 dark:hover:border-[#3B82F6] transition-all duration-150 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${action.accent}`}>
                    <Icon className="w-4.5 h-4.5" aria-hidden="true" />
                  </span>
                  <ArrowRight className="w-4 h-4 text-[#64748B] dark:text-slate-400 group-hover:text-[#2563EB] dark:group-hover:text-[#38BDF8] group-hover:translate-x-0.5 transition-all" />
                </div>
                <div className="space-y-1">
                  <div className="text-sm font-bold text-[#10243A] dark:text-white">
                    {action.title}
                  </div>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
                    {action.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. Interactive Project Lifecycle Timeline */}
      <OverviewLifecycleTimeline
        activeAnalysis={activeAnalysis}
        activeProjectTitle={activeProjectTitle}
        projects={projects}
        onNavigate={onNavigate}
        onStartNewAnalysis={onStartNewAnalysis}
        onLoadSampleAndOpen={onLoadSampleAndOpen}
        onReopenProject={onReopenProject}
      />

      {/* 4. Workspace Overview (Strictly Real Computed Data) */}
      <section className="space-y-4">
        <SectionHeader
          title="Workspace Overview"
          subtitle={
            projects.length > 0
              ? `Real-time totals computed from your ${projects.length} saved project${projects.length === 1 ? '' : 's'}${activeAnalysis ? ' and active session' : ''}.`
              : activeAnalysis
                ? 'Live metrics from your active browser analysis session.'
                : 'Metrics populate automatically from your real briefs and saved projects.'
          }
          actions={
            projects.length > 0 ? (
              <Button variant="ghost" size="xs" onClick={() => onNavigate('projects')}>
                View all projects
              </Button>
            ) : undefined
          }
        />

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <StatCard
            label="Total Saved Projects"
            value={workspaceStats.totalSavedProjects}
            sublabel={isSignedIn ? 'Private Firestore workspace' : 'Sign in to sync across devices'}
            icon={FolderKanban}
            tone="default"
            onClick={() => onNavigate('projects')}
          />
          <StatCard
            label="Analysed Briefs"
            value={workspaceStats.analysedBriefs}
            sublabel={
              workspaceStats.avgClarity !== null
                ? `${workspaceStats.avgClarity}% avg saved clarity`
                : 'Verified in this workspace'
            }
            icon={FileCheck2}
            tone="brand"
            onClick={() => onNavigate('briefs')}
          />
          <StatCard
            label="Pending Client Decisions"
            value={workspaceStats.pendingDecisions}
            sublabel="Open clarification items"
            icon={AlertTriangle}
            tone={workspaceStats.pendingDecisions > 0 ? 'warning' : 'success'}
            onClick={() => onNavigate('radar')}
          />
          <StatCard
            label="Awaiting Client Sign-off"
            value={workspaceStats.awaitingSignoff}
            sublabel="Active client review links"
            icon={ShieldCheck}
            tone={workspaceStats.awaitingSignoff > 0 ? 'brand' : 'default'}
            onClick={() => onNavigate('approvals')}
          />
        </div>

        {/* Active Session Card when activeAnalysis exists */}
        {activeAnalysis && activeMetrics && (
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#2563EB] dark:text-[#22D3EE]">
                  <span>Active Analysis Session</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#64748B] dark:text-slate-400 font-medium">
                    {PROJECT_TYPE_LABELS[activeAnalysis.projectType]}
                  </span>
                </div>
                <h3 className="text-base sm:text-lg font-bold text-[#10243A] dark:text-white truncate">
                  {activeProjectTitle || `${PROJECT_TYPE_LABELS[activeAnalysis.projectType]} Brief`}
                </h3>
                <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                  {activeAnalysis.clarity.score !== null
                    ? `${activeAnalysis.clarity.settledCount} of ${activeAnalysis.clarity.applicableCount} applicable checklist decisions settled`
                    : activeAnalysis.clarity.message}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  trailingIcon={ArrowRight}
                  onClick={() => onNavigate('analyse')}
                >
                  Open Brief Workspace
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  leadingIcon={ClipboardCheck}
                  onClick={() => onNavigate('radar')}
                >
                  Readiness Check
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#E2E8F0] dark:border-[#1E3A5F]">
              <div className="p-3.5 rounded-xl bg-[#F5F8FD] dark:bg-[#071A33]/70">
                <div className="text-xs text-[#64748B] dark:text-slate-400">Clarity Score</div>
                <div className="text-xl font-bold text-[#2563EB] dark:text-[#22D3EE] tabular-nums mt-1">
                  {activeAnalysis.clarity.score !== null ? `${activeAnalysis.clarity.score}%` : 'N/A'}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25">
                <div className="text-xs text-emerald-800 dark:text-emerald-300">Confirmed</div>
                <div className="text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1">
                  {activeMetrics.confirmed}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25">
                <div className="text-xs text-amber-800 dark:text-amber-300">Unclear Phrases</div>
                <div className="text-xl font-bold text-amber-700 dark:text-amber-400 tabular-nums mt-1">
                  {activeMetrics.unclear}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/25">
                <div className="text-xs text-rose-800 dark:text-rose-300">Critical Blockers</div>
                <div className="text-xl font-bold text-rose-700 dark:text-rose-400 tabular-nums mt-1">
                  {activeMetrics.openBlockers}
                </div>
              </div>
            </div>
          </Card>
        )}
      </section>

      {/* 4. Recent Activity */}
      <section className="space-y-3">
        <SectionHeader
          title="Recent Activity"
          subtitle="Recent saved projects and scope decision updates."
          actions={
            projects.length > 0 ? (
              <Button variant="outline" size="xs" onClick={() => onNavigate('projects')}>
                Manage Projects
              </Button>
            ) : undefined
          }
        />

        {projects.length === 0 && recentEvents.length === 0 ? (
          <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="w-9 h-9 rounded-xl bg-[#F5F8FD] dark:bg-[#071A33] border border-[#E2E8F0] dark:border-[#1E3A5F] flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4 text-[#64748B] dark:text-slate-400" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-[#10243A] dark:text-white">
                  No recent project activity yet
                </h3>
                <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5 max-w-xl">
                  Your activity stream updates automatically as you create briefs, clarify client gaps, or record client sign-offs.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button variant="primary" size="sm" onClick={onStartNewAnalysis}>
                Create Project Brief
              </Button>
              {!activeAnalysis && (
                <Button variant="outline" size="sm" onClick={onLoadSampleAndOpen}>
                  Try Sample Request
                </Button>
              )}
            </div>
          </Card>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Saved Projects List */}
            {projects.length > 0 && (
              <Card
                padded={false}
                className={`${recentEvents.length > 0 ? 'lg:col-span-7' : 'lg:col-span-12'} divide-y divide-[#E2E8F0] dark:divide-[#1E3A5F] overflow-hidden`}
              >
                {projects.slice(0, 4).map((p) => (
                  <div
                    key={p.id}
                    className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[#F5F8FD]/80 dark:hover:bg-[#13325C]/45 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <button
                        type="button"
                        onClick={() => onReopenProject(p)}
                        className="text-sm font-semibold text-[#10243A] dark:text-white hover:text-[#2563EB] dark:hover:text-[#38BDF8] truncate block text-left"
                      >
                        {p.title}
                      </button>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                        <Badge tone={STATUS_TONES[p.status]}>{STATUS_LABELS[p.status]}</Badge>
                        <span>{PROJECT_TYPE_LABELS[p.projectType]}</span>
                        <span aria-hidden="true">·</span>
                        <span>Updated {new Date(p.updatedAt).toLocaleDateString()}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs font-mono font-semibold text-[#2563EB] dark:text-[#22D3EE] tabular-nums">
                        {p.clarityScore !== null ? `${p.clarityScore}% clarity` : 'Unscored'}
                      </span>
                      <Button variant="outline" size="xs" onClick={() => onReopenProject(p)}>
                        Open
                      </Button>
                    </div>
                  </div>
                ))}
              </Card>
            )}

            {/* Recent Decision Events (only when active analysis has real recorded events) */}
            {recentEvents.length > 0 && (
              <Card
                padded={false}
                className={`${projects.length > 0 ? 'lg:col-span-5' : 'lg:col-span-12'} divide-y divide-[#E2E8F0] dark:divide-[#1E3A5F] overflow-hidden`}
              >
                <div className="px-5 py-3 bg-[#F5F8FD]/70 dark:bg-[#071A33]/50 flex items-center justify-between">
                  <span className="text-xs font-bold text-[#10243A] dark:text-white">
                    Recent Session Decisions
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('timeline')}
                    className="text-xs font-semibold text-[#2563EB] dark:text-[#38BDF8] hover:underline"
                  >
                    Project History
                  </button>
                </div>
                {recentEvents.map((ev) => (
                  <div key={ev.id} className="px-5 py-3 space-y-0.5">
                    <div className="text-xs font-semibold text-[#10243A] dark:text-white truncate">
                      {ev.description}
                    </div>
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400 tabular-nums capitalize">
                      {ev.actorType.replace('_', ' ')} · {new Date(ev.timestamp).toLocaleString()}
                    </div>
                  </div>
                ))}
              </Card>
            )}
          </div>
        )}
      </section>

      {/* 5. Feature Highlights */}
      <section id="feature-highlights" className="space-y-3 scroll-mt-20">
        <SectionHeader
          title="Platform Capabilities"
          subtitle="Four connected workflows designed to eliminate ambiguity before work begins."
        />

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[
            {
              title: 'Evidence Verification',
              description:
                'Every confirmed requirement stays anchored to verbatim client quotes and exact UTF-16 character offsets.',
              icon: FileSearch,
              cta: 'View Evidence & Sources',
              page: 'traceability' as WorkspacePageId,
            },
            {
              title: 'Readiness Check',
              description:
                'Surface missing checklist decisions, vague wording, and delivery blockers grouped by priority.',
              icon: CheckCircle2,
              cta: 'Open Readiness Check',
              page: 'radar' as WorkspacePageId,
            },
            {
              title: 'Scope Change Monitoring',
              description:
                'Compare follow-up client messages against your draft or client-approved baseline to catch silent drift.',
              icon: GitCompare,
              cta: 'Inspect Scope Changes',
              page: 'scope_drift' as WorkspacePageId,
            },
            {
              title: 'Client Sign-off',
              description:
                'Freeze versioned scope snapshots and share read-only review links for transparent client approval.',
              icon: ShieldCheck,
              cta: 'Open Client Sign-off',
              page: 'approvals' as WorkspacePageId,
            },
          ].map((feat) => {
            const Icon = feat.icon;
            return (
              <Card key={feat.title} className="flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <span className="w-9 h-9 rounded-xl bg-[#2563EB]/10 dark:bg-[#06B6D4]/15 text-[#2563EB] dark:text-[#22D3EE] flex items-center justify-center">
                    <Icon className="w-4.5 h-4.5" aria-hidden="true" />
                  </span>
                  <h3 className="text-sm font-bold text-[#10243A] dark:text-white">
                    {feat.title}
                  </h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
                    {feat.description}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate(feat.page)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] dark:text-[#38BDF8] hover:underline self-start"
                >
                  <span>{feat.cta}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </Card>
            );
          })}
        </div>
      </section>
    </div>
  );
};
