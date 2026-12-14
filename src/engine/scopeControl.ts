import { buildStructuredBrief, getRequirementEvidenceStatusLabel, PROJECT_TYPE_LABELS, TBC_TEXT } from './brief';
import { CLIENT_APPROVAL_DISCLAIMER } from './clientApproval';
import { sha256HexSync } from './hash';
import type {
  AnalysisState,
  Category,
  ChangeImpactAssessment,
  ChangeImpactDimension,
  ChangeImpactItem,
  ChangeRequestDriftType,
  ChangeRequestRecord,
  CoreDecision,
  PublicReviewSnapshot,
  Question,
  Requirement,
  ReviewRequestRecord,
  ScopeChangeRecord,
  ScopeDriftClassification,
  ScopeVersion,
  Verification,
} from './types';

export const ESTIMATION_REQUIRED_MESSAGE = 'Impact requires estimation and confirmation.';

export const DRIFT_CLASSIFICATION_LABELS: Record<ScopeDriftClassification, string> = {
  new: 'Addition',
  modified: 'Modification',
  removed: 'Removal',
  contradictory: 'Contradiction',
  already_included: 'Already included',
  existing: 'Clarification',
  unclear_change: 'Unclear',
};

export function mapDriftToChangeRequestType(
  classification: ScopeDriftClassification
): ChangeRequestDriftType {
  switch (classification) {
    case 'new':
      return 'addition';
    case 'modified':
      return 'modification';
    case 'removed':
      return 'removal';
    case 'contradictory':
      return 'contradiction';
    case 'already_included':
      return 'already_included';
    case 'existing':
      return 'clarification';
    case 'unclear_change':
      return 'unclear';
  }
}

export function parseVersionString(version: string): { major: number; minor: number } {
  const m = String(version || '1.0').trim().match(/^v?(\d+)(?:\.(\d+))?/i);
  if (!m) return { major: 1, minor: 0 };
  return {
    major: Math.max(1, Number(m[1]) || 1),
    minor: Math.max(0, Number(m[2]) || 0),
  };
}

export function compareScopeVersions(a: ScopeVersion, b: ScopeVersion): number {
  if (a.semanticMajor !== b.semanticMajor) {
    return a.semanticMajor - b.semanticMajor;
  }
  if (a.semanticMinor !== b.semanticMinor) {
    return a.semanticMinor - b.semanticMinor;
  }
  return a.approvedAt.localeCompare(b.approvedAt);
}

export function getLatestScopeVersion(versions: ScopeVersion[] | undefined): ScopeVersion | null {
  if (!versions || versions.length === 0) return null;
  return [...versions].sort(compareScopeVersions)[versions.length - 1] ?? null;
}

export function bumpSemanticVersion(
  currentVersion: string,
  driftType: ChangeRequestDriftType,
  explicitBump?: 'minor' | 'major'
): { version: string; semanticMajor: number; semanticMinor: number } {
  const parsed = parseVersionString(currentVersion);
  const bumpMode =
    explicitBump ??
    (driftType === 'removal' || driftType === 'contradiction' ? 'major' : 'minor');

  if (bumpMode === 'major') {
    const nextMajor = parsed.major + 1;
    return {
      version: `${nextMajor}.0`,
      semanticMajor: nextMajor,
      semanticMinor: 0,
    };
  }
  const nextMinor = parsed.minor + 1;
  return {
    version: `${parsed.major}.${nextMinor}`,
    semanticMajor: parsed.major,
    semanticMinor: nextMinor,
  };
}

function summarizeApprovedDecisions(
  requirements: Requirement[]
): Array<{ decision: CoreDecision; summary: string }> {
  const byDecision = new Map<CoreDecision, string[]>();
  for (const r of requirements) {
    if (r.dismissed || r.classification !== 'confirmed') continue;
    const key = r.coreDecision ?? 'scope';
    const existing = byDecision.get(key) ?? [];
    if (existing.length < 3) {
      existing.push(r.quote ? `"${r.quote}"` : r.description);
      byDecision.set(key, existing);
    }
  }
  return Array.from(byDecision.entries()).map(([decision, quotes]) => ({
    decision,
    summary: quotes.join('; '),
  }));
}

function computeScopeVersionHash(params: {
  version: string;
  projectType: string;
  requirements: Requirement[];
  changeRequestIds: string[];
}): string {
  const canonical = JSON.stringify({
    version: params.version,
    projectType: params.projectType,
    reqs: params.requirements
      .filter((r) => !r.dismissed && r.polarity !== 'exclude' && r.classification === 'confirmed')
      .map((r) => ({ id: r.id, category: r.category, quote: r.quote, description: r.description }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    changeRequestIds: [...params.changeRequestIds].sort(),
  });
  return sha256HexSync(canonical);
}

/**
 * Creates the initial immutable v1.0 approved baseline ScopeVersion.
 */
export function createInitialScopeVersion(params: {
  projectId: string;
  analysis: AnalysisState;
  approvedBy: string;
  approvedAt?: string;
  title?: string;
}): ScopeVersion {
  const { projectId, analysis, approvedBy, approvedAt = new Date().toISOString(), title } = params;
  const brief = buildStructuredBrief({
    projectType: analysis.projectType,
    requirements: analysis.requirements,
    questions: analysis.questions,
    manualOverrides: analysis.manualBriefOverrides,
    deliverableChecks: analysis.deliverableChecks,
  });

  const confirmedReqs = analysis.requirements.filter(
    (r) =>
      !r.dismissed &&
      r.polarity !== 'exclude' &&
      r.classification === 'confirmed' &&
      (r.verification === 'verified' || r.userApproved)
  );

  const explicitlyNotRequiredItems = analysis.requirements.filter(
    (r) =>
      !r.dismissed &&
      r.polarity === 'exclude' &&
      r.classification === 'confirmed' &&
      (r.verification === 'verified' || r.userApproved)
  );

  const evidenceRefs = confirmedReqs.map((r) => ({
    requirementId: r.id,
    quote: r.quote,
    start: r.start,
    end: r.end,
    verification: r.verification,
    messageId: r.messageId ?? null,
  }));

  const scopeHash = computeScopeVersionHash({
    version: '1.0',
    projectType: analysis.projectType,
    requirements: confirmedReqs,
    changeRequestIds: [],
  });

  const notIncludedItems = analysis.requirements.filter(
    (r) => !r.dismissed && (r.classification === 'missing' || r.classification === 'unclear')
  );
  const openQuestions = analysis.questions.filter((q) => q.status === 'open');

  return {
    id: `sv_1_0_${sha256HexSync(`${projectId}:${approvedAt}`).slice(0, 10)}`,
    projectId,
    version: '1.0',
    semanticMajor: 1,
    semanticMinor: 0,
    parentVersionId: null,
    title: (title?.trim() || 'Approved Baseline Scope v1.0').slice(0, 160),
    projectType: analysis.projectType,
    scopeSummary: brief.overview || TBC_TEXT,
    deliverables: brief.deliverables.slice(0, 40),
    requirements: confirmedReqs,
    notIncludedItems,
    explicitlyNotRequiredItems,
    openQuestions,
    approvedDecisions: summarizeApprovedDecisions(confirmedReqs),
    evidenceRefs,
    changeRequestIds: [],
    approvalStatus: 'approved',
    approvedBy: approvedBy.trim() || 'Client',
    approvedAt,
    scopeHash,
    immutable: true,
  };
}

/**
 * Produces the next immutable ScopeVersion from an existing immutable version and an approved ChangeRequestRecord.
 * Never mutates `parentVersion` in place.
 */
export function createNextScopeVersion(params: {
  parentVersion: ScopeVersion;
  changeRequest: ChangeRequestRecord;
  approvedBy: string;
  approvedAt?: string;
  explicitBump?: 'minor' | 'major';
}): ScopeVersion {
  const {
    parentVersion,
    changeRequest,
    approvedBy,
    approvedAt = new Date().toISOString(),
    explicitBump,
  } = params;

  const nextVer = bumpSemanticVersion(
    parentVersion.version,
    changeRequest.driftType,
    explicitBump
  );

  let nextRequirements = parentVersion.requirements.map((r) => ({ ...r }));
  let nextDeliverables = parentVersion.deliverables.map((d) => ({ ...d }));

  if (changeRequest.driftType === 'removal') {
    nextRequirements = nextRequirements.filter((r) => {
      if (changeRequest.baselineQuote && r.quote === changeRequest.baselineQuote) {
        return false;
      }
      if (changeRequest.baselineDescription && r.description === changeRequest.baselineDescription) {
        return false;
      }
      return true;
    });
  } else if (changeRequest.driftType === 'modification' || changeRequest.driftType === 'contradiction') {
    let replaced = false;
    nextRequirements = nextRequirements.map((r) => {
      if (
        !replaced &&
        ((changeRequest.baselineQuote && r.quote === changeRequest.baselineQuote) ||
          (changeRequest.baselineDescription && r.description === changeRequest.baselineDescription))
      ) {
        replaced = true;
        return {
          ...r,
          description: changeRequest.proposedChange,
          quote: changeRequest.originalQuote,
          start: changeRequest.start,
          end: changeRequest.end,
          verification: changeRequest.verification,
          userApproved: true,
        };
      }
      return r;
    });
    if (!replaced) {
      nextRequirements.push({
        id: `cr_req_${changeRequest.id}`,
        description: changeRequest.proposedChange,
        category: inferCategoryFromChangeText(changeRequest.proposedChange),
        classification: 'confirmed',
        quote: changeRequest.originalQuote,
        start: changeRequest.start,
        end: changeRequest.end,
        verification: changeRequest.verification,
        userApproved: true,
        source: 'user',
        coreDecision: 'scope',
      });
    }
  } else if (changeRequest.driftType !== 'already_included') {
    const newReqId = `cr_req_${changeRequest.id}`;
    nextRequirements.push({
      id: newReqId,
      description: changeRequest.proposedChange,
      category: inferCategoryFromChangeText(changeRequest.proposedChange),
      classification: 'confirmed',
      quote: changeRequest.originalQuote,
      start: changeRequest.start,
      end: changeRequest.end,
      verification: changeRequest.verification,
      userApproved: true,
      source: 'user',
      coreDecision: 'scope',
    });
    nextDeliverables.push({
      id: `deliv_${changeRequest.id}`,
      text: changeRequest.proposedChange,
      sourceRequirementId: newReqId,
    });
  }

  const nextChangeIds = [...parentVersion.changeRequestIds, changeRequest.id];
  const nextEvidenceRefs = nextRequirements.map((r) => ({
    requirementId: r.id,
    quote: r.quote,
    start: r.start,
    end: r.end,
    verification: r.verification,
    messageId: r.messageId ?? null,
  }));

  const scopeHash = computeScopeVersionHash({
    version: nextVer.version,
    projectType: parentVersion.projectType,
    requirements: nextRequirements,
    changeRequestIds: nextChangeIds,
  });

  return {
    id: `sv_${nextVer.semanticMajor}_${nextVer.semanticMinor}_${sha256HexSync(
      `${parentVersion.projectId}:${changeRequest.id}:${approvedAt}`
    ).slice(0, 10)}`,
    projectId: parentVersion.projectId,
    version: nextVer.version,
    semanticMajor: nextVer.semanticMajor,
    semanticMinor: nextVer.semanticMinor,
    parentVersionId: parentVersion.id,
    title: `${parentVersion.title.replace(/\s+v\d+\.\d+$/i, '')} v${nextVer.version}`,
    projectType: parentVersion.projectType,
    scopeSummary: parentVersion.scopeSummary,
    deliverables: nextDeliverables,
    requirements: nextRequirements,
    notIncludedItems: parentVersion.notIncludedItems ?? [],
    explicitlyNotRequiredItems: parentVersion.explicitlyNotRequiredItems ?? [],
    openQuestions: parentVersion.openQuestions ?? [],
    approvedDecisions: summarizeApprovedDecisions(nextRequirements),
    evidenceRefs: nextEvidenceRefs,
    changeRequestIds: nextChangeIds,
    approvalStatus: 'approved',
    approvedBy: approvedBy.trim() || 'Client',
    approvedAt,
    scopeHash,
    immutable: true,
  };
}

function inferCategoryFromChangeText(text: string): Category {
  const lower = text.toLowerCase();
  if (/\b(budget|price|cost|\$|₹|inr|usd|eur|lakh)\b/.test(lower)) return 'budget';
  if (/\b(deadline|date|launch|week|month|diwali|oct|nov|dec|jan|feb|mar|apr|may|jun|jul|aug|sep)\b/.test(lower)) {
    return 'deadline';
  }
  if (/\b(android|ios|wordpress|shopify|react|flutter|hosting|domain)\b/.test(lower)) return 'platform';
  if (/\b(payment|stripe|razorpay|whatsapp|analytics|api)\b/.test(lower)) return 'integration';
  if (/\b(revision|review|sign-off|approval)\b/.test(lower)) return 'revision';
  return 'feature';
}

/**
 * Generates a structured 7-dimension qualitative impact assessment.
 * NEVER fabricates prices or delivery dates: whenever explicit client-supplied figures
 * are missing, emits `Impact requires estimation and confirmation.`.
 */
export function assessChangeImpact(params: {
  classification: ScopeDriftClassification;
  newQuote: string | null;
  proposedDescription: string;
  baselineQuote?: string | null;
  baselineRequirements?: Requirement[];
  aiSuggestedImpactNote?: string;
}): ChangeImpactAssessment {
  const {
    classification,
    newQuote,
    proposedDescription,
    baselineQuote,
    baselineRequirements = [],
    aiSuggestedImpactNote,
  } = params;

  const evidenceCorpus = `${newQuote ?? ''} ${proposedDescription}`.trim();
  const hasExplicitCost =
    /(?:\$|₹|€|£)\s*\d|\b\d+(?:,\d{3})*(?:\.\d+)?\s*(?:usd|inr|eur|gbp|lakh|lakhs|rupees?|dollars?)\b/i.test(
      newQuote ?? ''
    );
  const hasExplicitDate =
    /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)|\d+\s+(?:days?|weeks?|months?))\b/i.test(
      newQuote ?? ''
    );

  const quoteTag = newQuote ? `"${newQuote}"` : 'this request';

  const dimensions: ChangeImpactItem[] = [
    {
      dimension: 'deliverables',
      label: 'Deliverables',
      summary:
        classification === 'removed'
          ? `Removes or scopes down deliverable coverage tied to ${baselineQuote ? `"${baselineQuote}"` : quoteTag}.`
          : classification === 'already_included' || classification === 'existing'
            ? `Matches existing baseline deliverable; no extra deliverable added.`
            : `Modifies or expands deliverables in the active scope baseline (${quoteTag}).`,
      requiresEstimationConfirmation: classification !== 'already_included' && classification !== 'existing',
      source: 'evidence',
      evidenceQuote: newQuote,
    },
    {
      dimension: 'timeline',
      label: 'Timeline',
      summary: hasExplicitDate
        ? `Client referenced explicit timing in ${quoteTag}. Confirm impact against milestone dependencies.`
        : classification === 'already_included' || classification === 'existing'
          ? 'No schedule change expected; item already exists in approved baseline.'
          : ESTIMATION_REQUIRED_MESSAGE,
      requiresEstimationConfirmation: !hasExplicitDate && classification !== 'already_included' && classification !== 'existing',
      source: 'evidence',
      evidenceQuote: newQuote,
    },
    {
      dimension: 'budget_cost',
      label: 'Budget / Cost',
      summary: hasExplicitCost
        ? `Client referenced an explicit amount in ${quoteTag}. Confirm commercial terms in writing.`
        : classification === 'already_included' || classification === 'existing'
          ? 'Covered under existing approved scope unless new details are added.'
          : ESTIMATION_REQUIRED_MESSAGE,
      requiresEstimationConfirmation: !hasExplicitCost && classification !== 'already_included' && classification !== 'existing',
      source: 'evidence',
      evidenceQuote: newQuote,
    },
    {
      dimension: 'technical_complexity',
      label: 'Technical Complexity',
      summary: /\b(payment|stripe|razorpay|api|sync|integration|auth|login|database|multi|mobile|app|offline|realtime)\b/i.test(
        evidenceCorpus
      )
        ? `Introduces integration, data, or platform engineering considerations for ${quoteTag}. ${ESTIMATION_REQUIRED_MESSAGE}`
        : classification === 'already_included' || classification === 'existing'
          ? 'Consistent with technical architecture already agreed.'
          : `Technical effort depends on detailed specification. ${ESTIMATION_REQUIRED_MESSAGE}`,
      requiresEstimationConfirmation: classification !== 'already_included' && classification !== 'existing',
      source: 'evidence',
      evidenceQuote: newQuote,
    },
    {
      dimension: 'dependencies',
      label: 'Dependencies',
      summary:
        baselineRequirements.some((b) => b.category === 'content_ownership' || b.category === 'integration')
          ? 'Cross-check existing third-party credentials, APIs, and client-supplied content dependencies.'
          : 'Confirm whether third-party accounts, content, or hosting access are needed before work starts.',
      requiresEstimationConfirmation: classification !== 'already_included' && classification !== 'existing',
      source: 'evidence',
      evidenceQuote: newQuote,
    },
    {
      dimension: 'responsibilities',
      label: 'Responsibilities',
      summary:
        /\b(client|you|we|i will|kaun|content|photos|hosting|domain)\b/i.test(evidenceCorpus)
          ? `Clarify client vs delivery-team ownership referenced in ${quoteTag}.`
          : 'Confirm who provides content, configuration access, and milestone sign-off for this change.',
      requiresEstimationConfirmation: classification === 'unclear_change' || classification === 'new',
      source: 'evidence',
      evidenceQuote: newQuote,
    },
    {
      dimension: 'testing_acceptance',
      label: 'Testing & Acceptance',
      summary:
        classification === 'removed'
          ? 'Remove or update corresponding acceptance test cases upon approval.'
          : 'Define measurable acceptance criteria and staging sign-off checks before locking this change.',
      requiresEstimationConfirmation: classification !== 'already_included' && classification !== 'existing',
      source: aiSuggestedImpactNote ? 'ai' : 'evidence',
      evidenceQuote: newQuote,
    },
  ];

  const overallNote =
    hasExplicitCost && hasExplicitDate
      ? 'Client provided explicit budget and date references; verify alignment before formal approval.'
      : ESTIMATION_REQUIRED_MESSAGE;

  return {
    dimensions,
    overallNote,
    hasConcreteCostEstimate: hasExplicitCost,
    hasConcreteTimelineEstimate: hasExplicitDate,
  };
}

/**
 * Creates a formal ChangeRequestRecord linked to an active baseline ScopeVersion.
 */
export function createChangeRequestRecord(params: {
  projectId: string;
  baseVersion: ScopeVersion;
  title: string;
  proposedChange: string;
  driftClassification: ScopeDriftClassification;
  originalQuote: string | null;
  start?: number | null;
  end?: number | null;
  verification?: Verification;
  baselineQuote?: string | null;
  baselineDescription?: string | null;
  supportingExplanation: string;
  sourceScopeChangeId?: string | null;
  impactAssessment?: ChangeImpactAssessment;
  explicitBump?: 'minor' | 'major';
  extraHours?: number | null;
  hourlyRate?: number | null;
  rateCurrency?: string;
}): ChangeRequestRecord {
  const driftType = mapDriftToChangeRequestType(params.driftClassification);
  const nextVersion = bumpSemanticVersion(
    params.baseVersion.version,
    driftType,
    params.explicitBump
  );
  const now = new Date().toISOString();

  const impact =
    params.impactAssessment ??
    assessChangeImpact({
      classification: params.driftClassification,
      newQuote: params.originalQuote,
      proposedDescription: params.proposedChange,
      baselineQuote: params.baselineQuote,
      baselineRequirements: params.baseVersion.requirements,
    });

  const cleanHours =
    typeof params.extraHours === 'number' && Number.isFinite(params.extraHours) && params.extraHours > 0
      ? params.extraHours
      : null;
  const cleanRate =
    typeof params.hourlyRate === 'number' && Number.isFinite(params.hourlyRate) && params.hourlyRate > 0
      ? params.hourlyRate
      : null;

  return {
    id: `cr_${Date.now().toString(36)}_${sha256HexSync(
      `${params.projectId}:${params.title}:${params.originalQuote ?? ''}:${now}`
    ).slice(0, 8)}`,
    projectId: params.projectId,
    baseVersionId: params.baseVersion.id,
    baseVersion: params.baseVersion.version,
    targetProposedVersion: nextVersion.version,
    title: params.title.trim().slice(0, 140) || 'Scope Change Request',
    proposedChange: params.proposedChange.trim(),
    driftType,
    originalDriftClassification: params.driftClassification,
    baselineQuote: params.baselineQuote ?? null,
    baselineDescription: params.baselineDescription ?? null,
    originalQuote: params.originalQuote,
    start: params.start ?? null,
    end: params.end ?? null,
    verification: params.verification ?? (params.originalQuote ? 'verified' : 'not_applicable'),
    impactAssessment: impact,
    supportingExplanation: params.supportingExplanation.trim(),
    extraHours: cleanHours,
    hourlyRate: cleanRate,
    rateCurrency: params.rateCurrency || 'INR',
    sourceScopeChangeId: params.sourceScopeChangeId ?? null,
    status: 'draft',
    reviewTokenHash: null,
    shareUrl: null,
    recipientLabel: null,
    expiresAt: null,
    createdAt: now,
    updatedAt: now,
    decidedAt: null,
    decidedBy: null,
    clientFeedback: null,
    resultingVersionId: null,
    resultingVersion: null,
  };
}

/**
 * Builds a sanitized PublicReviewSnapshot specifically for reviewing a formal Change Request.
 * Shows Existing Approved Baseline vs Proposed Change + 7-Dimension Impact with zero PII.
 */
export function buildPublicChangeRequestSnapshot(params: {
  projectTitle: string;
  baseVersion: ScopeVersion;
  changeRequest: ChangeRequestRecord;
  reviewRequest: ReviewRequestRecord;
  clarityScore: number | null;
}): PublicReviewSnapshot {
  const { projectTitle, baseVersion, changeRequest, reviewRequest, clarityScore } = params;
  const parsedMajor = parseVersionString(changeRequest.targetProposedVersion).major;

  return {
    requestId: reviewRequest.id,
    projectTitle: projectTitle.trim() || 'Untitled Project',
    projectType: baseVersion.projectType,
    version: parsedMajor,
    status: reviewRequest.status,
    createdAt: reviewRequest.createdAt,
    expiresAt: reviewRequest.expiresAt,
    respondedAt: reviewRequest.respondedAt ?? null,
    clientName: reviewRequest.clientName ?? null,
    clientFeedback: reviewRequest.clientFeedback ?? null,
    recipientLabel: reviewRequest.recipientLabel,
    clarityScore,
    readinessStatus: 'Ready for Client Review',
    scopeSummary: `Formal Change Request against Approved Baseline v${baseVersion.version} → Proposed v${changeRequest.targetProposedVersion}.`,
    confirmedRequirements: baseVersion.requirements.slice(0, 40).map((r) => ({
      id: r.id,
      description: r.description,
      category: r.category,
      quote: r.quote,
      start: r.start,
      end: r.end,
      verification: r.verification,
      userApproved: r.userApproved,
    })),
    deliverables: baseVersion.deliverables.slice(0, 30),
    scopeChangesSummary: [
      {
        id: changeRequest.id,
        title: changeRequest.title,
        classification: changeRequest.originalDriftClassification,
        decision: 'client_confirmation_requested',
      },
    ],
    timelineMilestones: [],
    acceptanceCriteria: [
      {
        id: 'cr_ac',
        text: `Approving creates immutable Scope Version v${changeRequest.targetProposedVersion}; rejecting keeps v${baseVersion.version} unchanged.`,
      },
    ],
    openQuestionsCount: 0,
    disclaimer: CLIENT_APPROVAL_DISCLAIMER,
    reviewKind: 'change_request',
    changeRequest: {
      id: changeRequest.id,
      title: changeRequest.title,
      baseVersion: changeRequest.baseVersion,
      targetProposedVersion: changeRequest.targetProposedVersion,
      driftType: changeRequest.driftType,
      proposedChange: changeRequest.proposedChange,
      originalQuote: changeRequest.originalQuote,
      baselineQuote: changeRequest.baselineQuote ?? null,
      baselineDescription: changeRequest.baselineDescription ?? null,
      supportingExplanation: changeRequest.supportingExplanation,
      impactDimensions: changeRequest.impactAssessment.dimensions,
    },
  };
}

export function attachImpactToScopeChange(
  record: ScopeChangeRecord,
  baselineRequirements: Requirement[]
): ScopeChangeRecord {
  if (record.impactAssessment && record.impactAssessment.dimensions.length === 7) {
    return record;
  }
  return {
    ...record,
    impactAssessment: assessChangeImpact({
      classification: record.classification,
      newQuote: record.newQuote,
      proposedDescription: record.description,
      baselineQuote: record.baselineQuote,
      baselineRequirements,
    }),
  };
}

export const NON_BINDING_QUOTE_DISCLAIMER = 'This is not a binding quote.';

export function getCurrencySymbol(currency?: string): string {
  switch ((currency || 'INR').toUpperCase()) {
    case 'USD':
      return '$';
    case 'EUR':
      return '€';
    case 'GBP':
      return '£';
    case 'INR':
      return '₹';
    default:
      return `${currency} `;
  }
}

function formatNumberTrimmed(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

export function formatChangeEstimateSummary(
  extraHours?: number | null,
  hourlyRate?: number | null,
  rateCurrency = 'INR'
): {
  isEstimated: boolean;
  total: number | null;
  summary: string;
  disclaimer: string;
} {
  if (
    typeof extraHours !== 'number' ||
    !Number.isFinite(extraHours) ||
    extraHours <= 0 ||
    typeof hourlyRate !== 'number' ||
    !Number.isFinite(hourlyRate) ||
    hourlyRate <= 0
  ) {
    return {
      isEstimated: false,
      total: null,
      summary: 'Not estimated',
      disclaimer: NON_BINDING_QUOTE_DISCLAIMER,
    };
  }

  const total = Math.round(extraHours * hourlyRate * 100) / 100;
  const sym = getCurrencySymbol(rateCurrency);
  return {
    isEstimated: true,
    total,
    summary: `Your estimate: ${formatNumberTrimmed(extraHours)} × ${sym}${formatNumberTrimmed(hourlyRate)} = ${sym}${formatNumberTrimmed(total)} — entered by you, not calculated by BriefReady from the project`,
    disclaimer: NON_BINDING_QUOTE_DISCLAIMER,
  };
}

export interface ScopeAgreementIncludedItem {
  footnote: number;
  description: string;
  quote: string | null;
  start: number | null;
  end: number | null;
  statusLabel: string;
}

export interface ScopeAgreementChangeEntry {
  id: string;
  title: string;
  status: ChangeRequestRecord['status'];
  versionTransition: string;
  estimateSummary: string;
  estimateDisclaimer: string;
}

export interface ScopeAgreementDocument {
  projectTitle: string;
  projectTypeLabel: string;
  version: string;
  approvedAt: string;
  approvedBy: string;
  scopeHash: string;
  scopeSummary: string;
  included: ScopeAgreementIncludedItem[];
  notIncludedUntilAgreed: Array<{
    description: string;
    classification: string;
  }>;
  notIncludedClientSaidNotNeeded: Array<{
    description: string;
    quote: string | null;
    start: number | null;
    end: number | null;
  }>;
  openQuestions: Array<{
    priority: string;
    text: string;
  }>;
  changesHandling: ScopeAgreementChangeEntry[];
  disclaimer: string;
}

/**
 * Builds a client-readable Scope Agreement strictly from an immutable locked ScopeVersion
 * and recorded ChangeRequests — never reading live unapproved draft edits.
 */
export function buildScopeAgreementDocument(params: {
  projectTitle: string;
  scopeVersion: ScopeVersion;
  changeRequests?: ChangeRequestRecord[];
}): ScopeAgreementDocument {
  const { projectTitle, scopeVersion, changeRequests = [] } = params;

  const included: ScopeAgreementIncludedItem[] = scopeVersion.requirements
    .filter(
      (r) =>
        !r.dismissed &&
        r.polarity !== 'exclude' &&
        r.classification === 'confirmed' &&
        (r.verification === 'verified' || r.userApproved)
    )
    .map((req, idx) => ({
      footnote: idx + 1,
      description: req.description,
      quote: req.quote,
      start: req.start,
      end: req.end,
      statusLabel: getRequirementEvidenceStatusLabel(req),
    }));

  const notIncludedUntilAgreed = (scopeVersion.notIncludedItems ?? []).map((r) => ({
    description: r.description,
    classification: r.classification,
  }));

  const notIncludedClientSaidNotNeeded = (scopeVersion.explicitlyNotRequiredItems ?? [])
    .filter((r) => !r.dismissed)
    .map((r) => ({
      description: r.description,
      quote: r.quote,
      start: r.start,
      end: r.end,
    }));

  const openQuestions = (scopeVersion.openQuestions ?? []).map((q) => ({
    priority: q.priority,
    text: q.text,
  }));

  const changesHandling: ScopeAgreementChangeEntry[] = changeRequests.map((cr) => {
    const est = formatChangeEstimateSummary(cr.extraHours, cr.hourlyRate, cr.rateCurrency);
    return {
      id: cr.id,
      title: cr.title,
      status: cr.status,
      versionTransition: `v${cr.baseVersion} -> v${cr.targetProposedVersion}`,
      estimateSummary: est.summary,
      estimateDisclaimer: est.disclaimer,
    };
  });

  return {
    projectTitle: projectTitle.trim() || scopeVersion.title || 'Project Scope Agreement',
    projectTypeLabel: PROJECT_TYPE_LABELS[scopeVersion.projectType],
    version: scopeVersion.version,
    approvedAt: scopeVersion.approvedAt,
    approvedBy: scopeVersion.approvedBy,
    scopeHash: scopeVersion.scopeHash,
    scopeSummary: scopeVersion.scopeSummary || TBC_TEXT,
    included,
    notIncludedUntilAgreed,
    notIncludedClientSaidNotNeeded,
    openQuestions,
    changesHandling,
    disclaimer: `Structured Scope Agreement summary generated from locked Scope Version v${scopeVersion.version}. ${CLIENT_APPROVAL_DISCLAIMER}`,
  };
}

export function formatScopeAgreementAsMarkdown(agreement: ScopeAgreementDocument): string {
  const lines: string[] = [
    `# Scope Agreement — ${agreement.projectTitle}`,
    '',
    `- **Project Type:** ${agreement.projectTypeLabel}`,
    `- **Locked Version:** v${agreement.version}`,
    `- **Lock Date:** ${agreement.approvedAt}`,
    `- **Approved By:** ${agreement.approvedBy}`,
    `- **Scope Hash:** ${agreement.scopeHash}`,
    '- **Verification note:** Quotes were checked by software against the original message.',
    '',
    '## Overview',
    agreement.scopeSummary,
    '',
    '## Included',
  ];

  if (agreement.included.length === 0) {
    lines.push('- No confirmed items recorded in this version.');
  } else {
    for (const item of agreement.included) {
      const quoteStr = item.quote ? `"${item.quote}"` : 'User approved';
      const offsetStr =
        item.start !== null && item.end !== null ? `[${item.start}, ${item.end}]` : 'no offset';
      lines.push(
        `- [${item.footnote}] ${item.description} — Source: ${quoteStr} (${offsetStr}, ${item.statusLabel})`
      );
    }
  }

  lines.push('');
  lines.push('## Not included (client said not needed)');
  if (agreement.notIncludedClientSaidNotNeeded.length === 0) {
    lines.push('- None explicitly excluded by client request.');
  } else {
    for (const item of agreement.notIncludedClientSaidNotNeeded) {
      const q = item.quote ? `"${item.quote}"` : 'User approved';
      lines.push(`- [NOT NEEDED] ${item.description} — Source: ${q}`);
    }
  }

  lines.push('');
  lines.push('## Not included until agreed');
  if (agreement.notIncludedUntilAgreed.length === 0) {
    lines.push('- Any deliverables or features outside the Included section require a separate Change Request before work begins.');
  } else {
    for (const item of agreement.notIncludedUntilAgreed) {
      lines.push(`- [${item.classification.toUpperCase()}] ${item.description}`);
    }
  }

  lines.push('');
  lines.push('## Open questions');
  if (agreement.openQuestions.length === 0) {
    lines.push('- None open at the time this scope version was locked.');
  } else {
    for (const q of agreement.openQuestions) {
      lines.push(`- [${q.priority.toUpperCase()}] ${q.text}`);
    }
  }

  lines.push('');
  lines.push('## How changes are handled');
  lines.push(
    'Any request that adds, modifies, or removes work beyond this locked version is logged as a formal Change Request and only updates the active scope upon explicit approval.'
  );
  if (agreement.changesHandling.length === 0) {
    lines.push('- No Change Requests recorded yet.');
  } else {
    for (const cr of agreement.changesHandling) {
      lines.push(
        `- **${cr.title}** (${cr.status.replace(/_/g, ' ')}, ${cr.versionTransition}) — ${cr.estimateSummary}. ${cr.estimateDisclaimer}`
      );
    }
  }

  lines.push('');
  lines.push('---');
  lines.push(agreement.disclaimer);
  lines.push('');

  return lines.join('\n');
}
