import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileCheck2,
  FileDown,
  FileText,
  FolderOpen,
  HelpCircle,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  buildStructuredBrief,
  calculateClarityScore,
  formatBriefAsMarkdown,
  PROJECT_TYPE_LABELS,
  type AnalysisState,
  type SavedProject,
} from '../engine/core';
import { Badge, Button, Card, EmptyState, Input, PageHeader } from './ui';

interface SavedBriefsViewProps {
  isSignedIn: boolean;
  projects: SavedProject[];
  activeAnalysis: AnalysisState | null;
  activeProjectId: string | null;
  activeProjectTitle: string;
  onReopenProjectToBrief: (project: SavedProject) => void;
  onOpenActiveBrief: () => void;
  onStartNewAnalysis: () => void;
  onSignInClick: () => void;
  onNotify: (msg: string) => void;
}

function downloadMdFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const SavedBriefsView: React.FC<SavedBriefsViewProps> = ({
  isSignedIn,
  projects,
  activeAnalysis,
  activeProjectId,
  activeProjectTitle,
  onReopenProjectToBrief,
  onOpenActiveBrief,
  onStartNewAnalysis,
  onSignInClick,
  onNotify,
}) => {
  const [search, setSearch] = useState('');

  const briefCards = useMemo(() => {
    const cards: Array<{
      id: string;
      title: string;
      isTemporaryActive: boolean;
      updatedAt: string;
      analysis: AnalysisState;
      project?: SavedProject;
    }> = [];

    if (activeAnalysis && !activeProjectId) {
      cards.push({
        id: 'active-temp-brief',
        title:
          activeProjectTitle ||
          `Current Session (${PROJECT_TYPE_LABELS[activeAnalysis.projectType]})`,
        isTemporaryActive: true,
        updatedAt: activeAnalysis.analysedAt ?? new Date().toISOString(),
        analysis: activeAnalysis,
      });
    }

    for (const p of projects) {
      const clarity = calculateClarityScore({
        projectType: p.projectType,
        requirements: p.requirements,
        questions: p.questions,
        naDecisions: p.naDecisions,
      });
      const state: AnalysisState = {
        originalText: p.originalText,
        projectType: p.projectType,
        sourceLanguage: p.sourceLanguage,
        outputLanguage: p.outputLanguage,
        requirements: p.requirements,
        questions: p.questions,
        contradictions: p.contradictions,
        risks: [],
        naDecisions: p.naDecisions,
        clarity,
        clarityHistory: p.clarityHistory,
        changeLog: [],
        manualBriefOverrides: p.manualBriefOverrides ?? {},
        deliverableChecks: p.deliverableChecks ?? {},
        scopeChanges: p.scopeChanges,
        approvalSnapshots: p.approvalSnapshots,
        reviewRequests: p.reviewRequests,
        aiUsed: p.aiUsed,
        aiNotice: null,
        analysedAt: p.updatedAt,
      };
      cards.push({
        id: p.id,
        title: p.title,
        isTemporaryActive: false,
        updatedAt: p.updatedAt,
        analysis: state,
        project: p,
      });
    }

    const q = search.trim().toLowerCase();
    if (!q) return cards;
    return cards.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        PROJECT_TYPE_LABELS[c.analysis.projectType].toLowerCase().includes(q)
    );
  }, [activeAnalysis, activeProjectId, activeProjectTitle, projects, search]);

  const handleCopyMarkdown = async (title: string, analysis: AnalysisState) => {
    const brief = buildStructuredBrief({
      projectType: analysis.projectType,
      requirements: analysis.requirements,
      questions: analysis.questions,
      manualOverrides: analysis.manualBriefOverrides,
      deliverableChecks: analysis.deliverableChecks,
    });
    const md = formatBriefAsMarkdown({
      title,
      projectType: analysis.projectType,
      brief,
      clarity: analysis.clarity,
      requirements: analysis.requirements,
    });
    try {
      await navigator.clipboard.writeText(md);
      onNotify(`Brief “${title}” copied to clipboard.`);
    } catch {
      onNotify('Could not copy automatically. Try exporting .md or PDF instead.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        icon={FileText}
        title="My Briefs"
        subtitle="Structured project briefs built strictly from confirmed commitments, open questions, and “To be confirmed” placeholders."
        meta={
          briefCards.length > 0
            ? [`${briefCards.length} brief${briefCards.length === 1 ? '' : 's'}`]
            : undefined
        }
        actions={
          <>
            {!isSignedIn && (
              <Button variant="outline" onClick={onSignInClick}>
                Sign in to sync briefs
              </Button>
            )}
            <Button variant="primary" leadingIcon={Plus} onClick={onStartNewAnalysis}>
              Create Project Brief
            </Button>
          </>
        }
      />

      {briefCards.length > 0 && (
        <div className="relative max-w-sm">
          <Search className="w-4 h-4 text-[#475569] dark:text-slate-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter briefs by title or category..."
            className="pl-9 bg-white dark:bg-[#0B2545]"
          />
        </div>
      )}

      {briefCards.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No project briefs available yet"
          description="Create a project brief from a client request or open a saved project. Your structured scope documents will appear here for Markdown and PDF export."
          action={
            <Button variant="primary" size="md" leadingIcon={Plus} onClick={onStartNewAnalysis}>
              Create Project Brief
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {briefCards.map((card) => {
            const brief = buildStructuredBrief({
              projectType: card.analysis.projectType,
              requirements: card.analysis.requirements,
              questions: card.analysis.questions,
              manualOverrides: card.analysis.manualBriefOverrides,
              deliverableChecks: card.analysis.deliverableChecks,
            });
            const tbcCount = [
              brief.objectives,
              brief.deliverables,
              brief.functional,
              brief.technical,
              brief.timeline,
              brief.constraints,
              brief.acceptanceCriteria,
            ].filter((arr) => arr.length === 0).length;
            const clarityScore = card.analysis.clarity.score;

            return (
              <Card
                key={card.id}
                className="flex flex-col justify-between gap-4 hover:border-[#2563EB]/50 dark:hover:border-[#3B82F6]/60 transition-colors"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569] dark:text-slate-400">
                        <span>{PROJECT_TYPE_LABELS[card.analysis.projectType]}</span>
                        {card.isTemporaryActive && (
                          <Badge tone="info" icon={Sparkles}>
                            Active Session
                          </Badge>
                        )}
                      </div>
                      <h2 className="text-base font-bold text-[#10243A] dark:text-white truncate">
                        {card.title}
                      </h2>
                    </div>

                    <Badge
                      tone={
                        clarityScore === null
                          ? 'neutral'
                          : clarityScore >= 75
                            ? 'success'
                            : clarityScore >= 50
                              ? 'warning'
                              : 'danger'
                      }
                    >
                      {clarityScore !== null ? `${clarityScore}% clarity` : 'N/A'}
                    </Badge>
                  </div>

                  <p className="text-xs text-[#475569] dark:text-slate-300 line-clamp-2 leading-relaxed">
                    {brief.overview}
                  </p>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#475569] dark:text-slate-400 tabular-nums">
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {brief.deliverables.length} deliverables
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <HelpCircle className="w-3.5 h-3.5" />
                      {brief.openQuestions.length} open questions
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{tbcCount} TBC sections</span>
                    <span aria-hidden="true">·</span>
                    <span>Updated {new Date(card.updatedAt).toLocaleDateString()}</span>
                  </div>
                </div>

                <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#1E3A5F] flex flex-wrap items-center justify-between gap-2">
                  <Button
                    variant="outline"
                    size="xs"
                    leadingIcon={FolderOpen}
                    onClick={() => {
                      if (card.project) {
                        onReopenProjectToBrief(card.project);
                      } else {
                        onOpenActiveBrief();
                      }
                    }}
                  >
                    Open Brief Editor
                  </Button>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="xs"
                      leadingIcon={Copy}
                      title="Copy Markdown brief"
                      onClick={() => void handleCopyMarkdown(card.title, card.analysis)}
                    >
                      Copy
                    </Button>
                    <Button
                      variant="outline"
                      size="xs"
                      leadingIcon={Download}
                      onClick={() => {
                        const briefDoc = buildStructuredBrief({
                          projectType: card.analysis.projectType,
                          requirements: card.analysis.requirements,
                          questions: card.analysis.questions,
                          manualOverrides: card.analysis.manualBriefOverrides,
                          deliverableChecks: card.analysis.deliverableChecks,
                        });
                        const md = formatBriefAsMarkdown({
                          title: card.title,
                          projectType: card.analysis.projectType,
                          brief: briefDoc,
                          clarity: card.analysis.clarity,
                          requirements: card.analysis.requirements,
                        });
                        const slug = card.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
                        downloadMdFile(`${slug || 'briefready-scope'}.md`, md);
                      }}
                    >
                      .md
                    </Button>
                    <Button
                      variant="outline"
                      size="xs"
                      leadingIcon={FileDown}
                      onClick={() => {
                        void import('../engine/pdfExport').then(({ downloadBriefAsPdf }) => {
                          downloadBriefAsPdf({
                            title: card.title,
                            analysis: card.analysis,
                          });
                          onNotify(`Brief PDF downloaded for “${card.title}”.`);
                        });
                      }}
                    >
                      Brief PDF
                    </Button>
                    <Button
                      variant="primary"
                      size="xs"
                      leadingIcon={FileCheck2}
                      onClick={() => {
                        void import('../engine/pdfExport').then(
                          ({ downloadReadinessReportPdf }) =>
                            downloadReadinessReportPdf({
                              title: card.title,
                              analysis: card.analysis,
                              projectVersion: card.project?.version ?? 1,
                              scopeChanges: card.analysis.scopeChanges,
                              approvalSnapshot:
                                card.analysis.approvalSnapshots?.[
                                  card.analysis.approvalSnapshots.length - 1
                                ] ?? null,
                              latestReviewRequest:
                                card.analysis.reviewRequests?.[
                                  card.analysis.reviewRequests.length - 1
                                ] ?? null,
                            })
                        ).then(() => {
                          onNotify(`Readiness Certificate PDF downloaded for “${card.title}”.`);
                        });
                      }}
                    >
                      Readiness PDF
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
