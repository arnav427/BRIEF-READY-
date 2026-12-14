import React, { useEffect, useRef, useState } from 'react';
import { Clock, FilePlus2, Info, Lock, ShieldCheck } from 'lucide-react';
import { formatAnalysisDurationLabel } from '../engine/core';

interface CreateProjectBriefHeaderProps {
  tagline: string;
  isSavedProject: boolean;
  projectTitle?: string | null;
  hasAnalysis?: boolean;
  analysisDurationMs?: number | null;
  manualEstimateMinutes?: number | null;
  onManualEstimateChange?: (minutes: number | null) => void;
}

export const CreateProjectBriefHeader: React.FC<CreateProjectBriefHeaderProps> = ({
  tagline,
  isSavedProject,
  projectTitle,
  hasAnalysis = false,
  analysisDurationMs = null,
  manualEstimateMinutes = null,
  onManualEstimateChange,
}) => {
  const [tooltipOpen, setTooltipOpen] = useState(false);
  const tooltipContainerRef = useRef<HTMLDivElement | null>(null);
  const durationLabel = formatAnalysisDurationLabel(analysisDurationMs);

  useEffect(() => {
    if (!tooltipOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        tooltipContainerRef.current &&
        !tooltipContainerRef.current.contains(event.target as Node)
      ) {
        setTooltipOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setTooltipOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [tooltipOpen]);

  return (
    <header
      id="project-brief-header"
      className="relative rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] shadow-[0_1px_2px_rgba(16,33,61,0.04),0_6px_18px_-8px_rgba(16,33,61,0.08)] px-5 py-5 sm:px-6 sm:py-5"
    >
      {/* Subtle architectural gradient sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-2xl bg-gradient-to-r from-[#2563EB]/[0.04] via-transparent to-[#06B6D4]/[0.05] dark:from-[#2563EB]/[0.12] dark:to-[#06B6D4]/[0.08]"
      />

      <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#3B82F6] text-white flex items-center justify-center shadow-[0_6px_14px_-4px_rgba(37,99,235,0.45)] shrink-0">
              <FilePlus2 className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#10213D] dark:text-white">
                Create Project Brief
              </h1>
              <p className="text-xs sm:text-sm text-[#475569] dark:text-slate-300 leading-relaxed">
                {tagline} Separate verbatim client commitments from ambiguous requests before work begins.
              </p>
            </div>
          </div>
        </div>

        {/* Workspace Mode & Evidence-First Controls */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {durationLabel && (
            <div
              data-testid="analysis-duration-badge"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/60 text-xs font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap tabular-nums"
            >
              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{durationLabel}</span>
            </div>
          )}

          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#F5F8FD] dark:bg-[#071A33] border border-[#E2E8F0] dark:border-[#1E3A5F] text-xs font-medium text-[#10243A] dark:text-slate-200 whitespace-nowrap">
            <ShieldCheck className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#06B6D4] shrink-0" aria-hidden="true" />
            <span>Evidence-first analysis</span>
          </div>

          <div
            ref={tooltipContainerRef}
            className="relative inline-flex items-center"
            onMouseLeave={() => setTooltipOpen(false)}
          >
            <div className="br-temp-mode-badge inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#2563EB]/[0.07] dark:bg-[#06B6D4]/12 border border-[#2563EB]/20 dark:border-[#06B6D4]/30 text-xs font-semibold text-[#2563EB] dark:text-[#38BDF8] whitespace-nowrap">
              <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {isSavedProject
                  ? projectTitle
                    ? `Saved Project · ${projectTitle}`
                    : 'Saved Project Mode'
                  : 'Temporary Analysis Mode'}
              </span>
              <button
                type="button"
                aria-label="Explain local browser analysis mode"
                aria-expanded={tooltipOpen}
                onClick={() => setTooltipOpen((v) => !v)}
                onMouseEnter={() => setTooltipOpen(true)}
                onFocus={() => setTooltipOpen(true)}
                className="p-0.5 rounded-md text-[#2563EB] dark:text-[#38BDF8] hover:bg-[#2563EB]/15 dark:hover:bg-[#06B6D4]/20 transition-colors"
              >
                <Info className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {tooltipOpen && (
              <div
                role="tooltip"
                className="absolute right-0 top-full mt-2 w-72 sm:w-80 z-30 rounded-xl bg-[#071A33] text-white border border-[#1E3A5F] shadow-xl p-3.5 text-xs leading-relaxed"
              >
                <div className="font-semibold text-[#38BDF8] mb-1">
                  {isSavedProject ? 'Saved Project Mode' : 'Temporary Analysis Mode'}
                </div>
                <p className="text-slate-200">
                  {isSavedProject
                    ? 'Deterministic extraction still runs in your browser. Changes only persist to your private Firestore workspace when you click Save project.'
                    : 'Your pasted text stays strictly in browser memory with zero network calls and no automatic saving. Every verified quote keeps its exact UTF-16 character offsets.'}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {hasAnalysis && onManualEstimateChange && (
        <div className="relative mt-3.5 pt-3 border-t border-[#E2E8F0] dark:border-[#1E3A5F] flex flex-wrap items-center justify-between gap-3">
          <label
            htmlFor="manual-estimate-minutes"
            className="text-xs font-medium text-[#475569] dark:text-slate-300"
          >
            How long would this have taken you by hand? (minutes)
          </label>
          <div className="flex items-center gap-2">
            <input
              id="manual-estimate-minutes"
              type="number"
              min={0}
              max={100000}
              step={1}
              value={manualEstimateMinutes ?? ''}
              onChange={(e) => {
                const raw = e.target.value.trim();
                if (!raw) {
                  onManualEstimateChange(null);
                  return;
                }
                const parsed = Number(raw);
                if (Number.isFinite(parsed) && parsed >= 0) {
                  onManualEstimateChange(Math.min(100000, Math.round(parsed)));
                }
              }}
              placeholder="Optional (e.g. 45)"
              className="w-40 px-2.5 py-1 text-xs rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33] text-[#10243A] dark:text-white tabular-nums"
            />
            <span className="text-[11px] text-[#475569] dark:text-slate-400">
              min (optional)
            </span>
          </div>
        </div>
      )}
    </header>
  );
};
