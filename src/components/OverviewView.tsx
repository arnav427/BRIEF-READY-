import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Cloud,
  FilePlus2,
  FileSearch,
  FileText,
  Laptop,
  Lock,
  MailCheck,
  Play,
  Settings,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import {
  calculateClarityScore,
  computeWorkspaceTimingStats,
  PROJECT_TYPE_LABELS,
  type AnalysisState,
  type ProjectStatus,
  type SavedProject,
  type UserProfile,
} from '../engine/core';
import { runSelfTestSuite, type SelfTestSuiteReport } from '../engine/selfTestCases';
import type { WorkspacePageId } from './AppShell';
import { OverviewLifecycleTimeline } from './OverviewLifecycleTimeline';
import { Button, Card, StatusBadge, type StatusBadgeType } from './ui';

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

const STATUS_BADGE_MAP: Record<ProjectStatus, StatusBadgeType> = {
  draft: 'needs_review',
  awaiting_clarification: 'unclear',
  ready_for_review: 'suggested',
  scope_confirmed: 'confirmed',
  archived: 'not_needed',
};

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Paste the request',
    detail: 'Start with a client email, brief, or chat thread.',
    icon: FileText,
  },
  {
    step: '02',
    title: 'Review what is confirmed, unclear and missing',
    detail: 'Inspect every requirement linked to its exact client quote.',
    icon: FileSearch,
  },
  {
    step: '03',
    title: 'Send questions and agree the scope',
    detail: 'Share clear client questions and lock approved scope versions.',
    icon: MailCheck,
  },
] as const;

function getClarityBarTone(score: number): string {
  if (score >= 80) return 'bg-emerald-600 dark:bg-emerald-400';
  if (score >= 55) return 'bg-[#2563EB] dark:bg-[#38BDF8]';
  return 'bg-amber-500 dark:bg-amber-400';
}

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
  const prefersReduced = useReducedMotion();
  const [selfTestReport, setSelfTestReport] = useState<SelfTestSuiteReport | null>(null);

  const resolvedUserName = (profile?.displayName || displayName || '').trim();
  const needsProfileName = isSignedIn && !resolvedUserName;

  const recentProjects = useMemo(() => {
    return [...projects]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 3);
  }, [projects]);

  const workspaceStats = useMemo(() => {
    const totalAssumptionsAvoided = projects.reduce((sum, p) => {
      const clarity = calculateClarityScore({
        projectType: p.projectType,
        requirements: p.requirements,
        questions: p.questions,
        naDecisions: p.naDecisions,
      });
      return (
        sum +
        (clarity.assumptionsAvoided ??
          Math.max(0, clarity.applicableCount - clarity.settledCount))
      );
    }, 0);

    const attentionCount = projects.filter(
      (p) => p.status === 'draft' || p.status === 'awaiting_clarification'
    ).length;

    const timingStats = computeWorkspaceTimingStats(projects, activeAnalysis);

    return {
      totalAssumptionsAvoided,
      attentionCount,
      timingStats,
    };
  }, [projects, activeAnalysis]);

  const handleRunSelfTest = () => {
    setSelfTestReport(runSelfTestSuite());
  };

  return (
    <div className="space-y-6">
      {/* 1. Executive Hero Section */}
      <motion.section
        id="explore-briefready"
        data-testid="explore-briefready-tab"
        aria-labelledby="home-hero-heading"
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        className="relative overflow-hidden rounded-2xl border border-[#1E3A5F] bg-gradient-to-br from-[#071A33] via-[#0B2545] to-[#0D2D56] text-white px-5 py-6 sm:px-7 sm:py-7 shadow-sm"
      >
        {/* Subtle restrained architectural sheen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 -right-24 w-80 h-80 rounded-full bg-[#2563EB]/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 left-1/3 w-72 h-72 rounded-full bg-[#06B6D4]/10 blur-3xl"
        />

        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="min-w-0 max-w-2xl space-y-3">
            <p className="text-xs font-semibold text-[#7DD3FC] tracking-normal">
              Make the scope clear before the work begins.
            </p>

            <h1
              id="home-hero-heading"
              className="text-2xl sm:text-[28px] lg:text-[32px] font-extrabold tracking-tight text-white leading-[1.18]"
            >
              Make every project start with clarity.
            </h1>

            <p className="text-sm text-slate-200/95 leading-relaxed max-w-xl">
              Turn client emails, briefs, and chat threads into evidence-backed project scopes
              with missing decisions surfaced before work begins.
            </p>

            {/* Quiet Account / Local Engine Status Strip */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-1 text-xs text-slate-200">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#BAE6FD]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" aria-hidden="true" />
                <span>
                  {isSignedIn
                    ? resolvedUserName
                      ? `${profile?.professionalRole || 'Workspace'} · ${resolvedUserName}`
                      : `${profile?.professionalRole || 'Workspace'} · Cloud sync active`
                    : 'Local browser engine · No account required'}
                </span>
              </span>

              {needsProfileName && (
                <button
                  type="button"
                  onClick={() => onNavigate('privacy')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[32px] rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7DD3FC] focus-visible:ring-offset-2 focus-visible:ring-offset-[#071A33] cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Add your name</span>
                </button>
              )}

              {!isSignedIn && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex items-center gap-1.5 rounded-md text-xs font-semibold text-[#E0F2FE] underline underline-offset-4 decoration-[#38BDF8]/70 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7DD3FC] focus-visible:ring-offset-2 focus-visible:ring-offset-[#071A33] cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Sign in to sync</span>
                </button>
              )}
            </div>
          </div>

          {/* Primary & Secondary Actions */}
          <div className="relative flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onStartNewAnalysis}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] text-white shadow-sm hover:brightness-110 active:brightness-95 transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7DD3FC] focus-visible:ring-offset-2 focus-visible:ring-offset-[#071A33] cursor-pointer"
            >
              <FilePlus2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Create project brief</span>
            </button>

            <button
              type="button"
              onClick={onLoadSampleAndOpen}
              className="inline-flex flex-wrap items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold rounded-xl border border-white/20 bg-white/[0.06] text-slate-100 hover:text-white hover:bg-white/[0.12] hover:border-white/30 transition-colors sm:whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7DD3FC] focus-visible:ring-offset-2 focus-visible:ring-offset-[#071A33] cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" aria-hidden="true" />
              <span>Try a sample request</span>
              <span className="font-normal text-[#BAE6FD]">(example text)</span>
            </button>
          </div>
        </div>
      </motion.section>

      {/* 2. Connected Three-Step Workflow */}
      <section aria-label="How BriefReady works">
        <ol className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
          {WORKFLOW_STEPS.map((item, idx) => {
            const StepIcon = item.icon;
            const hasNext = idx < WORKFLOW_STEPS.length - 1;
            return (
              <li key={item.step} className="relative flex">
                <div className="flex-1 rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-3 transition-colors hover:border-[#2563EB]/35 dark:hover:border-[#3B82F6]/45">
                  <div className="flex items-center justify-between gap-2">
                    <span className="w-9 h-9 rounded-xl bg-[#EFF6FF] dark:bg-[#13325C] text-[#2563EB] dark:text-[#38BDF8] flex items-center justify-center shrink-0">
                      <StepIcon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <span className="text-xs font-mono font-semibold text-[#475569] dark:text-slate-400 tabular-nums">
                      Step {item.step}
                    </span>
                  </div>

                  <div className="space-y-1 min-w-0">
                    <h2 className="text-sm font-bold text-[#071A33] dark:text-white leading-snug">
                      {item.title}
                    </h2>
                    <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
                      {item.detail}
                    </p>
                  </div>
                </div>

                {/* Desktop sequence connector between cards */}
                {hasNext && (
                  <span
                    aria-hidden="true"
                    className="hidden md:flex items-center justify-center absolute top-1/2 -right-3.5 -translate-y-1/2 z-10 w-6 h-6 rounded-full bg-[#F5F8FD] dark:bg-[#071A33] border border-[#CBD5E1] dark:border-[#1E3A5F] text-[#2563EB] dark:text-[#38BDF8] shadow-2xs"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      {/* 3. Recent Projects & 4. Verification & Privacy */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Recent Projects / Continue Strip (7 cols) */}
        <Card
          data-testid="home-continue-strip"
          padded={false}
          className="lg:col-span-7 flex flex-col overflow-hidden"
        >
          <div className="px-5 py-4 sm:px-6 sm:py-5 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <h2 className="text-base font-bold text-[#071A33] dark:text-white tracking-tight">
                Continue where you left off
              </h2>
              <p className="text-xs text-[#475569] dark:text-slate-300">
                {recentProjects.length > 0
                  ? workspaceStats.attentionCount > 0
                    ? `Most recently updated briefs · ${workspaceStats.attentionCount} ${
                        workspaceStats.attentionCount === 1 ? 'project needs' : 'projects need'
                      } clarification or review.`
                    : 'Pick up one of your most recently updated saved projects.'
                  : 'Your recent saved projects will appear here.'}
              </p>
            </div>
            {projects.length > 0 && (
              <Button
                variant="ghost"
                size="xs"
                trailingIcon={ArrowRight}
                onClick={() => onNavigate('projects')}
                className="min-h-[34px]"
              >
                All projects
              </Button>
            )}
          </div>

          {recentProjects.length > 0 ? (
            <ul
              aria-label="Recent saved projects"
              className="divide-y divide-[#E2E8F0] dark:divide-[#1E3A5F] border-t border-[#E2E8F0] dark:border-[#1E3A5F] flex-1"
            >
              {recentProjects.map((project) => (
                <li
                  key={project.id}
                  className="px-5 py-3.5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F5F8FD]/75 dark:hover:bg-[#13325C]/35 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span
                        title={project.title}
                        className="text-sm font-semibold text-[#071A33] dark:text-white truncate max-w-full"
                      >
                        {project.title}
                      </span>
                      <StatusBadge
                        status={STATUS_BADGE_MAP[project.status]}
                        label={STATUS_LABELS[project.status]}
                        className="shrink-0"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#475569] dark:text-slate-300 tabular-nums">
                      <span>{PROJECT_TYPE_LABELS[project.projectType]}</span>
                      <span aria-hidden="true">·</span>
                      <span>Updated {new Date(project.updatedAt).toLocaleDateString()}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                    <div className="flex flex-col items-start sm:items-end gap-1 min-w-[84px]">
                      <span className="text-xs font-semibold text-[#071A33] dark:text-slate-100 tabular-nums">
                        {project.clarityScore !== null ? `${project.clarityScore}% clarity` : 'Unscored'}
                      </span>
                      {project.clarityScore !== null && (
                        <div
                          aria-hidden="true"
                          className="w-20 h-1.5 rounded-full bg-[#E2E8F0] dark:bg-[#1E3A5F] overflow-hidden"
                        >
                          <div
                            className={`h-full rounded-full ${getClarityBarTone(project.clarityScore)}`}
                            style={{ width: `${Math.max(4, Math.min(100, project.clarityScore))}%` }}
                          />
                        </div>
                      )}
                    </div>

                    <Button
                      variant="outline"
                      size="xs"
                      trailingIcon={ArrowRight}
                      onClick={() => onReopenProject(project)}
                      aria-label={`Continue ${project.title}`}
                      className="min-h-[36px] cursor-pointer"
                    >
                      Continue
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : activeAnalysis ? (
            <div className="px-5 pb-5 sm:px-6 sm:pb-6 pt-4 border-t border-[#E2E8F0] dark:border-[#1E3A5F] flex-1 flex flex-col justify-center">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <div className="text-xs font-medium text-[#2563EB] dark:text-[#38BDF8]">
                    Active unsaved session
                  </div>
                  <div
                    title={activeProjectTitle || `${PROJECT_TYPE_LABELS[activeAnalysis.projectType]} Brief`}
                    className="text-sm font-bold text-[#071A33] dark:text-white truncate"
                  >
                    {activeProjectTitle || `${PROJECT_TYPE_LABELS[activeAnalysis.projectType]} Brief`}
                  </div>
                  <div className="text-xs text-[#475569] dark:text-slate-300 tabular-nums">
                    {activeAnalysis.clarity.score !== null
                      ? `${activeAnalysis.clarity.score}% clarity · ${activeAnalysis.clarity.settledCount}/${activeAnalysis.clarity.applicableCount} decisions settled`
                      : activeAnalysis.clarity.message}
                  </div>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  trailingIcon={ArrowRight}
                  onClick={() => onNavigate('analyse')}
                  className="min-h-[40px] cursor-pointer"
                >
                  Continue
                </Button>
              </div>
            </div>
          ) : (
            <div
              data-testid="home-empty-continue"
              className="px-5 py-7 sm:px-6 sm:py-8 border-t border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F8FAFC]/70 dark:bg-[#071A33]/35 flex-1 flex flex-col items-start justify-center gap-4"
            >
              <div className="flex items-start gap-3.5 max-w-lg">
                <span className="w-10 h-10 rounded-xl bg-[#EFF6FF] dark:bg-[#13325C] text-[#2563EB] dark:text-[#38BDF8] flex items-center justify-center shrink-0">
                  <FilePlus2 className="w-5 h-5" aria-hidden="true" />
                </span>
                <div className="space-y-1 min-w-0">
                  <p className="text-sm font-bold text-[#071A33] dark:text-white">
                    Your workspace is ready. Analyse your first request.
                  </p>
                  <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
                    Paste a client email, message, or brief to extract confirmed requirements,
                    spot missing decisions, and save your first project.
                  </p>
                </div>
              </div>
              <Button
                variant="primary"
                size="sm"
                leadingIcon={FilePlus2}
                onClick={onStartNewAnalysis}
                className="min-h-[40px] cursor-pointer"
              >
                Create project brief
              </Button>
            </div>
          )}
        </Card>

        {/* Verification & Privacy Panel (5 cols) */}
        <Card
          padded={false}
          className="lg:col-span-5 flex flex-col justify-between overflow-hidden"
        >
          <div className="px-5 py-4 sm:px-6 sm:py-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <h2 className="text-base font-bold text-[#071A33] dark:text-white tracking-tight">
                  Verification &amp; privacy
                </h2>
                <p className="text-xs text-[#475569] dark:text-slate-300">
                  Built for deterministic clarity with explicit consent controls.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('privacy')}
                aria-label="Open Settings & Privacy"
                className="inline-flex items-center gap-1 px-2 py-1 min-h-[32px] text-xs font-semibold text-[#475569] dark:text-slate-300 hover:text-[#2563EB] dark:hover:text-[#38BDF8] rounded-lg hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors shrink-0 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Settings</span>
              </button>
            </div>

            {/* Truthful Trust & Privacy Architecture */}
            <ul className="space-y-2.5 text-xs text-[#334155] dark:text-slate-200">
              <li className="flex items-start gap-2.5">
                <Laptop
                  className="w-4 h-4 text-[#2563EB] dark:text-[#38BDF8] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span className="leading-snug">
                  <strong className="font-semibold text-[#071A33] dark:text-white">
                    Local deterministic engine:
                  </strong>{' '}
                  Analysis runs locally in your browser without sending text externally.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Cloud
                  className="w-4 h-4 text-[#2563EB] dark:text-[#38BDF8] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span className="leading-snug">
                  <strong className="font-semibold text-[#071A33] dark:text-white">
                    Cloud sync:
                  </strong>{' '}
                  {isSignedIn
                    ? 'Active on your signed-in account for saved projects.'
                    : 'Requires signing in to save and sync projects across devices.'}
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Lock
                  className="w-4 h-4 text-[#2563EB] dark:text-[#38BDF8] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span className="leading-snug">
                  <strong className="font-semibold text-[#071A33] dark:text-white">
                    Optional AI assistance:
                  </strong>{' '}
                  Off by default and requires explicit consent before transmitting text.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <ShieldCheck
                  className="w-4 h-4 text-[#2563EB] dark:text-[#38BDF8] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span className="leading-snug">
                  <strong className="font-semibold text-[#071A33] dark:text-white">
                    Evidence verification:
                  </strong>{' '}
                  Checks every extracted claim against verbatim client quotes to prevent unsupported AI claims.
                </span>
              </li>
            </ul>

            {/* Real Workspace Metrics (Hairline-separated, zero nested cards) */}
            <div className="pt-3.5 border-t border-[#E2E8F0] dark:border-[#1E3A5F] space-y-2">
              {projects.length > 0 && (
                <div
                  data-testid="home-assumptions-avoided"
                  className="flex items-center gap-2 text-xs font-semibold text-[#047857] dark:text-emerald-300 tabular-nums"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {workspaceStats.totalAssumptionsAvoided}{' '}
                    {workspaceStats.totalAssumptionsAvoided === 1
                      ? 'assumption avoided'
                      : 'assumptions avoided'}{' '}
                    across {projects.length} saved {projects.length === 1 ? 'project' : 'projects'}
                  </span>
                </div>
              )}

              <div
                data-testid="overview-timing-stats"
                className="flex items-start gap-2 text-xs text-[#475569] dark:text-slate-300 tabular-nums"
              >
                <Clock className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                {workspaceStats.timingStats.hasData ? (
                  <div className="font-medium text-[#10243A] dark:text-slate-200 leading-snug">
                    {workspaceStats.timingStats.avgAnalysisDurationMs !== null
                      ? `Avg analysis: ${(workspaceStats.timingStats.avgAnalysisDurationMs / 1000).toFixed(1)}s (${workspaceStats.timingStats.measuredCount} run${workspaceStats.timingStats.measuredCount === 1 ? '' : 's'})`
                      : 'Avg analysis: No data yet'}
                    {' · '}
                    {workspaceStats.timingStats.avgManualEstimateMinutes !== null
                      ? `Your manual estimate avg: ${Math.round(workspaceStats.timingStats.avgManualEstimateMinutes)} min (${workspaceStats.timingStats.manualEstimateCount} logged)`
                      : 'Manual baseline: Not logged yet'}
                  </div>
                ) : (
                  <span>Analysis timing: No data yet</span>
                )}
              </div>
            </div>
          </div>

          {/* Compact System Health / Diagnostics Footer */}
          <div className="px-5 py-3 sm:px-6 border-t border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F8FAFC]/80 dark:bg-[#071A33]/45 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-[#475569] dark:text-slate-400">
                Engine diagnostics
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                leadingIcon={Play}
                onClick={handleRunSelfTest}
                className="min-h-[32px] cursor-pointer"
              >
                Run self-test
              </Button>
            </div>

            <div role="status" aria-live="polite" className="min-w-0">
              {selfTestReport && (
                <span
                  data-testid="home-self-test-result"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#047857] dark:text-emerald-300 tabular-nums"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {selfTestReport.passedCount} of {selfTestReport.totalCount} checks passed (
                    {selfTestReport.totalElapsedMs} ms)
                  </span>
                </span>
              )}
            </div>
          </div>
        </Card>
      </div>

      {/* 5. Interactive Project Lifecycle Timeline */}
      <OverviewLifecycleTimeline
        activeAnalysis={activeAnalysis}
        activeProjectTitle={activeProjectTitle}
        projects={projects}
        onNavigate={onNavigate}
        onStartNewAnalysis={onStartNewAnalysis}
        onLoadSampleAndOpen={onLoadSampleAndOpen}
        onReopenProject={onReopenProject}
      />
    </div>
  );
};
