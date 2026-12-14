import websiteChecklist from './checklists/website.json' with { type: 'json' };
import mobileChecklist from './checklists/mobile_app.json' with { type: 'json' };
import softwareChecklist from './checklists/software.json' with { type: 'json' };
import designChecklist from './checklists/design_branding.json' with { type: 'json' };
import videoChecklist from './checklists/video_content.json' with { type: 'json' };
import marketingChecklist from './checklists/digital_marketing.json' with { type: 'json' };
import generalChecklist from './checklists/general.json' with { type: 'json' };
import type {
  AnalysisState,
  ChecklistItem,
  CoreDecision,
  ImpactScores,
  Priority,
  ProjectType,
  Question,
  Requirement,
  ScopeRisk,
} from './types.ts';
import { normalise } from './verify.ts';

export interface ChecklistPack {
  version: string;
  projectCategory: ProjectType;
  applicableDecisions: CoreDecision[];
  items: ChecklistItem[];
}

export interface EnrichedRadarDecision {
  decisionId: string;
  checklistItemId?: string;
  coreDecision: CoreDecision;
  projectCategory: ProjectType;
  description: string;
  priority: Priority;
  reason: string;
  potentialImpact: string;
  suggestedQuestion: string;
  resolutionState: 'unresolved' | 'answered' | 'not_applicable' | 'dismissed';
  answer?: string;
  linkedQuestion: Question | null;
  linkedRequirementId: string | null;
  impactScore?: ImpactScores;
}

const CHECKLIST_PACKS: Record<ProjectType, ChecklistPack> = {
  website: websiteChecklist as ChecklistPack,
  mobile_app: mobileChecklist as ChecklistPack,
  software: softwareChecklist as ChecklistPack,
  design_branding: designChecklist as ChecklistPack,
  video_content: videoChecklist as ChecklistPack,
  digital_marketing: marketingChecklist as ChecklistPack,
  general: generalChecklist as ChecklistPack,
};

export function getChecklistPack(projectType: ProjectType): ChecklistPack {
  return CHECKLIST_PACKS[projectType] ?? CHECKLIST_PACKS.general;
}

/**
 * Transparent priority calculation:
 * total = scope + cost + delivery + technical (each 0..2).
 * >= 5 => blocker, 3..4 => important, < 3 => optional.
 */
export function computePriority(impact: ChecklistItem['impact']): {
  priority: Priority;
  impactScore: ImpactScores;
} {
  const total = impact.scope + impact.cost + impact.delivery + impact.technical;
  const priority: Priority = total >= 5 ? 'blocker' : total >= 3 ? 'important' : 'optional';
  return {
    priority,
    impactScore: {
      ...impact,
      total,
    },
  };
}

function isKeywordInSettledSentence(
  originalText: string,
  settledItems: Requirement[],
  regex: RegExp | null,
  normKw: string
): boolean {
  if (!originalText || settledItems.length === 0) return false;
  const sentences = originalText.split(/(?<=[.!?\n])\s+/);
  for (const sentence of sentences) {
    const normSentence = normalise(sentence);
    const hasKw = regex ? regex.test(normSentence) : normSentence.includes(normKw);
    if (!hasKw) continue;
    const hasSettledInSentence = settledItems.some((r) => {
      if (r.start !== null && r.end !== null && r.quote) {
        return normSentence.includes(normalise(r.quote));
      }
      return false;
    });
    if (hasSettledInSentence) return true;
  }
  return false;
}

function isChecklistItemSatisfied(
  item: ChecklistItem,
  existingRequirements: Requirement[],
  originalText: string
): boolean {
  // Only verified confirmed requirements (including explicit exclusions) OR explicitly user-approved items satisfy a checklist decision.
  const settledItems = existingRequirements.filter(
    (r) =>
      !r.dismissed &&
      ((r.classification === 'confirmed' && r.verification === 'verified') || r.userApproved)
  );

  // If the exact checklist item was already answered/approved by user
  if (settledItems.some((r) => r.checklistItemId === item.id)) {
    return true;
  }

  // Category-level satisfaction (only for concrete confirmed items like deadline / budget / revision)
  const satisfiedCats = item.satisfiedCategories;
  if (satisfiedCats && satisfiedCats.length > 0) {
    const hasCategoryMatch = settledItems.some((r) =>
      satisfiedCats.includes(r.category)
    );
    if (hasCategoryMatch) return true;
  }

  // Keyword satisfaction against verified focus-spans (or quotes) & descriptions of settled items
  const settledCorpus = settledItems
    .map((r) => {
      const spanText =
        typeof r.focusStart === 'number' &&
        typeof r.focusEnd === 'number' &&
        originalText &&
        r.focusEnd <= originalText.length
          ? originalText.slice(r.focusStart, r.focusEnd)
          : r.quote ?? '';
      return `${spanText} ${r.description}`;
    })
    .join(' ');
  const normCorpus = normalise(settledCorpus);

  for (const kw of item.satisfiedBy) {
    const normKw = normalise(kw);
    if (!normKw) continue;
    const isAscii = /^[a-z0-9 -]+$/.test(normKw);
    const regex = isAscii
      ? new RegExp(
          `(?:^|[^a-z0-9])${normKw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^a-z0-9])`,
          'i'
        )
      : null;

    const matchedInSettled = regex ? regex.test(normCorpus) : normCorpus.includes(normKw);
    if (matchedInSettled) return true;

    // Specific explicit technical keywords satisfy only when backed by a verified requirement in the same sentence
    if (
      [
        'stripe',
        'razorpay',
        'paypal',
        'upi',
        'wordpress',
        'shopify',
        'vercel',
        'netlify',
        'aws',
        'figma',
        'android',
        'ios',
        'flutter',
        'react native',
        'seo',
        'google analytics',
      ].includes(normKw) &&
      isKeywordInSettledSentence(originalText, settledItems, regex, normKw)
    ) {
      return true;
    }
  }

  return false;
}

export interface ScopeGapRadarOutput {
  missingRequirements: Requirement[];
  questions: Question[];
  risks: ScopeRisk[];
}

/**
 * Context-Aware Scope Gap Radar.
 * - Loads version-controlled checklist for the selected project type (fallback: General).
 * - Skips decisions already settled by verified or user-approved items.
 * - Deduplicates questions against existing rule/user questions.
 * - Produces `missing` requirements (`source: 'checklist'`) that NEVER masquerade as client requirements.
 * - Produces transparent priority scores and Scope Risk entries for unresolved blockers.
 */
export function runScopeGapRadar(
  projectType: ProjectType,
  existingRequirements: Requirement[],
  existingQuestions: Question[],
  originalText: string
): ScopeGapRadarOutput {
  const safeProjectType: ProjectType =
    typeof projectType === 'string' && projectType in CHECKLIST_PACKS ? projectType : 'general';
  const safeRequirements = Array.isArray(existingRequirements) ? existingRequirements : [];
  const safeQuestions = Array.isArray(existingQuestions) ? existingQuestions : [];
  const safeOriginalText = typeof originalText === 'string' ? originalText : '';

  const pack = getChecklistPack(safeProjectType);
  const missingRequirements: Requirement[] = [];
  const questions: Question[] = [];
  const risks: ScopeRisk[] = [];

  const existingQuestionFingerprints = new Set<string>(
    safeQuestions.map((q) => normalise(q?.text ?? ''))
  );
  const existingMissingChecklistIds = new Set<string>(
    safeRequirements
      .filter((r) => Boolean(r?.checklistItemId))
      .map((r) => r.checklistItemId as string)
  );

  for (const item of pack.items) {
    if (existingMissingChecklistIds.has(item.id)) continue;
    if (isChecklistItemSatisfied(item, safeRequirements, safeOriginalText)) continue;

    const { priority, impactScore } = computePriority(item.impact);
    const reqId = `gap_${item.id.replace(/\./g, '_')}`;
    const qId = `q_${item.id.replace(/\./g, '_')}`;

    const qFingerprint = normalise(item.questionTemplate);
    if (existingQuestionFingerprints.has(qFingerprint)) {
      continue;
    }
    existingQuestionFingerprints.add(qFingerprint);

    const missingReq: Requirement = {
      id: reqId,
      description: `Missing: not stated by the client — ${item.label}`,
      category: item.category,
      classification: 'missing',
      quote: null,
      start: null,
      end: null,
      verification: 'not_applicable',
      userApproved: false,
      source: 'checklist',
      coreDecision: item.parentCategory,
      checklistItemId: item.id,
      priority,
      impactScore,
      reason: item.why,
      questionId: qId,
    };

    const question: Question = {
      id: qId,
      text: item.questionTemplate,
      priority,
      impactScore,
      relatedRequirementId: reqId,
      checklistItemId: item.id,
      coreDecision: item.parentCategory,
      reason: item.why,
      expectedAnswer: item.expectedAnswer,
      status: 'open',
      source: 'checklist',
      defaultTemplate: item.questionTemplate,
    };

    missingRequirements.push(missingReq);
    questions.push(question);

    if (priority === 'blocker') {
      const affectedAreas: string[] = [];
      if (item.impact.scope >= 2) affectedAreas.push('scope');
      if (item.impact.cost >= 2) affectedAreas.push('cost');
      if (item.impact.delivery >= 2) affectedAreas.push('delivery timeline');
      if (item.impact.technical >= 2) affectedAreas.push('technical architecture');
      const areaText =
        affectedAreas.length > 0 ? affectedAreas.join(', ') : 'scope and effort';

      risks.push({
        id: `risk_${item.id.replace(/\./g, '_')}`,
        coreDecision: item.parentCategory,
        label: item.label,
        impactNote: `Unresolved decision could significantly change ${areaText}. ${item.why}`,
        recommendedClarification: item.questionTemplate,
        relatedRequirementId: reqId,
        priority,
      });
    }
  }

  return { missingRequirements, questions, risks };
}

/**
 * Recompute Scope Risks from current active (unresolved, non-dismissed) requirements.
 */
export function buildActiveRisks(
  requirements: Requirement[],
  questions: Question[]
): ScopeRisk[] {
  const questionById = new Map<string, Question>();
  const questionByReqId = new Map<string, Question>();
  for (const q of questions) {
    questionById.set(q.id, q);
    if (q.relatedRequirementId && !questionByReqId.has(q.relatedRequirementId)) {
      questionByReqId.set(q.relatedRequirementId, q);
    }
  }

  const risks: ScopeRisk[] = [];
  for (const r of requirements) {
    if (r.dismissed) continue;
    if (r.classification !== 'missing' && r.classification !== 'unclear') continue;
    const linkedQ =
      (r.questionId ? questionById.get(r.questionId) : undefined) ??
      questionByReqId.get(r.id);
    if (linkedQ && linkedQ.status !== 'open') continue;

    const isBlocker = r.priority === 'blocker' || linkedQ?.priority === 'blocker';
    if (!isBlocker) continue;

    const areas: string[] = [];
    if ((r.impactScore?.scope ?? 0) >= 2) areas.push('scope');
    if ((r.impactScore?.cost ?? 0) >= 2) areas.push('cost');
    if ((r.impactScore?.delivery ?? 0) >= 2) areas.push('timeline');
    if ((r.impactScore?.technical ?? 0) >= 2) areas.push('architecture');

    risks.push({
      id: `risk_${r.id}`,
      coreDecision: r.coreDecision ?? 'scope',
      label: r.description.replace(/^Missing:\s*not stated by the client\s*—\s*/i, ''),
      impactNote: `Missing clarity may affect ${areas.length > 0 ? areas.join(', ') : 'project scope and cost'}. ${r.reason ?? ''}`.trim(),
      recommendedClarification:
        linkedQ?.text ?? 'Ask the client to confirm this decision before quoting.',
      relatedRequirementId: r.id,
      priority: 'blocker',
    });
  }
  return risks;
}

/**
 * Sort questions strictly by priority (blocker -> important -> optional) then impact score descending.
 */
export function sortQuestionsByPriority(questions: Question[]): Question[] {
  const rank: Record<Priority, number> = { blocker: 0, important: 1, optional: 2 };
  return [...questions].sort((a, b) => {
    const prDiff = rank[a.priority] - rank[b.priority];
    if (prDiff !== 0) return prDiff;
    return (b.impactScore?.total ?? 0) - (a.impactScore?.total ?? 0);
  });
}

function formatPotentialImpact(impact?: ImpactScores): string {
  if (!impact) return 'May affect delivery assumptions or final scope boundaries.';
  const highAreas: string[] = [];
  if (impact.scope >= 2) highAreas.push('Scope boundary');
  else if (impact.scope === 1) highAreas.push('minor scope');
  if (impact.cost >= 2) highAreas.push('Effort / Cost');
  else if (impact.cost === 1) highAreas.push('minor cost');
  if (impact.delivery >= 2) highAreas.push('Delivery schedule');
  if (impact.technical >= 2) highAreas.push('Technical architecture');

  if (highAreas.length === 0) return 'Low structural impact; clarifies client preferences.';
  return `Affects: ${highAreas.join(', ')} (Score ${impact.total}/8).`;
}

/**
 * Enriched Smart Scope Gap Radar view model combining checklist decisions,
 * linked questions, potential impact, suggested phrasing, N/A decisions, and resolution state.
 */
export function buildEnrichedRadarDecisions(analysis: AnalysisState): EnrichedRadarDecision[] {
  const pack = getChecklistPack(analysis.projectType);
  const packById = new Map(pack.items.map((item) => [item.id, item]));
  const naSet = new Set(analysis.naDecisions);
  const sortedQs = sortQuestionsByPriority(analysis.questions);
  const reqById = new Map<string, Requirement>();
  for (const r of analysis.requirements) {
    reqById.set(r.id, r);
  }
  const seenQuestionIds = new Set<string>();
  const linkedReqDecisionIds = new Set<string>();
  const decisions: EnrichedRadarDecision[] = [];

  for (const q of sortedQs) {
    seenQuestionIds.add(q.id);
    const linkedReq = q.relatedRequirementId
      ? reqById.get(q.relatedRequirementId) ?? null
      : null;
    const checklistItem = q.checklistItemId ? packById.get(q.checklistItemId) : undefined;
    const coreDecision =
      q.coreDecision ?? linkedReq?.coreDecision ?? checklistItem?.parentCategory ?? 'scope';

    const resolutionState: EnrichedRadarDecision['resolutionState'] = naSet.has(coreDecision)
      ? 'not_applicable'
      : q.status === 'answered'
        ? 'answered'
        : q.status === 'dismissed'
          ? 'dismissed'
          : 'unresolved';

    const description =
      checklistItem?.label ??
      (linkedReq
        ? linkedReq.description.replace(/^Missing:\s*not stated by the client\s*—\s*/i, '')
        : q.text);

    const resolvedLinkedReqId = linkedReq?.id ?? q.relatedRequirementId ?? null;
    if (resolvedLinkedReqId) linkedReqDecisionIds.add(resolvedLinkedReqId);

    decisions.push({
      decisionId: q.checklistItemId ?? q.id,
      checklistItemId: q.checklistItemId,
      coreDecision,
      projectCategory: analysis.projectType,
      description,
      priority: q.priority,
      reason: q.reason,
      potentialImpact: formatPotentialImpact(q.impactScore ?? linkedReq?.impactScore),
      suggestedQuestion: q.text,
      resolutionState,
      answer: q.answer,
      linkedQuestion: q,
      linkedRequirementId: resolvedLinkedReqId,
      impactScore: q.impactScore ?? linkedReq?.impactScore,
    });
  }

  // Include any unclear or missing requirement without a linked question
  for (const req of analysis.requirements) {
    if (req.classification !== 'missing' && req.classification !== 'unclear') continue;
    if (req.questionId && seenQuestionIds.has(req.questionId)) continue;
    if (linkedReqDecisionIds.has(req.id)) continue;
    const coreDecision = req.coreDecision ?? 'scope';
    const resolutionState: EnrichedRadarDecision['resolutionState'] = req.dismissed
      ? 'dismissed'
      : naSet.has(coreDecision)
        ? 'not_applicable'
        : 'unresolved';

    decisions.push({
      decisionId: req.checklistItemId ?? req.id,
      checklistItemId: req.checklistItemId,
      coreDecision,
      projectCategory: analysis.projectType,
      description: req.description.replace(/^Missing:\s*not stated by the client\s*—\s*/i, ''),
      priority: req.priority ?? (req.classification === 'unclear' ? 'important' : 'optional'),
      reason: req.reason ?? 'Requires clarification before locking project scope.',
      potentialImpact: formatPotentialImpact(req.impactScore),
      suggestedQuestion: req.quote
        ? `Could you clarify what “${req.quote}” means specifically?`
        : `Could you confirm the expectation for: ${req.description}?`,
      resolutionState,
      linkedQuestion: null,
      linkedRequirementId: req.id,
      impactScore: req.impactScore,
    });
  }

  return decisions;
}
