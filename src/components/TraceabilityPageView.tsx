import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FolderOpen,
  GitBranch,
  HelpCircle,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  buildHighlightPieces,
  PROJECT_TYPE_LABELS,
  type AnalysisState,
  type Classification,
  type HighlightRange,
  type SavedProject,
} from '../engine/core';
import type { Dictionary } from '../i18n';
import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  EmptyState,
  Input,
  PageHeader,
  SectionHeader,
} from './ui';

interface TraceabilityPageViewProps {
  dict: Dictionary;
  analysis: AnalysisState | null;
  projectTitle: string;
  projects: SavedProject[];
  selectedRequirementId: string | null;
  onSelectRequirement: (id: string) => void;
  onStartNewAnalysis: () => void;
  onReopenProject: (project: SavedProject) => void;
  onOpenProjects?: () => void;
  onOpenAnalyseWorkspace: () => void;
}

const CLASSIFICATION_BADGE: Record<
  Classification,
  { tone: BadgeTone; icon: React.ComponentType<{ className?: string }> }
> = {
  confirmed: { tone: 'success', icon: CheckCircle2 },
  unclear: { tone: 'warning', icon: AlertTriangle },
  missing: { tone: 'danger', icon: HelpCircle },
  suggested: { tone: 'info', icon: Sparkles },
};

export const TraceabilityPageView: React.FC<TraceabilityPageViewProps> = ({
  dict,
  analysis,
  projectTitle,
  projects,
  selectedRequirementId,
  onSelectRequirement,
  onStartNewAnalysis,
  onReopenProject,
  onOpenProjects,
  onOpenAnalyseWorkspace,
}) => {
  const [filterText, setFilterText] = useState('');

  const highlightRanges = useMemo<HighlightRange[]>(() => {
    if (!analysis) return [];
    return analysis.requirements
      .filter(
        (r) =>
          !r.dismissed &&
          r.start !== null &&
          r.end !== null &&
          (r.verification === 'verified' || r.verification === 'needs_review')
      )
      .map((r) => ({
        id: r.id,
        start: r.start as number,
        end: r.end as number,
        classification:
          r.verification === 'needs_review' && !r.userApproved
            ? 'needs_review'
            : r.classification === 'confirmed'
              ? 'confirmed'
              : 'unclear',
        active: r.id === selectedRequirementId,
      }));
  }, [analysis, selectedRequirementId]);

  const highlightPieces = useMemo(
    () => (analysis ? buildHighlightPieces(analysis.originalText, highlightRanges) : []),
    [analysis, highlightRanges]
  );

  const rows = useMemo(() => {
    if (!analysis) return [];
    const q = filterText.trim().toLowerCase();
    return analysis.requirements.filter((r) => {
      if (r.dismissed) return false;
      if (!q) return true;
      return (
        r.description.toLowerCase().includes(q) ||
        (r.quote ?? '').toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q)
      );
    });
  }, [analysis, filterText]);

  if (!analysis) {
    return (
      <div className="space-y-6">
        <PageHeader
          icon={GitBranch}
          title="Evidence & Sources"
          subtitle="Maps every extracted requirement and gap directly to its immutable client quotation, UTF-16 character offsets, and verification state."
        />

        <EmptyState
          icon={GitBranch}
          title="No active source evidence map loaded"
          description="Create a brief or open a saved project to inspect side-by-side quotation verification and exact character offsets."
          action={
            <Button variant="primary" size="md" onClick={onStartNewAnalysis}>
              Create a brief
            </Button>
          }
          secondaryAction={
            onOpenProjects ? (
              <Button variant="outline" size="md" onClick={onOpenProjects}>
                Open a project
              </Button>
            ) : undefined
          }
        />

        {projects.length > 0 && (
          <Card className="max-w-xl mx-auto space-y-3">
            <SectionHeader
              title="Open a saved project"
              subtitle="Inspect verified source quotes and offsets for a saved project."
            />
            <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E3A5F] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-xl overflow-hidden">
              {projects.slice(0, 4).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onReopenProject(p)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors"
                >
                  <span className="font-semibold text-[#10243A] dark:text-white truncate">
                    {p.title}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[#2563EB] dark:text-[#38BDF8] font-medium shrink-0">
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Open</span>
                  </span>
                </button>
              ))}
            </div>
          </Card>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={GitBranch}
        title="Evidence & Sources"
        subtitle="Click any highlighted phrase or verification row to synchronize selection across the immutable client message."
        meta={[
          projectTitle || PROJECT_TYPE_LABELS[analysis.projectType],
          `${rows.length} requirement${rows.length === 1 ? '' : 's'}`,
          `${analysis.originalText.length.toLocaleString()} source chars`,
        ]}
        actions={
          <Button
            variant="outline"
            trailingIcon={ArrowRight}
            onClick={onOpenAnalyseWorkspace}
          >
            Open Split Workspace
          </Button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Immutable Original Source */}
        <Card className="lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0] dark:border-[#1E3A5F]">
            <h2 className="text-sm font-bold text-[#10243A] dark:text-white">
              Immutable Source Request
            </h2>
            <span className="text-[11px] font-mono text-[#475569] dark:text-slate-400 tabular-nums">
              {analysis.originalText.length.toLocaleString()} chars
            </span>
          </div>

          <div
            dir="auto"
            className="p-4 rounded-xl bg-[#F5F8FD] dark:bg-[#071A33] border border-[#E2E8F0] dark:border-[#1E3A5F] text-sm leading-7 text-[#10243A] dark:text-slate-100 whitespace-pre-wrap break-words max-h-[520px] overflow-y-auto"
          >
            {highlightPieces.map((piece, idx) => {
              if (!piece.primaryClassification) {
                return <React.Fragment key={idx}>{piece.text}</React.Fragment>;
              }
              const colorClasses =
                piece.primaryClassification === 'confirmed'
                  ? piece.active
                    ? 'bg-emerald-300/85 dark:bg-emerald-500/50 text-slate-950 dark:text-white ring-2 ring-emerald-600'
                    : 'bg-emerald-100 dark:bg-emerald-900/45 text-emerald-950 dark:text-emerald-100'
                  : piece.primaryClassification === 'needs_review'
                    ? piece.active
                      ? 'bg-purple-300/85 dark:bg-purple-500/50 text-slate-950 dark:text-white ring-2 ring-purple-600'
                      : 'bg-purple-100 dark:bg-purple-900/45 text-purple-950 dark:text-purple-100'
                    : piece.active
                      ? 'bg-amber-300/85 dark:bg-amber-500/50 text-slate-950 dark:text-white ring-2 ring-amber-600'
                      : 'bg-amber-100 dark:bg-amber-900/45 text-amber-950 dark:text-amber-100';

              return (
                <mark
                  key={idx}
                  onClick={() => {
                    if (piece.highlightIds[0]) onSelectRequirement(piece.highlightIds[0]);
                  }}
                  className={`rounded-xs px-0.5 cursor-pointer ${colorClasses}`}
                >
                  {piece.text}
                </mark>
              );
            })}
          </div>
        </Card>

        {/* Right: Searchable Traceability Table */}
        <Card className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-[#10243A] dark:text-white">
              Source Verification Table ({rows.length})
            </h2>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#475569] dark:text-slate-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                type="search"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filter quote or requirement..."
                className="pl-8 py-1.5 text-xs"
              />
            </div>
          </div>

          <div className="overflow-x-auto border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33] text-[#475569] dark:text-slate-300">
                  <th className="py-2.5 px-3 font-semibold">Requirement</th>
                  <th className="py-2.5 px-3 font-semibold">Verbatim Quote &amp; Offset</th>
                  <th className="py-2.5 px-3 font-semibold">Status</th>
                  <th className="py-2.5 px-3 font-semibold">Verification</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3A5F]">
                {rows.map((r) => {
                  const isSelected = selectedRequirementId === r.id;
                  const meta = CLASSIFICATION_BADGE[r.classification];
                  return (
                    <tr
                      key={r.id}
                      onClick={() => {
                        if (r.start !== null) onSelectRequirement(r.id);
                      }}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#2563EB]/10 dark:bg-[#2563EB]/20'
                          : 'hover:bg-[#F5F8FD] dark:hover:bg-[#13325C]/50'
                      }`}
                    >
                      <td className="py-2.5 px-3 text-[#10243A] dark:text-white font-medium max-w-[220px]">
                        {r.description}
                      </td>
                      <td className="py-2.5 px-3 text-[#475569] dark:text-slate-300 max-w-[210px]">
                        {r.quote ? (
                          <div>
                            <span dir="auto" className="italic">
                              “{r.quote}”
                            </span>
                            {r.start !== null && (
                              <div className="font-mono text-[10px] text-[#2563EB] dark:text-[#38BDF8] tabular-nums">
                                [{r.start}..{r.end}]
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[#475569]/70 dark:text-slate-400">
                            Readiness Check item
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge tone={meta.tone} icon={meta.icon}>
                          {dict.status[r.classification]}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 text-[#475569] dark:text-slate-300">
                        {dict.status[r.verification]}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
};
