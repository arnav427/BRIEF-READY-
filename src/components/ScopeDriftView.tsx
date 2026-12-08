import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  FileDiff,
  FolderOpen,
  GitCompare,
  HelpCircle,
  MessageSquare,
  Send,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  PROJECT_TYPE_LABELS,
  resolveScopeDriftBaseline,
  summarizeScopeDrift,
  type AnalysisState,
  type SavedProject,
  type ScopeChangeRecord,
  type ScopeDriftClassification,
  type ScopeDriftDecision,
} from '../engine';
import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  EmptyState,
  ExpandablePanel,
  Input,
  PageHeader,
  SectionHeader,
  StatCard,
  Tabs,
  Textarea,
} from './ui';

interface ScopeDriftViewProps {
  analysis: AnalysisState | null;
  projectTitle: string;
  projects: SavedProject[];
  newMessageText: string;
  onNewMessageTextChange: (text: string) => void;
  onCompareMessage: (newMessage: string, useAiAssist: boolean) => Promise<void>;
  comparingAi: boolean;
  onDecideScopeChange: (
    changeId: string,
    decision: ScopeDriftDecision,
    dismissReason?: string
  ) => void;
  onSendToCommunication: (changes: ScopeChangeRecord[]) => void;
  onStartNewAnalysis: () => void;
  onReopenProject: (project: SavedProject) => void;
  onOpenAnalyseWorkspace: () => void;
  isSignedIn?: boolean;
  onOpenAuth?: () => void;
  aiBudgetNotice?: string | null;
}

const DRIFT_LABELS: Record<ScopeDriftClassification, string> = {
  new: 'New addition',
  modified: 'Modified scope',
  removed: 'Removed / excluded',
  contradictory: 'Contradictory',
  unclear_change: 'Unclear change',
  already_included: 'Already included',
  existing: 'Existing baseline',
};

const DRIFT_BADGE_TONE: Record<ScopeDriftClassification, BadgeTone> = {
  new: 'info',
  modified: 'warning',
  removed: 'danger',
  contradictory: 'danger',
  unclear_change: 'purple',
  already_included: 'success',
  existing: 'success',
};

const DECISION_LABELS: Record<ScopeDriftDecision, string> = {
  pending_review: 'Pending freelancer review',
  accepted_addition: 'Accepted addition (added to scope)',
  rejected_already_included: 'Rejected (already included)',
  clarification_required: 'Clarification required',
  client_confirmation_requested: 'Client confirmation requested',
  dismissed: 'Dismissed',
};

export const ScopeDriftView: React.FC<ScopeDriftViewProps> = ({
  analysis,
  projectTitle,
  projects,
  newMessageText,
  onNewMessageTextChange,
  onCompareMessage,
  comparingAi,
  onDecideScopeChange,
  onSendToCommunication,
  onStartNewAnalysis,
  onReopenProject,
  onOpenAnalyseWorkspace,
  isSignedIn = true,
  onOpenAuth,
  aiBudgetNotice,
}) => {
  const [useAiAssist, setUseAiAssist] = useState(false);
  const [filterClass, setFilterClass] = useState<'all' | ScopeDriftClassification>('all');
  const [dismissingId, setDismissingId] = useState<string | null>(null);
  const [dismissReasonDraft, setDismissReasonDraft] = useState('');

  const scopeChanges = analysis?.scopeChanges ?? [];
  const summary = useMemo(() => summarizeScopeDrift(scopeChanges), [scopeChanges]);

  const baselineResolution = useMemo(
    () => (analysis ? resolveScopeDriftBaseline(analysis) : null),
    [analysis]
  );
  const baselineItems = baselineResolution?.baselineRequirements ?? [];

  const filteredChanges = useMemo(() => {
    if (filterClass === 'all') return scopeChanges;
    return scopeChanges.filter((c) => c.classification === filterClass);
  }, [scopeChanges, filterClass]);

  if (!analysis) {
    return (
      <div className="space-y-6">
        <PageHeader
          icon={GitCompare}
          title="Scope Changes"
          subtitle="Compare follow-up client messages against your baseline scope to catch silent additions, modifications, removals, and conflicts."
        />

        <EmptyState
          icon={GitCompare}
          title="Load or create a baseline brief first"
          description="Create a project brief from an initial client request or open a saved project to establish the baseline scope before comparing follow-up messages."
          action={
            <Button variant="primary" size="md" onClick={onStartNewAnalysis}>
              Create Project Brief
            </Button>
          }
        />

        {projects.length > 0 && (
          <Card className="max-w-xl mx-auto space-y-3">
            <SectionHeader
              title="Open a saved baseline project"
              subtitle="Select a saved project to compare follow-up client messages against its scope."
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
                    <span>Load</span>
                  </span>
                </button>
              ))}
            </div>
          </Card>
        )}
      </div>
    );
  }

  const actionableForClient = scopeChanges.filter(
    (c) =>
      c.decision !== 'dismissed' &&
      c.decision !== 'rejected_already_included' &&
      c.classification !== 'existing'
  );

  return (
    <div className="space-y-6">
      <PageHeader
        icon={GitCompare}
        title="Scope Changes"
        subtitle="Compare follow-up client messages against your confirmed baseline. Detected changes never auto-approve."
        meta={[
          projectTitle || PROJECT_TYPE_LABELS[analysis.projectType],
          `${baselineItems.length} baseline item${baselineItems.length === 1 ? '' : 's'}`,
          baselineResolution?.isClientApprovedBaseline
            ? `Client-Approved Baseline v${baselineResolution.approvedSnapshotVersion}`
            : 'Draft Baseline',
        ]}
        actions={
          <>
            {actionableForClient.length > 0 && (
              <Button
                variant="primary"
                leadingIcon={Send}
                onClick={() => onSendToCommunication(actionableForClient)}
              >
                Send to Client Messages ({actionableForClient.length})
              </Button>
            )}
            <Button
              variant="outline"
              trailingIcon={ArrowRight}
              onClick={onOpenAnalyseWorkspace}
            >
              Split Workspace
            </Button>
          </>
        }
      />

      {/* Two-Column Comparison Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT: BASELINE SCOPE */}
        <Card padded={false} className="lg:col-span-5 overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33]/60 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {baselineResolution?.isClientApprovedBaseline ? (
                <Badge tone="success" icon={CheckCircle2}>
                  Client-Approved v{baselineResolution.approvedSnapshotVersion}
                </Badge>
              ) : (
                <Badge tone="warning" icon={Clock}>
                  Draft Baseline
                </Badge>
              )}
              <h2 className="text-xs font-bold text-[#10243A] dark:text-white truncate">
                Reference Scope
              </h2>
            </div>
            <span className="text-[11px] font-mono text-[#64748B] dark:text-slate-400 tabular-nums">
              {baselineItems.length} confirmed
            </span>
          </div>

          <div className="p-4 space-y-3 max-h-[460px] overflow-y-auto">
            {baselineItems.length === 0 ? (
              <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200">
                No confirmed baseline requirements yet. Comparing against the immutable initial
                client message ({analysis.originalText.length} chars).
              </div>
            ) : (
              <div className="space-y-2">
                {baselineItems.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33]/75 space-y-1"
                  >
                    <div className="text-xs font-semibold text-[#10243A] dark:text-white leading-snug">
                      {item.description}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[#64748B] dark:text-slate-400">
                      <span className="capitalize">{item.category.replace('_', ' ')}</span>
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
                ))}
              </div>
            )}

            <ExpandablePanel title="View original client message excerpt">
              <p
                dir="auto"
                className="text-xs text-[#64748B] dark:text-slate-300 leading-relaxed whitespace-pre-wrap bg-[#F5F8FD] dark:bg-[#071A33] p-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F]"
              >
                {analysis.originalText}
              </p>
            </ExpandablePanel>
          </div>
        </Card>

        {/* RIGHT: NEW CLIENT REQUEST */}
        <Card padded={false} className="lg:col-span-7 overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33]/60 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <GitCompare className="w-4 h-4 text-[#2563EB] dark:text-[#22D3EE] shrink-0" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#10243A] dark:text-white">
                Follow-Up Client Message
              </h2>
            </div>

            <Button
              variant="ghost"
              size="xs"
              onClick={() =>
                onNewMessageTextChange(
                  'Also add gift card checkout and move the launch to Friday this week. We no longer need the blog section, and make the checkout super fast.'
                )
              }
            >
              Load sample follow-up
            </Button>
          </div>

          <div className="p-4 sm:p-5 space-y-3.5">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[#10243A] dark:text-slate-200">
                Paste follow-up client email, WhatsApp, or chat message
              </span>
              <Textarea
                dir="auto"
                rows={7}
                value={newMessageText}
                onChange={(e) => onNewMessageTextChange(e.target.value)}
                placeholder="Paste the client's new message requesting additions, deadline shifts, removals, or modifications..."
                className="leading-relaxed"
              />
            </label>

            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33]/70 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <label
                    htmlFor="drift-ai-toggle"
                    className="text-xs font-semibold text-[#10243A] dark:text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#22D3EE]" />
                    <span>Optional AI semantic scope comparison</span>
                  </label>
                  <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                    Deterministic rules always run locally first. Opting in sends only the baseline
                    list and new message above; every quote is verified and nothing is auto-approved.
                  </p>
                </div>
                <input
                  id="drift-ai-toggle"
                  type="checkbox"
                  checked={useAiAssist}
                  onChange={(e) => setUseAiAssist(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-[#2563EB] cursor-pointer shrink-0"
                />
              </div>

              {useAiAssist && !isSignedIn && (
                <div
                  role="status"
                  className="p-2.5 rounded-lg border border-[#2563EB]/25 bg-white dark:bg-[#0B2545] flex flex-wrap items-center justify-between gap-2 text-xs text-[#10243A] dark:text-slate-200"
                >
                  <span>
                    Sign in to use AI assistance. The rule-based analysis works without an account.
                  </span>
                  {onOpenAuth && (
                    <button
                      type="button"
                      onClick={onOpenAuth}
                      className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] transition-colors shrink-0"
                    >
                      Sign in
                    </button>
                  )}
                </div>
              )}

              {aiBudgetNotice && (
                <div
                  role="status"
                  className="p-2.5 rounded-lg border border-amber-300/70 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200"
                >
                  {aiBudgetNotice}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-[#64748B] dark:text-slate-400 font-mono tabular-nums">
                {newMessageText.length.toLocaleString()} chars
              </span>

              <Button
                variant="primary"
                leadingIcon={FileDiff}
                disabled={comparingAi || !newMessageText.trim()}
                onClick={() => void onCompareMessage(newMessageText, useAiAssist)}
              >
                {comparingAi
                  ? 'Comparing scope...'
                  : baselineResolution?.isClientApprovedBaseline
                    ? 'Compare Against Approved Baseline'
                    : 'Compare Against Draft Baseline'}
              </Button>
            </div>
          </div>
        </Card>
      </div>

      {/* Scope Change Summary & Change Status Cards */}
      {scopeChanges.length > 0 && (
        <Card className="space-y-5">
          <SectionHeader
            title={`Detected Scope Changes (${summary.total})`}
            subtitle="Review each detected change below. Uncertain items are flagged for manual verification and never alter your brief without explicit approval."
            actions={
              <Button
                variant="outline"
                size="xs"
                leadingIcon={MessageSquare}
                onClick={() =>
                  onSendToCommunication(
                    actionableForClient.length > 0 ? actionableForClient : scopeChanges
                  )
                }
              >
                Send to Client Messages
              </Button>
            }
          />

          {/* Summary counters */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <StatCard label="Pending Review" value={summary.pendingReview} tone="default" />
            <StatCard label="New Additions" value={summary.newAdditions} tone="brand" />
            <StatCard label="Modified" value={summary.modified} tone="warning" />
            <StatCard
              label="Removed / Conflict"
              value={summary.removed + summary.contradictory}
              tone="danger"
            />
            <StatCard label="Unclear Change" value={summary.unclear} tone="default" />
            <StatCard label="Accepted" value={summary.acceptedAdditions} tone="success" />
          </div>

          {/* Classification filter bar */}
          <div className="w-fit max-w-full">
            <Tabs
              ariaLabel="Filter detected scope changes"
              activeId={filterClass}
              onChange={setFilterClass}
              items={[
                { id: 'all', label: 'All', count: scopeChanges.length },
                { id: 'new', label: 'New' },
                { id: 'modified', label: 'Modified' },
                { id: 'removed', label: 'Removed' },
                { id: 'contradictory', label: 'Contradictory' },
                { id: 'unclear_change', label: 'Unclear' },
                { id: 'already_included', label: 'Already included' },
              ]}
            />
          </div>

          {/* Change Status Cards */}
          <div className="space-y-3">
            {filteredChanges.map((change) => (
              <article
                key={change.id}
                className={`p-4 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/55 dark:bg-[#071A33]/65 space-y-3 ${
                  change.decision === 'dismissed' ? 'opacity-60' : ''
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={DRIFT_BADGE_TONE[change.classification]}>
                      {DRIFT_LABELS[change.classification]}
                    </Badge>
                    <span className="font-semibold text-[#10243A] dark:text-slate-200">
                      {DECISION_LABELS[change.decision]}
                    </span>
                    {change.needsReview && (
                      <Badge tone="purple" icon={AlertTriangle}>
                        Needs review
                      </Badge>
                    )}
                    {change.source === 'ai' && (
                      <Badge tone="info" icon={Sparkles}>
                        AI quote verified
                      </Badge>
                    )}
                  </div>

                  {change.newStart !== null && change.newEnd !== null && (
                    <span className="font-mono text-[11px] text-[#2563EB] dark:text-[#22D3EE] tabular-nums">
                      offset {change.newStart}–{change.newEnd}
                    </span>
                  )}
                </div>

                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-[#10243A] dark:text-white leading-snug">
                    {change.title}
                  </h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-300 leading-relaxed">
                    {change.reason} {change.impactSummary}
                  </p>
                </div>

                {/* Quotes comparison */}
                {(change.newQuote || change.baselineQuote || change.baselineDescription) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                    {change.newQuote && (
                      <div className="p-3 rounded-xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F]">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#2563EB] dark:text-[#38BDF8] mb-1">
                          New Client Quote
                        </div>
                        <p dir="auto" className="italic text-[#10243A] dark:text-slate-200">
                          “{change.newQuote}”
                        </p>
                      </div>
                    )}

                    {(change.baselineQuote || change.baselineDescription) && (
                      <div className="p-3 rounded-xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F]">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mb-1">
                          Linked Baseline Item
                        </div>
                        <p className="text-[#10243A] dark:text-slate-200">
                          {change.baselineDescription || 'Baseline requirement'}
                          {change.baselineQuote ? ` (“${change.baselineQuote}”)` : ''}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {change.decision === 'dismissed' && change.dismissReason && (
                  <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                    Dismiss reason: {change.dismissReason}
                  </p>
                )}

                {/* 5 Explicit User Decision Actions */}
                <div className="pt-2.5 border-t border-[#E2E8F0] dark:border-[#1E3A5F] flex flex-wrap items-center gap-2">
                  <Button
                    variant={change.decision === 'accepted_addition' ? 'primary' : 'outline'}
                    size="xs"
                    leadingIcon={Check}
                    onClick={() => onDecideScopeChange(change.id, 'accepted_addition')}
                  >
                    Accept addition
                  </Button>

                  <Button
                    variant={
                      change.decision === 'rejected_already_included' ? 'secondary' : 'outline'
                    }
                    size="xs"
                    leadingIcon={XCircle}
                    onClick={() => onDecideScopeChange(change.id, 'rejected_already_included')}
                  >
                    Already included
                  </Button>

                  <Button
                    variant={
                      change.decision === 'clarification_required' ? 'secondary' : 'outline'
                    }
                    size="xs"
                    leadingIcon={HelpCircle}
                    onClick={() => onDecideScopeChange(change.id, 'clarification_required')}
                  >
                    Clarify first
                  </Button>

                  <Button
                    variant={
                      change.decision === 'client_confirmation_requested' ? 'primary' : 'outline'
                    }
                    size="xs"
                    leadingIcon={ShieldAlert}
                    onClick={() => onDecideScopeChange(change.id, 'client_confirmation_requested')}
                  >
                    Ask client sign-off
                  </Button>

                  {dismissingId === change.id ? (
                    <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
                      <Input
                        type="text"
                        value={dismissReasonDraft}
                        onChange={(e) => setDismissReasonDraft(e.target.value)}
                        placeholder="Reason for dismissing..."
                        className="w-48 py-1"
                      />
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => {
                          onDecideScopeChange(
                            change.id,
                            'dismissed',
                            dismissReasonDraft.trim() || 'Dismissed by freelancer'
                          );
                          setDismissingId(null);
                          setDismissReasonDraft('');
                        }}
                      >
                        Confirm
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => {
                          setDismissingId(null);
                          setDismissReasonDraft('');
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setDismissingId(change.id);
                        setDismissReasonDraft(change.dismissReason ?? '');
                      }}
                    >
                      Dismiss
                    </Button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
};
