import React, { useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, ChevronDown, ChevronUp, Circle, MinusCircle, ShieldCheck } from 'lucide-react';
import {
  CORE_DECISION_LABELS,
  type ClarityScoreResult,
  type ClaritySnapshot,
  type CoreDecision,
} from '../engine/core';
import type { Dictionary } from '../i18n';

interface ClarityBarProps {
  dict: Dictionary;
  clarity: ClarityScoreResult;
  history: ClaritySnapshot[];
  onToggleNa: (decision: CoreDecision) => void;
  onViewUnsettled?: () => void;
  defaultExpanded?: boolean;
}

const CLARITY_EXPLAINER =
  'A decision counts as settled only when it is verified or you approved an answer, and no question is still open on it. Marking a decision Not applicable removes it from the score.';

export const ClarityBar: React.FC<ClarityBarProps> = ({
  dict,
  clarity,
  history,
  onToggleNa,
  onViewUnsettled,
  defaultExpanded = false,
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const assumptionsAvoided =
    clarity.assumptionsAvoided ?? Math.max(0, clarity.applicableCount - clarity.settledCount);

  const scoreColor =
    clarity.score === null
      ? 'text-[#475569] dark:text-slate-300'
      : clarity.score >= 80
        ? 'text-emerald-600 dark:text-emerald-400'
        : clarity.score >= 45
          ? 'text-[#2563EB] dark:text-[#22D3EE]'
          : 'text-rose-600 dark:text-rose-400';

  const barGradient =
    clarity.score === null
      ? 'bg-slate-300 dark:bg-slate-700'
      : clarity.score >= 80
        ? 'bg-gradient-to-r from-[#2563EB] to-emerald-500'
        : clarity.score >= 45
          ? 'bg-gradient-to-r from-[#2563EB] to-[#06B6D4]'
          : 'bg-gradient-to-r from-rose-500 to-amber-500';

  const applicableDecisions = clarity.decisions.filter((d) => !d.markedNotApplicable);
  const naDecisionsList = clarity.decisions.filter((d) => d.markedNotApplicable);

  const toggleLabel = expanded
    ? 'Hide breakdown'
    : clarity.score !== null
      ? `Why is my score ${clarity.settledCount} of ${clarity.applicableCount}?`
      : 'Why is there not enough information?';

  return (
    <div className="bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-2xl p-4 sm:p-5 space-y-3 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-3 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] dark:text-slate-300">
            <ShieldCheck className="w-4 h-4 text-[#2563EB] dark:text-[#22D3EE]" />
            <span>{dict.clarity.title}</span>
          </span>
          {clarity.score !== null ? (
            <span className={`text-2xl font-bold tabular-nums tracking-tight ${scoreColor}`}>
              {clarity.score}%
            </span>
          ) : (
            <span className="text-sm font-semibold text-[#10243A] dark:text-slate-100">
              {dict.clarity.notEnough || 'Not enough information to calculate'}
            </span>
          )}
          <span className="text-xs text-[#475569] dark:text-slate-400 tabular-nums">
            {clarity.score !== null
              ? `${clarity.settledCount} of ${clarity.applicableCount} applicable settled`
              : `${clarity.notApplicableCount} marked N/A`}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#2563EB] dark:text-[#22D3EE] hover:bg-[#2563EB]/10 dark:hover:bg-[#22D3EE]/10 transition-colors underline decoration-[#2563EB]/40 dark:decoration-[#22D3EE]/40 underline-offset-2 whitespace-nowrap shrink-0"
        >
          <span>{toggleLabel}</span>
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Smooth Animated Progress Bar */}
      <div className="h-2 w-full rounded-full bg-[#F5F8FD] dark:bg-[#071A33] border border-[#E2E8F0] dark:border-[#1E3A5F] overflow-hidden">
        <motion.div
          initial={false}
          animate={{ width: `${clarity.score ?? 0}%` }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          className={`h-full rounded-full ${barGradient}`}
        />
      </div>

      {clarity.score === null && clarity.applicableCount === 0 && clarity.message && (
        <div
          role="status"
          className="px-3 py-2 rounded-xl border border-amber-300/70 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200"
        >
          {clarity.message}
        </div>
      )}

      {clarity.applicableCount > 0 && (
        <div
          data-testid="assumptions-avoided-banner"
          className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#10243A] dark:text-slate-200"
        >
          <span>
            <strong className="font-semibold tabular-nums">{assumptionsAvoided}</strong>{' '}
            {assumptionsAvoided === 1 ? 'decision' : 'decisions'} the client has not settled, which
            you would otherwise have guessed
          </span>
          {assumptionsAvoided > 0 && (
            <button
              type="button"
              onClick={() => {
                if (onViewUnsettled) {
                  onViewUnsettled();
                } else {
                  setExpanded(true);
                }
              }}
              className="text-xs font-semibold text-[#2563EB] dark:text-[#22D3EE] hover:underline whitespace-nowrap"
            >
              Review unsettled decisions
            </button>
          )}
        </div>
      )}

      {/* Always show explainer when score is null so user immediately understands why */}
      {clarity.score === null && !expanded && (
        <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
          {CLARITY_EXPLAINER}
        </p>
      )}

      {expanded && (
        <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#1E3A5F] space-y-3">
          <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
            {CLARITY_EXPLAINER}
          </p>

          {applicableDecisions.length > 0 && (
            <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E3A5F] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-xl overflow-hidden">
              {applicableDecisions.map((d) => (
                <div
                  key={d.decision}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-[#F5F8FD]/70 dark:bg-[#071A33]/70 text-xs"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {d.settled ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <Circle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-[#10243A] dark:text-white flex items-center gap-2">
                        <span>{CORE_DECISION_LABELS[d.decision]}</span>
                        <span
                          className={`text-[11px] font-semibold ${
                            d.settled
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          · {d.settled ? 'Settled' : 'Not settled'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#475569] dark:text-slate-400">
                        {d.reason}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onToggleNa(d.decision)}
                    className="px-2.5 py-1 text-[11px] font-medium rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] text-[#10243A] dark:text-slate-200 hover:border-[#2563EB] whitespace-nowrap shrink-0"
                  >
                    {dict.clarity.markNa}
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Decisions marked Not applicable rendered separately */}
          {naDecisionsList.length > 0 && (
            <div className="space-y-1.5" data-testid="clarity-na-section">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#475569] dark:text-slate-400">
                Not applicable (excluded from score)
              </div>
              <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E3A5F] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-xl overflow-hidden">
                {naDecisionsList.map((d) => (
                  <div
                    key={d.decision}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-slate-50/80 dark:bg-[#071A33]/40 text-xs"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <MinusCircle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="font-semibold text-[#10243A] dark:text-slate-200 flex items-center gap-2">
                          <span>{CORE_DECISION_LABELS[d.decision]}</span>
                          <span className="px-1.5 py-0.5 text-[10px] font-bold rounded border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] text-[#475569] dark:text-slate-300">
                            N/A
                          </span>
                        </div>
                        <div className="text-[11px] text-[#475569] dark:text-slate-400">
                          {d.reason}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleNa(d.decision)}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] text-[#10243A] dark:text-slate-200 hover:border-[#2563EB] whitespace-nowrap shrink-0"
                    >
                      {dict.clarity.restore || 'Restore'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {history.length > 1 && (
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-[#475569] dark:text-slate-400">
                Session Clarity Progress
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#10243A] dark:text-slate-300 tabular-nums">
                {history.slice(-6).map((snap, i) => (
                  <span key={`${snap.timestamp}-${i}`}>
                    <strong className="text-[#2563EB] dark:text-[#22D3EE]">
                      {snap.score !== null ? `${snap.score}%` : 'N/A'}
                    </strong>{' '}
                    <span className="text-[#475569] dark:text-slate-400">({snap.note})</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
