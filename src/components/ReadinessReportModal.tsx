import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  FileDown,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  buildStructuredBrief,
  buildTimelineModel,
  evaluateProjectReadiness,
  PROJECT_TYPE_LABELS,
  TBC_TEXT,
  type AnalysisState,
  type ApprovalSnapshot,
  type ProjectStatus,
  type ReviewRequestRecord,
} from '../engine/core';
import { BrandMark } from './BrandMark';

interface ReadinessReportModalProps {
  open: boolean;
  onClose: () => void;
  projectTitle: string;
  projectStatus?: ProjectStatus;
  projectVersion?: number;
  ownerName?: string;
  analysis: AnalysisState;
  onNotify?: (msg: string) => void;
}

export const ReadinessReportModal: React.FC<ReadinessReportModalProps> = ({
  open,
  onClose,
  projectTitle,
  projectStatus,
  projectVersion = 1,
  ownerName,
  analysis,
  onNotify,
}) => {
  const [downloading, setDownloading] = useState(false);

  const readiness = useMemo(
    () =>
      evaluateProjectReadiness({
        analysis,
        projectStatus,
        scopeChanges: analysis.scopeChanges,
        reviewRequests: analysis.reviewRequests,
      }),
    [analysis, projectStatus]
  );

  const brief = useMemo(
    () =>
      buildStructuredBrief({
        projectType: analysis.projectType,
        requirements: analysis.requirements,
        questions: analysis.questions,
        manualOverrides: analysis.manualBriefOverrides,
        deliverableChecks: analysis.deliverableChecks,
      }),
    [analysis]
  );

  const timeline = useMemo(
    () => buildTimelineModel(analysis.requirements, analysis.analysedAt),
    [analysis.requirements, analysis.analysedAt]
  );
  const timelineItems = useMemo(
    () => [...timeline.scheduled, ...timeline.unscheduled],
    [timeline.scheduled, timeline.unscheduled]
  );

  if (!open) return null;

  const latestSnapshot: ApprovalSnapshot | null =
    analysis.approvalSnapshots?.[analysis.approvalSnapshots.length - 1] ?? null;
  const latestReview: ReviewRequestRecord | null =
    analysis.reviewRequests?.[analysis.reviewRequests.length - 1] ?? null;

  const statusTone =
    readiness.status === 'Client Approved' || readiness.status === 'Ready for Client Review'
      ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-900'
      : readiness.status === 'Needs Clarification'
        ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-900'
        : 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-900';

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const { downloadReadinessReportPdf } = await import('../engine/pdfExport');
      await downloadReadinessReportPdf({
        title: projectTitle || 'Project Scope Brief',
        analysis,
        readiness,
        ownerName,
        projectVersion,
        scopeChanges: analysis.scopeChanges,
        approvalSnapshot: latestSnapshot,
        latestReviewRequest: latestReview,
      });
      onNotify?.('Project Readiness Certificate PDF downloaded.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071A33]/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="readiness-report-title"
    >
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-[#0B2545] border border-slate-200 dark:border-[#1E3A5F] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#071A33] text-white flex items-center justify-between gap-3 border-b border-[#1E3A5F]">
          <div className="flex items-center gap-3 min-w-0">
            <BrandMark className="w-8 h-8 shrink-0" />
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#06B6D4]">
                BriefReady · Project Readiness Certificate
              </div>
              <h2 id="readiness-report-title" className="text-base font-bold truncate">
                {projectTitle || 'Untitled Project'}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownload()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] text-white hover:opacity-95 disabled:opacity-60 transition-opacity"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{downloading ? 'Generating PDF...' : 'Download Certificate PDF'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close readiness report preview"
              className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable 16-section preview */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 text-xs text-[#10243A] dark:text-slate-200 tabular-nums">
          {/* Status & Blockers Banner */}
          <div className={`p-4 rounded-xl border ${statusTone} space-y-2`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 font-bold text-sm">
                {readiness.canApproveForClient ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <ShieldAlert className="w-4 h-4" />
                )}
                <span>Readiness Status: {readiness.status}</span>
              </div>
              <span className="font-mono font-semibold tabular-nums">
                Clarity Score: {readiness.clarityScore !== null ? `${readiness.clarityScore}%` : 'N/A'}
              </span>
            </div>
            <p>{readiness.summary}</p>
            {readiness.blockers.length > 0 && (
              <ul className="space-y-1 pt-1">
                {readiness.blockers.map((blocker, idx) => (
                  <li key={idx} className="inline-flex items-center gap-1.5 mr-4 font-medium">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{blocker}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Grid Preview of Core Certificate Sections */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/70 dark:bg-[#071A33]/60 space-y-1.5">
              <h3 className="font-bold text-[#0B2545] dark:text-white">
                1. Project Metadata
              </h3>
              <p>Title: {projectTitle || 'Not provided'}</p>
              <p>Category: {PROJECT_TYPE_LABELS[analysis.projectType]}</p>
              <p>Prepared by: {ownerName?.trim() || 'Not provided'}</p>
              <p>Version: v{projectVersion}</p>
            </div>

            <div className="p-4 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/70 dark:bg-[#071A33]/60 space-y-1.5">
              <h3 className="font-bold text-[#0B2545] dark:text-white">
                2 &amp; 14. Verification &amp; Sign-off Summary
              </h3>
              <p>Verified / approved requirements: {readiness.confirmedCount}</p>
              <p>Unclear clauses: {readiness.unclearCount} · Missing decisions: {readiness.missingCount}</p>
              <p>Pending scope changes: {readiness.pendingScopeChangesCount}</p>
              <p>
                Client Sign-off:{' '}
                {latestReview
                  ? `${latestReview.status.replace(/_/g, ' ')} (v${latestReview.version})`
                  : 'Not requested yet'}
              </p>
            </div>

            <div className="p-4 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] space-y-1.5">
              <h3 className="font-bold text-[#0B2545] dark:text-white">
                4. Confirmed Deliverables ({brief.deliverables.length})
              </h3>
              {brief.deliverables.length === 0 ? (
                <p className="text-[#475569] dark:text-slate-400">{TBC_TEXT}</p>
              ) : (
                <ul className="space-y-1 list-disc list-inside">
                  {brief.deliverables.map((item) => (
                    <li key={item.id}>{item.text}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="p-4 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] space-y-1.5">
              <h3 className="font-bold text-[#0B2545] dark:text-white">
                10 &amp; 11. Timeline &amp; Constraints
              </h3>
              <p className="font-medium text-[#475569] dark:text-slate-400">
                Milestones ({timelineItems.length || brief.timeline.length}):
              </p>
              {timelineItems.length === 0 && brief.timeline.length === 0 ? (
                <p className="text-[#475569] dark:text-slate-400">{TBC_TEXT}</p>
              ) : (
                <ul className="space-y-0.5 list-disc list-inside">
                  {timelineItems.length > 0
                    ? timelineItems.map((t) => (
                        <li key={t.id}>
                          {t.label} ({t.dateLabel})
                        </li>
                      ))
                    : brief.timeline.map((t) => <li key={t.id}>{t.text}</li>)}
                </ul>
              )}
              <p className="font-medium text-[#475569] dark:text-slate-400 pt-1">
                Budget &amp; Constraints:
              </p>
              {brief.constraints.length === 0 ? (
                <p className="text-[#475569] dark:text-slate-400">{TBC_TEXT}</p>
              ) : (
                <ul className="space-y-0.5 list-disc list-inside">
                  {brief.constraints.map((c) => (
                    <li key={c.id}>{c.text}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="p-4 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] space-y-1.5">
              <h3 className="font-bold text-[#0B2545] dark:text-white">
                6 &amp; 13. Responsibilities &amp; Acceptance Criteria
              </h3>
              {brief.responsibilities.length === 0 ? (
                <p className="text-[#475569] dark:text-slate-400">Responsibilities: {TBC_TEXT}</p>
              ) : (
                <ul className="space-y-0.5 list-disc list-inside">
                  {brief.responsibilities.map((r) => (
                    <li key={r.id}>{r.text}</li>
                  ))}
                </ul>
              )}
              <p className="font-medium text-[#475569] dark:text-slate-400 pt-1">
                Acceptance Criteria:
              </p>
              {brief.acceptanceCriteria.length === 0 ? (
                <p className="text-[#475569] dark:text-slate-400">{TBC_TEXT}</p>
              ) : (
                <ul className="space-y-0.5 list-disc list-inside">
                  {brief.acceptanceCriteria.map((a) => (
                    <li key={a.id}>{a.text}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="p-4 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] space-y-1.5">
              <h3 className="font-bold text-[#0B2545] dark:text-white">
                7, 8, 9 &amp; 12. Questions, Blockers &amp; Scope Changes
              </h3>
              <p>Open clarification questions: {analysis.questions.filter((q) => q.status === 'open').length}</p>
              <p>Readiness Check blockers: {analysis.risks.length}</p>
              <p>Active contradictions: {readiness.activeContradictionsCount}</p>
              <p>Logged scope changes: {(analysis.scopeChanges ?? []).length}</p>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F5F8FD] dark:bg-[#071A33] border border-[#E2E8F0] dark:border-[#1E3A5F] flex items-start gap-2.5 text-[11px] text-[#475569] dark:text-slate-400">
            <FileCheck2 className="w-4 h-4 text-[#2563EB] dark:text-[#22D3EE] shrink-0 mt-0.5" />
            <span>
              Sections 1–16 (including verbatim quote offsets, original request excerpt, and honest scope-record disclaimer) are formatted into a branded multi-page A4 PDF upon download.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
