import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Cloud,
  Code2,
  Cpu,
  FilePlus2,
  FileText,
  FolderKanban,
  Gauge,
  History,
  Lock,
  Megaphone,
  Monitor,
  Palette,
  PlusCircle,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  computeWorkspaceTimingStats,
  PROJECT_TYPE_LABELS,
  type AnalysisState,
  type ProjectStatus,
  type ProjectType,
  type SavedProject,
  type UserProfile,
} from '../engine/core';
import { runSelfTestSuite, type SelfTestSuiteReport } from '../engine/selfTestCases';
import type { WorkspacePageId } from './AppShell';
import { HeroShieldIllustration } from './HeroShieldIllustration';
import { OverviewLifecycleTimeline } from './OverviewLifecycleTimeline';
import { Button, Card, ClarityRing, StatusBadge, type StatusBadgeType } from './ui';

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
    step: '1',
    title: 'Paste the request',
    detail: 'Start with a client email, brief, or chat thread.',
    icon: FileText,
  },
  {
    step: '2',
    title: 'Review what is confirmed, unclear and missing',
    detail: 'Inspect every requirement linked to its exact client quote.',
    icon: Search,
  },
  {
    step: '3',
    title: 'Send questions and agree the scope',
    detail: 'Share clear client questions and lock approved scope versions.',
    icon: Send,
  },
] as const;

function getProjectCategoryVisual(type: ProjectType): {
  icon: React.ComponentType<{ className?: string }>;
  containerClass: string;
} {
  switch (type) {
    case 'website':
      return {
        icon: Monitor,
        containerClass:
          'bg-[#EFF6FF] dark:bg-[#13325C] text-[#2563EB] dark:text-[#60A5FA]',
      };
    case 'mobile_app':
      return {
        icon: Smartphone,
        containerClass:
          'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300',
      };
    case 'digital_marketing':
      return {
        icon: Megaphone,
        containerClass:
          'bg-fuchsia-50 dark:bg-fuchsia-950/60 text-fuchsia-600 dark:text-fuchsia-300',
      };
    case 'design_branding':
    case 'video_content':
      return {
        icon: Palette,
        containerClass:
          'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-300',
      };
    case 'software':
      return {
        icon: Code2,
        containerClass:
          'bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300',
      };
    default:
      return {
        icon: FileText,
        containerClass:
          'bg-slate-100 dark:bg-[#13325C] text-[#475569] dark:text-slate-300',
      };
  }
}

function formatRelativeDate(isoDate: string): string {
  const timestamp = new Date(isoDate).getTime();
  if (Number.isNaN(timestamp)) return 'Recently';
  const diffMs = Date.now() - timestamp;
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  if (diffHours < 1) return 'Just now';
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(timestamp).toLocaleDateString();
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

  const attentionCount = useMemo(
    () =>
      projects.filter(
        (p) => p.status === 'draft' || p.status === 'awaiting_clarification'
      ).length,
    [projects]
  );

  const timingStats = useMemo(
    () => computeWorkspaceTimingStats(projects, activeAnalysis),
    [projects, activeAnalysis]
  );

  const workspaceMetrics = useMemo(() => {
    const scoredProjects = projects.filter(
      (p): p is SavedProject & { clarityScore: number } =>
        typeof p.clarityScore === 'number' && !Number.isNaN(p.clarityScore)
    );
    const avgClarity =
      scoredProjects.length > 0
        ? Math.round(
            scoredProjects.reduce((sum, p) => sum + p.clarityScore, 0) / scoredProjects.length
          )
        : activeAnalysis?.clarity.score ?? null;

    const projectScopeGaps = projects.reduce((sum, p) => {
      const openQuestions = p.questions.filter((q) => q.status === 'open').length;
      const unclearReqs = p.requirements.filter(
        (r) => !r.dismissed && r.classification === 'unclear'
      ).length;
      return sum + openQuestions + unclearReqs;
    }, 0);
    const activeSessionGaps =
      projects.length === 0 && activeAnalysis
        ? activeAnalysis.questions.filter((q) => q.status === 'open').length +
          activeAnalysis.requirements.filter(
            (r) => !r.dismissed && r.classification === 'unclear'
          ).length
        : 0;
    const totalScopeGaps = projectScopeGaps + activeSessionGaps;

    const awaitingClientReviews =
      projects.reduce(
        (sum, p) =>
          sum +
          (p.reviewRequests ?? []).filter((r) => r.status === 'awaiting_client_review').length,
        0
      ) +
      (projects.length === 0 && activeAnalysis
        ? (activeAnalysis.reviewRequests ?? []).filter(
            (r) => r.status === 'awaiting_client_review'
          ).length
        : 0);

    const totalHistoryEntries =
      projects.reduce((sum, p) => sum + (p.clarityHistory?.length ?? 0), 0) +
      (projects.length === 0 && activeAnalysis
        ? activeAnalysis.decisionEvents?.length ?? 0
        : 0);

    const settledClarifications = projects.reduce(
      (sum, p) => sum + p.questions.filter((q) => q.status === 'answered').length,
      0
    );

    const claritySparkPoints = scoredProjects
      .slice(0, 6)
      .reverse()
      .map((p) => p.clarityScore);

    return {
      projectCount: projects.length,
      avgClarity,
      totalScopeGaps,
      awaitingClientReviews,
      totalHistoryEntries,
      settledClarifications,
      claritySparkPoints,
    };
  }, [projects, activeAnalysis]);

  const handleRunSelfTest = () => {
    const report = runSelfTestSuite();
    setSelfTestReport(report);
  };

  return (
    <div className="space-y-5">
      {/* 1. Premium Deep-Navy Hero Section */}
      <motion.section
        id="explore-briefready"
        data-testid="explore-briefready-tab"
        aria-labelledby="home-hero-heading"
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        className="relative overflow-hidden rounded-2xl border border-[#1E3A5F] bg-gradient-to-br from-[#06152B] via-[#0A2246] to-[#0E3163] text-white px-6 py-7 sm:px-8 sm:py-8 lg:px-10 lg:py-9 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_12px_30px_-14px_rgba(7,26,51,0.55)]"
      >
        {/* Ambient radial highlight & delicate blueprint grid */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_68%_45%,rgba(37,99,235,0.3),transparent_58%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(148,163,184,0.06)_1px,transparent_1px),linear-gradient(to_bottom,rgba(148,163,184,0.06)_1px,transparent_1px)] bg-[size:30px_30px] [mask-image:radial-gradient(ellipse_75%_85%_at_70%_40%,#000_20%,transparent_100%)]"
        />

        <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Left Narrative + Trust Indicators */}
          <div className="lg:col-span-7 xl:col-span-6 space-y-3.5 min-w-0">
            <h1
              id="home-hero-heading"
              aria-label="Make every project start with clarity."
              className="font-display text-[26px] sm:text-[32px] xl:text-[36px] font-bold tracking-[-0.025em] text-white leading-[1.14] [text-wrap:balance]"
            >
              Make every project start with{' '}
              <span className="text-[#38BDF8]">clarity.</span>
            </h1>

            <p className="text-sm sm:text-[15px] text-slate-200/90 leading-[1.6] max-w-[52ch]">
              Turn messy client emails or chat threads into evidence-backed briefs with missing
              decisions surfaced before work begins.
            </p>

            {/* Three inline trust indicators */}
            <div className="pt-1 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-200/90">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <ShieldCheck className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" aria-hidden="true" />
                <span>Local browser engine</span>
              </span>
              <span aria-hidden="true" className="hidden xl:inline text-white/20">
                |
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Lock className="w-3.5 h-3.5 text-[#7DD3FC] shrink-0" aria-hidden="true" />
                <span>{isSignedIn ? 'Cloud sync active' : 'No account required'}</span>
              </span>
              <span aria-hidden="true" className="hidden xl:inline text-white/20">
                |
              </span>

              {!isSignedIn ? (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex items-center gap-1.5 font-semibold text-[#60A5FA] hover:text-[#93C5FD] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7DD3FC] rounded cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Sign in to sync projects</span>
                </button>
              ) : needsProfileName ? (
                <button
                  type="button"
                  onClick={() => onNavigate('privacy')}
                  className="inline-flex items-center gap-1.5 font-semibold text-[#7DD3FC] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7DD3FC] rounded cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Add your name</span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-medium text-[#BAE6FD]">
                  <UserCheck className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" aria-hidden="true" />
                  <span>
                    {profile?.professionalRole
                      ? `${profile.professionalRole} · ${resolvedUserName}`
                      : resolvedUserName}
                  </span>
                </span>
              )}
            </div>
          </div>

          {/* Center-Right Original SVG Shield Illustration */}
          <div className="hidden xl:flex xl:col-span-3 items-center justify-center">
            <HeroShieldIllustration className="w-full max-w-[235px] h-auto select-none" />
          </div>

          {/* Right Stacked Primary & Secondary Action Buttons */}
          <div className="lg:col-span-5 xl:col-span-3 flex flex-col sm:flex-row lg:flex-col gap-3 lg:justify-self-end w-full lg:max-w-[265px]">
            <button
              type="button"
              onClick={onStartNewAnalysis}
              className="group w-full inline-flex items-center justify-center gap-2.5 px-5 py-3.5 min-h-[48px] text-sm font-semibold rounded-xl bg-gradient-to-r from-[#2563EB] to-[#3B82F6] hover:from-[#1D4ED8] hover:to-[#2563EB] active:from-[#1E40AF] active:to-[#1D4ED8] text-white shadow-[0_1px_2px_rgba(0,0,0,0.28),0_10px_24px_-6px_rgba(37,99,235,0.65)] transition-all duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7DD3FC] focus-visible:ring-offset-2 focus-visible:ring-offset-[#071A33] cursor-pointer"
            >
              <PlusCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Create project brief</span>
            </button>

            <button
              type="button"
              onClick={onLoadSampleAndOpen}
              className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-2.5 min-h-[52px] text-sm font-semibold rounded-xl border border-white/20 bg-[#0A1E3D]/70 hover:bg-[#102C57]/85 hover:border-white/35 active:bg-[#14376B] text-white transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7DD3FC] focus-visible:ring-offset-2 focus-visible:ring-offset-[#071A33] cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-[#7DD3FC] shrink-0" aria-hidden="true" />
              <span className="flex flex-col items-start leading-tight text-left">
                <span className="whitespace-nowrap">Try a sample request</span>
                <span className="text-[11px] font-normal text-[#93C5FD]">(example text)</span>
              </span>
            </button>
          </div>
        </div>
      </motion.section>

      {/* 2. Three Connected Workflow Cards */}
      <section aria-label="How BriefReady works">
        <ol className="grid grid-cols-1 md:grid-cols-3 gap-4 lg:gap-5 items-stretch">
          {WORKFLOW_STEPS.map((item, idx) => {
            const StepIcon = item.icon;
            const hasNext = idx < WORKFLOW_STEPS.length - 1;
            return (
              <li key={item.step} className="relative flex">
                <div className="flex-1 rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] p-5 shadow-[0_1px_2px_rgba(16,33,61,0.04),0_6px_18px_-8px_rgba(16,33,61,0.08)] flex items-start gap-3.5 transition-colors hover:border-[#2563EB]/35 dark:hover:border-[#3B82F6]/45">
                  <div className="flex items-start gap-2 shrink-0">
                    <span className="w-6 h-6 rounded-md bg-[#EFF6FF] dark:bg-[#13325C] text-[#2563EB] dark:text-[#60A5FA] text-xs font-bold flex items-center justify-center tabular-nums">
                      {item.step}
                    </span>
                    <span className="w-11 h-11 rounded-full bg-gradient-to-br from-[#2563EB] to-[#3B82F6] text-white flex items-center justify-center shadow-[0_6px_14px_-4px_rgba(37,99,235,0.45)] shrink-0 mt-0.5">
                      <StepIcon className="w-5 h-5" aria-hidden="true" />
                    </span>
                  </div>

                  <div className="space-y-1 min-w-0 pt-0.5">
                    <h2 className="text-sm font-bold text-[#10213D] dark:text-white leading-snug">
                      {item.title}
                    </h2>
                    <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
                      {item.detail}
                    </p>
                  </div>
                </div>

                {/* Desktop dashed arrow connector between workflow cards */}
                {hasNext && (
                  <div
                    aria-hidden="true"
                    className="hidden md:flex items-center justify-center absolute top-1/2 -right-4 lg:-right-4.5 -translate-y-1/2 z-10 w-7"
                  >
                    <svg viewBox="0 0 28 12" className="w-7 h-3 text-[#94A3B8] dark:text-slate-500">
                      <line
                        x1="0"
                        y1="6"
                        x2="21"
                        y2="6"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeDasharray="3 3"
                      />
                      <path
                        d="M19 2.5 L24 6 L19 9.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      {/* 3. Two-Column Middle Row: Recent Projects (Left) + Verification & Privacy (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left Column: Continue where you left off */}
        <Card
          data-testid="home-continue-strip"
          padded={false}
          className="lg:col-span-7 flex flex-col overflow-hidden"
        >
          <div className="px-5 py-4 sm:px-6 sm:py-5 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <h2 className="text-[15px] sm:text-base font-bold text-[#10213D] dark:text-white tracking-tight">
                Continue where you left off
              </h2>
              <p className="text-xs text-[#475569] dark:text-slate-300">
                {recentProjects.length > 0
                  ? attentionCount > 0
                    ? `Most recently updated briefs · ${attentionCount} ${
                        attentionCount === 1 ? 'project needs' : 'projects need'
                      } clarification or review.`
                    : 'Your recent saved projects.'
                  : 'Your recent saved projects will appear here.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('projects')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:text-[#1D4ED8] dark:hover:text-[#93C5FD] transition-colors min-h-[32px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
            >
              <span>View all projects</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {recentProjects.length > 0 ? (
            <ul
              aria-label="Recent saved projects"
              className="divide-y divide-[#E2E8F0] dark:divide-[#1E3A5F] border-t border-[#E2E8F0] dark:border-[#1E3A5F] flex-1"
            >
              {recentProjects.map((project) => {
                const { icon: CategoryIcon, containerClass } = getProjectCategoryVisual(
                  project.projectType
                );
                return (
                  <li
                    key={project.id}
                    className="px-5 py-3.5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F5F8FD]/80 dark:hover:bg-[#13325C]/35 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${containerClass}`}
                      >
                        <CategoryIcon className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span
                            title={project.title}
                            className="text-sm font-semibold text-[#10213D] dark:text-white truncate max-w-full"
                          >
                            {project.title}
                          </span>
                          <StatusBadge
                            status={STATUS_BADGE_MAP[project.status]}
                            label={STATUS_LABELS[project.status]}
                            className="shrink-0"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569] dark:text-slate-300 tabular-nums">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F1F5F9] dark:bg-[#13325C] text-[11px] font-medium text-[#475569] dark:text-slate-200">
                            {PROJECT_TYPE_LABELS[project.projectType]}
                          </span>
                          <span>Updated {formatRelativeDate(project.updatedAt)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3.5 shrink-0">
                      <ClarityRing score={project.clarityScore} size={40} strokeWidth={3.5} />

                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => onReopenProject(project)}
                        aria-label={`Continue ${project.title}`}
                        className="min-h-[34px] text-[#2563EB] dark:text-[#60A5FA] border-[#CBD5E1] dark:border-[#1E3A5F] hover:bg-[#EFF6FF] dark:hover:bg-[#13325C] cursor-pointer"
                      >
                        Continue
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : activeAnalysis ? (
            <div className="px-5 py-5 sm:px-6 border-t border-[#E2E8F0] dark:border-[#1E3A5F] flex-1 flex flex-col justify-center">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <ClarityRing score={activeAnalysis.clarity.score} size={44} strokeWidth={4} />
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">
                      Active unsaved session
                    </div>
                    <div
                      title={
                        activeProjectTitle ||
                        `${PROJECT_TYPE_LABELS[activeAnalysis.projectType]} Brief`
                      }
                      className="text-sm font-bold text-[#10213D] dark:text-white truncate"
                    >
                      {activeProjectTitle ||
                        `${PROJECT_TYPE_LABELS[activeAnalysis.projectType]} Brief`}
                    </div>
                    <div className="text-xs text-[#475569] dark:text-slate-300 tabular-nums">
                      {activeAnalysis.clarity.score !== null
                        ? `${activeAnalysis.clarity.score}% clarity · ${activeAnalysis.clarity.settledCount}/${activeAnalysis.clarity.applicableCount} decisions settled`
                        : activeAnalysis.clarity.message}
                    </div>
                  </div>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  trailingIcon={ArrowRight}
                  onClick={() => onNavigate('analyse')}
                  className="min-h-[38px] cursor-pointer"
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
                <span className="w-10 h-10 rounded-xl bg-[#EFF6FF] dark:bg-[#13325C] text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
                  <FilePlus2 className="w-5 h-5" aria-hidden="true" />
                </span>
                <div className="space-y-1 min-w-0">
                  <p className="text-sm font-bold text-[#10213D] dark:text-white">
                    Your workspace is ready. Analyse your first request.
                  </p>
                  <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
                    Paste a client email, message, or brief to extract confirmed requirements, spot
                    missing decisions, and save your first project.
                  </p>
                </div>
              </div>
              <Button
                variant="primary"
                size="sm"
                leadingIcon={FilePlus2}
                onClick={onStartNewAnalysis}
                className="min-h-[38px] cursor-pointer"
              >
                Create project brief
              </Button>
            </div>
          )}

          <div
            data-testid="overview-timing-stats"
            className="px-5 py-2.5 sm:px-6 border-t border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F8FAFC]/70 dark:bg-[#071A33]/35 flex items-center gap-2 text-xs text-[#475569] dark:text-slate-300 tabular-nums"
          >
            <Clock className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 shrink-0" aria-hidden="true" />
            {timingStats.hasData ? (
              <span className="font-medium text-[#10213D] dark:text-slate-200 leading-snug">
                {timingStats.avgAnalysisDurationMs !== null
                  ? `Avg analysis: ${(timingStats.avgAnalysisDurationMs / 1000).toFixed(1)}s (${timingStats.measuredCount} run${timingStats.measuredCount === 1 ? '' : 's'})`
                  : 'Avg analysis: No data yet'}
                {' · '}
                {timingStats.avgManualEstimateMinutes !== null
                  ? `Your manual estimate avg: ${Math.round(timingStats.avgManualEstimateMinutes)} min (${timingStats.manualEstimateCount} logged)`
                  : 'Manual baseline: Not logged yet'}
              </span>
            ) : (
              <span>Analysis timing: No data yet</span>
            )}
          </div>
        </Card>

        {/* Right Column: Verification & Privacy Status Panel */}
        <Card
          data-testid="home-verification-privacy"
          padded={false}
          className="lg:col-span-5 flex flex-col justify-between overflow-hidden"
        >
          <div className="px-5 py-4 sm:px-6 sm:py-5 space-y-4">
            <div className="flex items-start gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-[#EFF6FF] dark:bg-[#13325C] text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center shrink-0 mt-0.5">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="space-y-0.5 min-w-0">
                <h2 className="text-[15px] sm:text-base font-bold text-[#10213D] dark:text-white tracking-tight">
                  Verification &amp; privacy
                </h2>
                <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
                  Local browser analysis keeps your text on-device unless you turn on cloud sync or
                  AI assist.
                </p>
              </div>
            </div>

            <ul className="divide-y divide-[#F1F5F9] dark:divide-[#1E3A5F]/70 border-t border-[#E2E8F0] dark:border-[#1E3A5F]">
              <li className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-2 text-[#10213D] dark:text-slate-200 font-medium">
                  <Cpu className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 shrink-0" aria-hidden="true" />
                  <span>Local engine</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-500/30">
                  Active
                </span>
              </li>

              <li className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-2 text-[#10213D] dark:text-slate-200 font-medium">
                  <Cloud className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 shrink-0" aria-hidden="true" />
                  <span>Cloud sync</span>
                </span>
                {isSignedIn ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-500/30">
                    Active
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-[#13325C] text-[#475569] dark:text-slate-300 border border-[#E2E8F0] dark:border-[#1E3A5F]">
                    Optional
                  </span>
                )}
              </li>

              <li className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-2 text-[#10213D] dark:text-slate-200 font-medium">
                  <Sparkles className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 shrink-0" aria-hidden="true" />
                  <span>AI assistance</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-[#13325C] text-[#475569] dark:text-slate-300 border border-[#E2E8F0] dark:border-[#1E3A5F]">
                  Optional
                </span>
              </li>

              <li className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-2 text-[#10213D] dark:text-slate-200 font-medium">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 shrink-0" aria-hidden="true" />
                  <span>Evidence verification</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-500/30">
                  Active
                </span>
              </li>
            </ul>

            {projects.length > 0 && (
              <p
                data-testid="home-assumptions-avoided"
                className="text-xs text-[#475569] dark:text-slate-300 pt-1 tabular-nums"
              >
                {workspaceMetrics.settledClarifications > 0
                  ? `${workspaceMetrics.settledClarifications} client clarification${workspaceMetrics.settledClarifications === 1 ? '' : 's'} resolved across ${projects.length} saved project${projects.length === 1 ? '' : 's'}.`
                  : `${projects.length} saved project${projects.length === 1 ? '' : 's'} tracked with evidence-linked scope verification.`}
              </p>
            )}
          </div>

          <div className="px-5 py-3.5 sm:px-6 border-t border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F8FAFC]/70 dark:bg-[#071A33]/35 flex flex-wrap items-center justify-between gap-3">
            <Button
              type="button"
              variant="outline"
              size="xs"
              leadingIcon={Activity}
              data-testid="home-run-self-test-btn"
              onClick={handleRunSelfTest}
              className="min-h-[34px] text-[#2563EB] dark:text-[#60A5FA] border-[#CBD5E1] dark:border-[#1E3A5F] hover:bg-[#EFF6FF] dark:hover:bg-[#13325C] cursor-pointer"
            >
              {selfTestReport ? 'Re-run self-test' : 'Run self-test'}
            </Button>

            {selfTestReport ? (
              <span
                data-testid="home-self-test-result"
                className={`inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums ${
                  selfTestReport.failedCount === 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-300'
                }`}
              >
                {selfTestReport.failedCount === 0 ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {selfTestReport.passedCount} / {selfTestReport.totalCount} checks passed
                </span>
              </span>
            ) : (
              <span className="text-xs text-[#64748B] dark:text-slate-400">
                Not run yet · Runs locally
              </span>
            )}
          </div>
        </Card>
      </div>

      {/* 4. Interactive Project Lifecycle Timeline */}
      <OverviewLifecycleTimeline
        activeAnalysis={activeAnalysis}
        activeProjectTitle={activeProjectTitle}
        projects={projects}
        onNavigate={onNavigate}
        onStartNewAnalysis={onStartNewAnalysis}
        onLoadSampleAndOpen={onLoadSampleAndOpen}
        onReopenProject={onReopenProject}
      />

      {/* 5. Five Compact Real-Data Workspace Metric Cards */}
      <section aria-label="Workspace metrics" data-testid="home-workspace-metrics">
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3.5">
          {/* 1. Projects */}
          <button
            type="button"
            onClick={() => onNavigate('projects')}
            className="text-left rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] p-4 shadow-[0_1px_2px_rgba(16,33,61,0.04),0_6px_18px_-8px_rgba(16,33,61,0.08)] hover:border-[#2563EB]/35 dark:hover:border-[#3B82F6]/45 transition-colors flex items-center justify-between gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <div className="min-w-0 space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#10213D] dark:text-slate-200">
                <span className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-[#13325C] text-[#475569] dark:text-slate-300 flex items-center justify-center shrink-0">
                  <FolderKanban className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="truncate">Projects</span>
              </div>
              <div className="text-xl font-bold text-[#10213D] dark:text-white tabular-nums leading-tight">
                {workspaceMetrics.projectCount}
              </div>
              <div className="text-[11px] text-[#475569] dark:text-slate-400 truncate">
                {workspaceMetrics.projectCount > 0 ? 'This workspace' : 'No saved briefs yet'}
              </div>
            </div>
            <svg viewBox="0 0 44 26" className="w-11 h-7 shrink-0 text-[#94A3B8]/70" aria-hidden="true">
              <path
                d={workspaceMetrics.projectCount > 0 ? 'M2 22 L14 20 L26 10 L42 6' : 'M2 18 L42 18'}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          {/* 2. Clarity Score */}
          <button
            type="button"
            onClick={() => onNavigate('projects')}
            className="text-left rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] p-4 shadow-[0_1px_2px_rgba(16,33,61,0.04),0_6px_18px_-8px_rgba(16,33,61,0.08)] hover:border-[#2563EB]/35 dark:hover:border-[#3B82F6]/45 transition-colors flex items-center justify-between gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <div className="min-w-0 space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#10213D] dark:text-slate-200">
                <span className="w-6 h-6 rounded-lg bg-[#EFF6FF] dark:bg-[#13325C] text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
                  <Gauge className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="truncate">Clarity Score</span>
              </div>
              <div className="text-xl font-bold text-[#10213D] dark:text-white tabular-nums leading-tight">
                {workspaceMetrics.avgClarity !== null ? `${workspaceMetrics.avgClarity}%` : '—'}
              </div>
              <div className="text-[11px] text-[#475569] dark:text-slate-400 truncate">
                {workspaceMetrics.avgClarity !== null ? 'Average across projects' : 'Unscored yet'}
              </div>
            </div>
            <svg viewBox="0 0 46 26" className="w-11 h-7 shrink-0 text-[#3B82F6]" aria-hidden="true">
              {workspaceMetrics.claritySparkPoints.length >= 2 ? (
                <polyline
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={workspaceMetrics.claritySparkPoints
                    .map((score, i, arr) => {
                      const x = 2 + (i / (arr.length - 1)) * 42;
                      const y = 23 - (Math.max(0, Math.min(100, score)) / 100) * 19;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ')}
                />
              ) : (
                <path
                  d="M2 18 L44 18"
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity="0.4"
                  strokeWidth="2"
                  strokeDasharray="3 3"
                />
              )}
            </svg>
          </button>

          {/* 3. Scope Gaps */}
          <button
            type="button"
            onClick={() => onNavigate(projects.length > 0 || activeAnalysis ? 'radar' : 'analyse')}
            className="text-left rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] p-4 shadow-[0_1px_2px_rgba(16,33,61,0.04),0_6px_18px_-8px_rgba(16,33,61,0.08)] hover:border-[#2563EB]/35 dark:hover:border-[#3B82F6]/45 transition-colors flex items-center justify-between gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <div className="min-w-0 space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#10213D] dark:text-slate-200">
                <span className="w-6 h-6 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="truncate">Scope Gaps</span>
              </div>
              <div className="text-xl font-bold text-[#10213D] dark:text-white tabular-nums leading-tight">
                {workspaceMetrics.totalScopeGaps}
              </div>
              <div className="text-[11px] text-[#475569] dark:text-slate-400 truncate">
                {workspaceMetrics.totalScopeGaps > 0 ? 'Across all projects' : 'No open gaps'}
              </div>
            </div>
            <svg viewBox="0 0 36 26" className="w-9 h-7 shrink-0 text-emerald-500/75" aria-hidden="true">
              <rect x="2" y={workspaceMetrics.totalScopeGaps > 0 ? 12 : 20} width="5" height={workspaceMetrics.totalScopeGaps > 0 ? 12 : 4} rx="1.5" fill="currentColor" opacity="0.45" />
              <rect x="10" y={workspaceMetrics.totalScopeGaps > 0 ? 8 : 20} width="5" height={workspaceMetrics.totalScopeGaps > 0 ? 16 : 4} rx="1.5" fill="currentColor" opacity="0.7" />
              <rect x="18" y={workspaceMetrics.totalScopeGaps > 0 ? 4 : 20} width="5" height={workspaceMetrics.totalScopeGaps > 0 ? 20 : 4} rx="1.5" fill="currentColor" />
              <rect x="26" y={workspaceMetrics.totalScopeGaps > 0 ? 10 : 20} width="5" height={workspaceMetrics.totalScopeGaps > 0 ? 14 : 4} rx="1.5" fill="currentColor" opacity="0.6" />
            </svg>
          </button>

          {/* 4. Client Reviews */}
          <button
            type="button"
            onClick={() => onNavigate('approvals')}
            className="text-left rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] p-4 shadow-[0_1px_2px_rgba(16,33,61,0.04),0_6px_18px_-8px_rgba(16,33,61,0.08)] hover:border-[#2563EB]/35 dark:hover:border-[#3B82F6]/45 transition-colors flex items-center justify-between gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <div className="min-w-0 space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#10213D] dark:text-slate-200">
                <span className="w-6 h-6 rounded-lg bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="truncate">Client Reviews</span>
              </div>
              <div className="text-xl font-bold text-[#10213D] dark:text-white tabular-nums leading-tight">
                {workspaceMetrics.awaitingClientReviews}
              </div>
              <div className="text-[11px] text-[#475569] dark:text-slate-400 truncate">
                {workspaceMetrics.awaitingClientReviews > 0
                  ? 'Awaiting response'
                  : 'None awaiting'}
              </div>
            </div>
            <span className="w-9 h-9 rounded-xl bg-amber-50/90 dark:bg-amber-500/10 text-amber-500 flex items-center justify-center shrink-0">
              <UserCheck className="w-4 h-4" aria-hidden="true" />
            </span>
          </button>

          {/* 5. History Entries */}
          <button
            type="button"
            onClick={() => onNavigate('timeline')}
            className="col-span-2 sm:col-span-1 text-left rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] p-4 shadow-[0_1px_2px_rgba(16,33,61,0.04),0_6px_18px_-8px_rgba(16,33,61,0.08)] hover:border-[#2563EB]/35 dark:hover:border-[#3B82F6]/45 transition-colors flex items-center justify-between gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <div className="min-w-0 space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#10213D] dark:text-slate-200">
                <span className="w-6 h-6 rounded-lg bg-violet-50 dark:bg-violet-500/15 text-violet-600 dark:text-violet-300 flex items-center justify-center shrink-0">
                  <History className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="truncate">History Entries</span>
              </div>
              <div className="text-xl font-bold text-[#10213D] dark:text-white tabular-nums leading-tight">
                {workspaceMetrics.totalHistoryEntries}
              </div>
              <div className="text-[11px] text-[#475569] dark:text-slate-400 truncate">
                {workspaceMetrics.totalHistoryEntries > 0 ? 'All time' : 'No history yet'}
              </div>
            </div>
            <span className="w-9 h-9 rounded-xl bg-violet-50/90 dark:bg-violet-500/10 text-violet-500 flex items-center justify-center shrink-0">
              <History className="w-4 h-4" aria-hidden="true" />
            </span>
          </button>
        </div>
      </section>
    </div>
  );
};
