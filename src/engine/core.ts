import { MAX_ANALYSIS_ITEMS, TRUNCATION_NOTICE, runRuleBasedAnalysis } from './rules';
import { buildActiveRisks, runScopeGapRadar, sortQuestionsByPriority } from './radar';
import { calculateClarityScore } from './clarity';
import { assessInputQuality } from './inputQuality';
import { normalise } from './verify';
import type {
  AnalysisLanguage,
  AnalysisState,
  Contradiction,
  CoreDecision,
  ProjectType,
  Question,
  Requirement,
  SupportedUiLanguage,
} from './types';

export * from './types';
export * from './verify';
export * from './language';
export * from './inputQuality';
export * from './rules';
export * from './radar';
export * from './clarity';
export * from './aiSchema';
export * from './brief';
export * from './timeline';
export * from './replyGenerator';
export * from './syncStatus';
export * from './scopeDriftSchema';
export * from './scopeDrift';
export * from './scopeControl';
export * from './conversation';
export * from './clientApproval';
export * from './projectPortability';
export * from './runAnalysisAsync';

/**
 * Runs the complete local, browser-first deterministic analysis pipeline:
 * 1. Rule-based extraction (zero network calls)
 * 2. Context-aware Scope Gap Radar (version-controlled JSON checklists)
 * 3. Transparent Clarity Score calculation
 *
 * Preserves any user-edited/user-approved requirements, answered questions,
 * manual brief overrides, and N/A decisions when re-analysing.
 */
export function runLocalAnalysisPipeline(params: {
  originalText: string;
  projectType: ProjectType;
  sourceLanguage: AnalysisLanguage;
  outputLanguage: SupportedUiLanguage;
  manualLanguageOverride?: boolean;
  previousState?: Partial<AnalysisState>;
}): AnalysisState {
  const {
    originalText,
    projectType,
    sourceLanguage,
    outputLanguage,
    manualLanguageOverride = false,
    previousState,
  } = params;
  const now = new Date().toISOString();
  const inputQuality = assessInputQuality(originalText);

  // Preserve user-authored / user-approved items and answered questions across re-analysis
  const preservedUserReqs = (previousState?.requirements ?? []).filter(
    (r) => r.source === 'user' || r.userApproved
  );
  const preservedQuestions = (previousState?.questions ?? []).filter(
    (q) => q.source === 'user' || q.status === 'answered' || q.status === 'dismissed'
  );
  const naDecisions: CoreDecision[] = previousState?.naDecisions ?? [];

  const ruleOut = runRuleBasedAnalysis(
    originalText,
    projectType,
    sourceLanguage,
    manualLanguageOverride
  );

  // Merge rule items without overwriting preserved user-approved versions of the same quote/id
  const preservedIds = new Set(preservedUserReqs.map((r) => r.id));
  const preservedQuotes = new Set(
    preservedUserReqs
      .filter((r) => r.quote)
      .map((r) => `${r.category}:${normalise(r.quote!)}`)
  );

  const mergedReqs: Requirement[] = [...preservedUserReqs];
  const mergedReqIds = new Set(mergedReqs.map((r) => r.id));
  const mergedChecklistIds = new Set(
    mergedReqs.map((r) => r.checklistItemId).filter((v): v is string => Boolean(v))
  );

  const unanalysableInput = !inputQuality.isAnalysable;
  const detectedLang = ruleOut.detectedLanguage?.detectedLanguage;
  const ruleCoverage = ruleOut.detectedLanguage?.ruleCoverage;
  const hasRuleFindings =
    ruleOut.requirements.length > 0 ||
    ruleOut.questions.length > 0 ||
    ruleOut.contradictions.length > 0;
  const noProjectSignals =
    !unanalysableInput &&
    ruleCoverage === 'full' &&
    (detectedLang === 'en' ||
      detectedLang === 'hi' ||
      detectedLang === 'hinglish' ||
      detectedLang === 'mixed') &&
    !hasRuleFindings &&
    preservedUserReqs.length === 0 &&
    preservedQuestions.length === 0;

  const unanalysableNoFindings =
    (unanalysableInput || noProjectSignals) &&
    preservedUserReqs.length === 0 &&
    preservedQuestions.length === 0;

  const noSignalsWarning = noProjectSignals
    ? 'No project requirements, deliverables, timelines, or budget signals were detected in this message. Paste a real client brief or project request to generate a scope breakdown.'
    : null;
  const effectiveInputWarning = unanalysableInput ? inputQuality.reason : noSignalsWarning;

  if (!unanalysableInput && !noProjectSignals) {
    for (const r of ruleOut.requirements) {
      const qKey = r.quote ? `${r.category}:${normalise(r.quote)}` : '';
      if (preservedIds.has(r.id) || (qKey && preservedQuotes.has(qKey))) continue;
      mergedReqs.push(r);
      mergedReqIds.add(r.id);
      if (r.checklistItemId) mergedChecklistIds.add(r.checklistItemId);
    }
  }

  const preservedQIds = new Set(preservedQuestions.map((q) => q.id));
  const mergedQuestions: Question[] = [...preservedQuestions];
  const mergedQIds = new Set(mergedQuestions.map((q) => q.id));
  const mergedQChecklistIds = new Set(
    mergedQuestions.map((q) => q.checklistItemId).filter((v): v is string => Boolean(v))
  );

  if (!unanalysableInput && !noProjectSignals) {
    for (const q of ruleOut.questions) {
      if (preservedQIds.has(q.id)) continue;
      mergedQuestions.push(q);
      mergedQIds.add(q.id);
      if (q.checklistItemId) mergedQChecklistIds.add(q.checklistItemId);
    }
  }

  if (!unanalysableNoFindings) {
    // Run Scope Gap Radar against settled items
    const radarOut = runScopeGapRadar(projectType, mergedReqs, mergedQuestions, originalText);

    for (const gapReq of radarOut.missingRequirements) {
      if (
        !mergedReqIds.has(gapReq.id) &&
        (!gapReq.checklistItemId || !mergedChecklistIds.has(gapReq.checklistItemId))
      ) {
        mergedReqs.push(gapReq);
        mergedReqIds.add(gapReq.id);
        if (gapReq.checklistItemId) mergedChecklistIds.add(gapReq.checklistItemId);
      }
    }

    for (const gapQ of radarOut.questions) {
      if (
        !mergedQIds.has(gapQ.id) &&
        (!gapQ.checklistItemId || !mergedQChecklistIds.has(gapQ.checklistItemId))
      ) {
        mergedQuestions.push(gapQ);
        mergedQIds.add(gapQ.id);
        if (gapQ.checklistItemId) mergedQChecklistIds.add(gapQ.checklistItemId);
      }
    }
  }

  const wasTruncated =
    !unanalysableNoFindings &&
    (Boolean(ruleOut.truncated) || mergedReqs.length > MAX_ANALYSIS_ITEMS);
  const finalReqs =
    mergedReqs.length > MAX_ANALYSIS_ITEMS
      ? mergedReqs.slice(0, MAX_ANALYSIS_ITEMS)
      : mergedReqs;
  const truncationNotice = wasTruncated
    ? ruleOut.truncationNotice ?? TRUNCATION_NOTICE
    : null;

  const sortedQuestions = sortQuestionsByPriority(mergedQuestions);
  const risks = unanalysableNoFindings ? [] : buildActiveRisks(finalReqs, sortedQuestions);
  const clarity = unanalysableNoFindings
    ? {
        score: null,
        settledCount: 0,
        applicableCount: 0,
        totalPackDecisions: 0,
        notApplicableCount: 0,
        assumptionsAvoided: 0,
        decisions: [],
        message:
          effectiveInputWarning ??
          'Unable to extract a project brief from this text. Paste a readable client request.',
      }
    : calculateClarityScore({
        projectType,
        requirements: finalReqs,
        questions: sortedQuestions,
        naDecisions,
      });

  const previousHistory = previousState?.clarityHistory ?? [];
  const nextHistory = [
    ...previousHistory,
    {
      timestamp: now,
      score: clarity.score,
      settledCount: clarity.settledCount,
      applicableCount: clarity.applicableCount,
      note: unanalysableNoFindings ? 'Unanalysable input' : 'Local rule-based analysis',
    },
  ].slice(-20);

  return {
    originalText,
    projectType,
    sourceLanguage,
    outputLanguage,
    detectedLanguage: ruleOut.detectedLanguage ?? null,
    requirements: finalReqs,
    questions: sortedQuestions,
    contradictions: ruleOut.contradictions,
    risks,
    naDecisions,
    clarity,
    clarityHistory: nextHistory,
    changeLog: previousState?.changeLog ?? [],
    scopeVersions: previousState?.scopeVersions,
    changeRequests: previousState?.changeRequests,
    activeApprovedVersion: previousState?.activeApprovedVersion,
    conversationThread: previousState?.conversationThread,
    manualBriefOverrides: previousState?.manualBriefOverrides ?? {},
    deliverableChecks: previousState?.deliverableChecks ?? {},
    aiUsed: false,
    aiNotice: ruleOut.languageNote ?? null,
    isUnanalysable: unanalysableNoFindings,
    inputQualityWarning: unanalysableNoFindings ? effectiveInputWarning : null,
    truncated: wasTruncated,
    truncationNotice,
    analysedAt: now,
  };
}

/**
 * Merges verified AI output into an existing local analysis state without
 * overwriting user edits or duplicating already-verified rule findings.
 */
export function mergeVerifiedAiResults(
  current: AnalysisState,
  aiPayload: {
    requirements: Requirement[];
    questions: Question[];
    contradictions: Contradiction[];
  }
): AnalysisState {
  const now = new Date().toISOString();

  // Do not fabricate generic checklist gaps onto random/non-project input when AI finds zero verified items
  if (
    current.isUnanalysable &&
    aiPayload.requirements.length === 0 &&
    aiPayload.contradictions.length === 0
  ) {
    return {
      ...current,
      requirements: [],
      questions: [],
      contradictions: [],
      risks: [],
      aiUsed: true,
    };
  }

  const existingQuoteKeys = new Set(
    current.requirements
      .filter((r) => r.quote)
      .map((r) => normalise(r.quote!))
  );
  const existingQKeys = new Set(current.questions.map((q) => normalise(q.text)));

  const nextReqs = [...current.requirements];
  for (const aiReq of aiPayload.requirements) {
    if (aiReq.quote && existingQuoteKeys.has(normalise(aiReq.quote))) {
      // Skip exact duplicate quote already extracted locally, unless local was missing translation
      continue;
    }
    nextReqs.push(aiReq);
    if (aiReq.quote) existingQuoteKeys.add(normalise(aiReq.quote));
  }

  const nextQuestions = [...current.questions];
  for (const aiQ of aiPayload.questions) {
    if (existingQKeys.has(normalise(aiQ.text))) continue;
    nextQuestions.push(aiQ);
    existingQKeys.add(normalise(aiQ.text));
  }

  const existingContradictionKeys = new Set(
    current.contradictions.map((c) => `${normalise(c.quoteA)}|${normalise(c.quoteB)}`)
  );
  const nextContradictions = [...current.contradictions];
  for (const c of aiPayload.contradictions) {
    const key = `${normalise(c.quoteA)}|${normalise(c.quoteB)}`;
    if (existingContradictionKeys.has(key)) continue;
    nextContradictions.push(c);
  }

  const sortedQuestions = sortQuestionsByPriority(nextQuestions);
  const risks = buildActiveRisks(nextReqs, sortedQuestions);
  const clarity = calculateClarityScore({
    projectType: current.projectType,
    requirements: nextReqs,
    questions: sortedQuestions,
    naDecisions: current.naDecisions,
  });

  return {
    ...current,
    requirements: nextReqs,
    questions: sortedQuestions,
    contradictions: nextContradictions,
    risks,
    clarity,
    isUnanalysable: false,
    inputQualityWarning: null,
    clarityHistory: [
      ...current.clarityHistory,
      {
        timestamp: now,
        score: clarity.score,
        settledCount: clarity.settledCount,
        applicableCount: clarity.applicableCount,
        note: 'Enhanced with verified AI assist',
      },
    ].slice(-20),
    aiUsed: true,
  };
}
