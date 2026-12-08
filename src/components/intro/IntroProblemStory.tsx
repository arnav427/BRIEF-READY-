import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  FileWarning,
  GitBranch,
  Mail,
  MessageSquare,
  Pause,
  Play,
  Split,
} from 'lucide-react';

interface ProblemScene {
  id: string;
  number: string;
  title: string;
  caption: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}

const SCENES: ProblemScene[] = [
  {
    id: 'scattered',
    number: '01',
    title: 'Scattered Conversations',
    caption: 'Requirements are scattered across conversations.',
    icon: MessageSquare,
    accent: 'text-[#38BDF8] border-[#38BDF8]/30 bg-[#38BDF8]/10',
  },
  {
    id: 'missing',
    number: '02',
    title: 'Missing Decisions',
    caption: 'Important details remain unanswered.',
    icon: FileWarning,
    accent: 'text-amber-300 border-amber-400/30 bg-amber-400/10',
  },
  {
    id: 'drift',
    number: '03',
    title: 'Scope Confusion',
    caption: 'New expectations quietly become additional work.',
    icon: GitBranch,
    accent: 'text-rose-300 border-rose-400/30 bg-rose-400/10',
  },
  {
    id: 'misalignment',
    number: '04',
    title: 'Misunderstandings',
    caption: 'Clients and teams begin with different expectations.',
    icon: Split,
    accent: 'text-cyan-300 border-cyan-400/30 bg-cyan-400/10',
  },
];

interface IntroProblemStoryProps {
  pagedMode?: boolean;
}

export const IntroProblemStory: React.FC<IntroProblemStoryProps> = ({ pagedMode = false }) => {
  const prefersReduced = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const [autoPlaying, setAutoPlaying] = useState(true);

  useEffect(() => {
    if (prefersReduced || !autoPlaying) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % SCENES.length);
    }, 5600);
    return () => window.clearInterval(timer);
  }, [prefersReduced, autoPlaying]);

  const currentScene = SCENES[activeIndex];

  return (
    <section
      id="intro-problem"
      className={`relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${
        pagedMode ? 'py-8 sm:py-12' : 'py-20 sm:py-28 border-t border-white/10'
      }`}
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
        <div className="max-w-2xl space-y-3">
          <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[#06B6D4]">
            Why Projects Drift Off Course
          </div>
          <h2 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-white leading-tight font-display">
            Projects Don’t Fail Overnight. They Start With Unclear Expectations.
          </h2>
        </div>

        <button
          type="button"
          onClick={() => setAutoPlaying((v) => !v)}
          className="self-start md:self-auto inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#0B2545] border border-white/12 text-xs font-medium text-slate-200 hover:text-white hover:border-[#3B82F6]/50 transition-colors cursor-pointer shrink-0"
        >
          {autoPlaying ? <Pause className="w-3.5 h-3.5 text-[#06B6D4]" /> : <Play className="w-3.5 h-3.5 text-[#06B6D4]" />}
          <span>{autoPlaying ? 'Pause Story' : 'Play Story'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Scene Selector Rail */}
        <div className="lg:col-span-5 flex flex-col gap-3">
          {SCENES.map((scene, idx) => {
            const Icon = scene.icon;
            const isSelected = idx === activeIndex;
            return (
              <button
                key={scene.id}
                type="button"
                onClick={() => {
                  setActiveIndex(idx);
                  setAutoPlaying(false);
                }}
                className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-[#0B2545] border-[#3B82F6] shadow-[0_12px_36px_rgba(37,99,235,0.22)]'
                    : 'bg-[#0B2545]/45 border-white/10 hover:bg-[#0B2545]/75 hover:border-white/20'
                }`}
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${scene.accent}`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-slate-400">
                        Scene {scene.number}
                      </span>
                      <span className="text-sm font-bold text-white">{scene.title}</span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                      {scene.caption}
                    </p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Visual Stage Canvas */}
        <div className="lg:col-span-7 rounded-2xl bg-[#0B2545]/90 border border-white/12 p-6 sm:p-8 flex flex-col justify-between min-h-[360px] shadow-[0_24px_70px_rgba(2,12,27,0.65)] overflow-hidden relative">
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/10">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-[#06B6D4]">
                Scene {currentScene.number} · {currentScene.title}
              </div>
              <p className="text-base sm:text-lg font-semibold text-white mt-0.5">
                {currentScene.caption}
              </p>
            </div>
            <div className="text-xs font-mono text-slate-400 shrink-0">
              {activeIndex + 1} / {SCENES.length}
            </div>
          </div>

          <motion.div
            key={currentScene.id}
            initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: 'easeOut' }}
            className="py-6 flex-1 flex items-center"
          >
            {currentScene.id === 'scattered' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 w-full">
                <div className="rounded-xl bg-[#071A33] border border-white/10 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-sky-300">
                    <Mail className="w-4 h-4" />
                    <span>Email Thread</span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    “Keep onboarding quick, maybe import contacts via CSV.”
                  </p>
                </div>
                <div className="rounded-xl bg-[#071A33] border border-white/10 p-4 space-y-2 sm:translate-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
                    <MessageSquare className="w-4 h-4" />
                    <span>Chat Follow-up</span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    “Oh, the admin dashboard also needs multi-language export.”
                  </p>
                </div>
                <div className="rounded-xl bg-[#071A33] border border-white/10 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-blue-300">
                    <FileWarning className="w-4 h-4" />
                    <span>Meeting Notes</span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    “Launch before quarter end — design details TBD.”
                  </p>
                </div>
              </div>
            )}

            {currentScene.id === 'missing' && (
              <div className="w-full space-y-3">
                <div className="rounded-xl bg-[#071A33] border border-white/10 p-4 flex items-center justify-between gap-4">
                  <span className="text-sm text-slate-200">User sign-in and account roles</span>
                  <span className="text-xs font-semibold text-emerald-300 shrink-0">Mentioned</span>
                </div>
                <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5">
                    <AlertCircle className="w-4 h-4 text-amber-300 shrink-0" />
                    <span className="text-sm text-white">Who supplies production hosting & SSL?</span>
                  </div>
                  <span className="text-xs font-semibold text-amber-300 shrink-0">Unanswered</span>
                </div>
                <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5">
                    <AlertCircle className="w-4 h-4 text-amber-300 shrink-0" />
                    <span className="text-sm text-white">Content handover & final sign-off owner?</span>
                  </div>
                  <span className="text-xs font-semibold text-amber-300 shrink-0">Unanswered</span>
                </div>
              </div>
            )}

            {currentScene.id === 'drift' && (
              <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-4 items-stretch">
                <div className="rounded-xl bg-[#071A33] border border-white/10 p-4 space-y-2.5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Initial Agreement
                  </div>
                  <p className="text-sm text-slate-200 leading-relaxed">
                    5-page company website with contact inquiry form and CMS setup.
                  </p>
                </div>
                <div className="rounded-xl bg-rose-500/10 border border-rose-400/30 p-4 space-y-2.5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-rose-300">
                    Unreviewed Follow-up Request
                  </div>
                  <p className="text-sm text-white leading-relaxed">
                    “Can we also add a client booking calendar with automated Stripe deposits before Monday?”
                  </p>
                </div>
              </div>
            )}

            {currentScene.id === 'misalignment' && (
              <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-xl bg-[#071A33] border border-cyan-400/25 p-5 space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                    What Client Assumed
                  </div>
                  <p className="text-sm text-slate-200 leading-relaxed">
                    Full custom brand illustrations, copywriting, CRM sync, and ongoing maintenance included.
                  </p>
                </div>
                <div className="rounded-xl bg-[#071A33] border border-amber-400/25 p-5 space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                    What Delivery Team Quoted
                  </div>
                  <p className="text-sm text-slate-200 leading-relaxed">
                    Implementation only using client-supplied assets, with CRM export scheduled for Phase 2.
                  </p>
                </div>
              </div>
            )}
          </motion.div>

          <div className="pt-4 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
            <span>Without structured clarity, risk builds silently before kickoff.</span>
            <div className="flex items-center gap-1.5">
              {SCENES.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setActiveIndex(idx);
                    setAutoPlaying(false);
                  }}
                  aria-label={`Jump to scene ${s.number}: ${s.title}`}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === activeIndex ? 'w-6 bg-[#3B82F6]' : 'w-2 bg-white/20 hover:bg-white/40'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
