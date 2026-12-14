import { sha256HexSync } from './hash';
import { assessInputQuality } from './inputQuality';
import { runRuleBasedAnalysis } from './rules';
import { assessChangeImpact, getLatestScopeVersion } from './scopeControl';
import { normalise, verifyQuote } from './verify';
import type {
  AnalysisLanguage,
  AnalysisState,
  ProjectType,
  Requirement,
  ScopeChangeRecord,
  ScopeDriftClassification,
} from './types';

const STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'to',
  'for',
  'of',
  'in',
  'on',
  'with',
  'be',
  'is',
  'are',
  'we',
  'i',
  'you',
  'need',
  'want',
  'should',
  'can',
  'please',
  'also',
  'actually',
  'will',
  'that',
  'this',
  'it',
  'my',
  'our',
  'client',
  'project',
  'feature',
  'deliverable',
  'requirement',
]);

const REMOVAL_CUES = [
  'remove',
  'no longer need',
  'cancel',
  'drop',
  'skip',
  'without',
  'exclude',
  'do not include',
  "don't include",
  'hold off on',
  'scrap ',
];

const MODIFICATION_CUES = [
  'instead of',
  'rather than',
  'change',
  'update',
  'switch to',
  'replace',
  'move the deadline',
  'extend',
  'push back',
  'increase',
  'reduce',
  'make it',
  'revise',
];

const ADDITION_CUES = [
  'also add',
  'add ',
  'plus ',
  'include ',
  'can we also',
  'we also need',
  'need another',
  'one more',
  'new feature',
  'extra ',
];

export interface ScopeDriftBaselineResolution {
  baselineRequirements: Requirement[];
  baselineOriginalText: string;
  isClientApprovedBaseline: boolean;
  approvedSnapshotVersion: number | null;
  approvedVersionLabel?: string | null;
  approvedVersionId?: string | null;
  approvedAt: string | null;
  snapshotScopeSummary: string | null;
}

/**
 * Resolves the authoritative baseline for Scope Drift Comparison:
 * 1. Latest immutable approved `ScopeVersion` (e.g. v1.0, v1.1, v2.0) when available.
 * 2. Legacy client-approved `ApprovalSnapshot` linked to an `approved` review request.
 * 3. Fallback to active non-dismissed confirmed/verified draft requirements.
 */
export function resolveScopeDriftBaseline(analysis: AnalysisState): ScopeDriftBaselineResolution {
  const latestVersion = getLatestScopeVersion(analysis.scopeVersions);
  if (latestVersion) {
    return {
      baselineRequirements: latestVersion.requirements.map((r) => ({ ...r })),
      baselineOriginalText: `${latestVersion.scopeSummary}\n${analysis.originalText}`,
      isClientApprovedBaseline: true,
      approvedSnapshotVersion: latestVersion.semanticMajor,
      approvedVersionLabel: latestVersion.version,
      approvedVersionId: latestVersion.id,
      approvedAt: latestVersion.approvedAt,
      snapshotScopeSummary: latestVersion.scopeSummary,
    };
  }

  const requests = analysis.reviewRequests ?? [];
  const snapshots = analysis.approvalSnapshots ?? [];

  const approvedReqs = requests
    .filter((req) => req.status === 'approved')
    .sort((a, b) => b.version - a.version);

  for (const approvedReq of approvedReqs) {
    const matchedSnap = snapshots.find((s) => s.id === approvedReq.snapshotId);
    if (matchedSnap) {
      const snapRequirements: Requirement[] = matchedSnap.confirmedRequirements.map((item) => ({
        id: item.id,
        description: item.description,
        category: item.category,
        classification: 'confirmed',
        quote: item.quote,
        start: item.start,
        end: item.end,
        verification: item.verification,
        userApproved: item.userApproved,
        source: 'user',
      }));
      return {
        baselineRequirements: snapRequirements,
        baselineOriginalText: `${matchedSnap.scopeSummary}\n${analysis.originalText}`,
        isClientApprovedBaseline: true,
        approvedSnapshotVersion: matchedSnap.version,
        approvedVersionLabel: `${matchedSnap.version}.0`,
        approvedVersionId: matchedSnap.id,
        approvedAt: approvedReq.respondedAt ?? matchedSnap.createdAt,
        snapshotScopeSummary: matchedSnap.scopeSummary,
      };
    }
  }

  const activeDraftRequirements = analysis.requirements.filter(
    (r) =>
      !r.dismissed &&
      r.verification !== 'unverified' &&
      (r.classification === 'confirmed' || r.userApproved)
  );

  return {
    baselineRequirements: activeDraftRequirements,
    baselineOriginalText: analysis.originalText,
    isClientApprovedBaseline: false,
    approvedSnapshotVersion: null,
    approvedAt: null,
    snapshotScopeSummary: null,
  };
}

function deterministicDriftId(kind: string, seed: string): string {
  return `drift_${kind}_${sha256HexSync(normalise(seed)).slice(0, 12)}`;
}

function extractTokens(text: string): string[] {
  return normalise(text)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length > 2 && !STOPWORDS.has(tok));
}

function jaccardSimilarity(aTokens: string[], bTokens: string[]): number {
  if (aTokens.length === 0 || bTokens.length === 0) return 0;
  const setA = new Set(aTokens);
  const setB = new Set(bTokens);
  let overlap = 0;
  for (const t of setA) {
    if (setB.has(t)) overlap++;
  }
  const union = setA.size + setB.size - overlap;
  return union > 0 ? overlap / union : 0;
}

function splitMessageClauses(text: string): Array<{ text: string; start: number; end: number }> {
  const results: Array<{ text: string; start: number; end: number }> = [];
  const regex = /[^.!?\n;]+[.!?\n;]?/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const raw = match[0];
    const trimmed = raw.trim();
    if (trimmed.length < 4) continue;
    const leadingWs = raw.length - raw.trimStart().length;
    const start = match.index + leadingWs;
    results.push({
      text: trimmed.replace(/^[-*•\d.)\s]+/, '').trim(),
      start,
      end: start + trimmed.length,
    });
  }
  return results.filter((c) => c.text.length >= 4);
}

function findBestBaselineMatch(
  candidateText: string,
  candidateCategory: string | null,
  baselineItems: Requirement[]
): { item: Requirement | null; score: number } {
  const candTokens = extractTokens(candidateText);
  const candSet = new Set(candTokens);
  let bestItem: Requirement | null = null;
  let bestScore = 0;

  for (const base of baselineItems) {
    if (base.dismissed || base.classification === 'missing') continue;
    const baseFocus =
      base.quote &&
      base.start != null &&
      base.focusStart != null &&
      base.focusEnd != null &&
      base.focusEnd > base.focusStart
        ? base.quote.slice(
            Math.max(0, base.focusStart - base.start),
            Math.min(base.quote.length, base.focusEnd - base.start)
          )
        : base.quote ?? '';
    const baseCorpus = `${base.description} ${baseFocus}`;
    const baseTokens = extractTokens(baseCorpus);
    const baseSet = new Set(baseTokens);
    let score = jaccardSimilarity(candTokens, baseTokens);

    // Overlap containment ratio helps paraphrase replacement detection (e.g. "native iOS app instead of website")
    let overlapCount = 0;
    for (const tok of candSet) {
      if (baseSet.has(tok)) overlapCount++;
    }
    const minLen = Math.min(candSet.size, baseSet.size);
    if (minLen > 0 && overlapCount > 0) {
      const overlapBoost = (overlapCount / minLen) * 0.4;
      if (overlapBoost > score) {
        score = overlapBoost;
      }
    }

    if (candidateCategory && base.category === candidateCategory && score > 0.12) {
      score += 0.14;
    }
    if (score > bestScore) {
      bestScore = score;
      bestItem = base;
    }
  }
  return { item: bestItem, score: Math.min(1, bestScore) };
}

function buildQualitativeImpact(classification: ScopeDriftClassification): string {
  switch (classification) {
    case 'new':
      return 'Potential additional deliverable or feature beyond the original approved baseline.';
    case 'modified':
      return 'Adjusts an existing baseline commitment; verify schedule and effort impact before confirming.';
    case 'removed':
      return 'Client indicates removing an earlier item; confirm deliverable reduction in writing.';
    case 'contradictory':
      return 'Directly conflicts with an existing confirmed requirement, deadline, or constraint.';
    case 'unclear_change':
      return 'Vague or ambiguous change wording — clarify concrete criteria before approving.';
    case 'already_included':
    case 'existing':
      return 'Appears aligned with an existing confirmed baseline item; no new scope needed unless details differ.';
  }
}

export interface DetectScopeDriftParams {
  baselineRequirements: Requirement[];
  baselineOriginalText: string;
  newMessage: string;
  projectType: ProjectType;
  sourceLanguage?: AnalysisLanguage;
  existingChanges?: ScopeChangeRecord[];
}

/**
 * Deterministically compares a new client message against the active/approved project scope.
 * Never fabricates prices/days and never auto-approves changes (all new findings start as `pending_review`).
 */
export function detectScopeDrift(params: DetectScopeDriftParams): ScopeChangeRecord[] {
  const {
    baselineRequirements,
    baselineOriginalText,
    newMessage,
    projectType,
    sourceLanguage = 'en',
    existingChanges = [],
  } = params;

  const trimmed = newMessage.trim();
  if (!trimmed) return [];
  const inputQuality = assessInputQuality(trimmed);
  if (!inputQuality.isAnalysable && !/(?:\$|₹|€|£)\s*\d/.test(trimmed)) {
    return [];
  }

  const now = new Date().toISOString();
  const activeBaseline = baselineRequirements.filter(
    (r) => !r.dismissed && r.classification !== 'missing' && r.verification !== 'unverified'
  );

  // Preserve prior user decisions keyed by normalized quote
  const priorByQuote = new Map<string, ScopeChangeRecord>();
  for (const prev of existingChanges) {
    if (prev.newQuote) {
      priorByQuote.set(normalise(prev.newQuote), prev);
    }
  }

  const ruleOut = runRuleBasedAnalysis(newMessage, projectType, sourceLanguage);
  const clauses = splitMessageClauses(newMessage);
  const records: ScopeChangeRecord[] = [];
  const seenNormalizedQuotes = new Set<string>();
  const coveredSpans: Array<{ start: number; end: number; classification: ScopeDriftClassification }> = [];

  const pushRecord = (rec: ScopeChangeRecord, uniqueSuffix?: string) => {
    const baseKey = rec.newQuote ? normalise(rec.newQuote) : normalise(rec.title);
    const qKey = uniqueSuffix ? `${baseKey}::${uniqueSuffix}` : baseKey;
    if (seenNormalizedQuotes.has(qKey)) return;
    seenNormalizedQuotes.add(qKey);

    const impactAssessment =
      rec.impactAssessment ??
      assessChangeImpact({
        classification: rec.classification,
        newQuote: rec.newQuote,
        proposedDescription: rec.description,
        baselineQuote: rec.baselineQuote,
        baselineRequirements: activeBaseline,
      });

    const prior = rec.newQuote ? priorByQuote.get(normalise(rec.newQuote)) : undefined;
    if (prior) {
      records.push({
        ...rec,
        id: prior.id,
        decision: prior.decision,
        dismissReason: prior.dismissReason,
        detectedAt: prior.detectedAt,
        impactAssessment,
      });
    } else {
      records.push({
        ...rec,
        impactAssessment,
      });
    }
  };

  // 1. Inspect clauses for explicit removal / modification / addition cues first
  for (let i = 0; i < clauses.length; i++) {
    const clause = clauses[i];
    const normClause = normalise(clause.text);
    const hasRemoval = REMOVAL_CUES.some((cue) => normClause.includes(cue));
    const hasModification = MODIFICATION_CUES.some((cue) => normClause.includes(cue));
    const hasAddition = ADDITION_CUES.some((cue) => normClause.includes(cue));

    const ver = verifyQuote(newMessage, clause.text);
    const match = findBestBaselineMatch(clause.text, null, activeBaseline);

    if (hasRemoval) {
      pushRecord({
        id: deterministicDriftId('rem', `${i}:${clause.text}`),
        title: match.item
          ? `Removal request affecting: ${match.item.description}`
          : 'Scope removal or exclusion request',
        description: clause.text,
        classification: 'removed',
        decision: 'pending_review',
        newQuote: ver.matchedText ?? clause.text,
        newStart: ver.start ?? clause.start,
        newEnd: ver.end ?? clause.end,
        verification: ver.status === 'unverified' ? 'verified' : ver.status,
        similarity: match.score,
        baselineRequirementId: match.item?.id ?? null,
        baselineQuote: match.item?.quote ?? null,
        baselineDescription: match.item?.description ?? null,
        reason: match.item
          ? 'Client message contains removal wording matching an existing baseline item.'
          : 'Client message contains removal/cancellation phrasing requiring confirmation.',
        impactSummary: buildQualitativeImpact('removed'),
        needsReview: true,
        source: 'rules',
        detectedAt: now,
        updatedAt: now,
      });
      coveredSpans.push({
        start: ver.start ?? clause.start,
        end: ver.end ?? clause.end,
        classification: 'removed',
      });
      continue;
    }

    if (hasModification && match.item && match.score >= 0.18) {
      pushRecord({
        id: deterministicDriftId('mod', `${i}:${clause.text}`),
        title: `Modified scope: ${match.item.description}`,
        description: clause.text,
        classification: 'modified',
        decision: 'pending_review',
        newQuote: ver.matchedText ?? clause.text,
        newStart: ver.start ?? clause.start,
        newEnd: ver.end ?? clause.end,
        verification: ver.status === 'unverified' ? 'verified' : ver.status,
        similarity: match.score,
        baselineRequirementId: match.item.id,
        baselineQuote: match.item.quote ?? null,
        baselineDescription: match.item.description,
        reason: 'Modification wording overlaps with an existing baseline commitment.',
        impactSummary: buildQualitativeImpact('modified'),
        needsReview: true,
        source: 'rules',
        detectedAt: now,
        updatedAt: now,
      });
      coveredSpans.push({
        start: ver.start ?? clause.start,
        end: ver.end ?? clause.end,
        classification: 'modified',
      });
      continue;
    }

    if (hasAddition && (!match.item || match.score < 0.55)) {
      pushRecord({
        id: deterministicDriftId('add', `${i}:${clause.text}`),
        title: `New addition requested: ${clause.text.slice(0, 72)}`,
        description: clause.text,
        classification: 'new',
        decision: 'pending_review',
        newQuote: ver.matchedText ?? clause.text,
        newStart: ver.start ?? clause.start,
        newEnd: ver.end ?? clause.end,
        verification: ver.status === 'unverified' ? 'verified' : ver.status,
        similarity: match.score,
        baselineRequirementId: null,
        baselineQuote: null,
        baselineDescription: null,
        reason: 'Addition phrasing detected with no strong match in the baseline scope.',
        impactSummary: buildQualitativeImpact('new'),
        needsReview: false,
        source: 'rules',
        detectedAt: now,
        updatedAt: now,
      });
      coveredSpans.push({
        start: ver.start ?? clause.start,
        end: ver.end ?? clause.end,
        classification: 'new',
      });
    }
  }

  // 2. Compare rule-extracted items from newMessage against baseline requirements
  for (let i = 0; i < ruleOut.requirements.length; i++) {
    const req = ruleOut.requirements[i];
    if (req.classification === 'missing') continue;

    // Suppress redundant sub-span emission when the exact surrounding clause was already classified as removed/modified
    if (
      req.start !== null &&
      req.end !== null &&
      req.classification === 'confirmed' &&
      coveredSpans.some(
        (sp) =>
          (sp.classification === 'removed' || sp.classification === 'modified') &&
          req.start! >= sp.start &&
          req.end! <= sp.end
      )
    ) {
      continue;
    }

    const focusSlice =
      req.quote &&
      req.start != null &&
      req.focusStart != null &&
      req.focusEnd != null &&
      req.focusEnd > req.focusStart
        ? req.quote.slice(
            Math.max(0, req.focusStart - req.start),
            Math.min(req.quote.length, req.focusEnd - req.start)
          )
        : req.quote ?? '';
    const candText = `${focusSlice} ${req.description}`;
    const match = findBestBaselineMatch(candText, req.category, activeBaseline);

    // Also check literal substring existence in baseline original text
    const normBaselineOrig = normalise(baselineOriginalText);
    const literalInBaseline =
      focusSlice && normalise(focusSlice).length >= 6 && normBaselineOrig.includes(normalise(focusSlice));

    let classification: ScopeDriftClassification;
    let reason: string;
    let needsReview = false;

    const categoryPeer =
      req.category === 'deadline' || req.category === 'budget' || req.category === 'revision'
        ? activeBaseline.find((b) => b.category === req.category) ?? match.item
        : match.item;

    if (req.classification === 'unclear') {
      classification = 'unclear_change';
      reason = req.reason || 'New client request uses subjective or vague phrasing.';
      needsReview = true;
    } else if (
      categoryPeer &&
      (req.category === 'deadline' || req.category === 'budget' || req.category === 'revision') &&
      normalise(categoryPeer.quote ?? categoryPeer.description) !==
        normalise(req.quote ?? req.description)
    ) {
      classification = 'contradictory';
      reason = `New ${req.category} statement differs from existing baseline (“${categoryPeer.quote ?? categoryPeer.description}”).`;
      needsReview = true;
    } else if (literalInBaseline || (match.item && match.score >= 0.65)) {
      classification = literalInBaseline ? 'existing' : 'already_included';
      reason = match.item
        ? `Matches existing scope item (${Math.round(match.score * 100)}% overlap): “${match.item.description}”.`
        : 'Verbatim phrase already present in original baseline request.';
    } else if (match.item && match.score >= 0.34) {
      classification = 'modified';
      reason = `Partially overlaps baseline item (${Math.round(match.score * 100)}% similarity) — review whether this modifies or duplicates existing scope.`;
      needsReview = true;
    } else {
      classification = 'new';
      reason = 'New confirmed specification not found in the current baseline.';
    }

    pushRecord(
      {
        id: deterministicDriftId('req', `${i}:${req.id}:${req.quote ?? req.description}`),
        title: req.description,
        description: req.quote ? `Client stated: “${req.quote}”` : req.description,
        classification,
        decision: 'pending_review',
        newQuote: req.quote,
        newStart: req.start,
        newEnd: req.end,
        verification: req.verification,
        similarity: match.score,
        baselineRequirementId: (categoryPeer ?? match.item)?.id ?? null,
        baselineQuote: (categoryPeer ?? match.item)?.quote ?? null,
        baselineDescription: (categoryPeer ?? match.item)?.description ?? null,
        reason,
        impactSummary: buildQualitativeImpact(classification),
        needsReview,
        source: 'rules',
        detectedAt: now,
        updatedAt: now,
      },
      `${req.focusStart ?? ''}:${req.focusEnd ?? ''}:${req.category}`
    );
  }

  // 3. Fallback: if message has content and nothing matched rules/cues yet, surface each clause for review
  // (ignoring pure social greetings/acknowledgements so polite messages aren't misclassified as scope additions)
  const SOCIAL_PHRASE =
    '(?:hi|hello|hey|good\\s+(?:morning|afternoon|evening|night)|thanks?(?:\\s+(?:a\\s+lot|very\\s+much|so\\s+much|team))?|thank\\s+you(?:\\s+(?:so\\s+much|very\\s+much))?|ok(?:ay)?|got\\s+it|noted|sounds?\\s+good|looks?\\s+good|talk\\s+(?:to\\s+you\\s+)?soon|speak\\s+soon|see\\s+you\\s+soon|nice\\s+(?:talking|speaking|chatting|meeting)\\s+(?:to|with)\\s+you|best\\s+regards|regards|cheers)';
  const SOCIAL_ACKNOWLEDGEMENT_RE = new RegExp(
    `^${SOCIAL_PHRASE}(?:[!,\\s]+${SOCIAL_PHRASE})*[!.,\\s]*$`,
    'i'
  );

  if (records.length === 0) {
    for (let i = 0; i < clauses.length; i++) {
      const clause = clauses[i];
      if (SOCIAL_ACKNOWLEDGEMENT_RE.test(clause.text.trim())) continue;
      const match = findBestBaselineMatch(clause.text, null, activeBaseline);
      const ver = verifyQuote(newMessage, clause.text);
      const classification: ScopeDriftClassification =
        match.score >= 0.6
          ? 'already_included'
          : match.score >= 0.25
            ? 'unclear_change'
            : 'new';
      pushRecord({
        id: deterministicDriftId('clause', `${i}:${clause.text}`),
        title: clause.text.slice(0, 96),
        description: clause.text,
        classification,
        decision: 'pending_review',
        newQuote: ver.matchedText ?? clause.text,
        newStart: ver.start ?? clause.start,
        newEnd: ver.end ?? clause.end,
        verification: ver.status === 'unverified' ? 'verified' : ver.status,
        similarity: match.score,
        baselineRequirementId: match.item?.id ?? null,
        baselineQuote: match.item?.quote ?? null,
        baselineDescription: match.item?.description ?? null,
        reason:
          classification === 'already_included'
            ? 'Overlaps strongly with baseline scope.'
            : classification === 'unclear_change'
              ? 'Potential adjustment or unclear reference — human review needed.'
              : 'New client message item not clearly covered by baseline scope.',
        impactSummary: buildQualitativeImpact(classification),
        needsReview: classification === 'unclear_change',
        source: 'rules',
        detectedAt: now,
        updatedAt: now,
      });
    }
  }

  return records;
}

export function mergeVerifiedScopeDriftAiResults(
  current: ScopeChangeRecord[],
  aiChanges: ScopeChangeRecord[]
): ScopeChangeRecord[] {
  const existingQuotes = new Set(
    current.map((c) => normalise(c.newQuote ?? c.title))
  );
  const next = [...current];
  for (const item of aiChanges) {
    const key = normalise(item.newQuote ?? item.title);
    if (existingQuotes.has(key)) continue;
    existingQuotes.add(key);
    next.push({
      ...item,
      decision: 'pending_review',
    });
  }
  return next;
}

export interface ScopeDriftSummary {
  total: number;
  pendingReview: number;
  newAdditions: number;
  modified: number;
  removed: number;
  contradictory: number;
  unclear: number;
  alreadyIncluded: number;
  acceptedAdditions: number;
  rejected: number;
  clarificationRequired: number;
  confirmationRequested: number;
}

export function summarizeScopeDrift(changes: ScopeChangeRecord[]): ScopeDriftSummary {
  return {
    total: changes.length,
    pendingReview: changes.filter((c) => c.decision === 'pending_review').length,
    newAdditions: changes.filter((c) => c.classification === 'new').length,
    modified: changes.filter((c) => c.classification === 'modified').length,
    removed: changes.filter((c) => c.classification === 'removed').length,
    contradictory: changes.filter((c) => c.classification === 'contradictory').length,
    unclear: changes.filter((c) => c.classification === 'unclear_change').length,
    alreadyIncluded: changes.filter(
      (c) => c.classification === 'already_included' || c.classification === 'existing'
    ).length,
    acceptedAdditions: changes.filter((c) => c.decision === 'accepted_addition').length,
    rejected: changes.filter((c) => c.decision === 'rejected_already_included').length,
    clarificationRequired: changes.filter((c) => c.decision === 'clarification_required').length,
    confirmationRequested: changes.filter(
      (c) => c.decision === 'client_confirmation_requested'
    ).length,
  };
}
