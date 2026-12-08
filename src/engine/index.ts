import { runRuleBasedAnalysis } from './rules';
import { buildActiveRisks, runScopeGapRadar, sortQuestionsByPriority } from './radar';
import { calculateClarityScore } from './clarity';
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
export * from './rules';
export * from './radar';
export * from './clarity';
export * from './aiSchema';
export * from './brief';
export * from './timeline';
export * from './pdfExport';
export * from './replyGenerator';
export * from './syncStatus';
export * from './scopeDriftSchema';
export * from './scopeDrift';
export * from './clientApproval';

/**
 * Runs the complete local, browser-first deterministic analysis pipeline:
 * 1. Rule-based extraction (zero network calls)
 * 2. Context-aware Scope Gap Radar (version-controlled JSON checklists)
 * 3. Transparent Clarity Score calculation
 *
 * Preserves any user-edited/user-created requirements, answered questions,
 * manual brief overrides, and N/A decisions when re-analysing.
 */
export function runLocalAnalysisPipeline(params: {
  originalText: string;
  projectType: ProjectType;
  sourceLanguage: AnalysisLanguage;
  outputLanguage: SupportedUiLanguage;
  previousState?: Partial<AnalysisState>;
}): AnalysisState {
  const { originalText, projectType, sourceLanguage, outputLanguage, previousState } = params;
  const now = new Date().toISOString();

  // Preserve user-authored / user-approved items and answered questions across re-analysis
  const preservedUserReqs = (previousState?.requirements ?? []).filter(
    (r) => r.source === 'user' || r.userApproved
  );
  const preservedQuestions = (previousState?.questions ?? []).filter(
    (q) => q.source === 'user' || q.status === 'answered' || q.status === 'dismissed'
  );
  const naDecisions: CoreDecision[] = previousState?.naDecisions ?? [];

  const ruleOut = runRuleBasedAnalysis(originalText, projectType, sourceLanguage);

  // Merge rule items without overwriting preserved user-approved versions of the same quote/id
  const preservedIds = new Set(preservedUserReqs.map((r) => r.id));
  const preservedQuotes = new Set(
    preservedUserReqs
      .filter((r) => r.quote)
      .map((r) => `${r.category}:${normalise(r.quote!)}`)
  );

  const mergedReqs: Requirement[] = [...preservedUserReqs];
  for (const r of ruleOut.requirements) {
    const qKey = r.quote ? `${r.category}:${normalise(r.quote)}` : '';
    if (preservedIds.has(r.id) || (qKey && preservedQuotes.has(qKey))) continue;
    mergedReqs.push(r);
  }

  const preservedQIds = new Set(preservedQuestions.map((q) => q.id));
  const mergedQuestions: Question[] = [...preservedQuestions];
  for (const q of ruleOut.questions) {
    if (preservedQIds.has(q.id)) continue;
    mergedQuestions.push(q);
  }

  // Run Scope Gap Radar against settled items
  const radarOut = runScopeGapRadar(projectType, mergedReqs, mergedQuestions, originalText);

  for (const gapReq of radarOut.missingRequirements) {
    if (
      !mergedReqs.some(
        (r) =>
          r.id === gapReq.id ||
          (r.checklistItemId && r.checklistItemId === gapReq.checklistItemId)
      )
    ) {
      mergedReqs.push(gapReq);
    }
  }

  for (const gapQ of radarOut.questions) {
    if (
      !mergedQuestions.some(
        (q) =>
          q.id === gapQ.id ||
          (q.checklistItemId && q.checklistItemId === gapQ.checklistItemId)
      )
    ) {
      mergedQuestions.push(gapQ);
    }
  }

  const sortedQuestions = sortQuestionsByPriority(mergedQuestions);
  const risks = buildActiveRisks(mergedReqs, sortedQuestions);
  const clarity = calculateClarityScore({
    projectType,
    requirements: mergedReqs,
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
      note: 'Local rule-based analysis',
    },
  ].slice(-20);

  return {
    originalText,
    projectType,
    sourceLanguage,
    outputLanguage,
    requirements: mergedReqs,
    questions: sortedQuestions,
    contradictions: ruleOut.contradictions,
    risks,
    naDecisions,
    clarity,
    clarityHistory: nextHistory,
    changeLog: previousState?.changeLog ?? [],
    manualBriefOverrides: previousState?.manualBriefOverrides ?? {},
    deliverableChecks: previousState?.deliverableChecks ?? {},
    aiUsed: false,
    aiNotice: ruleOut.languageNote ?? null,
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
