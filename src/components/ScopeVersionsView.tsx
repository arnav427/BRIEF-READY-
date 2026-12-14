import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  FileText,
  GitBranch,
  History,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  assessChangeImpact,
  buildScopeAgreementDocument,
  DRIFT_CLASSIFICATION_LABELS,
  formatChangeEstimateSummary,
  formatScopeAgreementAsMarkdown,
  getLatestScopeVersion,
  type AnalysisState,
  type ChangeRequestRecord,
  type SavedProject,
  type ScopeDriftClassification,
  type ScopeVersion,
} from '../engine/core';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ExpandablePanel,
  Input,
  PageHeader,
  SectionHeader,
  Select,
  StatCard,
  Textarea,
  type BadgeTone,
} from './ui';

interface ScopeVersionsViewProps {
  analysis: AnalysisState | null;
  projectId: string | null;
  projectTitle: string;
  projects: SavedProject[];
  isSignedIn: boolean;
  onReopenProject: (project: SavedProject) => void;
  onStartNewAnalysis: () => void;
  onOpenSaveProject: () => void;
  onLockInitialVersion: (approvedBy: string) => Promise<void>;
  onCreateManualChangeRequest: (params: {
    title: string;
    proposedChange: string;
    classification: ScopeDriftClassification;
    originalQuote: string | null;
    supportingExplanation: string;
    extraHours?: number | null;
    hourlyRate?: number | null;
    rateCurrency?: string;
  }) => Promise<void>;
  onGenerateChangeRequestReviewLink: (
    crId: string,
    recipientLabel: string,
    expiresInDays: number
  ) => Promise<void>;
  onApproveChangeRequestDirect: (
    crId: string,
    approvedBy: string,
    feedback?: string
  ) => Promise<void>;
  onRejectChangeRequest: (
    crId: string,
    rejectedBy: string,
    feedback?: string
  ) => Promise<void>;
  onSyncClientResponses: () => Promise<void>;
  onGoToDrift: () => void;
  onNotify: (msg: string) => void;
}

const CR_STATUS_TONE: Record<ChangeRequestRecord['status'], BadgeTone> = {
  draft: 'neutral',
  pending_client_approval: 'warning',
  approved: 'success',
  rejected: 'danger',
  withdrawn: 'neutral',
};

export const ScopeVersionsView: React.FC<ScopeVersionsViewProps> = ({
  analysis,
  projectId,
  projectTitle,
  projects,
  isSignedIn,
  onReopenProject,
  onStartNewAnalysis,
  onOpenSaveProject,
  onLockInitialVersion,
  onCreateManualChangeRequest,
  onGenerateChangeRequestReviewLink,
  onApproveChangeRequestDirect,
  onRejectChangeRequest,
  onSyncClientResponses,
  onGoToDrift,
  onNotify,
}) => {
  const scopeVersions: ScopeVersion[] = analysis?.scopeVersions ?? [];
  const changeRequests: ChangeRequestRecord[] = analysis?.changeRequests ?? [];
  const latestVersion = useMemo(
    () => getLatestScopeVersion(scopeVersions),
    [scopeVersions]
  );

  const [initialApprover, setInitialApprover] = useState('Client');
  const [crTitle, setCrTitle] = useState('');
  const [crText, setCrText] = useState('');
  const [crClassification, setCrClassification] = useState<ScopeDriftClassification>('new');
  const [crExplanation, setCrExplanation] = useState('');
  const [crExtraHours, setCrExtraHours] = useState('');
  const [crHourlyRate, setCrHourlyRate] = useState('');
  const [crCurrency, setCrCurrency] = useState('INR');
  const [recipientLabel, setRecipientLabel] = useState('Client Reviewer');
  const [expiryDays, setExpiryDays] = useState(14);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [crFormError, setCrFormError] = useState<string | null>(null);
  const [leftVersionId, setLeftVersionId] = useState<string>('');
  const [rightVersionId, setRightVersionId] = useState<string>('');
  const [agreementVersionId, setAgreementVersionId] = useState<string>('');

  const leftVersion =
    scopeVersions.find((v) => v.id === leftVersionId) ?? scopeVersions[0] ?? null;
  const rightVersion =
    scopeVersions.find((v) => v.id === rightVersionId) ??
    scopeVersions[scopeVersions.length - 1] ??
    null;

  const versionDiff = useMemo(() => {
    if (!leftVersion || !rightVersion) return null;
    const leftQuotes = new Set(
      leftVersion.requirements.map((r) => (r.quote ?? r.description).toLowerCase())
    );
    const rightQuotes = new Set(
      rightVersion.requirements.map((r) => (r.quote ?? r.description).toLowerCase())
    );
    const added = rightVersion.requirements.filter(
      (r) => !leftQuotes.has((r.quote ?? r.description).toLowerCase())
    );
    const removed = leftVersion.requirements.filter(
      (r) => !rightQuotes.has((r.quote ?? r.description).toLowerCase())
    );
    return { added, removed };
  }, [leftVersion, rightVersion]);

  const previewImpact = useMemo(() => {
    if (!crText.trim()) return null;
    return assessChangeImpact({
      classification: crClassification,
      newQuote: crText.trim(),
      proposedDescription: crText.trim(),
      baselineRequirements: latestVersion?.requirements ?? analysis?.requirements ?? [],
    });
  }, [crText, crClassification, latestVersion, analysis?.requirements]);

  const parsedExtraHours = crExtraHours.trim() ? Number(crExtraHours) : null;
  const parsedHourlyRate = crHourlyRate.trim() ? Number(crHourlyRate) : null;
  const previewEstimate = useMemo(
    () => formatChangeEstimateSummary(parsedExtraHours, parsedHourlyRate, crCurrency),
    [parsedExtraHours, parsedHourlyRate, crCurrency]
  );

  const agreementVersion =
    scopeVersions.find((v) => v.id === agreementVersionId) ?? latestVersion;
  const scopeAgreement = useMemo(() => {
    if (!agreementVersion) return null;
    return buildScopeAgreementDocument({
      projectTitle,
      scopeVersion: agreementVersion,
      changeRequests,
    });
  }, [agreementVersion, projectTitle, changeRequests]);

  if (!analysis) {
    return (
      <div className="space-y-6">
        <PageHeader
          icon={GitBranch}
          title="Scope Versions & Change Requests"
          subtitle="Lock immutable approved scope baselines (v1.0, v1.1, v2.0), assess 7-dimension qualitative impact, and route formal Change Requests to clients."
        />
        <EmptyState
          icon={Layers}
          title="No active scope loaded"
          description="Analyse a project brief or open an existing saved project to establish an immutable v1.0 scope baseline and manage Change Requests."
          action={
            <Button variant="primary" size="sm" onClick={onStartNewAnalysis}>
              Create Project Brief
            </Button>
          }
          secondaryAction={
            projects.length > 0 ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onReopenProject(projects[0])}
              >
                Open Latest Project ({projects[0].title})
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  }

  const handleCreateCrSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!crTitle.trim()) {
      setCrFormError('Enter a clear Change Request title before submitting.');
      document.getElementById('cr-title-input')?.focus();
      return;
    }
    if (!crText.trim()) {
      setCrFormError('Paste the exact client change message or quote before submitting.');
      document.getElementById('cr-quote-input')?.focus();
      return;
    }
    if (crText.length > 2000) {
      setCrFormError('Client change quote must be 2,000 characters or fewer.');
      document.getElementById('cr-quote-input')?.focus();
      return;
    }
    setCrFormError(null);
    setBusyId('create_cr');
    try {
      await onCreateManualChangeRequest({
        title: crTitle.trim(),
        proposedChange: crText.trim(),
        classification: crClassification,
        originalQuote: crText.trim(),
        supportingExplanation:
          crExplanation.trim() ||
          `Proposed ${DRIFT_CLASSIFICATION_LABELS[crClassification].toLowerCase()} relative to Scope v${latestVersion?.version ?? '1.0'}.`,
        extraHours: parsedExtraHours,
        hourlyRate: parsedHourlyRate,
        rateCurrency: crCurrency,
      });
      setCrTitle('');
      setCrText('');
      setCrExplanation('');
      setCrExtraHours('');
      setCrHourlyRate('');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        icon={GitBranch}
        title="Scope Versions & Change Requests"
        subtitle="Immutable approved scope baselines (v1.0, v1.1, v2.0) with 7-dimension impact assessment and atomic client Change Request approval."
        meta={[
          projectTitle || 'Active Workspace',
          latestVersion ? `Active Baseline: v${latestVersion.version}` : 'Draft (Unlocked)',
          `${scopeVersions.length} immutable version(s)`,
          `${changeRequests.length} change request(s)`,
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={onGoToDrift}>
              Open Scope Drift Detector
            </Button>
            {isSignedIn && projectId && (
              <Button
                variant="outline"
                size="sm"
                leadingIcon={RefreshCw}
                onClick={async () => {
                  setBusyId('sync');
                  try {
                    await onSyncClientResponses();
                  } finally {
                    setBusyId(null);
                  }
                }}
                disabled={busyId === 'sync'}
              >
                Sync Client Responses
              </Button>
            )}
          </div>
        }
      />

      {!projectId && (
        <Card className="border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-amber-900 dark:text-amber-200">
              This brief is currently in local memory. Save the project to persist immutable scope versions and generate tokenized client Change Request review links.
            </p>
            <Button variant="primary" size="xs" onClick={onOpenSaveProject}>
              Save Project
            </Button>
          </div>
        </Card>
      )}

      {/* Telemetry */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Active Approved Version"
          value={latestVersion ? `v${latestVersion.version}` : 'None'}
          sublabel={
            latestVersion
              ? `Locked ${new Date(latestVersion.approvedAt).toLocaleDateString()}`
              : 'Lock v1.0 below'
          }
          icon={Lock}
          tone={latestVersion ? 'success' : 'warning'}
        />
        <StatCard
          label="Immutable Versions"
          value={scopeVersions.length}
          sublabel="Prior snapshots never overwritten"
          icon={History}
          tone="brand"
        />
        <StatCard
          label="Pending Client Approval"
          value={
            changeRequests.filter((c) => c.status === 'pending_client_approval').length
          }
          sublabel="Awaiting tokenized sign-off"
          icon={Send}
          tone="warning"
        />
        <StatCard
          label="Approved Change Requests"
          value={changeRequests.filter((c) => c.status === 'approved').length}
          sublabel={`${changeRequests.filter((c) => c.status === 'rejected').length} rejected (baseline kept)`}
          icon={CheckCircle2}
          tone="success"
        />
      </div>

      {/* Lock Initial v1.0 or Create Formal Change Request */}
      {!latestVersion ? (
        <Card className="space-y-4">
          <SectionHeader
            title="Lock Initial Approved Scope Baseline (v1.0)"
            subtitle="Once locked, v1.0 becomes an immutable reference for all Scope Drift comparisons and subsequent v1.1 / v2.0 Change Requests."
          />
          <div className="flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="flex-1 max-w-sm">
              <label
                htmlFor="initial-approver"
                className="block text-[11px] font-semibold text-[#475569] dark:text-slate-400 mb-1"
              >
                Approved By (Client / Stakeholder)
              </label>
              <Input
                id="initial-approver"
                value={initialApprover}
                onChange={(e) => setInitialApprover(e.target.value)}
                placeholder="Client Name"
              />
            </div>
            <Button
              variant="primary"
              size="sm"
              leadingIcon={Lock}
              disabled={busyId === 'lock_v1'}
              onClick={async () => {
                setBusyId('lock_v1');
                try {
                  await onLockInitialVersion(initialApprover.trim() || 'Client');
                } finally {
                  setBusyId(null);
                }
              }}
            >
              Lock Approved Scope v1.0
            </Button>
          </div>
        </Card>
      ) : (
        <Card className="space-y-4">
          <SectionHeader
            title={`Create Formal Change Request (vs Approved Scope v${latestVersion.version})`}
            subtitle="Every Change Request evaluates 7 qualitative dimensions without inventing unverified costs or calendar dates."
          />
          <form onSubmit={handleCreateCrSubmit} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2">
                <label
                  htmlFor="cr-title-input"
                  className="block text-[11px] font-semibold text-[#475569] dark:text-slate-400 mb-1"
                >
                  Change Request Title
                </label>
                <Input
                  id="cr-title-input"
                  value={crTitle}
                  maxLength={160}
                  aria-invalid={Boolean(crFormError) && !crTitle.trim()}
                  onChange={(e) => {
                    setCrTitle(e.target.value);
                    if (crFormError) setCrFormError(null);
                  }}
                  placeholder="e.g., Add bilingual checkout and WhatsApp notifications"
                  className={
                    Boolean(crFormError) && !crTitle.trim()
                      ? '!border-rose-400 dark:!border-rose-600'
                      : ''
                  }
                />
              </div>
              <div>
                <label
                  htmlFor="cr-class-select"
                  className="block text-[11px] font-semibold text-[#475569] dark:text-slate-400 mb-1"
                >
                  Drift Classification
                </label>
                <Select
                  id="cr-class-select"
                  value={crClassification}
                  onChange={(e) =>
                    setCrClassification(e.target.value as ScopeDriftClassification)
                  }
                >
                  <option value="new">Addition (minor version bump)</option>
                  <option value="modified">Modification (minor version bump)</option>
                  <option value="existing">Clarification (minor version bump)</option>
                  <option value="removed">Removal (major version bump)</option>
                  <option value="contradictory">Contradiction (major version bump)</option>
                  <option value="unclear_change">Unclear Change</option>
                </Select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor="cr-quote-input"
                  className="block text-[11px] font-semibold text-[#475569] dark:text-slate-400"
                >
                  Exact Client Change Text / Quote
                </label>
                <span className="text-[11px] font-mono tabular-nums text-[#475569] dark:text-slate-400">
                  {crText.length.toLocaleString()} / 2,000 chars
                </span>
              </div>
              <Textarea
                id="cr-quote-input"
                rows={3}
                maxLength={2000}
                value={crText}
                aria-invalid={Boolean(crFormError) && (!crText.trim() || crText.length > 2000)}
                onChange={(e) => {
                  setCrText(e.target.value);
                  if (crFormError) setCrFormError(null);
                }}
                placeholder="Paste the client message requesting this change..."
                className={
                  Boolean(crFormError) && (!crText.trim() || crText.length > 2000)
                    ? '!border-rose-400 dark:!border-rose-600'
                    : ''
                }
              />
            </div>

            <div>
              <label
                htmlFor="cr-explanation-input"
                className="block text-[11px] font-semibold text-[#475569] dark:text-slate-400 mb-1"
              >
                Supporting Explanation (Optional)
              </label>
              <Input
                id="cr-explanation-input"
                value={crExplanation}
                onChange={(e) => setCrExplanation(e.target.value)}
                placeholder="Why this alters baseline deliverables or responsibilities"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33]">
              <div>
                <label
                  htmlFor="cr-extra-hours"
                  className="block text-[11px] font-semibold text-[#475569] dark:text-slate-400 mb-1"
                >
                  Extra hours (optional)
                </label>
                <Input
                  id="cr-extra-hours"
                  type="number"
                  min="0"
                  step="0.5"
                  value={crExtraHours}
                  onChange={(e) => setCrExtraHours(e.target.value)}
                  placeholder="e.g., 6"
                />
              </div>
              <div>
                <label
                  htmlFor="cr-hourly-rate"
                  className="block text-[11px] font-semibold text-[#475569] dark:text-slate-400 mb-1"
                >
                  Hourly rate (optional)
                </label>
                <Input
                  id="cr-hourly-rate"
                  type="number"
                  min="0"
                  step="1"
                  value={crHourlyRate}
                  onChange={(e) => setCrHourlyRate(e.target.value)}
                  placeholder="e.g., 1500"
                />
              </div>
              <div>
                <label
                  htmlFor="cr-rate-currency"
                  className="block text-[11px] font-semibold text-[#475569] dark:text-slate-400 mb-1"
                >
                  Currency
                </label>
                <Select
                  id="cr-rate-currency"
                  value={crCurrency}
                  onChange={(e) => setCrCurrency(e.target.value)}
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                </Select>
              </div>
              <div className="sm:col-span-3 text-xs text-[#10243A] dark:text-slate-200 flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="font-medium">{previewEstimate.summary}</span>
                <span className="text-[11px] text-[#475569] dark:text-slate-400">
                  {previewEstimate.disclaimer}
                </span>
              </div>
            </div>

            {previewImpact && (
              <div className="rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33] p-3.5 space-y-2">
                <p className="text-[11px] font-semibold text-[#10243A] dark:text-white">
                  7-Dimension Qualitative Impact Preview ({previewImpact.overallNote})
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {previewImpact.dimensions.map((dim) => (
                    <div
                      key={dim.dimension}
                      className="rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] p-2"
                    >
                      <p className="text-[11px] font-bold text-[#10243A] dark:text-white">
                        {dim.label}
                      </p>
                      <p className="text-[11px] text-[#475569] dark:text-slate-300 mt-0.5">
                        {dim.summary}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {crFormError && (
              <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                {crFormError}
              </p>
            )}

            <div className="flex justify-end">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                leadingIcon={Plus}
                disabled={busyId === 'create_cr'}
              >
                Create Formal Change Request
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Change Requests Queue */}
      <Card className="space-y-4">
        <SectionHeader
          title="Change Requests & Client Sign-off Links"
          subtitle="Approving a Change Request atomically creates a new immutable version (e.g., v1.1) while keeping all previous versions intact. Rejected requests leave the baseline untouched."
          actions={
            <div className="flex items-center gap-2">
              <Input
                value={recipientLabel}
                onChange={(e) => setRecipientLabel(e.target.value)}
                placeholder="Client Name"
                className="!w-40"
                aria-label="Client recipient label"
              />
              <Select
                value={expiryDays}
                onChange={(e) => setExpiryDays(Number(e.target.value))}
                className="!w-28"
                aria-label="Link expiration days"
              >
                <option value={7}>7 days</option>
                <option value={14}>14 days</option>
                <option value={30}>30 days</option>
              </Select>
            </div>
          }
        />

        {changeRequests.length === 0 ? (
          <p className="text-xs text-[#475569] dark:text-slate-400 py-5 text-center">
            No formal Change Requests created yet. Detect changes in Scope Drift or create one above.
          </p>
        ) : (
          <div className="space-y-3">
            {changeRequests.map((cr) => (
              <div
                key={cr.id}
                className="rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/60 dark:bg-[#071A33]/60 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={CR_STATUS_TONE[cr.status]}>
                        {cr.status.replace(/_/g, ' ')}
                      </Badge>
                      <Badge tone="info">
                        v{cr.baseVersion} → v{cr.targetProposedVersion}
                      </Badge>
                      <Badge tone="purple">{cr.driftType}</Badge>
                      {cr.resultingVersion && (
                        <Badge tone="success">
                          Created v{cr.resultingVersion}
                        </Badge>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-[#10243A] dark:text-white">
                      {cr.title}
                    </h3>
                    <p className="text-xs text-[#475569] dark:text-slate-300">
                      {cr.proposedChange}
                    </p>
                    {(() => {
                      const est = formatChangeEstimateSummary(
                        cr.extraHours,
                        cr.hourlyRate,
                        cr.rateCurrency
                      );
                      return (
                        <p className="text-[11px] text-[#10243A] dark:text-slate-300">
                          <span className="font-semibold">Change Estimator:</span> {est.summary}{' '}
                          <span className="text-[#475569] dark:text-slate-400">
                            ({est.disclaimer})
                          </span>
                        </p>
                      );
                    })()}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {cr.status !== 'approved' && cr.status !== 'rejected' && (
                      <>
                        {isSignedIn && projectId && !cr.shareUrl && (
                          <Button
                            size="xs"
                            variant="primary"
                            leadingIcon={Send}
                            disabled={busyId === cr.id}
                            onClick={async () => {
                              setBusyId(cr.id);
                              try {
                                await onGenerateChangeRequestReviewLink(
                                  cr.id,
                                  recipientLabel.trim() || 'Client',
                                  expiryDays
                                );
                              } finally {
                                setBusyId(null);
                              }
                            }}
                          >
                            Send Client Sign-off Link
                          </Button>
                        )}
                        <Button
                          size="xs"
                          variant="outline"
                          leadingIcon={CheckCircle2}
                          disabled={busyId === cr.id}
                          onClick={async () => {
                            setBusyId(cr.id);
                            try {
                              await onApproveChangeRequestDirect(
                                cr.id,
                                recipientLabel.trim() || 'Client'
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                        >
                          Approve & Bump to v{cr.targetProposedVersion}
                        </Button>
                        <Button
                          size="xs"
                          variant="danger"
                          leadingIcon={XCircle}
                          disabled={busyId === cr.id}
                          onClick={async () => {
                            setBusyId(cr.id);
                            try {
                              await onRejectChangeRequest(
                                cr.id,
                                recipientLabel.trim() || 'Client',
                                'Baseline scope retained.'
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                        >
                          Reject
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                {cr.shareUrl && (
                  <div className="rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-[#2563EB] dark:text-[#38BDF8] truncate max-w-xl">
                      {cr.shareUrl}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="xs"
                        variant="ghost"
                        leadingIcon={Copy}
                        onClick={() => {
                          void navigator.clipboard?.writeText(cr.shareUrl!);
                          onNotify('Client Change Request review link copied.');
                        }}
                      >
                        Copy
                      </Button>
                      <a
                        href={cr.shareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-[#E2E8F0] dark:border-[#1E3A5F] text-[#10243A] dark:text-slate-100 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C]"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Open Review
                      </a>
                    </div>
                  </div>
                )}

                <ExpandablePanel
                  title="7-Dimension Impact Assessment & Evidence"
                  summary={cr.impactAssessment.overallNote}
                >
                  {cr.originalQuote && (
                    <p className="text-xs">
                      <span className="font-semibold">Client Quote:</span> &ldquo;{cr.originalQuote}&rdquo;
                    </p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-1">
                    {cr.impactAssessment.dimensions.map((d) => (
                      <div
                        key={d.dimension}
                        className="rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] p-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-[#10243A] dark:text-white">
                            {d.label}
                          </span>
                          <Badge tone={d.source === 'ai' ? 'purple' : 'info'}>
                            {d.source}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-[#475569] dark:text-slate-300">
                          {d.summary}
                        </p>
                      </div>
                    ))}
                  </div>
                </ExpandablePanel>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Immutable Version History & Diff Viewer */}
      {scopeVersions.length > 0 && (
        <Card className="space-y-4">
          <SectionHeader
            title="Immutable Scope Version History & Comparison"
            subtitle="Every approved version is sealed with a SHA-256 scope hash and never overwritten."
          />

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {scopeVersions.map((v) => (
              <div
                key={v.id}
                className={`rounded-xl border p-4 space-y-2 ${
                  v.id === latestVersion?.id
                    ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20'
                    : 'border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/50 dark:bg-[#071A33]/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <Badge tone={v.id === latestVersion?.id ? 'success' : 'neutral'}>
                    v{v.version}
                  </Badge>
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Immutable
                  </span>
                </div>
                <p className="text-xs font-bold text-[#10243A] dark:text-white">
                  Approved by {v.approvedBy}
                </p>
                <p className="text-[11px] text-[#475569] dark:text-slate-400">
                  {new Date(v.approvedAt).toLocaleString()} · {v.requirements.length} reqs · {v.deliverables.length} deliverables
                </p>
                <p className="text-[10px] font-mono text-[#475569] dark:text-slate-500 truncate">
                  Hash: {v.scopeHash}
                </p>
              </div>
            ))}
          </div>

          {scopeVersions.length >= 2 && (
            <div className="rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-bold text-[#10243A] dark:text-white">
                  Compare Versions:
                </span>
                <Select
                  value={leftVersion?.id ?? ''}
                  onChange={(e) => setLeftVersionId(e.target.value)}
                  className="!w-36"
                  aria-label="Base version to compare"
                >
                  {scopeVersions.map((v) => (
                    <option key={v.id} value={v.id}>
                      v{v.version}
                    </option>
                  ))}
                </Select>
                <span className="text-xs text-[#475569] dark:text-slate-300">vs</span>
                <Select
                  value={rightVersion?.id ?? ''}
                  onChange={(e) => setRightVersionId(e.target.value)}
                  className="!w-36"
                  aria-label="Target version to compare"
                >
                  {scopeVersions.map((v) => (
                    <option key={v.id} value={v.id}>
                      v{v.version}
                    </option>
                  ))}
                </Select>
              </div>

              {versionDiff && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-3 space-y-1">
                    <p className="font-semibold text-emerald-800 dark:text-emerald-300">
                      Added / Updated in v{rightVersion?.version} ({versionDiff.added.length})
                    </p>
                    {versionDiff.added.length === 0 ? (
                      <p className="text-[#475569] dark:text-slate-400">No new requirements added.</p>
                    ) : (
                      versionDiff.added.map((r) => (
                        <p key={r.id} className="text-[#10243A] dark:text-slate-200">
                          + {r.description} {r.quote ? `("${r.quote}")` : ''}
                        </p>
                      ))
                    )}
                  </div>
                  <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 p-3 space-y-1">
                    <p className="font-semibold text-rose-800 dark:text-rose-300">
                      Removed / Replaced from v{leftVersion?.version} ({versionDiff.removed.length})
                    </p>
                    {versionDiff.removed.length === 0 ? (
                      <p className="text-[#475569] dark:text-slate-400">No items removed.</p>
                    ) : (
                      versionDiff.removed.map((r) => (
                        <p key={r.id} className="text-[#10243A] dark:text-slate-200">
                          − {r.description}
                        </p>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {/* Client-Readable Scope Agreement (Locked Version Only) */}
      {scopeAgreement && agreementVersion && (
        <Card id="scope-agreement-panel" className="space-y-4">
          <SectionHeader
            title={`Scope Agreement (Locked v${scopeAgreement.version})`}
            subtitle="Built strictly from the locked Scope Version — unapproved draft edits are never included."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {scopeVersions.length > 1 && (
                  <Select
                    value={agreementVersion.id}
                    onChange={(e) => setAgreementVersionId(e.target.value)}
                    className="!w-32"
                    aria-label="Scope Agreement version"
                  >
                    {scopeVersions.map((v) => (
                      <option key={v.id} value={v.id}>
                        v{v.version}
                      </option>
                    ))}
                  </Select>
                )}
                <Button
                  size="xs"
                  variant="outline"
                  leadingIcon={Copy}
                  onClick={() => {
                    const md = formatScopeAgreementAsMarkdown(scopeAgreement);
                    void navigator.clipboard?.writeText(md);
                    onNotify(`Scope Agreement v${scopeAgreement.version} copied as Markdown.`);
                  }}
                >
                  Copy Markdown
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  leadingIcon={Download}
                  onClick={() => {
                    const md = formatScopeAgreementAsMarkdown(scopeAgreement);
                    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `scope-agreement-v${scopeAgreement.version}.md`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                    onNotify(`Scope Agreement v${scopeAgreement.version} (.md) downloaded.`);
                  }}
                >
                  Download .md
                </Button>
                <Button
                  size="xs"
                  variant="primary"
                  leadingIcon={FileDown}
                  onClick={() => {
                    void import('../engine/pdfExport').then(({ downloadScopeAgreementPdf }) => {
                      downloadScopeAgreementPdf({
                        projectTitle,
                        scopeVersion: agreementVersion,
                        changeRequests,
                      });
                      onNotify(`Scope Agreement v${scopeAgreement.version} PDF downloaded.`);
                    });
                  }}
                >
                  Download PDF
                </Button>
              </div>
            }
          />

          <div className="rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/70 dark:bg-[#071A33]/60 p-4 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0] dark:border-[#1E3A5F]">
              <div className="flex items-center gap-2 font-bold text-[#10243A] dark:text-white">
                <FileText className="w-4 h-4 text-[#2563EB] dark:text-[#22D3EE]" />
                <span>{scopeAgreement.projectTitle}</span>
              </div>
              <div className="text-[11px] text-[#475569] dark:text-slate-400 tabular-nums">
                Locked {new Date(scopeAgreement.approvedAt).toLocaleString()} · Approved by{' '}
                {scopeAgreement.approvedBy}
              </div>
            </div>

            <div className="space-y-1.5">
              <h4 className="font-bold text-[#10243A] dark:text-white">Included</h4>
              {scopeAgreement.included.length === 0 ? (
                <p className="text-[#475569] dark:text-slate-400">
                  No confirmed items recorded in this locked version.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {scopeAgreement.included.map((item) => (
                    <li key={item.footnote} className="text-[#10243A] dark:text-slate-200">
                      <span className="font-mono font-semibold text-[#2563EB] dark:text-[#22D3EE]">
                        [{item.footnote}]
                      </span>{' '}
                      {item.description}{' '}
                      <span className="text-[#475569] dark:text-slate-400">
                        — {item.quote ? `“${item.quote}”` : 'User approved'}{' '}
                        {item.start !== null && item.end !== null
                          ? `[${item.start}, ${item.end}]`
                          : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {scopeAgreement.notIncludedClientSaidNotNeeded.length > 0 && (
              <div className="space-y-1.5">
                <h4 className="font-bold text-[#0F172A] dark:text-white">
                  Not included (client said not needed)
                </h4>
                <ul className="space-y-1 list-disc list-inside text-[#475569] dark:text-slate-300">
                  {scopeAgreement.notIncludedClientSaidNotNeeded.map((item, idx) => (
                    <li key={idx}>
                      [NOT NEEDED] {item.description}
                      {item.quote ? ` — “${item.quote}”` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="space-y-1.5">
              <h4 className="font-bold text-[#10243A] dark:text-white">
                Not included until agreed
              </h4>
              {scopeAgreement.notIncludedUntilAgreed.length === 0 ? (
                <p className="text-[#475569] dark:text-slate-400">
                  Any deliverables or features outside the Included section require a separate
                  Change Request before work begins.
                </p>
              ) : (
                <ul className="space-y-1 list-disc list-inside text-[#475569] dark:text-slate-300">
                  {scopeAgreement.notIncludedUntilAgreed.map((item, idx) => (
                    <li key={idx}>
                      [{item.classification.toUpperCase()}] {item.description}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-1.5">
              <h4 className="font-bold text-[#10243A] dark:text-white">Open questions</h4>
              {scopeAgreement.openQuestions.length === 0 ? (
                <p className="text-[#475569] dark:text-slate-400">
                  None open at the time this scope version was locked.
                </p>
              ) : (
                <ul className="space-y-1 list-disc list-inside text-[#475569] dark:text-slate-300">
                  {scopeAgreement.openQuestions.map((q, idx) => (
                    <li key={idx}>
                      [{q.priority.toUpperCase()}] {q.text}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-1.5">
              <h4 className="font-bold text-[#10243A] dark:text-white">
                How changes are handled
              </h4>
              {scopeAgreement.changesHandling.length === 0 ? (
                <p className="text-[#475569] dark:text-slate-400">
                  No Change Requests recorded yet. Any post-lock request is tracked as a formal
                  Change Request before updating the baseline.
                </p>
              ) : (
                <ul className="space-y-1 text-[#475569] dark:text-slate-300">
                  {scopeAgreement.changesHandling.map((cr) => (
                    <li key={cr.id}>
                      <strong className="text-[#10243A] dark:text-white">{cr.title}</strong> (
                      {cr.status.replace(/_/g, ' ')}, {cr.versionTransition}) —{' '}
                      {cr.estimateSummary}. {cr.estimateDisclaimer}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <p className="pt-2 border-t border-[#E2E8F0] dark:border-[#1E3A5F] text-[11px] text-[#475569] dark:text-slate-400">
              {scopeAgreement.disclaimer}
            </p>
          </div>
        </Card>
      )}
    </div>
  );
};
