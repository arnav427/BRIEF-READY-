import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  FilePlus2,
  FileSearch,
  GitCompareArrows,
  MailCheck,
  Radar,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

interface WorkflowStep {
  stepNumber: number;
  title: string;
  summary: string;
  workspaceArea: string;
  icon: React.ComponentType<{ className?: string }>;
}

const WORKFLOW_STEPS: WorkflowStep[] = [
  {
    stepNumber: 1,
    title: 'Add Client Request',
    summary:
      'Paste raw client emails, chat threads, discovery notes, or RFP excerpts while keeping the original wording immutable.',
    workspaceArea: 'Create Project Brief',
    icon: FilePlus2,
  },
  {
    stepNumber: 2,
    title: 'Analyse Project Requirements',
    summary:
      'Extract deliverables, goals, constraints, and timelines deterministically in-browser or with consent-gated AI assistance.',
    workspaceArea: 'Create Project Brief',
    icon: FileSearch,
  },
  {
    stepNumber: 3,
    title: 'Verify Evidence',
    summary:
      'Confirm that every extracted point traces back to an exact verbatim quote and UTF-16 character range.',
    workspaceArea: 'Evidence & Sources',
    icon: ShieldCheck,
  },
  {
    stepNumber: 4,
    title: 'Identify Missing Decisions',
    summary:
      'Surface unstated technical, handover, timeline, and access choices tailored to your project type.',
    workspaceArea: 'Readiness Check',
    icon: Radar,
  },
  {
    stepNumber: 5,
    title: 'Prepare Clarifications',
    summary:
      'Generate clear, channel-ready clarification drafts for Email, WhatsApp, or Slack / Teams with source quotes.',
    workspaceArea: 'Client Messages',
    icon: MailCheck,
  },
  {
    stepNumber: 6,
    title: 'Generate Readiness Report',
    summary:
      'Review project clarity scores, resolved decisions, exclusions, and an exportable PDF scope brief.',
    workspaceArea: 'My Briefs',
    icon: ClipboardCheck,
  },
  {
    stepNumber: 7,
    title: 'Obtain Client Sign-off',
    summary:
      'Share a protected, versioned Client Review snapshot so stakeholders approve visible expectations before launch.',
    workspaceArea: 'Client Sign-off',
    icon: Sparkles,
  },
  {
    stepNumber: 8,
    title: 'Monitor Scope Changes',
    summary:
      'Evaluate follow-up messages against the agreed baseline and log every revision in Project History.',
    workspaceArea: 'Scope Changes',
    icon: GitCompareArrows,
  },
];

interface IntroWorkflowSectionProps {
  pagedMode?: boolean;
  onTryWorkspace: () => void;
}

export const IntroWorkflowSection: React.FC<IntroWorkflowSectionProps> = ({
  pagedMode = false,
  onTryWorkspace,
}) => {
  const prefersReduced = useReducedMotion();
  const [selectedStep, setSelectedStep] = useState(0);

  const active = WORKFLOW_STEPS[selectedStep];
  const ActiveIcon = active.icon;

  return (
    <section
      id="intro-workflow"
      className={`relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${
        pagedMode ? 'py-8 sm:py-12' : 'py-20 sm:py-28 border-t border-white/10'
      }`}
    >
      <div className="max-w-3xl space-y-3 mb-12">
        <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[#06B6D4]">
          How BriefReady Works
        </div>
        <h2 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-white leading-tight font-display">
          From Unstructured Request to Signed-Off Scope in Eight Clear Steps.
        </h2>
        <p className="text-base text-slate-300 leading-relaxed">
          Select any step below to see how BriefReady carries context forward without losing evidence or audit history.
        </p>
      </div>

      {/* Interactive 8-Step Connected Track */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 mb-8">
        {WORKFLOW_STEPS.map((step, idx) => {
          const Icon = step.icon;
          const isActive = idx === selectedStep;
          const isCompleted = idx < selectedStep;

          return (
            <button
              key={step.stepNumber}
              type="button"
              onClick={() => setSelectedStep(idx)}
              className={`text-left p-4 rounded-2xl border transition-all cursor-pointer relative ${
                isActive
                  ? 'bg-[#0B2545] border-[#3B82F6] shadow-[0_14px_34px_rgba(37,99,235,0.28)]'
                  : 'bg-[#0B2545]/55 border-white/10 hover:bg-[#0B2545]/85 hover:border-white/25'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center border ${
                    isActive
                      ? 'bg-gradient-to-br from-[#2563EB] to-[#06B6D4] text-white border-transparent'
                      : isCompleted
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                        : 'bg-[#071A33] text-slate-300 border-white/10'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <span className="text-xs font-mono text-slate-400">
                  Step 0{step.stepNumber}
                </span>
              </div>

              <div className="text-sm font-bold text-white leading-snug">{step.title}</div>
              <div className="mt-1 text-[11px] font-medium text-[#38BDF8]">
                {step.workspaceArea}
              </div>
            </button>
          );
        })}
      </div>

      {/* Step Detail Spotlight */}
      <motion.div
        key={active.stepNumber}
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="rounded-2xl bg-[#0B2545]/90 border border-[#3B82F6]/30 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
      >
        <div className="flex items-start gap-4 max-w-2xl">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#06B6D4] text-white flex items-center justify-center shrink-0 shadow-[0_10px_28px_rgba(37,99,235,0.4)]">
            <ActiveIcon className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#06B6D4]">
              <span>Step {active.stepNumber} of 8</span>
              <span aria-hidden="true">·</span>
              <span>Workspace Module: {active.workspaceArea}</span>
            </div>
            <h3 className="text-xl sm:text-2xl font-bold text-white font-display">
              {active.title}
            </h3>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              {active.summary}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setSelectedStep((prev) => (prev + 1) % WORKFLOW_STEPS.length)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#071A33] hover:bg-[#0D2B52] border border-white/15 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-[#06B6D4]" />
            <span>Next Step</span>
          </button>

          <button
            type="button"
            onClick={onTryWorkspace}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#3B82F6] hover:from-[#1D4ED8] hover:to-[#2563EB] text-white text-xs sm:text-sm font-semibold shadow-lg transition-all cursor-pointer"
          >
            <span>Open in Workspace</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </motion.div>
    </section>
  );
};
