import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  FileText,
  GitCompareArrows,
  History,
  Radar,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

const CAPABILITY_PILLARS = [
  {
    raw: 'Messy client emails & chat notes',
    structured: 'Structured Requirements',
    detail: 'Organized into clear deliverables, constraints, and goals.',
    icon: FileText,
  },
  {
    raw: 'Unverified paraphrasing',
    structured: 'UTF-16 Evidence Links',
    detail: 'Every confirmed item links directly back to the exact client quote.',
    icon: ShieldCheck,
  },
  {
    raw: 'Blind spots in proposals',
    structured: 'Readiness Check',
    detail: 'Surfaces unstated technical, timeline, and handover decisions.',
    icon: Radar,
  },
  {
    raw: 'Casual follow-up messages',
    structured: 'Scope Change Monitoring',
    detail: 'Compares follow-up messages against the agreed baseline.',
    icon: GitCompareArrows,
  },
  {
    raw: 'Forgotten call agreements',
    structured: 'Project History',
    detail: 'Chronological audit trail of verified requirements and resolutions.',
    icon: History,
  },
  {
    raw: 'Ambiguous verbal sign-offs',
    structured: 'Versioned Client Sign-off',
    detail: 'Shareable snapshot of agreed scope before implementation starts.',
    icon: Sparkles,
  },
];

interface IntroTransformationProps {
  pagedMode?: boolean;
}

export const IntroTransformation: React.FC<IntroTransformationProps> = ({ pagedMode = false }) => {
  const prefersReduced = useReducedMotion();
  const [mode, setMode] = useState<'clarity' | 'chaos'>('clarity');

  return (
    <section
      id="intro-transformation"
      className={`relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${
        pagedMode ? 'py-8 sm:py-12' : 'py-20 sm:py-28 border-t border-white/10'
      }`}
    >
      <div className="max-w-3xl mx-auto text-center space-y-4 mb-10 sm:mb-12">
        <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[#06B6D4]">
          The BriefReady Transformation
        </div>
        <h2 className="text-3xl sm:text-4xl lg:text-[44px] font-bold tracking-tight text-white leading-tight font-display">
          Meet BriefReady.{' '}
          <span className="text-[#38BDF8]">Clarity Before Commitment.</span>
        </h2>
        <p className="text-base sm:text-lg text-slate-300 leading-relaxed">
          An intelligent workspace that helps you understand, verify and manage project scope before work begins.
        </p>

        {/* Interactive Mode Switcher */}
        <div className="pt-3 inline-flex items-center p-1 rounded-xl bg-[#0B2545] border border-white/12">
          <button
            type="button"
            onClick={() => setMode('chaos')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              mode === 'chaos'
                ? 'bg-amber-500/20 text-amber-200 border border-amber-400/35'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Unstructured Request
          </button>
          <button
            type="button"
            onClick={() => setMode('clarity')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              mode === 'clarity'
                ? 'bg-gradient-to-r from-[#2563EB] to-[#06B6D4] text-white shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            BriefReady Clarity
          </button>
        </div>
      </div>

      {/* Interactive Chaos-to-Clarity Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
        {CAPABILITY_PILLARS.map((item, idx) => {
          const Icon = item.icon;
          const isClarity = mode === 'clarity';
          return (
            <motion.div
              key={item.structured}
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: prefersReduced ? 0 : idx * 0.04 }}
              className={`rounded-2xl border p-5 sm:p-6 transition-all ${
                isClarity
                  ? 'bg-[#0B2545]/90 border-[#3B82F6]/35 shadow-[0_14px_40px_rgba(37,99,235,0.16)]'
                  : 'bg-[#071A33]/90 border-amber-400/20'
              }`}
            >
              <div className="flex items-start justify-between gap-3 mb-4">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center border ${
                    isClarity
                      ? 'bg-[#2563EB]/20 border-[#3B82F6]/40 text-[#38BDF8]'
                      : 'bg-amber-500/10 border-amber-400/30 text-amber-300'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </div>

                <span
                  className={`text-[11px] font-semibold uppercase tracking-wider ${
                    isClarity ? 'text-emerald-300' : 'text-amber-300'
                  }`}
                >
                  {isClarity ? 'Verified Output' : 'Raw Input'}
                </span>
              </div>

              <div className="space-y-2">
                <div className="text-xs text-slate-400 flex items-center gap-1.5">
                  <span className={isClarity ? 'line-through opacity-75' : 'text-amber-200 font-medium'}>
                    {item.raw}
                  </span>
                  {isClarity && <ArrowRight className="w-3 h-3 text-[#06B6D4] shrink-0" />}
                </div>

                <h3 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  {isClarity && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                  <span>{isClarity ? item.structured : item.raw}</span>
                </h3>

                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {isClarity
                    ? item.detail
                    : 'Risk of missed deliverables, unverified assumptions, and rework once building begins.'}
                </p>
              </div>
            </motion.div>
          );
        })}
      </div>
    </section>
  );
};
