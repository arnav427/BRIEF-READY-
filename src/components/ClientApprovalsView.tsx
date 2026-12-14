import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileCheck2,
  FolderOpen,
  Lock,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  CLIENT_APPROVAL_DISCLAIMER,
  evaluateApprovalGate,
  evaluateProjectReadiness,
  getEffectiveApprovalStatus,
  hasScopeChangedSinceApproval,
  PROJECT_TYPE_LABELS,
  type AnalysisState,
  type ProjectStatus,
  type ReviewApprovalStatus,
  type ReviewRequestRecord,
  type SavedProject,
} from '../engine/core';
import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  SectionHeader,
  Select,
  StatCard,
} from './ui';

interface ClientApprovalsViewProps {
  analysis: AnalysisState | null;
  projectTitle: string;
  projectId: string | null;
  projectStatus: ProjectStatus;
  projectVersion: number;
  projects: SavedProject[];
  isSignedIn: boolean;
  onStartNewAnalysis: () => void;
  onReopenProject: (project: SavedProject) => void;
  onOpenSaveProject: () => void;
  onOpenRadar: () => void;
  onOpenReadinessReport: () => void;
  onPrepareApproval: (params: {
    recipientLabel: string;
    expiresInDays: number;
  }) => Promise<void>;
  onRevokeReviewLink: (request: ReviewRequestRecord) => Promise<void>;
  onSyncReviewStatuses: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const STATUS_LABELS: Record<ReviewApprovalStatus, string> = {
  draft: 'Draft',
  awaiting_client_review: 'Awaiting client review',
  changes_requested: 'Changes requested',
  approved: 'Client approved',
  revoked: 'Revoked',
  expired: 'Expired',
};

const STATUS_META: Record<
  ReviewApprovalStatus,
  { tone: BadgeTone; icon: React.ComponentType<{ className?: string }> }
> = {
  draft: { tone: 'neutral', icon: Clock },
  awaiting_client_review: { tone: 'info', icon: Send },
  changes_requested: { tone: 'warning', icon: AlertTriangle },
  approved: { tone: 'success', icon: CheckCircle2 },
  revoked: { tone: 'danger', icon: Ban },
  expired: { tone: 'neutral', icon: Clock },
};

export const ClientApprovalsView: React.FC<ClientApprovalsViewProps> = ({
  analysis,
  projectTitle,
  projectId,
  projectStatus,
  projectVersion,
  projects,
  isSignedIn,
  onStartNewAnalysis,
  onReopenProject,
  onOpenSaveProject,
  onOpenRadar,
  onOpenReadinessReport,
  onPrepareApproval,
  onRevokeReviewLink,
  onSyncReviewStatuses,
  onNotify,
}) => {
  const [recipientLabel, setRecipientLabel] = useState('Client / Project Sponsor');
  const [expiresInDays, setExpiresInDays] = useState(14);
  const [confirmedByFreelancer, setConfirmedByFreelancer] = useState(false);
  const [confirmCreateOpen, setConfirmCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const readiness = useMemo(
    () =>
      analysis
        ? evaluateProjectReadiness({
            analysis,
            projectStatus,
            scopeChanges: analysis.scopeChanges,
            reviewRequests: analysis.reviewRequests,
          })
        : null,
    [analysis, projectStatus]
  );

  const gate = useMemo(
    () => (analysis && readiness ? evaluateApprovalGate(analysis, readiness) : null),
    [analysis, readiness]
  );

  const scopeChangedAfterApproval = useMemo(
    () =>
      analysis
        ? hasScopeChangedSinceApproval(
            analysis,
            analysis.approvalSnapshots,
            analysis.reviewRequests
          )
        : false,
    [analysis]
  );

  if (!analysis || !readiness || !gate) {
    return (
      <div className="space-y-6">
        <PageHeader
          icon={ShieldCheck}
          title="Client Sign-off"
          subtitle="Create versioned, immutable scope snapshots and share token-secured read-only review links with your clients."
        />

        <EmptyState
          icon={ShieldCheck}
          title="No active project loaded for Client Sign-off"
          description="Create a project brief or open a saved cloud project to prepare a versioned client sign-off snapshot."
          action={
            <Button variant="primary" size="md" onClick={onStartNewAnalysis}>
              Create Project Brief
            </Button>
          }
        />

        {projects.length > 0 && (
          <Card className="max-w-xl mx-auto space-y-3">
            <SectionHeader
              title="Open a saved project"
              subtitle="Load a saved project to issue or monitor client review links."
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

  const requests = [...(analysis.reviewRequests ?? [])].reverse();
  const snapshots = [...(analysis.approvalSnapshots ?? [])].reverse();

  const handleRequestLinkConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!gate.canPrepare || !confirmedByFreelancer || !projectId || !isSignedIn) return;
    setConfirmCreateOpen(true);
  };

  const handleConfirmCreateApproval = async () => {
    if (!gate.canPrepare || !confirmedByFreelancer || !projectId || !isSignedIn) return;
    setSubmitting(true);
    try {
      await onPrepareApproval({
        recipientLabel: recipientLabel.trim() || 'Client / Project Sponsor',
        expiresInDays,
      });
      setConfirmedByFreelancer(false);
      setConfirmCreateOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyShareUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      onNotify('Client review link copied to clipboard.');
    } catch {
      onNotify('Could not copy automatically. Select and copy the link manually.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        icon={ShieldCheck}
        title="Client Sign-off"
        subtitle="Lock verified scope snapshots and issue token-secured read-only links for explicit client approval."
        meta={[
          projectTitle || PROJECT_TYPE_LABELS[analysis.projectType],
          `Version v${projectVersion}`,
          readiness.status,
        ]}
        actions={
          <>
            <Button
              variant="outline"
              leadingIcon={FileCheck2}
              onClick={onOpenReadinessReport}
            >
              Readiness Certificate PDF
            </Button>
            {requests.length > 0 && projectId && isSignedIn && (
              <Button
                variant="primary"
                leadingIcon={RefreshCw}
                disabled={syncing}
                onClick={async () => {
                  setSyncing(true);
                  try {
                    await onSyncReviewStatuses();
                  } finally {
                    setSyncing(false);
                  }
                }}
              >
                {syncing ? 'Syncing...' : 'Sync Client Responses'}
              </Button>
            )}
          </>
        }
      />

      {/* Re-Approval Needed Warning */}
      {scopeChangedAfterApproval && (
        <div className="p-4 rounded-2xl bg-amber-50/85 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 flex flex-wrap items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-950 dark:text-amber-100 space-y-1">
            <div className="font-bold">
              Scope modified after snapshot lock — new client re-approval recommended
            </div>
            <p className="text-amber-900/90 dark:text-amber-200/90">
              Confirmed requirements, manual brief overrides, or scope changes have been updated
              since the previous approval snapshot. Prepare a new versioned review link below to
              lock the updated scope.
            </p>
          </div>
        </div>
      )}

      {/* Gate Check & Prepare Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Readiness Gate Status */}
        <Card className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[#10243A] dark:text-white">
              {gate.canPrepare ? (
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              )}
              <span>Sign-off Readiness Gate</span>
            </div>
            <Badge tone={readiness.clarityScore !== null && readiness.clarityScore >= 75 ? 'success' : 'info'}>
              {readiness.clarityScore !== null ? `${readiness.clarityScore}% Clarity` : 'Unscored'}
            </Badge>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <StatCard
              label="Confirmed Items"
              value={readiness.confirmedCount}
              tone="success"
            />
            <StatCard
              label="Critical Blockers"
              value={readiness.openBlockersCount}
              tone={readiness.openBlockersCount > 0 ? 'danger' : 'success'}
            />
          </div>

          {gate.blockingReasons.length > 0 && (
            <div className="p-3.5 rounded-xl bg-rose-50/75 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 space-y-2 text-xs">
              <div className="font-bold text-rose-900 dark:text-rose-200">
                Resolve blockers before issuing client sign-off:
              </div>
              <ul className="space-y-1 text-rose-800 dark:text-rose-300 list-disc list-inside">
                {gate.blockingReasons.map((reason, i) => (
                  <li key={i}>{reason}</li>
                ))}
              </ul>
              <Button variant="outline" size="xs" onClick={onOpenRadar}>
                Resolve in Readiness Check
              </Button>
            </div>
          )}

          {gate.warnings.length > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-50/75 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900 space-y-1 text-xs">
              <div className="font-semibold text-amber-900 dark:text-amber-200">
                Remaining uncertainties (review recommended):
              </div>
              <ul className="space-y-1 text-amber-800 dark:text-amber-300 list-disc list-inside">
                {gate.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        {/* Prepare for Client Approval Form */}
        <Card className="lg:col-span-7 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[#10243A] dark:text-white">
            <Lock className="w-4 h-4 text-[#2563EB] dark:text-[#22D3EE]" />
            <span>Prepare for Client Sign-off</span>
          </div>

          {!isSignedIn || !projectId ? (
            <div className="p-4 rounded-xl bg-[#F5F8FD] dark:bg-[#071A33] border border-[#E2E8F0] dark:border-[#1E3A5F] space-y-3 text-xs">
              <p className="text-[#10243A] dark:text-slate-200">
                {!isSignedIn
                  ? 'Sign in and save this project to your cloud workspace to generate an immutable approval snapshot and shareable client review link.'
                  : 'Save this session to your cloud workspace first before issuing a client sign-off snapshot.'}
              </p>
              <Button variant="primary" onClick={onOpenSaveProject}>
                {!isSignedIn ? 'Sign in / Save Project' : 'Save Project to Cloud'}
              </Button>
            </div>
          ) : (
            <form onSubmit={handleRequestLinkConfirm} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#10243A] dark:text-slate-200">
                    Client / Reviewer Label
                  </span>
                  <Input
                    type="text"
                    required
                    maxLength={120}
                    value={recipientLabel}
                    onChange={(e) => setRecipientLabel(e.target.value)}
                    placeholder="e.g., Acme Corp Product Lead"
                    className="text-xs"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#10243A] dark:text-slate-200">
                    Link Expiration
                  </span>
                  <Select
                    value={expiresInDays}
                    onChange={(e) => setExpiresInDays(Number(e.target.value))}
                    className="text-xs"
                  >
                    <option value={7}>7 days</option>
                    <option value={14}>14 days</option>
                    <option value={30}>30 days</option>
                  </Select>
                </label>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#F5F8FD] dark:bg-[#071A33] border border-[#E2E8F0] dark:border-[#1E3A5F] text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmedByFreelancer}
                  onChange={(e) => setConfirmedByFreelancer(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 accent-[#2563EB] rounded shrink-0"
                />
                <span className="text-[#10243A] dark:text-slate-200 leading-relaxed">
                  I confirm that the deliverables, timeline milestones, and scope boundaries in
                  this snapshot accurately reflect what is ready for client sign-off.
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-[11px] text-[#475569] dark:text-slate-400">
                  {CLIENT_APPROVAL_DISCLAIMER}
                </span>
                <Button
                  type="submit"
                  variant="primary"
                  leadingIcon={Send}
                  disabled={!gate.canPrepare || !confirmedByFreelancer || submitting}
                >
                  {submitting ? 'Creating Snapshot...' : 'Create Versioned Review Link'}
                </Button>
              </div>
            </form>
          )}
        </Card>
      </div>

      {/* Review Link Records */}
      <Card className="space-y-4">
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E2E8F0] dark:border-[#1E3A5F]">
          <h2 className="text-sm font-bold text-[#10243A] dark:text-white">
            Issued Client Review Links ({requests.length})
          </h2>
          <span className="text-[11px] text-[#475569] dark:text-slate-400 tabular-nums">
            {snapshots.length} immutable snapshot{snapshots.length === 1 ? '' : 's'}
          </span>
        </div>

        {requests.length === 0 ? (
          <p className="text-xs text-[#475569] dark:text-slate-400 py-6 text-center">
            No client sign-off links have been created for this project yet.
          </p>
        ) : (
          <div className="space-y-3">
            {requests.map((req) => {
              const effectiveStatus = getEffectiveApprovalStatus(req);
              const snap = snapshots.find((s) => s.id === req.snapshotId);
              const statusMeta = STATUS_META[effectiveStatus];
              const StatusIcon = statusMeta.icon;
              return (
                <article
                  key={req.id}
                  className="p-4 rounded-xl bg-[#F5F8FD] dark:bg-[#071A33]/75 border border-[#E2E8F0] dark:border-[#1E3A5F] space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-[#10243A] dark:text-white tabular-nums">
                          Snapshot v{req.version} — {req.recipientLabel}
                        </span>
                        <Badge tone={statusMeta.tone} icon={StatusIcon}>
                          {STATUS_LABELS[effectiveStatus]}
                        </Badge>
                        {req.requiresReapproval && (
                          <Badge tone="warning" icon={AlertTriangle}>
                            Superseded by scope edit
                          </Badge>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-[#475569] dark:text-slate-400 tabular-nums">
                        Issued {new Date(req.createdAt).toLocaleString()} · Expires{' '}
                        {new Date(req.expiresAt).toLocaleDateString()}
                        {snap ? ` · Scope Hash ${snap.scopeHash.slice(0, 12)}` : ''}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {effectiveStatus === 'awaiting_client_review' && (
                        <>
                          <Button
                            variant="primary"
                            size="xs"
                            leadingIcon={Copy}
                            onClick={() => void handleCopyShareUrl(req.shareUrl)}
                          >
                            Copy Link
                          </Button>
                          <a
                            href={req.shareUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] text-[#10243A] dark:text-slate-200 hover:border-[#2563EB]/60"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Preview</span>
                          </a>
                        </>
                      )}
                      {effectiveStatus !== 'revoked' && effectiveStatus !== 'expired' && (
                        <Button
                          variant="ghost"
                          size="xs"
                          leadingIcon={Ban}
                          onClick={() => void onRevokeReviewLink(req)}
                          className="text-rose-700 dark:text-rose-300"
                        >
                          Revoke link
                        </Button>
                      )}
                    </div>
                  </div>

                  {req.respondedAt && (
                    <div className="p-3 rounded-lg bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] text-xs space-y-1">
                      <div className="flex items-center gap-1.5 font-semibold text-[#10243A] dark:text-white">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>
                          Response recorded by {req.clientName || 'Client'} on{' '}
                          {new Date(req.respondedAt).toLocaleString()}
                        </span>
                      </div>
                      {req.clientFeedback && (
                        <p className="text-[#475569] dark:text-slate-300">
                          Feedback: “{req.clientFeedback}”
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </Card>
      {/* Confirm Shareable Link Creation Modal */}
      <Modal
        open={confirmCreateOpen}
        onClose={() => {
          if (!submitting) setConfirmCreateOpen(false);
        }}
        title="Confirm client review link"
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button
              variant="outline"
              disabled={submitting}
              onClick={() => setConfirmCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              leadingIcon={Send}
              disabled={submitting}
              onClick={() => void handleConfirmCreateApproval()}
            >
              {submitting ? 'Creating link...' : 'Create link'}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
          <p>
            A frozen brief snapshot for{' '}
            <strong className="text-[#10243A] dark:text-white">
              {recipientLabel.trim() || 'Client / Project Sponsor'}
            </strong>{' '}
            will be stored on the server so your client can review and approve it.
          </p>
          <ul className="space-y-1.5 list-disc list-inside text-[#10243A] dark:text-slate-200">
            <li>
              <strong>Included in snapshot:</strong> verified scope items, deliverables, open
              questions, and clarity score.
            </li>
            <li>
              <strong>Excluded from snapshot:</strong> no email address, no raw client message,
              and no owner user ID.
            </li>
            <li>
              <strong>Visibility &amp; expiry:</strong> anyone with the link can view this
              snapshot for <strong>{expiresInDays} days</strong> (default 14 days) unless you
              revoke it earlier.
            </li>
          </ul>
        </div>
      </Modal>
    </div>
  );
};
