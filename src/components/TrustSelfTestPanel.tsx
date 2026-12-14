import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Play,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  runSelfTestSuite,
  SELF_TEST_CASES,
  type SelfTestSuiteReport,
} from '../engine/selfTestCases';
import { Badge, Button } from './ui';

interface TrustSelfTestPanelProps {
  compact?: boolean;
}

const GROUP_FILTERS: Array<{ id: 'all' | 'core' | 'sentence' | 'stress' | 'budgets' | 'multilingual' | 'hostile'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'core', label: 'Core' },
  { id: 'sentence', label: 'Sentence & polarity' },
  { id: 'stress', label: 'Stress' },
  { id: 'budgets', label: 'Budgets' },
  { id: 'multilingual', label: 'Multilingual' },
  { id: 'hostile', label: 'Hostile' },
];

export const TrustSelfTestPanel: React.FC<TrustSelfTestPanelProps> = ({
  compact = false,
}) => {
  const [report, setReport] = useState<SelfTestSuiteReport | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [groupFilter, setGroupFilter] = useState<typeof GROUP_FILTERS[number]['id']>('all');
  const [copied, setCopied] = useState(false);

  const handleRunAll = () => {
    const nextReport = runSelfTestSuite();
    setReport(nextReport);
    setCopied(false);
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCopy = async () => {
    if (!report) return;
    const summaryText = [
      `BriefReady Self-Test Report (${report.ranAt})`,
      `Result: ${report.passedCount} of ${report.totalCount} checks passed in ${report.totalElapsedMs} ms`,
      '',
      ...report.results.map(
        (r) =>
          `[${r.passed ? 'PASS' : 'FAIL'}] ${r.title} (${r.elapsedMs} ms)\n  Expected: ${r.expectedSummary}\n  Actual: ${r.actualSummary}`
      ),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(summaryText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in non-HTTPS or sandboxed context
    }
  };

  const handleDownloadJson = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `briefready-self-test-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const visibleResults = report
    ? groupFilter === 'all'
      ? report.results
      : report.results.filter((r) => r.group === groupFilter)
    : [];

  return (
    <div className="space-y-3 rounded-[14px] border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/70 dark:bg-[#071A33]/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="p-2 rounded-lg bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#06B6D4]/15 dark:text-[#22D3EE] shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">
              Live Engine Trust Self-Test ({SELF_TEST_CASES.length} checks)
            </h3>
            <p className="text-[13px] text-[#475569] dark:text-slate-300">
              Runs the real local rule engine in your browser against core, sentence/polarity, stress, currency, Hindi/Hinglish, and hostile inputs.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="primary"
            size="xs"
            leadingIcon={Play}
            onClick={handleRunAll}
          >
            {report ? 'Re-run all checks' : 'Run all checks'}
          </Button>
          {report && (
            <>
              <Button
                type="button"
                variant="outline"
                size="xs"
                leadingIcon={Copy}
                onClick={() => void handleCopy()}
              >
                {copied ? 'Copied' : 'Copy results'}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                leadingIcon={Download}
                onClick={handleDownloadJson}
              >
                Download results (JSON)
              </Button>
            </>
          )}
        </div>
      </div>

      {report && (
        <div className="space-y-2.5 pt-2 border-t border-[#E2E8F0] dark:border-[#1E3A5F]">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <Badge tone={report.failedCount === 0 ? 'success' : 'danger'}>
                {report.passedCount} of {report.totalCount} checks passed
              </Badge>
              <span className="text-[13px] text-[#475569] dark:text-slate-300 tabular-nums">
                Completed in {report.totalElapsedMs} ms
              </span>
            </div>
            <span className="text-xs text-[#475569] dark:text-slate-300">
              Zero network calls · Real browser execution
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {GROUP_FILTERS.map((gf) => (
              <button
                key={gf.id}
                type="button"
                onClick={() => setGroupFilter(gf.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                  groupFilter === gf.id
                    ? 'bg-[#2563EB] text-white border-[#2563EB]'
                    : 'bg-white dark:bg-[#0B2545] text-[#475569] dark:text-slate-300 border-[#E2E8F0] dark:border-[#1E3A5F] hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                {gf.label}
              </button>
            ))}
          </div>

          <div
            className={`space-y-1.5 overflow-y-auto pr-1 ${
              compact ? 'max-h-56' : 'max-h-80'
            }`}
          >
            {visibleResults.map((item) => {
              const isExpanded = Boolean(expandedIds[item.id]) || !item.passed;
              return (
                <div
                  key={item.id}
                  className="rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] px-3 py-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => toggleExpand(item.id)}
                    className="w-full flex items-center justify-between gap-2 text-left"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {item.passed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                      )}
                      <span className="font-semibold text-[#10243A] dark:text-white truncate">
                        {item.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] text-[#475569] dark:text-slate-400 tabular-nums">
                        {item.elapsedMs} ms
                      </span>
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5 text-[#475569] dark:text-slate-300" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-[#475569] dark:text-slate-300" />
                      )}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="mt-2 pt-2 border-t border-[#E2E8F0] dark:border-[#1E3A5F] space-y-1 text-[11px]">
                      {item.expectations.map((exp, idx) => (
                        <div key={idx} className="flex items-start gap-1.5">
                          <span
                            className={`font-semibold shrink-0 ${
                              exp.passed
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {exp.passed ? 'PASS' : 'FAIL'}:
                          </span>
                          <span className="text-[#475569] dark:text-slate-300">
                            <strong className="text-[#10243A] dark:text-white">
                              Expected:
                            </strong>{' '}
                            {exp.label} ·{' '}
                            <strong className="text-[#10243A] dark:text-white">
                              Actual:
                            </strong>{' '}
                            {exp.actual}
                          </span>
                        </div>
                      ))}
                      {item.error && (
                        <p className="text-rose-600 dark:text-rose-400 font-medium">
                          Error: {item.error}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
