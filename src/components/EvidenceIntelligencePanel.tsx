import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  HelpCircle,
  Info,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

interface EvidenceCardSpec {
  id: 'confirmed' | 'unclear' | 'missing' | 'suggested';
  title: string;
  subtitle: string;
  tooltip: string;
  icon: React.ComponentType<{ className?: string }>;
  containerClass: string;
  iconWrapClass: string;
  titleClass: string;
}

const EVIDENCE_CARDS: EvidenceCardSpec[] = [
  {
    id: 'confirmed',
    title: 'Confirmed (Verified)',
    subtitle:
      'Explicitly stated by the client and verified deterministically against the immutable source text.',
    tooltip:
      'Must match an exact substring with verified UTF-16 character offsets inside the original client request.',
    icon: CheckCircle2,
    containerClass:
      'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-900/60 hover:border-emerald-300 dark:hover:border-emerald-700',
    iconWrapClass:
      'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300',
    titleClass: 'text-emerald-800 dark:text-emerald-300',
  },
  {
    id: 'unclear',
    title: 'Unclear',
    subtitle:
      'Mentioned in the message, but uses vague, hedged, relative, or subjective phrasing needing clarification.',
    tooltip:
      'Examples: “modern look”, “around $2,000”, “before Diwali”, or “quickly”. Flagged conservatively so assumptions never harden into scope.',
    icon: HelpCircle,
    containerClass:
      'bg-amber-50/60 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-900/60 hover:border-amber-300 dark:hover:border-amber-700',
    iconWrapClass:
      'bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300',
    titleClass: 'text-amber-900 dark:text-amber-300',
  },
  {
    id: 'missing',
    title: 'Missing (Readiness Check)',
    subtitle:
      'Essential project-type checklist decisions not stated by the client—never presented as assumed commitments.',
    tooltip:
      'Cross-checked against BriefReady’s Readiness Check pack (ownership, deadlines, acceptance, constraints, integrations).',
    icon: AlertTriangle,
    containerClass:
      'bg-rose-50/60 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-900/60 hover:border-rose-300 dark:hover:border-rose-700',
    iconWrapClass:
      'bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300',
    titleClass: 'text-rose-800 dark:text-rose-300',
  },
  {
    id: 'suggested',
    title: 'Suggested (Optional)',
    subtitle:
      'Optional AI-assisted or checklist recommendations that stay clearly separate and dismissible until approved.',
    tooltip:
      'Requires explicit human sign-off before entering your confirmed Project Brief or Clarity Score.',
    icon: Sparkles,
    containerClass:
      'bg-[#2563EB]/[0.045] dark:bg-[#2563EB]/[0.11] border-[#2563EB]/25 dark:border-[#3B82F6]/35 hover:border-[#2563EB]/45 dark:hover:border-[#06B6D4]/60',
    iconWrapClass:
      'bg-[#2563EB]/12 dark:bg-[#06B6D4]/20 text-[#2563EB] dark:text-[#38BDF8]',
    titleClass: 'text-[#2563EB] dark:text-[#38BDF8]',
  },
];

export const EvidenceIntelligencePanel: React.FC = () => {
  const [activeTipId, setActiveTipId] = useState<string | null>(null);

  return (
    <section
      aria-label="Evidence Intelligence guidance"
      className="bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-2xl p-5 sm:p-7 shadow-xs space-y-6 h-full flex flex-col justify-between"
    >
      <div className="space-y-6">
        {/* Top Philosophy Heading */}
        <div className="space-y-2.5">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#2563EB] dark:text-[#38BDF8]">
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Evidence Intelligence Framework</span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-[#10243A] dark:text-white">
            Paste a client request to begin evidence-verified analysis
          </h2>
          <p className="text-xs sm:text-sm text-[#475569] dark:text-slate-300 leading-relaxed max-w-2xl">
            BriefReady inspects the original message directly inside your browser—with no login required and zero external AI calls unless you explicitly opt in. Every confirmed statement traces back to an immutable verbatim quote and exact character offset.
          </p>
        </div>

        {/* Compact Verification Pipeline Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3.5 rounded-xl bg-[#F5F8FD] dark:bg-[#071A33]/75 border border-[#E2E8F0] dark:border-[#1E3A5F] text-xs">
          <div className="flex items-center gap-2 text-[#10243A] dark:text-slate-100 font-medium">
            <span className="w-5 h-5 rounded-md bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] text-[11px] font-mono tabular-nums flex items-center justify-center text-[#2563EB] dark:text-[#38BDF8] shrink-0">
              1
            </span>
            <span className="truncate">Lock verbatim source</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#475569] dark:text-slate-300 hidden sm:inline ml-auto shrink-0" aria-hidden="true" />
          </div>
          <div className="flex items-center gap-2 text-[#10243A] dark:text-slate-100 font-medium">
            <span className="w-5 h-5 rounded-md bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] text-[11px] font-mono tabular-nums flex items-center justify-center text-[#2563EB] dark:text-[#38BDF8] shrink-0">
              2
            </span>
            <span className="truncate">Verify &amp; classify</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#475569] dark:text-slate-300 hidden sm:inline ml-auto shrink-0" aria-hidden="true" />
          </div>
          <div className="flex items-center gap-2 text-[#10243A] dark:text-slate-100 font-medium">
            <span className="w-5 h-5 rounded-md bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] text-[11px] font-mono tabular-nums flex items-center justify-center text-[#2563EB] dark:text-[#38BDF8] shrink-0">
              3
            </span>
            <span className="truncate">Surface readiness gaps</span>
          </div>
        </div>

        {/* 4 Distinct Status Categories */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {EVIDENCE_CARDS.map((card) => {
            const Icon = card.icon;
            const isTipOpen = activeTipId === card.id;
            return (
              <div
                key={card.id}
                onMouseLeave={() => {
                  if (activeTipId === card.id) setActiveTipId(null);
                }}
                className={`relative rounded-xl border p-4 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm flex flex-col justify-between gap-2.5 ${card.containerClass}`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${card.iconWrapClass}`}
                      >
                        <Icon className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <h3 className={`text-xs sm:text-sm font-bold leading-snug ${card.titleClass}`}>
                        {card.title}
                      </h3>
                    </div>

                    <button
                      type="button"
                      aria-label={`Verification rule for ${card.title}`}
                      aria-expanded={isTipOpen}
                      onClick={() => setActiveTipId((cur) => (cur === card.id ? null : card.id))}
                      onMouseEnter={() => setActiveTipId(card.id)}
                      onFocus={() => setActiveTipId(card.id)}
                      onBlur={() => setActiveTipId((cur) => (cur === card.id ? null : cur))}
                      className="p-1 rounded-md text-[#475569] dark:text-slate-400 hover:text-[#10243A] dark:hover:text-white hover:bg-white/60 dark:hover:bg-[#071A33]/60 transition-colors shrink-0"
                    >
                      <Info className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
                    {card.subtitle}
                  </p>
                </div>

                {isTipOpen && (
                  <div
                    role="tooltip"
                    className="rounded-lg bg-[#071A33] text-slate-100 border border-[#1E3A5F] px-3 py-2 text-[11px] leading-relaxed shadow-md"
                  >
                    {card.tooltip}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Zero-Fabrication Footer */}
      <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#1E3A5F] flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569] dark:text-slate-400">
        <span>
          Zero fabricated deliverables, budgets, or timelines — unknown items stay marked{' '}
          <strong className="font-semibold text-[#10243A] dark:text-slate-200">
            “To be confirmed”
          </strong>
          .
        </span>
      </div>
    </section>
  );
};
