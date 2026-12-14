import React, { useMemo } from 'react';
import { Calendar, Clock, GitCommitHorizontal, RefreshCw } from 'lucide-react';
import {
  buildTimelineModel,
  formatShortDate,
  type Requirement,
  type TimelineItem,
} from '../engine/core';
import { Badge, type BadgeTone } from './ui';

interface TimelineVisualizationProps {
  requirements: Requirement[];
  analysedAt: string | null;
  selectedRequirementId: string | null;
  onSelectRequirement: (id: string) => void;
}

const STATUS_DOT_COLOR: Record<TimelineItem['classification'], string> = {
  confirmed: 'bg-emerald-600 dark:bg-emerald-400 border-emerald-200 dark:border-emerald-900',
  unclear: 'bg-amber-500 dark:bg-amber-400 border-amber-200 dark:border-amber-900',
  missing: 'bg-rose-600 dark:bg-rose-400 border-rose-200 dark:border-rose-900',
  suggested: 'bg-[#2563EB] dark:bg-[#38BDF8] border-sky-200 dark:border-sky-900',
};

const STATUS_BADGE_TONE: Record<TimelineItem['classification'], BadgeTone> = {
  confirmed: 'success',
  unclear: 'warning',
  missing: 'danger',
  suggested: 'info',
};

const STATUS_LABEL: Record<TimelineItem['classification'], string> = {
  confirmed: 'Confirmed',
  unclear: 'Unclear',
  missing: 'Missing',
  suggested: 'Suggested',
};

export const TimelineVisualization: React.FC<TimelineVisualizationProps> = ({
  requirements,
  analysedAt,
  selectedRequirementId,
  onSelectRequirement,
}) => {
  const model = useMemo(
    () => buildTimelineModel(requirements, analysedAt),
    [requirements, analysedAt]
  );

  const totalCount = model.scheduled.length + model.unscheduled.length;

  if (totalCount === 0) {
    return (
      <div className="p-8 text-center space-y-2 border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-xl bg-[#F5F8FD] dark:bg-[#071A33]">
        <Calendar className="w-5 h-5 mx-auto text-[#2563EB] dark:text-[#22D3EE]" />
        <h3 className="text-sm font-bold text-[#10243A] dark:text-white">
          No deadline or revision items found
        </h3>
        <p className="text-xs text-[#475569] dark:text-slate-400 max-w-md mx-auto">
          Requirements categorised as Deadline or Revision appear on this date-based view once
          detected or added manually.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0] dark:border-[#1E3A5F]">
        <div className="space-y-0.5">
          <h3 className="text-xs font-bold text-[#10243A] dark:text-white">
            Deadline &amp; Revision Timeline
          </h3>
          <p className="text-xs text-[#475569] dark:text-slate-400">
            Maps requirements tagged as Deadline or Revision onto a chronological date track. Click any item to highlight its quote in the source request.
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs text-[#475569] dark:text-slate-400 tabular-nums">
          <span>{model.scheduled.length} dated</span>
          <span aria-hidden="true">·</span>
          <span>{model.unscheduled.length} unscheduled</span>
        </div>
      </div>

      {/* Graphical Date Axis */}
      <div className="p-4 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33] space-y-4">
        <div className="flex items-center justify-between text-[11px] font-mono text-[#475569] dark:text-slate-400 tabular-nums">
          <span>Start: {formatShortDate(model.minDate)}</span>
          <span>Horizon: {formatShortDate(model.maxDate)}</span>
        </div>

        {model.scheduled.length === 0 ? (
          <div className="py-5 text-center text-xs text-[#475569] dark:text-slate-400 border-t border-b border-dashed border-[#E2E8F0] dark:border-[#1E3A5F]">
            No concrete calendar dates detected yet — confirm an exact date below or answer an open timeline question to place milestones on the date axis.
          </div>
        ) : (
          <div className="relative pt-3 pb-2">
            <div className="relative h-14 flex items-center">
              <div className="w-full h-1.5 rounded-full bg-gradient-to-r from-[#2563EB]/30 via-[#06B6D4]/40 to-[#2563EB]/30 dark:from-[#2563EB]/40 dark:to-[#06B6D4]/40" />

              {model.ticks.map((tick) => (
                <div
                  key={tick.isoDate}
                  style={{ left: `${tick.percent}%` }}
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-none"
                >
                  <div className="w-px h-3 bg-slate-300 dark:bg-[#1E3A5F]" />
                </div>
              ))}

              {model.scheduled.map((item, idx) => {
                const isSelected = selectedRequirementId === item.id;
                const isTop = idx % 2 === 0;
                const leftPct = item.axisPercent ?? 50;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.requirement.start !== null) {
                        onSelectRequirement(item.id);
                      }
                    }}
                    style={{ left: `${leftPct}%` }}
                    title={`${item.label} (${item.dateLabel})`}
                    className={`absolute -translate-x-1/2 group focus:outline-none ${
                      isTop ? 'top-0' : 'bottom-0'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full border-2 transition-transform ${
                        STATUS_DOT_COLOR[item.classification]
                      } ${isSelected ? 'scale-125 ring-2 ring-[#2563EB] dark:ring-[#22D3EE]' : 'group-hover:scale-110'}`}
                    />
                  </button>
                );
              })}
            </div>

            <div className="relative h-5 mt-1">
              {model.ticks.map((tick, idx) => (
                <span
                  key={tick.isoDate}
                  style={{ left: `${tick.percent}%` }}
                  className={`absolute top-0 text-[10px] font-mono text-[#475569] dark:text-slate-400 tabular-nums whitespace-nowrap ${
                    idx === 0
                      ? 'translate-x-0'
                      : idx === model.ticks.length - 1
                        ? '-translate-x-full'
                        : '-translate-x-1/2'
                  }`}
                >
                  {tick.label}
                </span>
              ))}
            </div>
          </div>
        )}

        {model.scheduled.length > 0 && (
          <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E3A5F] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-xl overflow-hidden bg-white dark:bg-[#0B2545]">
            {model.scheduled.map((item) => {
              const isSelected = selectedRequirementId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.requirement.start !== null) {
                      onSelectRequirement(item.id);
                    }
                  }}
                  className={`w-full text-left px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                    isSelected
                      ? 'bg-[#2563EB]/10 dark:bg-[#2563EB]/20'
                      : 'hover:bg-[#F5F8FD] dark:hover:bg-[#13325C]/60'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <span
                      className={`mt-1 w-2.5 h-2.5 rounded-full shrink-0 ${
                        item.classification === 'confirmed'
                          ? 'bg-emerald-600 dark:bg-emerald-400'
                          : 'bg-amber-500 dark:bg-amber-400'
                      }`}
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="text-xs font-semibold text-[#10243A] dark:text-white">
                        {item.label}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#475569] dark:text-slate-400">
                        <Badge tone={STATUS_BADGE_TONE[item.classification]}>
                          {STATUS_LABEL[item.classification]}
                        </Badge>
                        <span className="capitalize">{item.category}</span>
                        {item.quote && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span dir="auto" className="italic">
                              “{item.quote}”
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-xs font-mono font-semibold text-[#2563EB] dark:text-[#22D3EE] tabular-nums">
                      {item.isoDate}
                    </div>
                    <div className="text-[11px] text-[#475569] dark:text-slate-400">
                      {item.precision === 'relative_estimate' ? 'Relative estimate' : 'Target date'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {model.unscheduled.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#10243A] dark:text-white">
            <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span className="tabular-nums">
              Unscheduled Deadlines &amp; Revision Allowances ({model.unscheduled.length})
            </span>
          </div>

          <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E3A5F] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-xl overflow-hidden bg-white dark:bg-[#0B2545]">
            {model.unscheduled.map((item) => {
              const isSelected = selectedRequirementId === item.id;
              const Icon = item.category === 'revision' ? RefreshCw : GitCommitHorizontal;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.requirement.start !== null) {
                      onSelectRequirement(item.id);
                    }
                  }}
                  className={`w-full text-left px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                    isSelected
                      ? 'bg-[#2563EB]/10 dark:bg-[#2563EB]/20'
                      : 'hover:bg-[#F5F8FD] dark:hover:bg-[#13325C]/60'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <Icon className="w-3.5 h-3.5 mt-0.5 text-[#475569] dark:text-slate-400 shrink-0" />
                    <div className="min-w-0 space-y-1">
                      <div className="text-xs font-semibold text-[#10243A] dark:text-white">
                        {item.label}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#475569] dark:text-slate-400">
                        <Badge tone={STATUS_BADGE_TONE[item.classification]}>
                          {STATUS_LABEL[item.classification]}
                        </Badge>
                        <span className="capitalize">{item.category}</span>
                        {item.quote && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span dir="auto" className="italic">
                              “{item.quote}”
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <span className="text-[11px] text-[#475569] dark:text-slate-400 shrink-0">
                    {item.dateLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
