import type {
  AnalysisLanguage,
  Category,
  Contradiction,
  CoreDecision,
  LanguageDetectionResult,
  ProjectType,
  Question,
  Requirement,
  RequirementPolarity,
} from './types.ts';
import {
  getClarificationQuestionTemplate,
  resolveEffectiveAnalysisLanguage,
} from './language.ts';
import vagueLexicon from './vagueLexicon.json' with { type: 'json' };
import { normalise, normaliseWithMap, verifyQuote, type NormalisedTextMap } from './verify.ts';

export const MAX_ANALYSIS_ITEMS = 150;
export const TRUNCATION_NOTICE =
  'Showing the first 150 items; split a very long request into parts';

export interface SentenceSpan {
  text: string;
  start: number;
  end: number;
  isPoliteRequest?: boolean;
}

export interface ClauseSpan {
  text: string;
  start: number;
  end: number;
  sentenceStart: number;
  sentenceEnd: number;
  sentenceEndsWithQuestion: boolean;
  isPoliteRequest?: boolean;
  inheritedDeliverableVerb?: boolean;
}

export interface ClauseCueHit {
  cue: string;
  kind:
    | 'negation_pre'
    | 'negation_post'
    | 'double_negation'
    | 'conditional'
    | 'uncertain'
    | 'question'
    | 'existing'
    | 'removal'
    | 'strong_need';
  start: number;
  end: number;
  scopeStart: number;
  scopeEnd: number;
}

export interface ClauseContext {
  negated: boolean;
  negationCues: ClauseCueHit[];
  doubleNegationResolved: boolean;
  conditional: boolean;
  conditionalCues: ClauseCueHit[];
  uncertain: boolean;
  uncertainCues: ClauseCueHit[];
  question: boolean;
  questionCues: ClauseCueHit[];
  existing: boolean;
  existingCues: ClauseCueHit[];
  removal: boolean;
  removalCues: ClauseCueHit[];
  strongNeed: boolean;
  strongNeedCues: ClauseCueHit[];
}

interface VagueLexiconEntry {
  term: string;
  reason: string;
  attachedOnly?: boolean;
}

export interface RuleEngineOutput {
  requirements: Requirement[];
  questions: Question[];
  contradictions: Contradiction[];
  truncated?: boolean;
  truncationNotice?: string;
  languageNote?: string;
  detectedLanguage?: LanguageDetectionResult;
}

const HEDGE_WORDS_PATTERN =
  '(?:\\b(?:around|about|approx(?:imately)?|roughly|nearly|almost|up\\s+to|maybe|may\\s+be|might\\s+be|could\\s+be|perhaps|possibly|circa|tentative(?:ly)?|estimated?|lagbhag|kareeb|karib|takreeban|takriban|shayad)\\b|~|लगभग|करीब|तकरीबन|शायद)';

const BUDGET_HEDGE_WORDS_PATTERN =
  '(?:\\b(?:around|about|approx(?:imately)?|roughly|nearly|almost|maybe|may\\s+be|might\\s+be|could\\s+be|perhaps|possibly|circa|tentative(?:ly)?|estimated?|lagbhag|kareeb|karib|takreeban|takriban|shayad)\\b|~|लगभग|करीब|तकरीबन|शायद)';

const NUMBER_WORDS_TO_20 =
  'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty';

const ONES_TO_19 =
  '(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)';
const TENS_TO_90 = '(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)';
const WORD_NUMBER_1_TO_99 = `(?:${TENS_TO_90}(?:[-\\s]+(?:one|two|three|four|five|six|seven|eight|nine))?|${ONES_TO_19})`;
const WORD_AMOUNT_PATTERN = `(?:${WORD_NUMBER_1_TO_99}(?:\\s+(?:hundred|thousand|lakhs?|crores?|millions?))+)`;
const WORD_CHAR_REGEX = /[\p{L}\p{M}\p{N}_]/u;
const SENTENCE_END_CHARS = new Set(['.', '!', '?', '\u0964', '\u061F', '\n', '\r']);

const CLAUSE_VERB_CUE_REGEX =
  /\b(?:need|needs|needed|want|wants|wanted|add|adds|added|make|makes|made|build|builds|built|create|creates|created|design|designs|designed|redesign|redesigns|redesigned|include|includes|included|have|has|had|send|sends|sent|provide|provides|provided|remove|removes|removed|keep|keeps|kept|use|uses|used|replace|replaces|replaced|develop|develops|developed|require|requires|required|ship|launch|deliver|write|writes|wrote|produce|produces|prepare|prepares|retain|retains|preserve|preserves|chahiye|chaahiye|banani|banana|banwana|banwani|bhejenge|bhejdunga|denge|karega|karenge)\b|(?:चाहिए|बनाना|बनानी|बनवाना|बनवानी|भेजूँगा|भेजूंगा|देंगे|देगा|हटाओ)/i;

const POSITIVE_DELIVERABLE_VERB_REGEX =
  /\b(?:need|needs|want|wants|add|make|build|create|design|redesign|include|use|keep|send|provide|write|produce|prepare|chahiye|chaahiye)\b|(?:चाहिए|बनाना|बनानी|बनवाना|बनवानी)/i;

const POLITE_REQUEST_START_REGEX =
  /^(?:please\s+)?(?:can|could|would|will)\s+you\s+(?:please\s+)?(?:also\s+|help\s+(?:me|us)\s+(?:to\s+)?)?(?:write|design|build|create|make|edit|add|set\s+up|develop|produce|prepare)\b/i;

const POLITE_REQUEST_UNCERTAIN_BODY_REGEX =
  /\b(?:or\s+not|is\s+(?:it|that)\s+possible|would\s+(?:it|that)\s+be\s+possible|do\s+you\s+think|should\s+we)\b/i;

const UNCERTAIN_FOLLOWUP_SENTENCE_REGEX =
  /^(?:not\s+sure(?:\s+yet)?|maybe|perhaps|possibly|is\s+(?:that|it)\s+possible|what\s+do\s+you\s+think|should\s+we|let\s+me\s+know|i['’]?m\s+not\s+sure)\b/i;

function snapMatchToWordBoundaries(
  sentence: string,
  rawStart: number,
  rawEnd: number
): { quote: string; start: number; end: number } {
  let start = Math.max(0, rawStart);
  let end = Math.min(sentence.length, rawEnd);

  while (start < end && /\s/.test(sentence[start])) start++;
  while (end > start && /\s/.test(sentence[end - 1])) end--;

  if (
    start > 0 &&
    start < sentence.length &&
    WORD_CHAR_REGEX.test(sentence[start]) &&
    WORD_CHAR_REGEX.test(sentence[start - 1])
  ) {
    while (start > 0 && !SENTENCE_END_CHARS.has(sentence[start - 1]) && WORD_CHAR_REGEX.test(sentence[start - 1])) {
      start--;
    }
  }

  if (
    end > start &&
    end < sentence.length &&
    WORD_CHAR_REGEX.test(sentence[end - 1]) &&
    WORD_CHAR_REGEX.test(sentence[end])
  ) {
    while (end < sentence.length && !SENTENCE_END_CHARS.has(sentence[end]) && WORD_CHAR_REGEX.test(sentence[end])) {
      end++;
    }
  }

  return {
    quote: sentence.slice(start, end).trim(),
    start,
    end,
  };
}

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

export function splitSentencesWithOffsets(text: string): SentenceSpan[] {
  const spans: SentenceSpan[] = [];
  // Split only on real sentence terminators (!, ?, ।, ؟, newlines, or '.' followed by space/EOS
  // and not part of a decimal like 1.5, abbreviation like Rs., or domain/framework like Next.js).
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    let isBoundary = false;

    if (ch === '\n' || ch === '!' || ch === '?' || ch === '\u0964' || ch === '\u061F') {
      isBoundary = true;
    } else if (ch === '.') {
      const prev = i > 0 ? text[i - 1] : '';
      const next = i + 1 < text.length ? text[i + 1] : '';
      const isDecimal = /\d/.test(prev) && /\d/.test(next);
      const isDotToken = /[a-z0-9]/i.test(prev) && /[a-z0-9]/i.test(next);
      const beforeSlice = text.slice(Math.max(0, i - 4), i);
      const isRsAbbrev = /\b(?:Rs|Mr|Ms|Dr|vs)$/i.test(beforeSlice);
      if (!isDecimal && !isDotToken && !isRsAbbrev && (next === '' || /\s/.test(next))) {
        isBoundary = true;
      }
    }

    if (isBoundary) {
      let end = i + 1;
      if (ch !== '\n') {
        while (end < text.length && /[.!?\u0964\u061F]/.test(text[end])) {
          end++;
        }
      }
      const raw = text.slice(start, end);
      const leadTrim = raw.length - raw.trimStart().length;
      const trimmed = raw.trim();
      if (trimmed.length > 0) {
        const sStart = start + leadTrim;
        spans.push({
          text: trimmed,
          start: sStart,
          end: sStart + trimmed.length,
        });
      }
      start = end;
      i = end - 1;
    }
  }

  if (start < text.length) {
    const raw = text.slice(start);
    const leadTrim = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (trimmed.length > 0) {
      const sStart = start + leadTrim;
      spans.push({
        text: trimmed,
        start: sStart,
        end: sStart + trimmed.length,
      });
    }
  }

  return spans;
}

/**
 * Splits a sentence into clauses with exact UTF-16 offsets in the original text.
 * Splits at ";", " but ", " however ", " although ", " while ", and at ", and " / " and "
 * ONLY when both sides contain their own verb cue.
 */
export function splitClausesWithOffsets(sentence: SentenceSpan): ClauseSpan[] {
  const s = sentence.text;
  const sentenceEndsWithQuestion = sentence.isPoliteRequest
    ? false
    : /[?\u061F]+$/.test(s.trim());
  const connectorRegex =
    /(;|\s*,?\s+\b(?:but|however|although|while|lekin)\b\s+|\s*,?\s+लेकिन\s+|\s*,?\s+\band\b\s+)/gi;

  interface CandidateSplit {
    sepStart: number;
    sepEnd: number;
    connectorType: 'semicolon' | 'contrast' | 'and';
  }

  const candidates: CandidateSplit[] = [];
  let m: RegExpExecArray | null;
  while ((m = connectorRegex.exec(s)) !== null) {
    const raw = m[0];
    const connectorType: CandidateSplit['connectorType'] =
      raw === ';'
        ? 'semicolon'
        : /\band\b/i.test(raw)
          ? 'and'
          : 'contrast';
    candidates.push({
      sepStart: m.index,
      sepEnd: m.index + raw.length,
      connectorType,
    });
  }

  const acceptedSplits: CandidateSplit[] = [];
  let prevSegmentStart = 0;

  for (let idx = 0; idx < candidates.length; idx++) {
    const cand = candidates[idx];
    const leftText = s.slice(prevSegmentStart, cand.sepStart);

    if (cand.connectorType === 'semicolon' || cand.connectorType === 'contrast') {
      if (leftText.trim().length > 0) {
        acceptedSplits.push(cand);
        prevSegmentStart = cand.sepEnd;
      }
      continue;
    }

    // For ", and " / " and ", inspect right segment up to next connector (so lists like
    // "logo, brand guide and flyers" stay intact even if a later clause has a verb).
    const nextCandStart = idx + 1 < candidates.length ? candidates[idx + 1].sepStart : s.length;
    const rightText = s.slice(cand.sepEnd, nextCandStart);

    if (CLAUSE_VERB_CUE_REGEX.test(leftText) && CLAUSE_VERB_CUE_REGEX.test(rightText)) {
      acceptedSplits.push(cand);
      prevSegmentStart = cand.sepEnd;
    }
  }

  const rawClauses: Array<{
    rawStart: number;
    rawEnd: number;
    prevConnector: CandidateSplit['connectorType'] | null;
    prevLeftText: string;
  }> = [];

  let cursor = 0;
  let prevConn: CandidateSplit['connectorType'] | null = null;
  let prevLeft = '';
  for (const sp of acceptedSplits) {
    rawClauses.push({
      rawStart: cursor,
      rawEnd: sp.sepStart,
      prevConnector: prevConn,
      prevLeftText: prevLeft,
    });
    prevLeft = s.slice(cursor, sp.sepStart);
    prevConn = sp.connectorType;
    cursor = sp.sepEnd;
  }
  rawClauses.push({
    rawStart: cursor,
    rawEnd: s.length,
    prevConnector: prevConn,
    prevLeftText: prevLeft,
  });

  const clauses: ClauseSpan[] = [];
  for (const rc of rawClauses) {
    let sliceStart = rc.rawStart;
    let sliceEnd = rc.rawEnd;

    while (sliceStart < sliceEnd && /\s/.test(s[sliceStart])) sliceStart++;
    while (sliceEnd > sliceStart && /\s/.test(s[sliceEnd - 1])) sliceEnd--;

    // Trim trailing clause comma before connector
    while (sliceEnd > sliceStart && s[sliceEnd - 1] === ',') sliceEnd--;
    while (sliceEnd > sliceStart && /\s/.test(s[sliceEnd - 1])) sliceEnd--;

    // Trim trailing sentence-final non-question punctuation (. ! ; ।) unless it's an abbreviation like Rs.
    const currentStr = s.slice(sliceStart, sliceEnd);
    if (!/[?\u061F]$/.test(currentStr) && !/\b(?:Rs|etc|e\.g|i\.e)\.$/i.test(currentStr)) {
      while (sliceEnd > sliceStart && /[.!;\u0964]/.test(s[sliceEnd - 1])) {
        sliceEnd--;
      }
      while (sliceEnd > sliceStart && /\s/.test(s[sliceEnd - 1])) sliceEnd--;
    }

    const trimmed = s.slice(sliceStart, sliceEnd);
    if (!trimmed) continue;

    const inheritedDeliverableVerb =
      rc.prevConnector === 'contrast' &&
      POSITIVE_DELIVERABLE_VERB_REGEX.test(rc.prevLeftText) &&
      !CLAUSE_VERB_CUE_REGEX.test(trimmed);

    clauses.push({
      text: trimmed,
      start: sentence.start + sliceStart,
      end: sentence.start + sliceEnd,
      sentenceStart: sentence.start,
      sentenceEnd: sentence.end,
      sentenceEndsWithQuestion,
      isPoliteRequest: sentence.isPoliteRequest,
      inheritedDeliverableVerb,
    });
  }

  return clauses;
}

/**
 * Analyses a single clause for negation (pre/post-positional + scoped), double negation,
 * conditions, uncertainty/optionality, questions, existing-system mentions, removals, and strong need.
 */
export function analyseClauseContext(
  clauseInput: ClauseSpan | string,
  _language: AnalysisLanguage = 'en',
  options?: { sentenceEndsWithQuestion?: boolean }
): ClauseContext {
  const clauseText = typeof clauseInput === 'string' ? clauseInput : clauseInput.text;
  const sentenceEndsWithQuestion =
    options?.sentenceEndsWithQuestion ??
    (typeof clauseInput === 'string'
      ? /[?\u061F]+$/.test(clauseText.trim())
      : clauseInput.sentenceEndsWithQuestion);

  const negationCues: ClauseCueHit[] = [];
  const conditionalCues: ClauseCueHit[] = [];
  const uncertainCues: ClauseCueHit[] = [];
  const questionCues: ClauseCueHit[] = [];
  const existingCues: ClauseCueHit[] = [];
  const removalCues: ClauseCueHit[] = [];
  const strongNeedCues: ClauseCueHit[] = [];

  // 1. Double negation check (resolves back to positive requirement)
  const doubleNegRanges: Array<{ start: number; end: number }> = [];
  const doubleNegRegex =
    /\b(?:not\s+without|not\s+excluding|(?:cannot|can['’]?t|do\s+not|don['’]?t|must\s+not|mustn['’]?t|should\s+not|shouldn['’]?t|will\s+not|won['’]?t|could\s+not|couldn['’]?t)\s+(?:skip|remove|delete|drop|exclude|launch|work|run|ship|function|operate|deploy|proceed|start|go\s+live)(?:\s+without)?|(?:cannot|can['’]?t|must\s+not|mustn['’]?t|will\s+not|won['’]?t)\b[^.!?;,\n]{0,30}\bwithout)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = doubleNegRegex.exec(clauseText)) !== null) {
    doubleNegRanges.push({ start: m.index, end: m.index + m[0].length });
    strongNeedCues.push({
      cue: m[0].trim(),
      kind: 'double_negation',
      start: m.index,
      end: m.index + m[0].length,
      scopeStart: m.index,
      scopeEnd: clauseText.length,
    });
  }
  const doubleNegationResolved = doubleNegRanges.length > 0;

  const isPoliteRequest =
    typeof clauseInput === 'string'
      ? POLITE_REQUEST_START_REGEX.test(clauseText.trim()) &&
        !POLITE_REQUEST_UNCERTAIN_BODY_REGEX.test(clauseText)
      : Boolean(clauseInput.isPoliteRequest);

  // 2. Question check (takes precedence, but never misclassify imperative negations like "Do not add a blog." or polite requests like "Can you write 10 blog posts?")
  const trimmedLower = clauseText.trim().toLowerCase();
  const endsWithQuestionMark = isPoliteRequest
    ? false
    : /[?\u061F]+$/.test(clauseText.trim()) || sentenceEndsWithQuestion;
  const startsWithNegatedAux =
    /^(?:do|does|did|can|could|will|would|should|shall|is|are|was|were)\s+(?:not|n['’]?t)\b/i.test(
      trimmedLower
    ) || /^(?:don['’]?t|doesn['’]?t|didn['’]?t|can['’]?t|won['’]?t|wouldn['’]?t|shouldn['’]?t|isn['’]?t|aren['’]?t)\b/i.test(trimmedLower);
  const startsWithInterrogative =
    !startsWithNegatedAux &&
    !isPoliteRequest &&
    (/^(?:do|does|did)\s+(?:we|you|they|i|it|clients?|users?|anyone)\b/i.test(trimmedLower) ||
      /^(?:will|would|should|shall|can|could)\s+(?:we|you|they|i|it|this|that|there)\b/i.test(trimmedLower) ||
      /^(?:is|are|was|were)\s+(?:it|this|that|there|we|they|you)\b/i.test(trimmedLower) ||
      /^(?:when|where|which|who|whom|whose|why|how|whether)\s+/i.test(trimmedLower) ||
      /^what\s+(?:is|are|was|were|will|would|should|do|does|can|could|about|if)\b/i.test(
        trimmedLower
      ) ||
      /^क्या\s+/u.test(clauseText.trim()));

  // Guard: "Do we need X?" -> question; "Do not add X." -> imperative negation (not a question).
  if (endsWithQuestionMark || startsWithInterrogative) {
    questionCues.push({
      cue: endsWithQuestionMark ? '?' : trimmedLower.split(/\s+/)[0] ?? '?',
      kind: 'question',
      start: 0,
      end: clauseText.length,
      scopeStart: 0,
      scopeEnd: clauseText.length,
    });
  }

  // 3. Conditional cues
  const conditionalRegex =
    /\b(?:if(?!\s+needed\s+later\b)(?!\s+possible\b)|unless|provided\s+that|in\s+case|depending\s+on|subject\s+to|assuming|contingent\s+(?:on|upon)|pending\s+(?:final\s+)?approval|once\s+approved|agar)\b|(?:^|[\s,])(अगर|यदि)(?=\s|$)/gi;
  while ((m = conditionalRegex.exec(clauseText)) !== null) {
    const cue = (m[1] || m[0]).trim();
    const cStart = m.index + (m[0].length - m[0].trimStart().length);
    const before = clauseText.slice(0, cStart);
    const lastComma = before.lastIndexOf(',');
    const condScopeStart =
      lastComma !== -1 && CLAUSE_VERB_CUE_REGEX.test(before.slice(0, lastComma))
        ? lastComma + 1
        : 0;
    conditionalCues.push({
      cue,
      kind: 'conditional',
      start: cStart,
      end: cStart + cue.length,
      scopeStart: condScopeStart,
      scopeEnd: clauseText.length,
    });
  }

  // 4. Uncertain / optional cues
  const uncertainRegex =
    /\b(?:maybe|may\s+be|might\s+be|perhaps|possibly|might|if\s+possible|not\s+sure(?:\s+yet)?|could\s+be|could\s+add|would\s+be\s+nice|nice\s+to\s+have|optional|thinking\s+about|considering|ideally|down\s+the\s+line|in\s+phase\s+2|phase\s+2|later\s+on|later|shayad|zarurat\s+pade|baad\s+mein|dekh\s+lenge)\b|(?:शायद|बाद\s+में|देख\s+लेंगे)/gi;
  while ((m = uncertainRegex.exec(clauseText)) !== null) {
    const cue = m[0].trim();
    const before = clauseText.slice(0, m.index);
    const afterCueTail = clauseText
      .slice(m.index + m[0].length)
      .replace(/^[\s,?.!]+/, '')
      .trim();
    const lastComma = before.lastIndexOf(',');
    const preComma = lastComma !== -1 ? before.slice(0, lastComma) : '';
    const hasFollowingContent = afterCueTail.length > 0;
    const uncScopeStart =
      hasFollowingContent &&
      lastComma !== -1 &&
      (CLAUSE_VERB_CUE_REGEX.test(preComma) || preComma.trim().split(/\s+/).length >= 3)
        ? lastComma + 1
        : 0;
    uncertainCues.push({
      cue,
      kind: 'uncertain',
      start: m.index,
      end: m.index + m[0].length,
      scopeStart: uncScopeStart,
      scopeEnd: clauseText.length,
    });
  }

  // 5. Existing-system cues
  const existingRegex =
    /\b(?:already\s+have|already\s+has|currently\s+have|currently\s+use|currently\s+using|existing|our\s+current|legacy|previously\s+built|earlier\s+version|(?:the|our|my)?\s*(?:old|previous|current)\s+(?:website|web\s*site|site|app|portal|store|system|dashboard|platform|design|logo)(?:\s+(?:has|had|includes?|included|contains?|uses?|used))?|pehle\s+se|purana)\b|\b(?:we|i)\s+have\s+(?:an?\s+)?(?:website|site|app|logo|domain|hosting|system|store|dashboard|backend|crm|database|codebase|design)\b|(?:पहले\s+से|मौजूदा)/gi;
  while ((m = existingRegex.exec(clauseText)) !== null) {
    const cue = m[0].trim();
    existingCues.push({
      cue,
      kind: 'existing',
      start: m.index,
      end: m.index + m[0].length,
      scopeStart: 0,
      scopeEnd: clauseText.length,
    });
  }

  // 6. Strong need cues
  const strongNeedRegex =
    /\b(?:still\s+need|must\s+keep|need\s+to\s+keep|want\s+to\s+keep|integrate\s+with|need\s+to\s+integrate|must\s+support|must\s+have|must\s+include|required|mandatory|need\s+(?:a|an|to)|want\s+(?:a|an|to)|redesign|revamp)\b/gi;
  while ((m = strongNeedRegex.exec(clauseText)) !== null) {
    const cue = m[0].trim();
    // Avoid counting "not needed" / "no need for" / "don't need" as strongNeed
    const pre = clauseText.slice(Math.max(0, m.index - 14), m.index).toLowerCase();
    if (/(?:don['’]?t|do\s+not|doesn['’]?t|does\s+not|not|no)\s*$/.test(pre)) {
      continue;
    }
    strongNeedCues.push({
      cue,
      kind: 'strong_need',
      start: m.index,
      end: m.index + m[0].length,
      scopeStart: 0,
      scopeEnd: clauseText.length,
    });
  }

  // Helper to compute comma stop and subject-predicate stop for pre-positional negation
  // ("Do not make it fast, make it accurate", "for iOS, not Android, with 4 screens", "No login is required for this site")
  const computePreNegScopeEnd = (
    cueEnd: number,
    isInsteadStyle: boolean,
    isBareNot = false,
    isBareNo = false
  ): number => {
    let limit = clauseText.length;
    if (isBareNo || isBareNot) {
      const containerAfterPred = clauseText
        .slice(cueEnd)
        .match(/\s+(?:is|are|was|were)\s+(?:not\s+)?(?:required|needed|necessary|included)\b/i);
      if (containerAfterPred && containerAfterPred.index !== undefined) {
        limit = Math.min(limit, cueEnd + containerAfterPred.index);
      }
      const forThisContainer = clauseText
        .slice(cueEnd)
        .match(/\s+(?:for|on|in|to)\s+(?:this|the|our|my|your)\s+(?:website|web\s*site|site|app|portal|project|platform|page|system)\b/i);
      if (forThisContainer && forThisContainer.index !== undefined) {
        limit = Math.min(limit, cueEnd + forThisContainer.index);
      }
    }

    let idx = cueEnd;
    while (idx < limit) {
      const commaIdx = clauseText.indexOf(',', idx);
      if (commaIdx === -1 || commaIdx >= limit) return limit;
      if (isInsteadStyle) return commaIdx;
      const afterComma = clauseText.slice(commaIdx + 1, limit);
      const trimmedAfter = afterComma.trimStart();
      if (
        isBareNot &&
        /^(?:with|for|by|on|in|to|from|plus)\b/i.test(trimmedAfter)
      ) {
        return commaIdx;
      }
      // Stop at comma ONLY when followed by a positive verb cue (and not another negation right after comma)
      if (
        CLAUSE_VERB_CUE_REGEX.test(trimmedAfter) &&
        !/^(?:not|no|don['’]?t|do\s+not|without|skip|remove|delete|drop)\b/i.test(trimmedAfter)
      ) {
        return commaIdx;
      }
      idx = commaIdx + 1;
    }
    return limit;
  };

  // 7. Removal / replacement cues ("Replace the old dashboard with a clean admin panel")
  const replaceWithRegex = /\b(replace(?:\s+the)?(?:\s+old)?|swap\s+out)\b/gi;
  while ((m = replaceWithRegex.exec(clauseText)) !== null) {
    const cStart = m.index;
    const cEnd = m.index + m[0].length;
    if (overlapsRange(doubleNegRanges, cStart, cEnd)) continue;
    const after = clauseText.slice(cEnd);
    const withMatch = after.match(/\s+\b(?:with|for)\b\s+/i);
    const scopeEnd = withMatch && withMatch.index !== undefined ? cEnd + withMatch.index : clauseText.length;
    const hit: ClauseCueHit = {
      cue: m[0].trim(),
      kind: 'removal',
      start: cStart,
      end: cEnd,
      scopeStart: cStart,
      scopeEnd,
    };
    removalCues.push(hit);
    negationCues.push(hit);
  }

  // 8. Pre-positional negation cues
  const preNegRegex =
    /\b(?:do\s+not\s+need|don['’]?t\s+need|does\s+not\s+need|doesn['’]?t\s+need|did\s+not\s+need|didn['’]?t\s+need|no\s+need\s+for|do\s+not\s+want|don['’]?t\s+want|does\s+not\s+want|doesn['’]?t\s+want|not\s+looking\s+for|do\s+not|don['’]?t|without|skip|exclude|drop|remove|delete|get\s+rid\s+of|instead\s+of|rather\s+than|not\s+an?|not(?!\s+(?:only|just|sure|confirmed|needed|required|necessary|included|excluding|without|less|more|earlier|later)\b)|no(?!\s+(?:problem|issue|budget\s+limit|later\s+than|extra|limit|matter|worries|doubt))|bina)\b|(?:^|[\s,])(बिना)(?=\s|$)/gi;
  while ((m = preNegRegex.exec(clauseText)) !== null) {
    const cue = (m[1] || m[0]).trim();
    const cStart = m.index + (m[0].length - m[0].trimStart().length);
    const cEnd = cStart + cue.length;
    if (overlapsRange(doubleNegRanges, cStart, cEnd)) continue;

    // Prevent "not" in "not needed" / "not required" / "not necessary" / "not sure" from acting as pre-positional
    const afterCue = clauseText.slice(cEnd);
    if (
      /^not$/i.test(cue) &&
      /^\s+(?:needed|required|necessary|included|sure|confirmed)\b/i.test(afterCue)
    ) {
      continue;
    }

    const isInstead = /^(?:instead\s+of|rather\s+than)$/i.test(cue);
    const isBareNot = /^not$/i.test(cue);
    const isBareNo = /^no$/i.test(cue);
    const isRemoval = /^(?:remove|delete|drop|get\s+rid\s+of)$/i.test(cue);
    const scopeEnd = computePreNegScopeEnd(cEnd, isInstead, isBareNot, isBareNo);
    const hit: ClauseCueHit = {
      cue,
      kind: isRemoval ? 'removal' : 'negation_pre',
      start: cStart,
      end: cEnd,
      scopeStart: cStart,
      scopeEnd,
    };
    negationCues.push(hit);
    if (isRemoval) removalCues.push(hit);
  }

  // 9. Post-positional negation cues (English, Hinglish, Hindi)
  const postNegRegex =
    /\b(?:is\s+not\s+needed|isn['’]?t\s+needed|are\s+not\s+needed|aren['’]?t\s+needed|is\s+not\s+required|isn['’]?t\s+required|is\s+not\s+necessary|isn['’]?t\s+necessary|not\s+needed|not\s+required|not\s+necessary|not\s+included|nahi\s+chahiye|nhi\s+chahiye|nahin\s+chahiye|ki\s+zaroorat\s+nahi|zaroorat\s+nahi|jarurat\s+nahi|zarurat\s+nahi|hata\s+do|hatao|mat\s+lagao|mat\s+daalo)\b|(?:नहीं\s+चाहिए|की\s+ज़रूरत\s+नहीं|ज़रूरत\s+नहीं|जरूरत\s+नहीं|हटा\s+दो|हटाओ|मत\s+डालो|मत\s+लगाओ)/gi;
  while ((m = postNegRegex.exec(clauseText)) !== null) {
    const cue = m[0].trim();
    const cStart = m.index;
    const cEnd = m.index + m[0].length;
    if (overlapsRange(doubleNegRanges, cStart, cEnd)) continue;

    // Backward scope: stop after the nearest preceding comma if the earlier part has a positive verb cue
    // (e.g. "Website chahiye, login nahi chahiye" -> scope starts after comma).
    let scopeStart = 0;
    const before = clauseText.slice(0, cStart);
    const lastComma = before.lastIndexOf(',');
    if (lastComma !== -1) {
      const preComma = before.slice(0, lastComma);
      if (CLAUSE_VERB_CUE_REGEX.test(preComma)) {
        scopeStart = lastComma + 1;
      }
    }

    const isRemoval = /hata|हटा/i.test(cue);
    const hit: ClauseCueHit = {
      cue,
      kind: isRemoval ? 'removal' : 'negation_post',
      start: cStart,
      end: cEnd,
      scopeStart,
      scopeEnd: cEnd,
    };
    negationCues.push(hit);
    if (isRemoval) removalCues.push(hit);
  }

  return {
    negated: negationCues.length > 0,
    negationCues,
    doubleNegationResolved,
    conditional: conditionalCues.length > 0,
    conditionalCues,
    uncertain: uncertainCues.length > 0,
    uncertainCues,
    question: questionCues.length > 0,
    questionCues,
    existing: existingCues.length > 0,
    existingCues,
    removal: removalCues.length > 0,
    removalCues,
    strongNeed: strongNeedCues.length > 0,
    strongNeedCues,
  };
}

function findCueForSpan(
  cues: ClauseCueHit[],
  relStart: number,
  relEnd: number
): ClauseCueHit | null {
  for (const hit of cues) {
    if (relStart >= hit.scopeStart && relEnd <= hit.scopeEnd) {
      return hit;
    }
    if (Math.max(hit.scopeStart, relStart) < Math.min(hit.scopeEnd, relEnd)) {
      return hit;
    }
  }
  return null;
}

function findNegationCueForSpan(
  ctx: ClauseContext,
  relStart: number,
  relEnd: number
): ClauseCueHit | null {
  return findCueForSpan(ctx.negationCues, relStart, relEnd);
}

function clauseHasTimeExpression(clauseText: string): boolean {
  const lower = clauseText.toLowerCase();
  if (
    /\b(?:by|before|until|within)\s+(?:\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+\d{1,2}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}|\d+\s+(?:days?|weeks?|months?)|monday|tuesday|wednesday|thursday|friday|saturday|sunday|diwali|deepavali|holi|christmas|launch|end\s+of)\b/i.test(
      lower
    )
  ) {
    return true;
  }
  if (/\bon\s+(?:\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+\d{1,2}|\d{4}-\d{2}-\d{2})\b/i.test(lower)) {
    return true;
  }
  if (/\bin\s+\d+\s+(?:days?|weeks?|months?)\b/i.test(lower)) {
    return true;
  }
  if (/(?:अगले|इस)\s+(?:महीने|हफ्ते|सप्ताह)|कल|परसों|(?:दिवाली|होली|लॉन्च)\s+से\s+पहले|\b(?:agle|next|is)\s+(?:mahine|hafte|week|month)\b/i.test(clauseText)) {
    return true;
  }
  return false;
}

function sentenceHasConcreteValueForTerm(sentence: string, term: string): boolean {
  const lower = sentence.toLowerCase();
  const escaped = term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const explicitSpec = new RegExp(
    `${escaped}\\s*[:(\\-–—]\\s*[^.!?;]{1,60}(\\d+|seconds?|ms|pages?|screens?|days?|weeks?|months?|\\$|₹|€|£|usd|inr)`,
    'i'
  );
  if (explicitSpec.test(sentence)) return true;

  if (term === 'fast' || term === 'quickly') {
    if (/\b(under|within|less than|<)\s*\d+\s*(ms|milliseconds?|seconds?|s\b)/i.test(lower)) {
      return true;
    }
    if (/\bby\s+\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(lower)) {
      return true;
    }
  }
  if (term === 'simple' || term === 'minimal') {
    if (/\b\d+\s*[- ]?\s*(pages?|screens?|sections?|views?|concepts?)\b/i.test(lower)) {
      return true;
    }
  }
  if (term === 'secure') {
    if (/\b(gdpr\s+compliant|hipaa\s+compliant|soc\s*2|iso\s*27001|2fa|mfa|oauth|sso|https|ssl|encryption)\b/i.test(lower)) {
      return true;
    }
  }
  if (term === 'affordable') {
    if (/(\$|₹|€|£)\s*\d|\b\d[\d,]*\s*(usd|inr|eur|gbp|lakh|k)\b/i.test(lower)) {
      return true;
    }
  }
  return false;
}

function parseTargetDateMs(phrase: string, anchorDate: Date): number | null {
  const lower = phrase.toLowerCase();

  const iso = lower.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) {
    const dt = Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return Number.isNaN(dt) ? null : dt;
  }

  const dmy = lower.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:,?\s*(\d{4}))?\b/
  );
  if (dmy) {
    const day = Number(dmy[1]);
    const month = MONTH_INDEX[dmy[2]];
    const year = dmy[3] ? Number(dmy[3]) : null;
    return resolveCandidateDateMs(day, month, year, anchorDate);
  }

  const mdy = lower.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?\b/
  );
  if (mdy) {
    const month = MONTH_INDEX[mdy[1]];
    const day = Number(mdy[2]);
    const year = mdy[3] ? Number(mdy[3]) : null;
    return resolveCandidateDateMs(day, month, year, anchorDate);
  }

  const rel = lower.match(/\b(\d+)\s+(days?|weeks?|months?)\b/);
  if (rel) {
    const amount = Number(rel[1]);
    const unit = rel[2];
    const mult = unit.startsWith('month') ? 30 : unit.startsWith('week') ? 7 : 1;
    return anchorDate.getTime() + amount * mult * 86_400_000;
  }

  return null;
}

function resolveCandidateDateMs(
  day: number,
  month: number,
  explicitYear: number | null,
  anchorDate: Date
): number | null {
  if (month === undefined || day < 1 || day > 31) return null;
  let year = explicitYear ?? anchorDate.getUTCFullYear();
  let candidate = Date.UTC(year, month, day);
  if (explicitYear === null && candidate < anchorDate.getTime() - 30 * 86_400_000) {
    year += 1;
    candidate = Date.UTC(year, month, day);
  }
  return candidate;
}

function makeQuestionForUnclear(term: string, quote: string, language: AnalysisLanguage): string {
  const t = term.toLowerCase();
  if (
    t === 'quickly' ||
    t === 'fast' ||
    t === 'asap' ||
    t === 'urgent' ||
    t === 'soon' ||
    t === 'जल्दी' ||
    t === 'जल्द से जल्द' ||
    t === 'jaldi' ||
    t === 'jaldi kar dena'
  ) {
    return getClarificationQuestionTemplate(language, 'targetDate', quote);
  }
  if (
    t === 'later' ||
    t === 'upcoming' ||
    t === 'बाद में' ||
    t === 'baad mein' ||
    t === 'dekh lenge' ||
    t === 'देख लेंगे'
  ) {
    return getClarificationQuestionTemplate(language, 'openTiming', quote);
  }
  if (
    t === 'modern' ||
    t === 'clean' ||
    t === 'attractive' ||
    t === 'nice' ||
    t === 'eye-catching' ||
    t === 'premium' ||
    t === 'आधुनिक' ||
    t === 'आकर्षक' ||
    t === 'क्लीन' ||
    t === 'कुछ अच्छा' ||
    t === 'kuch achha sa' ||
    t === 'kuch achha' ||
    t === 'accha sa' ||
    t === 'badhiya sa' ||
    t === 'modern sa'
  ) {
    return getClarificationQuestionTemplate(language, 'visualDesign', quote);
  }
  if (t === 'simple' || t === 'minimal' || t === 'सरल' || t === 'simple sa') {
    return getClarificationQuestionTemplate(language, 'scopeCount', quote);
  }
  if (t === 'secure') {
    return getClarificationQuestionTemplate(language, 'security', quote);
  }
  if (t === 'affordable' || t === 'सस्ता' || t === 'sasta') {
    return getClarificationQuestionTemplate(language, 'budget', quote);
  }
  return getClarificationQuestionTemplate(language, 'genericClarify', quote);
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function overlapsRange(
  ranges: Array<{ start: number; end: number }>,
  start: number,
  end: number
): boolean {
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    if (Math.max(r.start, start) < Math.min(r.end, end)) {
      return true;
    }
  }
  return false;
}

class SortedIntervalSet {
  private intervals: Array<{ start: number; end: number }> = [];

  overlaps(start: number, end: number): boolean {
    const arr = this.intervals;
    if (arr.length === 0) return false;
    let lo = 0;
    let hi = arr.length - 1;
    let candidate = arr.length;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].start >= end) {
        candidate = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    // Check intervals just before `candidate` whose start < end
    for (let i = candidate - 1; i >= 0; i--) {
      if (arr[i].end > start) return true;
      // Fast exit when prior interval ends far earlier (non-overlapping invariant doesn't always hold if nested, but sorted by start; scan until end <= start if disjoint, or check small tail)
      if (arr[i].end <= start && i > 0 && arr[i - 1].end <= arr[i].start) {
        break;
      }
    }
    return false;
  }

  add(start: number, end: number): void {
    const arr = this.intervals;
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].start < start) lo = mid + 1;
      else hi = mid;
    }
    arr.splice(lo, 0, { start, end });
  }
}

/**
 * Deterministic, browser-first rule engine using sentence/clause-level contextual analysis.
 * Executes 100% locally with zero network calls and no AI dependency.
 * Every extracted requirement with a quote is verified through `verifyQuote`.
 */
export function runRuleBasedAnalysis(
  originalText: string,
  _projectType: ProjectType,
  sourceLanguage: AnalysisLanguage = 'en',
  manualLanguageOverride = false
): RuleEngineOutput {
  const requirements: Requirement[] = [];
  const questions: Question[] = [];
  const contradictions: Contradiction[] = [];

  if (typeof originalText !== 'string' || !originalText.trim()) {
    return { requirements, questions, contradictions };
  }

  const origMap: NormalisedTextMap = normaliseWithMap(originalText);
  const quoteVerifyCache = new Map<string, ReturnType<typeof verifyQuote>>();

  const verifyQuoteFast = (quote: string | null | undefined): ReturnType<typeof verifyQuote> => {
    if (!quote || !quote.trim()) {
      return { status: 'unverified', start: null, end: null };
    }
    const cached = quoteVerifyCache.get(quote);
    if (cached) return cached;

    const normQuote = normalise(quote);
    if (!normQuote || !origMap.normalised) {
      const res: ReturnType<typeof verifyQuote> = { status: 'unverified', start: null, end: null };
      quoteVerifyCache.set(quote, res);
      return res;
    }

    const firstIdx = origMap.normalised.indexOf(normQuote);
    if (firstIdx !== -1) {
      const endNormIdx = firstIdx + normQuote.length - 1;
      const origStart = origMap.spans[firstIdx][0];
      const origEnd = origMap.spans[endNormIdx][1];
      const secondIdx = origMap.normalised.indexOf(normQuote, firstIdx + 1);
      const res: ReturnType<typeof verifyQuote> = {
        status: 'verified',
        start: origStart,
        end: origEnd,
        matchedText: originalText.slice(origStart, origEnd),
        similarity: 1,
        multipleMatches: secondIdx !== -1,
      };
      quoteVerifyCache.set(quote, res);
      return res;
    }

    const fallback = verifyQuote(originalText, quote);
    quoteVerifyCache.set(quote, fallback);
    return fallback;
  };

  const sentences = splitSentencesWithOffsets(originalText);
  for (let sentIdx = 0; sentIdx < sentences.length; sentIdx++) {
    const sentence = sentences[sentIdx];
    if (
      POLITE_REQUEST_START_REGEX.test(sentence.text.trim()) &&
      !POLITE_REQUEST_UNCERTAIN_BODY_REGEX.test(sentence.text)
    ) {
      const nextSent = sentences[sentIdx + 1]?.text.trim() ?? '';
      if (!UNCERTAIN_FOLLOWUP_SENTENCE_REGEX.test(nextSent)) {
        sentence.isPoliteRequest = true;
      }
    }
  }

  const { effectiveLanguage, detection } = resolveEffectiveAnalysisLanguage(
    originalText,
    sourceLanguage,
    manualLanguageOverride
  );
  const hasDevanagari = /[\u0900-\u097F]/.test(originalText);
  const enableHinglishRules =
    effectiveLanguage === 'hinglish' ||
    effectiveLanguage === 'mixed' ||
    detection.detectedLanguage === 'hinglish' ||
    detection.detectedLanguage === 'mixed';

  let languageNote: string | undefined;
  if (
    detection.ruleCoverage === 'unsupported' ||
    (sourceLanguage !== 'en' &&
      sourceLanguage !== 'hi' &&
      sourceLanguage !== 'hinglish' &&
      sourceLanguage !== 'mixed')
  ) {
    languageNote = detection.limitationsNotice;
  } else if (
    effectiveLanguage === 'hi' ||
    effectiveLanguage === 'hinglish' ||
    effectiveLanguage === 'mixed'
  ) {
    languageNote = detection.limitationsNotice;
  }

  let reqCounter = 1;
  let qCounter = 1;
  let hitItemCap = false;
  const seenKeys = new Set<string>();
  const seenQuestionKeys = new Set<string>();

  const foundDeadlines: Array<{ quote: string; text: string; isConfirmed: boolean }> = [];
  const foundBudgets: Array<{
    quote: string;
    isNoLimit: boolean;
    isHedged: boolean;
    isFlexible: boolean;
  }> = [];
  const foundFeaturesCount: string[] = [];
  const unlimitedRevisionQuotes: string[] = [];
  const activeSimpleReqs: Requirement[] = [];
  const activeUrgentReqs: Requirement[] = [];
  let fixedPriceClauseQuote: string | null = null;

  for (const sentence of sentences) {
    if (hitItemCap) break;
    const clauses = splitClausesWithOffsets(sentence);
    const sentenceEntities: Array<{ req: Requirement; noun: string; focusEnd: number }> = [];

    for (const clause of clauses) {
      if (hitItemCap) break;
      const s = clause.text;
      const ctx = analyseClauseContext(clause, effectiveLanguage);

      // Step 3 Decision Table Row 1: Client question -> NO requirement; emit ONE open Question
      if (ctx.question) {
        const qText = clause.text.trim();
        const qKey = qText ? normalise(qText) : '';
        if (qText && !seenQuestionKeys.has(qKey)) {
          seenQuestionKeys.add(qKey);
          questions.push({
            id: `q_rule_${qCounter++}`,
            text: qText,
            priority: 'important',
            relatedRequirementId: null,
            coreDecision: /\b(?:budget|cost|price|\$|₹|inr|usd)\b/i.test(qText)
              ? 'budget'
              : /\b(?:deadline|date|when|launch|delivery)\b/i.test(qText)
                ? 'deadline'
                : /\b(?:react|wordpress|shopify|android|ios|flutter|hosting|domain|platform)\b/i.test(qText)
                  ? 'platform'
                  : 'scope',
            reason: 'The client asked this question rather than stating a confirmed requirement.',
            expectedAnswer: 'free_text',
            status: 'open',
            source: 'client_question',
            defaultTemplate: qText,
            language: effectiveLanguage,
          });
        }
        continue;
      }

      if (!ctx.negated && /\bfixed\s+price\b/i.test(s) && !fixedPriceClauseQuote) {
        const fpMatch = s.match(/\bfixed\s+price\b/i);
        if (fpMatch) fixedPriceClauseQuote = fpMatch[0];
      }

      const cleanClause = clause.text.trim();
      if (!cleanClause) continue;

      const clauseNorm = normalise(cleanClause);
      const clauseVerification = verifyQuoteFast(cleanClause);
      const exactClauseMatch =
        clauseVerification.status === 'verified' &&
        originalText.slice(clause.start, clause.end) === cleanClause;
      const clauseFinalStart = exactClauseMatch ? clause.start : clauseVerification.start;
      const clauseFinalEnd = exactClauseMatch ? clause.end : clauseVerification.end;
      const clauseFinalQuote = exactClauseMatch
        ? cleanClause
        : clauseVerification.matchedText ?? cleanClause;

      const clauseMatchedFocusIntervals = new SortedIntervalSet();
      const clauseVagueSkipIntervals = new SortedIntervalSet();
      const clauseMatchedFocusSpans: Array<{ start: number; end: number }> = [];
      const clauseVagueSkipSpans: Array<{ start: number; end: number }> = [];
      const clauseFocusByCategory = new Map<string, Requirement>();
      const clauseCategoryIntervals = new Map<Category, SortedIntervalSet>();
      const clauseReqsByCategory = new Map<Category, Requirement[]>();

      const addRequirement = (params: {
        description: string;
        category: Category;
        classification: 'confirmed' | 'unclear';
        polarity?: RequirementPolarity;
        relStart: number;
        relEnd: number;
        cue?: string;
        coreDecision?: CoreDecision;
        reason?: string;
        questionText?: string;
        expectedAnswer?: Question['expectedAnswer'];
        linkedToId?: string;
        skipDecisionOverride?: boolean;
        allowOwnershipWithLater?: boolean;
        trackEntityNoun?: string;
      }): Requirement | null => {
        if (requirements.length >= MAX_ANALYSIS_ITEMS) {
          hitItemCap = true;
          return null;
        }

        const safeRelStart = Math.max(0, Math.min(clause.text.length, params.relStart));
        const safeRelEnd = Math.max(safeRelStart, Math.min(clause.text.length, params.relEnd));
        const focusText = clause.text.slice(safeRelStart, safeRelEnd).trim();
        if (!focusText) return null;

        // Apply Step 3 Contextual Decision Table unless caller already resolved exact polarity/classification
        let polarity: RequirementPolarity = params.polarity ?? 'include';
        let desiredClassification: 'confirmed' | 'unclear' = params.classification;
        let description = params.description;
        let reason = params.reason;
        let cue = params.cue;
        let questionText = params.questionText;

        if (!params.skipDecisionOverride) {
          const negHit = findNegationCueForSpan(ctx, safeRelStart, safeRelEnd);
          const condHit = findCueForSpan(ctx.conditionalCues, safeRelStart, safeRelEnd);
          const uncHit = findCueForSpan(ctx.uncertainCues, safeRelStart, safeRelEnd);
          if (negHit) {
            polarity = 'exclude';
            desiredClassification = 'confirmed';
            cue = cue ?? negHit.cue;
            description = description.startsWith('Explicitly not required')
              ? description
              : `Explicitly not required (${cue}): ${focusText}`;
            reason = `Client explicitly stated this is not needed (${cue}).`;
            questionText = undefined;
          } else if (!params.allowOwnershipWithLater && (condHit || uncHit)) {
            polarity = 'include';
            desiredClassification = 'unclear';
            const condOrUnc = condHit ?? uncHit;
            cue = cue ?? condOrUnc?.cue;
            const prefix = condHit ? 'Conditional' : 'Optional / tentative';
            if (!/^(?:Unclear|Vague|Approximate|Relative|Undecided|Optional|Conditional)/i.test(description)) {
              description = `${prefix}: ${description}`;
            }
            reason = reason
              ? `${reason} (conditional or optional: not decided yet)`
              : 'conditional or optional: not decided yet';
            questionText =
              questionText ??
              getClarificationQuestionTemplate(effectiveLanguage, 'genericClarify', focusText);
          } else if (ctx.existing && !ctx.strongNeed && !ctx.removal) {
            polarity = 'include';
            desiredClassification = 'unclear';
            cue = cue ?? ctx.existingCues[0]?.cue;
            reason =
              'mentions something that already exists; unclear whether to keep, replace or remove';
            questionText =
              questionText ??
              `You mentioned "${focusText}" already exists — should we keep, update, integrate, or replace it?`;
          }
        }

        if (polarity === 'exclude') {
          questionText = undefined;
        }

        const focusStart = clause.start + safeRelStart;
        const focusEnd = clause.start + safeRelEnd;

        // Strict central rule: only verified items may be Confirmed
        const finalClassification =
          desiredClassification === 'confirmed' && clauseVerification.status !== 'verified'
            ? 'unclear'
            : desiredClassification;

        const focusNorm = focusText.toLowerCase().replace(/\s+/g, ' ').trim();
        const catFocusKey = `${params.category}:${focusNorm}`;
        const existingFocusMatch = clauseFocusByCategory.get(catFocusKey);
        if (existingFocusMatch) {
          if (polarity === 'exclude' && existingFocusMatch.polarity !== 'exclude') {
            existingFocusMatch.polarity = 'exclude';
            existingFocusMatch.classification = 'confirmed';
            existingFocusMatch.description = description;
            existingFocusMatch.reason = reason;
            existingFocusMatch.cue = cue;
            if (existingFocusMatch.questionId) {
              const qIdx = questions.findIndex((q) => q.id === existingFocusMatch.questionId);
              if (qIdx !== -1) questions.splice(qIdx, 1);
              existingFocusMatch.questionId = undefined;
            }
          } else if (
            finalClassification === 'unclear' &&
            existingFocusMatch.classification === 'confirmed' &&
            existingFocusMatch.polarity !== 'exclude'
          ) {
            existingFocusMatch.classification = 'unclear';
            existingFocusMatch.description = description;
            existingFocusMatch.reason = reason;
          }
          return existingFocusMatch;
        }

        const catIntervals = clauseCategoryIntervals.get(params.category);
        if (catIntervals && catIntervals.overlaps(focusStart, focusEnd)) {
          const catList = clauseReqsByCategory.get(params.category) ?? [];
          for (const existing of catList) {
            const exStart = existing.focusStart ?? 0;
            const exEnd = existing.focusEnd ?? 0;
            if (Math.max(exStart, focusStart) < Math.min(exEnd, focusEnd)) {
              const exFocusNorm = originalText
                .slice(exStart, exEnd)
                .toLowerCase()
                .replace(/\s+/g, ' ')
                .trim();
              if (
                exFocusNorm === focusNorm ||
                exFocusNorm.includes(focusNorm) ||
                focusNorm.includes(exFocusNorm)
              ) {
                return existing;
              }
            }
          }
        }

        const dedupeKey = `${polarity}:${finalClassification}:${params.category}:${clauseNorm}:${focusStart}:${focusEnd}`;
        if (seenKeys.has(dedupeKey)) return null;

        const id = `r${reqCounter++}`;
        let questionId: string | undefined;

        if (finalClassification === 'unclear' && polarity === 'include' && questionText) {
          questionId = `q_rule_${qCounter++}`;
          const qNorm = normalise(questionText);
          seenQuestionKeys.add(qNorm);
          questions.push({
            id: questionId,
            text: questionText,
            priority:
              params.coreDecision === 'deadline' ||
              params.coreDecision === 'budget' ||
              params.coreDecision === 'scope'
                ? 'important'
                : 'optional',
            relatedRequirementId: id,
            coreDecision: params.coreDecision,
            reason: reason ?? 'Clarifies ambiguous client wording before work begins.',
            expectedAnswer: params.expectedAnswer ?? 'free_text',
            status: 'open',
            source: 'rules',
            defaultTemplate: questionText,
            language: effectiveLanguage,
          });
        }

        const req: Requirement = {
          id,
          description,
          category: params.category,
          classification: finalClassification,
          polarity,
          quote: clauseFinalQuote,
          start: clauseFinalStart,
          end: clauseFinalEnd,
          focusStart,
          focusEnd,
          cue,
          verification: clauseVerification.status,
          multipleMatches: clauseVerification.multipleMatches,
          diff: clauseVerification.diff,
          matchedSourceSnippet: clauseVerification.matchedText,
          similarity: clauseVerification.similarity,
          userApproved: false,
          source: 'rules',
          coreDecision: params.coreDecision,
          reason,
          questionId,
          linkedToId: params.linkedToId,
          originalLanguage: effectiveLanguage,
        };

        seenKeys.add(dedupeKey);
        clauseFocusByCategory.set(catFocusKey, req);
        if (!catIntervals) {
          const sSet = new SortedIntervalSet();
          sSet.add(focusStart, focusEnd);
          clauseCategoryIntervals.set(params.category, sSet);
        } else {
          catIntervals.add(focusStart, focusEnd);
        }
        const catReqs = clauseReqsByCategory.get(params.category);
        if (catReqs) catReqs.push(req);
        else clauseReqsByCategory.set(params.category, [req]);

        clauseMatchedFocusIntervals.add(safeRelStart, safeRelEnd);
        clauseMatchedFocusSpans.push({ start: safeRelStart, end: safeRelEnd });
        if (
          params.category !== 'deliverable' ||
          finalClassification === 'unclear' ||
          polarity === 'exclude'
        ) {
          clauseVagueSkipIntervals.add(safeRelStart, safeRelEnd);
          clauseVagueSkipSpans.push({ start: safeRelStart, end: safeRelEnd });
        }
        if (
          params.category === 'deliverable' ||
          params.category === 'feature' ||
          params.category === 'platform' ||
          params.category === 'integration'
        ) {
          sentenceEntities.push({
            req,
            noun: params.trackEntityNoun ?? focusText,
            focusEnd,
          });
        }
        requirements.push(req);
        return req;
      };

      let m: RegExpExecArray | null;

      // -----------------------------------------------------------------------
      // 1 & 2. QUANTITIES & EXPLICIT DELIVERABLES (English & Mixed)
      // -----------------------------------------------------------------------
      const qtyDeliverableSpans: Array<{ start: number; end: number }> = [];
      const qtyDeliverableRegex = new RegExp(
        `\\b(\\d+|${NUMBER_WORDS_TO_20})\\s*[- ]?\\s*(page|pages|screen|screens|section|sections)\\s+([a-z0-9\\- ]{0,30}?\\b(?:website|web\\s*site|site|portfolio(?:\\s+site)?|landing\\s+page|web\\s+app|mobile\\s+app|app|application|online\\s+store|store|shop|portal))\\b`,
        'gi'
      );
      let matchedSpecificDeliverable = false;

      while (!hitItemCap && (m = qtyDeliverableRegex.exec(s)) !== null) {
        matchedSpecificDeliverable = true;
        qtyDeliverableSpans.push({ start: m.index, end: m.index + m[0].length });
        addRequirement({
          description: `Deliverable: ${m[0].trim()}`,
          category: 'deliverable',
          classification: 'confirmed',
          relStart: m.index,
          relEnd: m.index + m[0].length,
          coreDecision: 'scope',
        });
      }

      // Quantified deliverables/counts (hedged -> UNCLEAR, vague -> UNCLEAR, exact -> CONFIRMED)
      const qtyUnitPattern =
        '(concepts?|screens?|pages?|variations?|drafts?|blog\\s+posts?|posts?|articles?|options?|logos?|videos?|banners?|posters?|flyers?|brochures?|menus?(?:\\s+design)?|illustrations?|business\\s+cards?)';

      const hedgedQtySpans: Array<{ start: number; end: number }> = [];
      const exactQtySpans: Array<{ start: number; end: number }> = [];
      const vagueQtySpans: Array<{ start: number; end: number }> = [];

      const hedgedQtyRegex = new RegExp(
        `(${HEDGE_WORDS_PATTERN}\\s*(?:\\d+|${NUMBER_WORDS_TO_20})\\s*[- ]?\\s*${qtyUnitPattern})\\b`,
        'gi'
      );
      while (!hitItemCap && (m = hedgedQtyRegex.exec(s)) !== null) {
        const phrase = m[1].trim();
        const spanStart = m.index;
        const spanEnd = m.index + m[0].length;
        if (overlapsRange(qtyDeliverableSpans, spanStart, spanEnd)) continue;
        hedgedQtySpans.push({ start: spanStart, end: spanEnd });
        addRequirement({
          description: `Approximate quantity: ${phrase}`,
          category: 'deliverable',
          classification: 'unclear',
          relStart: spanStart,
          relEnd: spanEnd,
          coreDecision: 'scope',
          reason: 'approximate, exact value not confirmed',
          questionText: `You mentioned "${phrase}" — what exact count should we lock into the scope?`,
          expectedAnswer: 'number',
        });
      }

      const exactQtyRegex = new RegExp(
        `\\b((\\d+|${NUMBER_WORDS_TO_20})\\s*[- ]?\\s*${qtyUnitPattern})\\b`,
        'gi'
      );
      while (!hitItemCap && (m = exactQtyRegex.exec(s)) !== null) {
        const spanStart = m.index;
        const spanEnd = m.index + m[0].length;
        if (
          overlapsRange(qtyDeliverableSpans, spanStart, spanEnd) ||
          overlapsRange(hedgedQtySpans, spanStart, spanEnd)
        ) {
          continue;
        }
        const phrase = m[1].trim();
        exactQtySpans.push({ start: spanStart, end: spanEnd });
        addRequirement({
          description: `Deliverable quantity: ${phrase}`,
          category: 'deliverable',
          classification: 'confirmed',
          relStart: spanStart,
          relEnd: spanEnd,
          coreDecision: 'scope',
          trackEntityNoun: m[3].trim(),
        });
      }

      const vagueQtyRegex = new RegExp(
        `\\b((?:a\\s+few|several|some|many)\\s+${qtyUnitPattern})\\b`,
        'gi'
      );
      while (!hitItemCap && (m = vagueQtyRegex.exec(s)) !== null) {
        const phrase = m[1].trim();
        const spanStart = m.index;
        const spanEnd = m.index + m[0].length;
        vagueQtySpans.push({ start: spanStart, end: spanEnd });
        addRequirement({
          description: `Unquantified scope quantity: ${phrase}`,
          category: 'deliverable',
          classification: 'unclear',
          relStart: spanStart,
          relEnd: spanEnd,
          coreDecision: 'scope',
          reason: 'Vague quantity ("a few", "several", "some", "many") with no exact number.',
          questionText: `You mentioned "${phrase}" — could you confirm the exact number needed?`,
          expectedAnswer: 'number',
        });
      }

      const deliverableVerbs =
        '(?:build|builds|create|creates|design|designs|redesign|redesigns|revamp|refresh|develop|develops|make|makes|need|needs|want|wants|require|requires|produce|produces|edit|edits|write|writes|shoot|shoots|record|records|set\\s+up|prepare|prepares|fix|looking\\s+for)';
      const deliverableNouns =
        '(?:landing\\s+page|mobile\\s+app(?:lication)?|web\\s+app(?:lication)?|online\\s+store|brand\\s+guidelines?|brand\\s+guide|brand\\s+identity|style\\s+guide|business\\s+cards?|menu\\s+design|menu|packaging(?:\\s+design)?|blog\\s+posts?|articles?|social\\s+media\\s+(?:kit|posts?|graphics?)|pitch\\s+deck|portfolio(?:\\s+(?:website|site))?|e-commerce(?:\\s+(?:site|store))?|website|web\\s*site|site|app|shop|logo|brochures?|posters?|flyers?|videos?|reels?|animations?|ads?|campaigns?|reports?|proposals?|dashboards?|newsletters?|presentations?|decks?|banners?|illustrations?)';

      if (!matchedSpecificDeliverable && !hitItemCap) {
        const deliverableRegex = new RegExp(
          `\\b${deliverableVerbs}\\b[^.!?,;\\n]{0,45}?\\b(${deliverableNouns})\\b(?:(?:\\s+(?:quickly|fast|asap|soon))?\\s+for\\s+(?:my|our|a|the)\\s+(?!upcoming\\b|grand\\s+opening\\b)[a-z0-9][a-z0-9 '&-]{1,30})?`,
          'gi'
        );

        while (!hitItemCap && (m = deliverableRegex.exec(s)) !== null) {
          const snapped = snapMatchToWordBoundaries(s, m.index, m.index + m[0].length);
          const fullPhrase = snapped.quote;
          const noun = m[1].trim();
          const nounIdx = fullPhrase.toLowerCase().indexOf(noun.toLowerCase());
          const nounStart = nounIdx !== -1 ? snapped.start + nounIdx : snapped.start;
          const nounEnd = nounIdx !== -1 ? nounStart + noun.length : snapped.end;

          // Skip if noun is a container ("for this site") or already covered by quantified deliverable
          const preNounSlice = s.slice(Math.max(0, nounStart - 22), nounStart);
          if (/\b(?:for|on|in|to|of)\s+(?:this|the|our|my|your)\s+$/i.test(preNounSlice)) {
            continue;
          }
          if (
            overlapsRange(qtyDeliverableSpans, nounStart, nounEnd) ||
            overlapsRange(hedgedQtySpans, nounStart, nounEnd) ||
            overlapsRange(exactQtySpans, nounStart, nounEnd) ||
            overlapsRange(vagueQtySpans, nounStart, nounEnd)
          ) {
            continue;
          }

          const forMatch = fullPhrase.match(/\bfor\s+(?:my|our|a|the)\s+([a-z0-9][a-z0-9 '&-]+)$/i);
          const desc = forMatch
            ? `Deliverable: ${forMatch[1].trim()} ${noun}`
            : `Deliverable: ${noun}`;
          // Focus on the core noun/target if negated ("want not a mobile app" -> focus on "mobile app"),
          // otherwise on the matched deliverable phrase.
          const negHit = findNegationCueForSpan(ctx, snapped.start, snapped.end);
          const focusRelStart = negHit ? nounStart : snapped.start;
          const focusRelEnd = negHit ? nounEnd : snapped.end;

          addRequirement({
            description: desc,
            category: 'deliverable',
            classification: 'confirmed',
            relStart: focusRelStart,
            relEnd: focusRelEnd,
            coreDecision: 'scope',
            trackEntityNoun: noun,
          });
        }

        // Coordinated unquantified deliverables following a deliverable verb in the same clause
        // e.g. "Our cafe needs a logo, brand guidelines and a menu design."
        if (clauseMatchedFocusSpans.length > 0 && POSITIVE_DELIVERABLE_VERB_REGEX.test(s)) {
          const coordNounRegex = new RegExp(`\\b(${deliverableNouns})\\b`, 'gi');
          while (!hitItemCap && (m = coordNounRegex.exec(s)) !== null) {
            const nounStart = m.index;
            const nounEnd = m.index + m[0].length;
            if (
              clauseMatchedFocusIntervals.overlaps(nounStart, nounEnd) ||
              overlapsRange(qtyDeliverableSpans, nounStart, nounEnd) ||
              overlapsRange(hedgedQtySpans, nounStart, nounEnd) ||
              overlapsRange(exactQtySpans, nounStart, nounEnd) ||
              overlapsRange(vagueQtySpans, nounStart, nounEnd)
            ) {
              continue;
            }
            const preNoun = s.slice(Math.max(0, nounStart - 22), nounStart);
            if (/\b(?:for|on|in|to|of)\s+(?:this|the|our|my|your)\s+$/i.test(preNoun)) {
              continue;
            }
            const beforeSegment = s.slice(0, nounStart);
            if (!POSITIVE_DELIVERABLE_VERB_REGEX.test(beforeSegment)) continue;
            // Ensure preceded by list separator or article after previous deliverable
            if (
              !/(?:,|and|plus|with|&)\s+(?:a\s+|an\s+|the\s+|some\s+)?$/i.test(preNoun)
            ) {
              continue;
            }
            const noun = m[1].trim();
            addRequirement({
              description: `Deliverable: ${noun}`,
              category: 'deliverable',
              classification: 'confirmed',
              relStart: nounStart,
              relEnd: nounEnd,
              coreDecision: 'scope',
              trackEntityNoun: noun,
            });
          }
        }
      }

      // Inherited deliverable verb from a contrast split ("We want not a mobile app but a website")
      if (clause.inheritedDeliverableVerb && !matchedSpecificDeliverable && !hitItemCap) {
        const inheritedNounRegex =
          /\b(landing\s+page|mobile\s+app(?:lication)?|web\s+app(?:lication)?|online\s+store|brand\s+guidelines?|brand\s+guide|brand\s+identity|style\s+guide|menu\s+design|portfolio(?:\s+(?:website|site))?|e-commerce(?:\s+(?:site|store))?|website|web\s*site|site|app|shop|logo|brochures?|posters?|flyers?|videos?|reels?|animations?|dashboards?)\b/gi;
        while (!hitItemCap && (m = inheritedNounRegex.exec(s)) !== null) {
          if (clauseMatchedFocusIntervals.overlaps(m.index, m.index + m[0].length)) continue;
          addRequirement({
            description: `Deliverable: ${m[1].trim()}`,
            category: 'deliverable',
            classification: 'confirmed',
            relStart: m.index,
            relEnd: m.index + m[0].length,
            coreDecision: 'scope',
            trackEntityNoun: m[1].trim(),
          });
        }
      }

      // Standalone / Hinglish deliverable requests: "website chahiye", "app banwana hai"
      const mixedDeliverableRegex =
        /\b((?:\d+\s*[- ]?\s*(?:page|pages|screen|screens)\s+(?:ki|ka|wala|wali)?\s*)?(?:e-?commerce\s+(?:website|site|store)|mobile\s+app|web\s+app|landing\s+page|website|app|logo|video|portal|editing|branding|design))\s+(?:चाहिए|बनानी\s+है|बनवाना\s+है|chahiye|chaahiye|banani\s+hai|banana\s+hai|banwana\s+hai|banwani\s+hai)/gi;
      while (!hitItemCap && (m = mixedDeliverableRegex.exec(s)) !== null) {
        const snapped = snapMatchToWordBoundaries(s, m.index, m.index + m[0].length);
        const nounRelStart = snapped.start;
        const nounRelEnd = snapped.start + m[1].trim().length;
        addRequirement({
          description: `Deliverable: ${m[1].trim()}`,
          category: 'deliverable',
          classification: 'confirmed',
          relStart: nounRelStart,
          relEnd: Math.min(snapped.end, nounRelEnd),
          coreDecision: 'scope',
        });
      }

      // Hindi deliverables: "बेकरी के लिए ... वेबसाइट" or "वेबसाइट ... चाहिए"
      if (hasDevanagari && !hitItemCap) {
        const hiDeliverableRegex =
          /([^\u0964.!?\n]{0,45}?(?:ई-?कॉमर्स\s+वेबसाइट|मोबाइल\s+ऐप|वेबसाइट|ऐप|लोगो|वीडियो|पोर्टल|डैशबोर्ड|एडिटिंग|ब्रांडिंग)[^\u0964.!?\n]{0,45}?(?:चाहिए|बनाना|बनानी|बनवाना|बनवानी))/g;
        while (!hitItemCap && (m = hiDeliverableRegex.exec(s)) !== null) {
          const snapped = snapMatchToWordBoundaries(s, m.index, m.index + m[0].length);
          const phrase = snapped.quote;
          const hasBakery = /बेकरी/.test(phrase);
          addRequirement({
            description: hasBakery
              ? 'Deliverable: Bakery website (वेबसाइट)'
              : `Deliverable mentioned in Hindi: ${phrase}`,
            category: 'deliverable',
            classification: 'confirmed',
            relStart: snapped.start,
            relEnd: snapped.end,
            coreDecision: 'scope',
          });
        }
      }

      // Revisions
      const revRegex =
        /\b(\d+|unlimited|two|three|four|five|one)\s+(?:rounds?\s+of\s+)?(revisions?|changes?|edits?)\b/gi;
      while ((m = revRegex.exec(s)) !== null) {
        const isUnlimited = m[1].toLowerCase() === 'unlimited';
        const phrase = m[0].trim();
        const revReq = addRequirement({
          description: isUnlimited
            ? 'Client requested unlimited revisions (scope risk — clarify limits)'
            : `Revision allowance: ${phrase}`,
          category: 'revision',
          classification: isUnlimited ? 'unclear' : 'confirmed',
          relStart: m.index,
          relEnd: m.index + m[0].length,
          coreDecision: 'acceptance',
          reason: isUnlimited
            ? 'Unlimited revisions create unbounded scope and timeline risk.'
            : undefined,
          questionText: isUnlimited
            ? 'Instead of unlimited revisions, would you accept a defined number of revision rounds (for example 2 or 3) per milestone?'
            : undefined,
          expectedAnswer: 'number',
        });
        if (isUnlimited && revReq && revReq.polarity !== 'exclude') {
          unlimitedRevisionQuotes.push(phrase);
        }
      }

      const numFeaturesRegex =
        /\b(\d+)\s+(?:advanced\s+|custom\s+|extra\s+)?(features?|modules?|integrations?)\b/gi;
      while ((m = numFeaturesRegex.exec(s)) !== null) {
        const count = parseInt(m[1], 10);
        const fReq = addRequirement({
          description: `Quantity mentioned: ${m[0].trim()} (individual items not yet enumerated)`,
          category: 'feature',
          classification: 'unclear',
          relStart: m.index,
          relEnd: m.index + m[0].length,
          coreDecision: 'features',
          reason: 'A count of features was stated, but each feature needs explicit definition.',
          questionText: `You mentioned "${m[0].trim()}" — could you list each specific feature required?`,
          expectedAnswer: 'free_text',
        });
        if (count >= 10 && fReq && fReq.polarity !== 'exclude') {
          for (let k = 0; k < count; k++) foundFeaturesCount.push(m[0].trim());
        }
      }

      // -----------------------------------------------------------------------
      // 3. FLEXIBILITY WORDS ATTACHED TO BUDGET, DEADLINE, SCOPE OR PLATFORM
      // -----------------------------------------------------------------------
      const flexWordPattern =
        '(?:flexible|negotiable|open\\s+to\\s+suggestions|not\\s+sure\\s+yet|will\\s+tell\\s+you\\s+later|tbd|depends)';
      const domainGroups: Array<{
        nounPattern: string;
        category: Category;
        coreDecision: CoreDecision;
        expectedAnswer: Question['expectedAnswer'];
        label: string;
        isBudget?: boolean;
      }> = [
        {
          nounPattern: '(?:budget|pricing|price|cost|fee|rate)',
          category: 'budget',
          coreDecision: 'budget',
          expectedAnswer: 'number',
          label: 'Budget',
          isBudget: true,
        },
        {
          nounPattern: '(?:deadline|timeline|date|delivery|launch|schedule)',
          category: 'deadline',
          coreDecision: 'deadline',
          expectedAnswer: 'date',
          label: 'Deadline',
        },
        {
          nounPattern: '(?:scope|features|deliverables|pages|screens|requirements)',
          category: 'deliverable',
          coreDecision: 'scope',
          expectedAnswer: 'free_text',
          label: 'Scope',
        },
        {
          nounPattern: '(?:platform|stack|tech|hosting|framework|cms)',
          category: 'platform',
          coreDecision: 'platform',
          expectedAnswer: 'choice',
          label: 'Platform',
        },
      ];

      const matchedFlexSpans: Array<{ start: number; end: number }> = [];
      for (const grp of domainGroups) {
        const flexPatterns = [
          new RegExp(
            `\\b(${grp.nounPattern}(?:\\s+(?:is|are|remains?|seems?|:))?\\s+${flexWordPattern})\\b`,
            'gi'
          ),
          new RegExp(
            `\\b(${flexWordPattern}\\s+(?:on\\s+(?:the\\s+)?)?${grp.nounPattern})\\b`,
            'gi'
          ),
        ];
        for (const fp of flexPatterns) {
          while ((m = fp.exec(s)) !== null) {
            const snapped = snapMatchToWordBoundaries(s, m.index, m.index + m[0].length);
            const phrase = snapped.quote;
            matchedFlexSpans.push({ start: snapped.start, end: snapped.end });
            const flReq = addRequirement({
              description: `${grp.label} is open / flexible: ${phrase}`,
              category: grp.category,
              classification: 'unclear',
              relStart: snapped.start,
              relEnd: snapped.end,
              coreDecision: grp.coreDecision,
              reason: `${grp.label} is marked flexible or undecided with no confirmed target.`,
              questionText: `You noted "${phrase}" — can we define an expected target or baseline before starting?`,
              expectedAnswer: grp.expectedAnswer,
            });
            if (grp.isBudget && flReq && flReq.polarity !== 'exclude') {
              foundBudgets.push({ quote: phrase, isNoLimit: false, isHedged: false, isFlexible: true });
            }
          }
        }
      }

      const standaloneFlexRegex = /\b(open\s+to\s+suggestions|not\s+sure\s+yet|will\s+tell\s+you\s+later)\b/gi;
      while ((m = standaloneFlexRegex.exec(s)) !== null) {
        const start = m.index;
        const end = m.index + m[0].length;
        if (overlapsRange(matchedFlexSpans, start, end)) continue;
        const snapped = snapMatchToWordBoundaries(s, start, end);
        const phrase = snapped.quote;
        let nearestCategory: Category = 'deliverable';
        let nearestCore: CoreDecision = 'scope';
        let nearestExpected: Question['expectedAnswer'] = 'free_text';
        let bestDist = Number.POSITIVE_INFINITY;
        const cues: Array<{ regex: RegExp; cat: Category; core: CoreDecision; exp: Question['expectedAnswer'] }> = [
          { regex: /\b(?:budget|pricing|price|cost|fee|rate)\b/gi, cat: 'budget', core: 'budget', exp: 'number' },
          { regex: /\b(?:deadline|timeline|date|delivery|launch|schedule)\b/gi, cat: 'deadline', core: 'deadline', exp: 'date' },
          { regex: /\b(?:platform|stack|tech|hosting|framework|cms)\b/gi, cat: 'platform', core: 'platform', exp: 'choice' },
          { regex: /\b(?:scope|features|deliverables|pages|screens|design)\b/gi, cat: 'deliverable', core: 'scope', exp: 'free_text' },
        ];
        for (const cue of cues) {
          let cm: RegExpExecArray | null;
          while ((cm = cue.regex.exec(s)) !== null) {
            const dist = Math.abs(cm.index - start);
            if (dist < bestDist) {
              bestDist = dist;
              nearestCategory = cue.cat;
              nearestCore = cue.core;
              nearestExpected = cue.exp;
            }
          }
        }
        addRequirement({
          description: `Undecided / flexible detail: ${phrase}`,
          category: nearestCategory,
          classification: 'unclear',
          relStart: snapped.start,
          relEnd: snapped.end,
          coreDecision: nearestCore,
          reason: 'Open-ended preference or deferred detail with no confirmed decision.',
          questionText: `You noted "${phrase}" — can we confirm what should be locked into the initial scope?`,
          expectedAnswer: nearestExpected,
        });
      }

      // -----------------------------------------------------------------------
      // 4. FEATURES (English + Hindi + Hinglish)
      // -----------------------------------------------------------------------
      const featureTerms = [
        'online ordering',
        'contact form',
        'booking system',
        'appointment booking',
        'booking',
        'user login',
        'authentication',
        'login',
        'sign up',
        'payment gateway',
        'online payments',
        'payments',
        'payment',
        'shopping cart',
        'checkout',
        'blog',
        'admin dashboard',
        'admin panel',
        'dashboard',
        'cms',
        'search bar',
        'live chat',
        'chat',
        'push notifications',
        'notifications',
        'newsletter',
        'gallery',
        'analytics',
        'seo',
        'multilingual',
        'dark mode',
        'pdf export',
        'calendar sync',
      ];

      const matchedFeatureSpans: Array<{ start: number; end: number }> = [];
      for (const feat of featureTerms) {
        if (hitItemCap) break;
        const featRegex = new RegExp(`\\b${escapeRegex(feat)}\\b`, 'gi');
        while (!hitItemCap && (m = featRegex.exec(s)) !== null) {
          const mStart = m.index;
          const mEnd = m.index + m[0].length;
          if (overlapsRange(matchedFeatureSpans, mStart, mEnd)) continue;
          if (clauseMatchedFocusIntervals.overlaps(mStart, mEnd)) continue;
          if (feat === 'payment' && /\b(payment gateway|online payments|payments)\b/i.test(s)) {
            continue;
          }
          if (feat === 'booking' && /\b(booking system|appointment booking)\b/i.test(s)) {
            continue;
          }
          if (feat === 'dashboard' && /\b(?:admin dashboard|admin panel)\b/i.test(s)) {
            continue;
          }
          if (feat === 'login' && /\buser login\b/i.test(s)) {
            continue;
          }
          if (feat === 'chat' && /\blive chat\b/i.test(s)) {
            continue;
          }
          if (feat === 'notifications' && /\bpush notifications\b/i.test(s)) {
            continue;
          }

          matchedFeatureSpans.push({ start: mStart, end: mEnd });
          const isIntegration = [
            'payment gateway',
            'online payments',
            'payments',
            'payment',
            'analytics',
            'calendar sync',
          ].includes(feat);

          const fReq = addRequirement({
            description: `Feature requested: ${m[0].trim()}`,
            category: isIntegration ? 'integration' : 'feature',
            classification: 'confirmed',
            relStart: mStart,
            relEnd: mEnd,
            coreDecision: isIntegration ? 'integrations' : 'features',
            trackEntityNoun: m[0].trim(),
          });
          if (fReq && fReq.polarity !== 'exclude' && fReq.classification === 'confirmed') {
            foundFeaturesCount.push(m[0].trim());
          }
        }
      }

      if (hasDevanagari && !hitItemCap) {
        const hiFeatures = [
          { pattern: /ऑनलाइन\s+ऑर्डरिंग/g, desc: 'Feature requested: Online ordering (ऑनलाइन ऑर्डरिंग)' },
          { pattern: /ऑनलाइन\s+पेमेंट/g, desc: 'Feature requested: Online payment (ऑनलाइन पेमेंट)' },
          { pattern: /पेमेंट\s+गेटवे/g, desc: 'Feature requested: Payment gateway (पेमेंट गेटवे)' },
          { pattern: /कॉन्टैक्ट\s+फॉर्म/g, desc: 'Feature requested: Contact form (कॉन्टैक्ट फॉर्म)' },
          { pattern: /लॉगिन/g, desc: 'Feature requested: User login (लॉगिन)' },
          { pattern: /बुकिंग/g, desc: 'Feature requested: Booking (बुकिंग)' },
          { pattern: /ब्लॉग/g, desc: 'Feature requested: Blog (ब्लॉग)' },
          { pattern: /डैशबोर्ड|एडमिन\s+पैनल/g, desc: 'Feature requested: Admin dashboard (डैशबोर्ड)' },
          { pattern: /व्हाट्सएप/g, desc: 'Feature requested: WhatsApp integration (व्हाट्सएप)' },
        ];
        for (const hf of hiFeatures) {
          while (!hitItemCap && (m = hf.pattern.exec(s)) !== null) {
            const hReq = addRequirement({
              description: hf.desc,
              category: 'feature',
              classification: 'confirmed',
              relStart: m.index,
              relEnd: m.index + m[0].length,
              coreDecision: 'features',
            });
            if (hReq && hReq.polarity !== 'exclude' && hReq.classification === 'confirmed') {
              foundFeaturesCount.push(m[0].trim());
            }
          }
        }
      }

      if (enableHinglishRules && !hitItemCap) {
        const hinglishFeatureRegex =
          /\b(WhatsApp\s+(?:order(?:ing)?|integration|notification|chat)|UPI\s+payment|Razorpay|Stripe)\b/gi;
        while (!hitItemCap && (m = hinglishFeatureRegex.exec(s)) !== null) {
          const phrase = m[0].trim();
          const isInteg = /WhatsApp|Razorpay|Stripe|UPI/i.test(phrase);
          const hlReq = addRequirement({
            description: `Feature requested: ${phrase}`,
            category: isInteg ? 'integration' : 'feature',
            classification: 'confirmed',
            relStart: m.index,
            relEnd: m.index + m[0].length,
            coreDecision: isInteg ? 'integrations' : 'features',
          });
          if (hlReq && hlReq.polarity !== 'exclude' && hlReq.classification === 'confirmed') {
            foundFeaturesCount.push(phrase);
          }
        }
      }

      // Negated deliverable/noun catch-all inside negated spans (e.g. "We want a website, not an app")
      if (ctx.negationCues.length > 0 && !hitItemCap) {
        const negTargetNounRegex =
          /\b(mobile\s+app(?:lication)?|web\s+app(?:lication)?|landing\s+page|website|web\s*site|site|app|logo|brochure|flyer|poster|video|reel|blog|login|chat|dashboard|admin\s+panel|cms|gallery|newsletter)\b/gi;
        while (!hitItemCap && (m = negTargetNounRegex.exec(s)) !== null) {
          const mStart = m.index;
          const mEnd = m.index + m[0].length;
          if (clauseMatchedFocusIntervals.overlaps(mStart, mEnd)) continue;
          const preNoun = s.slice(Math.max(0, mStart - 22), mStart);
          if (/\b(?:for|on|in|to|of)\s+(?:this|the|our|my|your)\s+$/i.test(preNoun)) {
            continue;
          }
          const negHit = findNegationCueForSpan(ctx, mStart, mEnd);
          if (!negHit) continue;
          const noun = m[1].trim();
          const isDeliverable =
            /^(?:mobile\s+app|web\s+app|landing\s+page|website|web\s*site|site|app|logo|brochure|flyer|poster|video|reel)/i.test(
              noun
            );
          addRequirement({
            description: `Explicitly not required (${negHit.cue}): ${noun}`,
            category: isDeliverable ? 'deliverable' : 'feature',
            classification: 'confirmed',
            polarity: 'exclude',
            relStart: mStart,
            relEnd: mEnd,
            cue: negHit.cue,
            coreDecision: isDeliverable ? 'scope' : 'features',
            reason: `Client explicitly stated this is not needed (${negHit.cue}).`,
            skipDecisionOverride: true,
          });
        }
      }

      // Existing-system assets when NOT strongNeed and NOT removal ("We already have a logo and domain.")
      if (ctx.existing && !ctx.strongNeed && !ctx.removal && !hitItemCap) {
        const existingAssetRegex =
          /\b(e-?commerce\s+(?:website|site|store)|mobile\s+app|web\s+app|landing\s+page|website|web\s*site|site|app|store|logo|domain|hosting|branding|dashboard|cms|blog|portal|database|backend|crm|wordpress|shopify)\b/gi;
        while (!hitItemCap && (m = existingAssetRegex.exec(s)) !== null) {
          const mStart = m.index;
          const mEnd = m.index + m[0].length;
          if (clauseMatchedFocusIntervals.overlaps(mStart, mEnd)) continue;
          // Skip container subject in "The old site had <feature>" / "Our current site has <feature>"
          const preExisting = s.slice(Math.max(0, mStart - 22), mStart);
          const postExisting = s.slice(mEnd, Math.min(s.length, mEnd + 16));
          if (
            /\b(?:old|previous|existing|current)\s+$/i.test(preExisting) &&
            /^\s+(?:has|had|includes?|included|contains?|uses?|used)\b/i.test(postExisting)
          ) {
            continue;
          }
          const asset = m[1].trim();
          const isPlatform = /^(?:domain|hosting|wordpress|shopify)$/i.test(asset);
          addRequirement({
            description: `Existing asset/system mentioned (${ctx.existingCues[0]?.cue ?? 'already exists'}): ${asset}`,
            category: isPlatform ? 'platform' : 'deliverable',
            classification: 'unclear',
            relStart: mStart,
            relEnd: mEnd,
            cue: ctx.existingCues[0]?.cue ?? 'already have',
            coreDecision: isPlatform ? 'platform' : 'scope',
            reason:
              'mentions something that already exists; unclear whether to keep, replace or remove',
            questionText: `You mentioned you already have "${asset}" — should we keep, update, integrate, or replace it?`,
            expectedAnswer: 'choice',
            skipDecisionOverride: true,
            trackEntityNoun: asset,
          });
        }
      }

      // Contextual colour preferences ("in blue", "make it green", "blue theme", "colour: navy")
      const colourWords =
        '(blue|green|red|black|white|yellow|orange|purple|pink|brown|grey|gray|navy|teal|gold|silver)';
      const colourSpecRegex = new RegExp(
        `(?:\\b(?:colour|color|theme|palette)\\s*(?:is|should\\s+be|to|:)?\\s*${colourWords}\\b|\\b(?:make\\s+it|in)\\s+(?:a\\s+|an\\s+)?${colourWords}\\b(?!\\s*(?:friday|label|box|hat|list|listed|space|paper|noise))|\\b${colourWords}\\s+(?:colour|color|theme|palette)\\b)`,
        'gi'
      );
      while ((m = colourSpecRegex.exec(s)) !== null) {
        const snapped = snapMatchToWordBoundaries(s, m.index, m.index + m[0].length);
        const phrase = snapped.quote;
        const colourWord = (m[1] || m[2] || m[3] || phrase).toLowerCase();
        addRequirement({
          description: `Colour preference (${colourWord}): ${phrase}`,
          category: 'constraint',
          classification: 'confirmed',
          relStart: snapped.start,
          relEnd: snapped.end,
          coreDecision: 'scope',
        });
      }

      // -----------------------------------------------------------------------
      // 5. MEASURABLE NON-FUNCTIONAL REQUIREMENTS (before media duration check)
      // -----------------------------------------------------------------------
      const nfrSpans: Array<{ start: number; end: number }> = [];
      const nfrPatterns: Array<{ regex: RegExp; label: string }> = [
        {
          regex:
            /\b(?:loads?|loading|renders?|responds?|runs?)\s+(?:in\s+)?(?:under|within|less\s+than|<)\s+\d+(?:\.\d+)?\s*(?:ms|milliseconds?|seconds?|secs?|s)\b/gi,
          label: 'Performance latency target',
        },
        {
          regex: /\bwithin\s+\d+(?:\.\d+)?\s*(?:ms|milliseconds?|seconds?|secs?)\b/gi,
          label: 'Response time requirement',
        },
        {
          regex: /\b\d{2,3}(?:\.\d+)?%\s*uptime\b/gi,
          label: 'Availability / uptime target',
        },
        {
          regex:
            /\b(?:supports?|handles?|up\s+to)\s+\d[\d,]*\+?\s*(?:concurrent\s+)?(?:users?|visitors?|requests?(?:\/s|s)?)\b/gi,
          label: 'Capacity requirement',
        },
        {
          regex: /\bworks?\s+offline\b|\boffline\s+mode\b/gi,
          label: 'Offline capability',
        },
        {
          regex:
            /\b(?:WCAG\s+(?:2\.[012]\s+)?(?:A|AA|AAA)|GDPR\s+compliant|HIPAA\s+compliant|SOC\s*2(?:\s+Type\s+(?:I|II|1|2))?|ISO\s*27001)\b/gi,
          label: 'Compliance / accessibility standard',
        },
      ];

      for (const nfr of nfrPatterns) {
        while ((m = nfr.regex.exec(s)) !== null) {
          const phrase = m[0].trim();
          nfrSpans.push({ start: m.index, end: m.index + m[0].length });
          addRequirement({
            description: `${nfr.label}: ${phrase}`,
            category: 'non_functional',
            classification: 'confirmed',
            relStart: m.index,
            relEnd: m.index + m[0].length,
            coreDecision: 'scope',
          });
        }
      }

      // -----------------------------------------------------------------------
      // 6. MEDIA SPECS (Durations, Aspect Ratios)
      // -----------------------------------------------------------------------
      const hedgedDurationSpans: Array<{ start: number; end: number }> = [];
      const hedgedDurationRegex = new RegExp(
        `(${HEDGE_WORDS_PATTERN}\\s*\\d+(?:\\.\\d+)?\\s*[- ]?\\s*(?:seconds?|secs?|sec|minutes?|mins?|min|hours?|hrs?|hr))\\b`,
        'gi'
      );
      while ((m = hedgedDurationRegex.exec(s)) !== null) {
        const start = m.index;
        const end = m.index + m[0].length;
        if (overlapsRange(nfrSpans, start, end)) continue;
        const phrase = m[1].trim();
        hedgedDurationSpans.push({ start, end });
        addRequirement({
          description: `Approximate duration: ${phrase}`,
          category: 'constraint',
          classification: 'unclear',
          relStart: start,
          relEnd: end,
          coreDecision: 'scope',
          reason: 'approximate, exact value not confirmed',
          questionText: `You mentioned "${phrase}" — what exact duration should be produced?`,
          expectedAnswer: 'free_text',
        });
      }

      const exactDurationRegex =
        /\b(\d+(?:\.\d+)?\s*[- ]?\s*(?:seconds?|secs?|sec|minutes?|mins?|min|hours?|hrs?|hr))\b/gi;
      while ((m = exactDurationRegex.exec(s)) !== null) {
        const start = m.index;
        const end = m.index + m[0].length;
        if (overlapsRange(nfrSpans, start, end) || overlapsRange(hedgedDurationSpans, start, end)) {
          continue;
        }
        const before = s.slice(Math.max(0, start - 20), start);
        if (/\b(?:loads?|under|within|less\s+than)\s*$/i.test(before)) continue;
        const phrase = m[1].trim();
        addRequirement({
          description: `Media duration: ${phrase}`,
          category: 'constraint',
          classification: 'confirmed',
          relStart: start,
          relEnd: end,
          coreDecision: 'scope',
        });
      }

      const ratioRegex =
        /\b(?:9:16|16:9|1:1)\b|\b(?:square|vertical)\b(?=\s+(?:format|video|reel|short|ad|post|posts|aspect|ratio|layout)|(?<=(?:in|format|ratio|aspect)\s+(?:square|vertical)))/gi;
      while ((m = ratioRegex.exec(s)) !== null) {
        addRequirement({
          description: `Aspect ratio: ${m[0].trim()}`,
          category: 'constraint',
          classification: 'confirmed',
          relStart: m.index,
          relEnd: m.index + m[0].length,
          coreDecision: 'scope',
        });
      }
      const simpleAspectRegex = /\b(square|vertical)\b/g;
      if (/\b(?:video|reel|reels|short|shorts|instagram|youtube|tiktok|aspect|format|9:16|16:9|1:1)\b/i.test(s)) {
        while ((m = simpleAspectRegex.exec(s)) !== null) {
          addRequirement({
            description: `Aspect ratio: ${m[1]}`,
            category: 'constraint',
            classification: 'confirmed',
            relStart: m.index,
            relEnd: m.index + m[0].length,
            coreDecision: 'scope',
          });
        }
      }

      // -----------------------------------------------------------------------
      // 7. DATES & DEADLINES
      // -----------------------------------------------------------------------
      const monthNamesPat =
        '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?|जनवरी|फ़रवरी|फरवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|अक्टूबर|नवंबर|दिसंबर)';
      const hedgedDateSpans: Array<{ start: number; end: number }> = [];
      const trailingApproxPattern =
        '(?:ke\\s+aas[-\\s]*paas|ke\\s+kareeb|ke\\s+karib|के\\s+आस[-\\s]*पास|के\\s+करीब|\\b(?:approx(?:imately)?|roughly|around|or\\s+so|or\\s+thereabouts|thereabouts|lagbhag|karib|kareeb|takreeban)\\b|लगभग|करीब|तकरीबन|\\+/-)';
      const hedgedDatePatterns = [
        new RegExp(
          `(${HEDGE_WORDS_PATTERN}\\s+(?:(?:by|before|until|on|around|tak|तक)\\s+)?(?:\\d{1,2}(?:st|nd|rd|th)?\\s+${monthNamesPat}(?:\\s+\\d{4})?|${monthNamesPat}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*\\d{4})?|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?|\\d+\\s+(?:days?|weeks?|months?|दिन|हफ्ते|सप्ताह|महीने)|(?:next|this|agle|is|अगले|इस)\\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|week|month|quarter|year|mahine|hafte|महीने|हफ्ते|सप्ताह)|${monthNamesPat}(?:\\s+\\d{4})?)(?:\\s+(?:tak|ke\\s+aas[-\\s]*paas|ke\\s+kareeb|ke\\s+karib|तक|के\\s+आस[-\\s]*पास))?)`,
          'gi'
        ),
        new RegExp(
          `((?:(?:by|before|until|on)\\s+)?(?:\\d{1,2}(?:st|nd|rd|th)?\\s+${monthNamesPat}(?:\\s+\\d{4})?|${monthNamesPat}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*\\d{4})?|\\d{4}-\\d{2}-\\d{2}|\\d+\\s+(?:days?|weeks?|months?|दिन|हफ्ते|सप्ताह|महीने))\\s+${trailingApproxPattern})`,
          'gi'
        ),
      ];
      for (const hdp of hedgedDatePatterns) {
        while ((m = hdp.exec(s)) !== null) {
          const snapped = snapMatchToWordBoundaries(s, m.index, m.index + m[0].length);
          if (overlapsRange(hedgedDateSpans, snapped.start, snapped.end)) continue;
          const phrase = snapped.quote;
          hedgedDateSpans.push({ start: snapped.start, end: snapped.end });
          const hdReq = addRequirement({
            description: `Approximate deadline: ${phrase}`,
            category: 'deadline',
            classification: 'unclear',
            relStart: snapped.start,
            relEnd: snapped.end,
            coreDecision: 'deadline',
            reason: 'approximate, exact value not confirmed',
            questionText: `You mentioned "${phrase}" — what exact calendar deadline should we lock in?`,
            expectedAnswer: 'date',
          });
          if (hdReq && hdReq.polarity !== 'exclude') {
            foundDeadlines.push({ quote: phrase, text: normalise(phrase), isConfirmed: false });
          }
        }
      }

      const festivalAndMilestoneList =
        "(?:Diwali|Deepavali|Dussehra|Navratri|Durga\\s+Puja|Ganesh\\s+Chaturthi|Holi|Raksha\\s+Bandhan|Eid|Ramzan|Pongal|Onam|Baisakhi|Lohri|Christmas|Easter|Thanksgiving|New\\s+Year(?:'s)?|Independence\\s+Day|Republic\\s+Day|festival\\s+season|wedding\\s+season|financial\\s+year\\s+end|March\\s+end|the\\s+holidays?|the\\s+launch|launch|the\\s+event|the\\s+conference)";
      const eventRelativeDeadlines: RegExp[] = [
        new RegExp(
          `\\b(?:before|by|after|around|during|until)\\s+(?:the\\s+)?${festivalAndMilestoneList}\\b`,
          'gi'
        ),
        /\b(?:festival\s+season|wedding\s+season|financial\s+year\s+end|March\s+end)\b/gi,
        /\bupcoming\s+(?:deadline|launch|release)\b/gi,
        /\b(?:by\s+(?:the\s+)?)?end\s+of\s+(?:the\s+|this\s+)?(?:week|month|quarter|year)\b/gi,
        /\b(?:next|this)\s+(?:week|month|quarter|year|spring|summer|autumn|fall|winter|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/gi,
        /\b(?:by|before|until)\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b(?!\s*,?\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|\d))/gi,
        /\bwhen\s+you\s+can\b/gi,
      ];
      const relativeDeadlineSpans: Array<{ start: number; end: number }> = [];
      for (const erp of eventRelativeDeadlines) {
        while ((m = erp.exec(s)) !== null) {
          const snapped = snapMatchToWordBoundaries(s, m.index, m.index + m[0].length);
          const start = snapped.start;
          const end = snapped.end;
          if (
            overlapsRange(hedgedDateSpans, start, end) ||
            overlapsRange(relativeDeadlineSpans, start, end)
          ) {
            continue;
          }
          const phrase = snapped.quote;
          relativeDeadlineSpans.push({ start, end });
          const rdReq = addRequirement({
            description: `Relative or event-based deadline: ${phrase}`,
            category: 'deadline',
            classification: 'unclear',
            relStart: start,
            relEnd: end,
            coreDecision: 'deadline',
            reason: 'event-relative or relative date, no calendar date given',
            questionText: `You mentioned "${phrase}" — what exact calendar date should we lock in as the deadline?`,
            expectedAnswer: 'date',
          });
          if (rdReq && rdReq.polarity !== 'exclude') {
            foundDeadlines.push({ quote: phrase, text: normalise(phrase), isConfirmed: false });
          }
        }
      }

      if (hasDevanagari) {
        const hiRelativeDeadlines = [
          /((?:दिवाली|दीपावली|होली|दशहरा|नवरात्रि|ईद|रमजान|पोंगल|ओणम|नए\s+साल|लॉन्च|त्योहार)\s+से\s+पहले)/g,
          /((?:अगले|इस)\s+(?:महीने|हफ्ते|सप्ताह)(?:\s+(?:तक|में))?)/g,
          /(?:^|(?<=[\s,.;:!?()'"-]))(कल|परसों)(?=$|[\s,.;:!?()'"-\u0964])/g,
        ];
        for (const hrd of hiRelativeDeadlines) {
          while ((m = hrd.exec(s)) !== null) {
            const phrase = m[1].trim();
            const start = m.index + m[0].indexOf(phrase);
            const end = start + phrase.length;
            if (overlapsRange(relativeDeadlineSpans, start, end)) continue;
            relativeDeadlineSpans.push({ start, end });
            const hrdReq = addRequirement({
              description: `Relative or event-based deadline (Hindi): ${phrase}`,
              category: 'deadline',
              classification: 'unclear',
              relStart: start,
              relEnd: end,
              coreDecision: 'deadline',
              reason: 'event-relative or relative date, no calendar date given',
              questionText: makeQuestionForUnclear('जल्दी', phrase, effectiveLanguage),
              expectedAnswer: 'date',
            });
            if (hrdReq && hrdReq.polarity !== 'exclude') {
              foundDeadlines.push({ quote: phrase, text: normalise(phrase), isConfirmed: false });
            }
          }
        }

        const hiUndecidedDeadlines = [
          /((?:डिलीवरी(?:\s+डेट)?|डेडलाइन|लॉन्च(?:\s+डेट)?|तारीख|डेट)[^\u0964.!?\n]{0,20}(?:अभी\s+)?(?:तय\s+नहीं(?:\s+है)?|फिक्स\s+नहीं(?:\s+है)?|पक्का\s+नहीं(?:\s+है)?|बाद\s+में\s+(?:तय\s+करेंगे|बताएंगे|देखेंगे)))/g,
        ];
        for (const hud of hiUndecidedDeadlines) {
          while ((m = hud.exec(s)) !== null) {
            const phrase = m[1].trim();
            const start = m.index + m[0].indexOf(phrase);
            const end = start + phrase.length;
            if (overlapsRange(relativeDeadlineSpans, start, end)) continue;
            relativeDeadlineSpans.push({ start, end });
            const hudReq = addRequirement({
              description: `Unclear / undecided deadline (Hindi): ${phrase}`,
              category: 'deadline',
              classification: 'unclear',
              relStart: start,
              relEnd: end,
              coreDecision: 'deadline',
              reason: 'timeline or delivery date not yet finalized',
              questionText: getClarificationQuestionTemplate(effectiveLanguage, 'targetDate', phrase),
              expectedAnswer: 'date',
              skipDecisionOverride: true,
            });
            if (hudReq && hudReq.polarity !== 'exclude') {
              foundDeadlines.push({ quote: phrase, text: normalise(phrase), isConfirmed: false });
            }
          }
        }
      }

      if (enableHinglishRules) {
        const hinglishRelativeDeadlines = [
          /\b((?:Diwali|Deepavali|Holi|Dussehra|Navratri|Eid|Ramzan|Pongal|Onam|Christmas|New\s+Year|launch)\s+se\s+pehle)\b/gi,
          /\b((?:agle|next|is)\s+(?:mahine|week|month|hafte)(?:\s+tak)?)\b/gi,
        ];
        for (const hlrd of hinglishRelativeDeadlines) {
          while ((m = hlrd.exec(s)) !== null) {
            const snapped = snapMatchToWordBoundaries(s, m.index, m.index + m[0].length);
            const phrase = snapped.quote;
            if (overlapsRange(relativeDeadlineSpans, snapped.start, snapped.end)) continue;
            relativeDeadlineSpans.push({ start: snapped.start, end: snapped.end });
            const hlrdReq = addRequirement({
              description: `Relative or event-based deadline (Hinglish): ${phrase}`,
              category: 'deadline',
              classification: 'unclear',
              relStart: snapped.start,
              relEnd: snapped.end,
              coreDecision: 'deadline',
              reason: 'event-relative or relative date, no calendar date given',
              questionText: makeQuestionForUnclear('jaldi', phrase, effectiveLanguage),
              expectedAnswer: 'date',
            });
            if (hlrdReq && hlrdReq.polarity !== 'exclude') {
              foundDeadlines.push({ quote: phrase, text: normalise(phrase), isConfirmed: false });
            }
          }
        }

        const hinglishUndecidedDeadlines = [
          /\b((?:delivery(?:\s+date)?|deadline|launch(?:\s+date)?|date)\s+(?:abhi\s+)?(?:fix|decide|final|confirm)\s+nahi\s+(?:hai|hui|hua))\b/gi,
        ];
        for (const hlud of hinglishUndecidedDeadlines) {
          while ((m = hlud.exec(s)) !== null) {
            const snapped = snapMatchToWordBoundaries(s, m.index, m.index + m[0].length);
            const phrase = snapped.quote;
            if (overlapsRange(relativeDeadlineSpans, snapped.start, snapped.end)) continue;
            relativeDeadlineSpans.push({ start: snapped.start, end: snapped.end });
            const hludReq = addRequirement({
              description: `Unclear / undecided deadline (Hinglish): ${phrase}`,
              category: 'deadline',
              classification: 'unclear',
              relStart: snapped.start,
              relEnd: snapped.end,
              coreDecision: 'deadline',
              reason: 'timeline or delivery date not yet finalized',
              questionText: getClarificationQuestionTemplate(effectiveLanguage, 'targetDate', phrase),
              expectedAnswer: 'date',
              skipDecisionOverride: true,
            });
            if (hludReq && hludReq.polarity !== 'exclude') {
              foundDeadlines.push({ quote: phrase, text: normalise(phrase), isConfirmed: false });
            }
          }
        }
      }

      const dateCuePrefix =
        '(?:by|before|on|due(?:\\s+(?:on|by))?|launch(?:\\s+(?:by|on|to))?|deadline(?:\\s+(?:is|to))?|delivery\\s+(?:is|by|on|must\\s+be)|must\\s+be(?:\\s+(?:by|on))?|(?:push|move|change|update|shift)(?:d|ed)?\\s+(?:it|the\\s+deadline|the\\s+launch|the\\s+date|delivery|launch)?\\s*to)';
      const concreteDatePatterns = [
        new RegExp(
          `\\b${dateCuePrefix}\\s+(\\d{1,2}(?:st|nd|rd|th)?\\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?:\\s+\\d{4})?)`,
          'gi'
        ),
        new RegExp(
          `\\b${dateCuePrefix}\\s+((?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*\\d{4})?)`,
          'gi'
        ),
        new RegExp(
          `\\b${dateCuePrefix}\\s+(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?)`,
          'gi'
        ),
        /\bwithin\s+(\d+\s+(?:days?|weeks?|months?))\b/gi,
      ];

      for (const dp of concreteDatePatterns) {
        if (hitItemCap) break;
        while (!hitItemCap && (m = dp.exec(s)) !== null) {
          const start = m.index;
          const end = m.index + m[0].length;
          if (
            overlapsRange(hedgedDateSpans, start, end) ||
            overlapsRange(relativeDeadlineSpans, start, end)
          ) {
            continue;
          }
          const pre = s.slice(Math.max(0, start - 36), start);
          if (new RegExp(`${HEDGE_WORDS_PATTERN}\\s*(?:is|hai|:)?\\s*$`, 'i').test(pre)) {
            continue;
          }
          const post = s.slice(end, Math.min(s.length, end + 28));
          if (new RegExp(`^\\s*${trailingApproxPattern}`, 'i').test(post)) {
            continue;
          }
          const phrase = m[0].trim();
          const dReq = addRequirement({
            description: `Target deadline: ${phrase}`,
            category: 'deadline',
            classification: 'confirmed',
            relStart: start,
            relEnd: end,
            coreDecision: 'deadline',
            expectedAnswer: 'date',
          });
          if (dReq && dReq.polarity !== 'exclude') {
            foundDeadlines.push({
              quote: phrase,
              text: phrase.toLowerCase().replace(/\s+/g, ' ').trim(),
              isConfirmed: dReq.classification === 'confirmed',
            });
          }
        }
      }

      // -----------------------------------------------------------------------
      // 8. BUDGET REFERENCES & PAYMENT TERMS
      // -----------------------------------------------------------------------
      const noBudgetLimitRegex = /\b(no\s+budget\s+limit|unlimited\s+budget|budget\s+is\s+not\s+an\s+issue)\b/gi;
      while ((m = noBudgetLimitRegex.exec(s)) !== null) {
        const phrase = m[0].trim();
        addRequirement({
          description: `Budget statement: ${phrase} (confirm expected ceiling)`,
          category: 'budget',
          classification: 'unclear',
          relStart: m.index,
          relEnd: m.index + m[0].length,
          coreDecision: 'budget',
          reason: 'Open-ended budget wording still benefits from a target estimate range.',
          questionText: getClarificationQuestionTemplate(effectiveLanguage, 'budget', phrase),
          expectedAnswer: 'number',
          skipDecisionOverride: true,
        });
        foundBudgets.push({ quote: phrase, isNoLimit: true, isHedged: false, isFlexible: false });
      }

      const unclearHindiHinglishBudgetPatterns = [
        /\b(budget\s+baad\s+mein\s+(?:decide|fix|final)\s+karenge)\b/gi,
        /\b(approx\s+budget\s+(?:dekh\s+lenge|baad\s+mein|batayenge|chalega))\b/gi,
        /\b(budget\s+(?:dekh\s+lenge|flexible\s+hai|baad\s+mein))\b/gi,
        /(बजट\s+बाद\s+में\s+(?:तय\s+करेंगे|देख\s+लेंगे|बताएंगे))/g,
        /(लगभग\s+बजट[^\u0964.!?\n]{0,20}(?:देख\s+लेंगे|बाद\s+में))/g,
      ];
      for (const uhb of unclearHindiHinglishBudgetPatterns) {
        while ((m = uhb.exec(s)) !== null) {
          const phrase = m[1].trim();
          const bReq = addRequirement({
            description: `Deferred / unclear budget reference: ${phrase}`,
            category: 'budget',
            classification: 'unclear',
            relStart: m.index,
            relEnd: m.index + m[0].length,
            coreDecision: 'budget',
            reason: 'Budget figure deferred or uncertain; confirm approved ceiling before kickoff.',
            questionText: getClarificationQuestionTemplate(effectiveLanguage, 'budget', phrase),
            expectedAnswer: 'number',
          });
          if (bReq && bReq.polarity !== 'exclude') {
            foundBudgets.push({ quote: phrase, isNoLimit: false, isHedged: true, isFlexible: true });
          }
        }
      }

      const amountCore =
        `(?:` +
        `(?:\\$|₹|€|£|Rs\\.?)\\s*\\d+(?:,\\d{2,3})*(?:\\.\\d{1,2})?(?:\\s*(?:[kKmM]\\b|lakhs?|crores?|thousand|million))?(?:\\s+(?:INR|USD|EUR|GBP|dollars?|rupees?|rupaye|रुपये))?` +
        `|\\b(?:INR|USD|EUR|GBP)\\s+\\d+(?:,\\d{2,3})*(?:\\.\\d{1,2})?(?:\\s*(?:[kKmM]\\b|lakhs?|crores?|thousand|million))?` +
        `|\\b\\d+(?:,\\d{2,3})*(?:\\.\\d{1,2})?\\s*(?:[kKmM]\\s+)?(?:(?:lakhs?|crores?|hazar|लाख|हज़ार|करोड़)(?:\\s+(?:INR|USD|EUR|GBP|dollars?|rupees?|rupaye|रुपये))?|INR|USD|EUR|GBP|dollars?|rupees?|rupaye|रुपये)` +
        `|\\b(?:${WORD_AMOUNT_PATTERN}(?:\\s+(?:INR|USD|EUR|GBP|dollars?|rupees?|rupaye|रुपये))?|${WORD_NUMBER_1_TO_99}\\s+(?:INR|USD|EUR|GBP|dollars?|rupees?|rupaye|रुपये))` +
        `|\\b\\d+(?:\\.\\d+)?[kKmM]\\b(?!\\s*(?:users?|visitors?|requests?|followers?|views?|subscribers?|downloads?|px|mb|gb))` +
        `)`;

      const budgetContextWords =
        '(?:budget|बजट|pay|spend|afford|cost|price|fee|rate|max|maximum|limit)';

      const hedgedBudgetSpans: Array<{ start: number; end: number }> = [];
      const hedgedBudgetPatterns = [
        new RegExp(
          `((?:(?:${budgetContextWords})\\s+(?:is\\s+|of\\s+|hai\\s+|है\\s+)?)?${BUDGET_HEDGE_WORDS_PATTERN}\\s*${amountCore})`,
          'gi'
        ),
        new RegExp(
          `\\b((?:${budgetContextWords}|estimate|estimated)\\s+(?:is\\s+|of\\s+|hai\\s+|है\\s+)?${BUDGET_HEDGE_WORDS_PATTERN}\\s*\\d+(?:,\\d{2,3})*(?:\\.\\d{1,2})?(?!\\s*(?:ms|milliseconds?|seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|pages?|screens?|users?|visitors?|requests?|%|px)))`,
          'gi'
        ),
        new RegExp(
          `\\b((?:estimated|tentative)\\s+(?:budget|cost|price|fee)\\s*(?:is|of|:)?\\s*(?:${amountCore}|\\d+(?:,\\d{2,3})*(?:\\.\\d{1,2})?(?!\\s*(?:ms|milliseconds?|seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|pages?|screens?|users?|visitors?|requests?|%|px))))`,
          'gi'
        ),
        new RegExp(
          `((?:(?:${budgetContextWords})\\s+(?:is\\s+|of\\s+|hai\\s+|है\\s+)?)?${amountCore}\\s+${trailingApproxPattern})`,
          'gi'
        ),
        new RegExp(
          `(\\b\\d+(?:,\\d{2,3})*(?:\\.\\d{1,2})?\\s+(?:ke\\s+aas[-\\s]*paas|ke\\s+karib|ke\\s+kareeb|के\\s+आस[-\\s]*पास|के\\s+करीब)\\s+(?:${budgetContextWords}))`,
          'gi'
        ),
      ];
      for (const hbp of hedgedBudgetPatterns) {
        while ((m = hbp.exec(s)) !== null) {
          const snapped = snapMatchToWordBoundaries(s, m.index, m.index + m[0].length);
          if (overlapsRange(hedgedBudgetSpans, snapped.start, snapped.end)) continue;
          const phrase = snapped.quote;
          hedgedBudgetSpans.push({ start: snapped.start, end: snapped.end });
          const hbReq = addRequirement({
            description: `Approximate budget reference: ${phrase}`,
            category: 'budget',
            classification: 'unclear',
            relStart: snapped.start,
            relEnd: snapped.end,
            coreDecision: 'budget',
            reason: 'approximate, exact value not confirmed',
            questionText: getClarificationQuestionTemplate(effectiveLanguage, 'budget', phrase),
            expectedAnswer: 'number',
          });
          if (hbReq && hbReq.polarity !== 'exclude') {
            foundBudgets.push({ quote: phrase, isNoLimit: false, isHedged: true, isFlexible: false });
          }
        }
      }

      const upperLimitBudgetSpans: Array<{ start: number; end: number }> = [];
      const upperLimitBudgetRegex = new RegExp(
        `\\b(up\\s+to\\s+(?:${amountCore}|\\d+(?:,\\d{2,3})*(?!\\s*(?:concurrent\\s+)?(?:users?|visitors?|requests?|pages?|screens?|days?|weeks?|months?|seconds?|ms|%|px))))`,
        'gi'
      );
      while ((m = upperLimitBudgetRegex.exec(s)) !== null) {
        const snapped = snapMatchToWordBoundaries(s, m.index, m.index + m[0].length);
        if (
          overlapsRange(hedgedBudgetSpans, snapped.start, snapped.end) ||
          overlapsRange(nfrSpans, snapped.start, snapped.end)
        ) {
          continue;
        }
        const phrase = snapped.quote;
        upperLimitBudgetSpans.push({ start: snapped.start, end: snapped.end });
        const ulReq = addRequirement({
          description: `Budget upper limit (maximum, exact budget not fixed): ${phrase}`,
          category: 'budget',
          classification: 'confirmed',
          relStart: snapped.start,
          relEnd: snapped.end,
          coreDecision: 'budget',
        });
        if (ulReq && ulReq.polarity !== 'exclude') {
          foundBudgets.push({ quote: phrase, isNoLimit: false, isHedged: false, isFlexible: false });
        }
      }

      const explicitCurrencyAmount =
        `(?:` +
        `(?:\\$|₹|€|£|Rs\\.?)\\s*\\d+(?:,\\d{2,3})*(?:\\.\\d{1,2})?(?:\\s*(?:[kKmM]\\b|lakhs?|crores?|thousand|million))?(?:\\s+(?:INR|USD|EUR|GBP|dollars?|rupees?|rupaye|रुपये))?` +
        `|\\b(?:INR|USD|EUR|GBP)\\s+\\d+(?:,\\d{2,3})*(?:\\.\\d{1,2})?(?:\\s*(?:[kKmM]\\b|lakhs?|crores?|thousand|million))?` +
        `|\\b\\d+(?:,\\d{2,3})*(?:\\.\\d{1,2})?\\s*(?:[kKmM]\\s+)?(?:(?:lakhs?|crores?|hazar|लाख|हज़ार|करोड़)(?:\\s+(?:INR|USD|EUR|GBP|dollars?|rupees?|rupaye|रुपये))?|INR|USD|EUR|GBP|dollars?|rupees?|rupaye|रुपये)` +
        `|\\b(?:${WORD_AMOUNT_PATTERN}(?:\\s+(?:INR|USD|EUR|GBP|dollars?|rupees?|rupaye|रुपये))?|${WORD_NUMBER_1_TO_99}\\s+(?:INR|USD|EUR|GBP|dollars?|rupees?|rupaye|रुपये))` +
        `)`;
      const budgetContextAmount =
        `(?:\\b(?:${budgetContextWords}|under)(?:\\s+(?:of|is|are|to|:))?\\s*${amountCore}|\\b${budgetContextWords}(?:\\s+(?:of|is|are|to|:))?\\s*\\d+(?:,\\d{2,3})*(?:\\.\\d{1,2})?(?!\\s*(?:ms|milliseconds?|seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|pages?|screens?|users?|visitors?|requests?|%|px)))`;

      const exactBudgetRegex = new RegExp(
        `(?:${budgetContextAmount}|${explicitCurrencyAmount})(?:\\s+(?:max|maximum|only|hai|है))?`,
        'gi'
      );
      const hedgeDetectorRegex = new RegExp(BUDGET_HEDGE_WORDS_PATTERN, 'i');
      while ((m = exactBudgetRegex.exec(s)) !== null) {
        const snapped = snapMatchToWordBoundaries(s, m.index, m.index + m[0].length);
        const start = snapped.start;
        const end = snapped.end;
        if (
          overlapsRange(hedgedBudgetSpans, start, end) ||
          overlapsRange(upperLimitBudgetSpans, start, end) ||
          overlapsRange(nfrSpans, start, end)
        ) {
          continue;
        }
        const pre = s.slice(Math.max(0, start - 40), start);
        if (new RegExp(`${BUDGET_HEDGE_WORDS_PATTERN}\\s*(?:is|of|hai|है|:)?\\s*$`, 'i').test(pre)) {
          continue;
        }
        const post = s.slice(end, Math.min(s.length, end + 28));
        if (new RegExp(`^\\s*${trailingApproxPattern}`, 'i').test(post)) {
          continue;
        }
        if (/\bup\s+to\s*$/i.test(pre)) continue;
        const phrase = snapped.quote;
        if (hedgeDetectorRegex.test(phrase)) continue;
        const bReq = addRequirement({
          description: `Budget reference: ${phrase}`,
          category: 'budget',
          classification: 'confirmed',
          relStart: start,
          relEnd: end,
          coreDecision: 'budget',
        });
        if (bReq && bReq.polarity !== 'exclude' && bReq.classification === 'confirmed') {
          foundBudgets.push({ quote: phrase, isNoLimit: false, isHedged: false, isFlexible: false });
        }
      }

      if (new RegExp(`\\b${budgetContextWords}\\b|बजट`, 'i').test(s)) {
        const bareShorthandRegex =
          /\b(\d+(?:\.\d+)?[kKmM])\b(?!\s*(?:users?|visitors?|requests?|followers?|views?|subscribers?|downloads?|px|mb|gb))/g;
        while ((m = bareShorthandRegex.exec(s)) !== null) {
          const snapped = snapMatchToWordBoundaries(s, m.index, m.index + m[0].length);
          if (
            overlapsRange(hedgedBudgetSpans, snapped.start, snapped.end) ||
            overlapsRange(upperLimitBudgetSpans, snapped.start, snapped.end)
          ) {
            continue;
          }
          const pre = s.slice(Math.max(0, snapped.start - 40), snapped.start);
          if (new RegExp(`${BUDGET_HEDGE_WORDS_PATTERN}\\s*(?:is|of|hai|है|:)?\\s*$`, 'i').test(pre)) {
            continue;
          }
          if (/\bup\s+to\s*$/i.test(pre)) continue;
          if (foundBudgets.some((b) => b.quote.toLowerCase().includes(snapped.quote.toLowerCase()))) {
            continue;
          }
          const phrase = snapped.quote;
          const bReq = addRequirement({
            description: `Budget reference: ${phrase}`,
            category: 'budget',
            classification: 'confirmed',
            relStart: snapped.start,
            relEnd: snapped.end,
            coreDecision: 'budget',
          });
          if (bReq && bReq.polarity !== 'exclude' && bReq.classification === 'confirmed') {
            foundBudgets.push({ quote: phrase, isNoLimit: false, isHedged: false, isFlexible: false });
          }
        }
      }

      const paymentTermsRegex =
        /\b(\d{1,3}%\s*(?:advance|upfront|on\s+delivery|after\s+launch)|milestone[- ]based\s+payment|एडवांस\s+पेमेंट|किश्तों\s+में\s+पेमेंट)\b/gi;
      while ((m = paymentTermsRegex.exec(s)) !== null) {
        const snapped = snapMatchToWordBoundaries(s, m.index, m.index + m[0].length);
        addRequirement({
          description: `Payment term: ${snapped.quote}`,
          category: 'constraint',
          classification: 'confirmed',
          relStart: snapped.start,
          relEnd: snapped.end,
          coreDecision: 'budget',
        });
      }

      // -----------------------------------------------------------------------
      // 9. RESPONSIBILITIES & CONTENT OWNERSHIP
      // -----------------------------------------------------------------------
      const ownershipRegex =
        /\b((?:I['’]ll|I\s+will|we['’]ll|we\s+will|our\s+team\s+will|client\s+will)\s+(?:send|provide|supply|share|give|deliver)\s+(?:the\s+|my\s+|our\s+)?[a-z0-9 ,&-]{2,45}?)(?=(?:\s+(?:later|soon|asap|next\s+week))?(?:[.,;!?]|$))/gi;
      while ((m = ownershipRegex.exec(s)) !== null) {
        const snappedBase = snapMatchToWordBoundaries(s, m.index, m.index + m[1].length);
        const baseClause = snappedBase.quote;
        const afterSlice = s.slice(snappedBase.end);
        const openTimingMatch = afterSlice.match(/^\s+(later|soon|asap)\b/i);

        const confirmedReq = addRequirement({
          description: openTimingMatch
            ? `Client responsibility (timing open): ${baseClause}`
            : `Client responsibility: ${baseClause}`,
          category: 'content_ownership',
          classification: 'confirmed',
          relStart: snappedBase.start,
          relEnd: snappedBase.end,
          coreDecision: 'content_owner',
          allowOwnershipWithLater: Boolean(openTimingMatch && !ctx.conditional),
        });

        if (openTimingMatch && confirmedReq && confirmedReq.polarity !== 'exclude') {
          const timingWord = openTimingMatch[1];
          const timingRelStart = snappedBase.end + openTimingMatch[0].indexOf(timingWord);
          const timingRelEnd = timingRelStart + timingWord.length;
          addRequirement({
            description: `Unclear delivery timing for client materials: "${timingWord}"`,
            category: 'deadline',
            classification: 'unclear',
            relStart: timingRelStart,
            relEnd: timingRelEnd,
            coreDecision: 'content_owner',
            reason: 'Timing for client-supplied materials is open-ended ("later") and may block delivery.',
            questionText: makeQuestionForUnclear(timingWord, timingWord, effectiveLanguage),
            expectedAnswer: 'date',
            linkedToId: confirmedReq.id,
            skipDecisionOverride: true,
          });
        }
      }

      const ownAssetsRegex =
        /\b(I\s+have\s+(?:the\s+|my\s+)?(?:content|photos|images|logo|copy|text|branding)|you\s+will\s+(?:handle|write|provide|create|shoot|edit|design)\s+[a-z0-9 &-]{2,35})\b/gi;
      while ((m = ownAssetsRegex.exec(s)) !== null) {
        const snapped = snapMatchToWordBoundaries(s, m.index, m.index + m[0].length);
        const phrase = snapped.quote;
        const isTeamResponsibility = /^you\s+will\b/i.test(phrase);
        addRequirement({
          description: isTeamResponsibility
            ? `Responsibility stated: ${phrase}`
            : `Content / responsibility stated: ${phrase}`,
          category: isTeamResponsibility ? 'responsibility' : 'content_ownership',
          classification: 'confirmed',
          relStart: snapped.start,
          relEnd: snapped.end,
          coreDecision: 'content_owner',
        });
      }

      if (hasDevanagari) {
        const hiOwnerRegex =
          /((?:फ़ोटो|फोटो|तस्वीरें|कंटेंट|लोगो)\s+(?:मैं|हम)\s+(?:बाद में\s+)?(?:भेजूँगा|भेजूंगा|भेजूँगी|दूँगा|दूंगा|देंगे))/g;
        while ((m = hiOwnerRegex.exec(s)) !== null) {
          const phrase = m[1].trim();
          const isLater = /बाद में/.test(phrase);
          const confirmedReq = addRequirement({
            description: isLater
              ? 'Client will supply photos/assets (timing open: "बाद में")'
              : 'Client will supply photos/assets',
            category: 'content_ownership',
            classification: 'confirmed',
            relStart: m.index,
            relEnd: m.index + m[0].length,
            coreDecision: 'content_owner',
            allowOwnershipWithLater: isLater && !ctx.conditional,
          });
          if (isLater && confirmedReq && confirmedReq.polarity !== 'exclude') {
            const laterIdx = s.indexOf('बाद में', m.index);
            addRequirement({
              description: 'Unclear timing for client photos ("बाद में" / later)',
              category: 'deadline',
              classification: 'unclear',
              relStart: laterIdx !== -1 ? laterIdx : m.index,
              relEnd: laterIdx !== -1 ? laterIdx + 'बाद में'.length : m.index + m[0].length,
              coreDecision: 'content_owner',
              reason: 'Open-ended timing ("later") for client-supplied photos.',
              questionText: makeQuestionForUnclear('बाद में', 'बाद में', 'hi'),
              expectedAnswer: 'date',
              linkedToId: confirmedReq.id,
              skipDecisionOverride: true,
            });
          }
        }

        const hiOwnershipQuestionRegex =
          /((?:कंटेंट|फ़ोटो|सोर्स\s+कोड|होस्टिंग|डोमेन)[^\u0964.!?\n]{0,25}?कौन\s+(?:देगा|लेगा|करेगा)\??)/g;
        while ((m = hiOwnershipQuestionRegex.exec(s)) !== null) {
          const phrase = m[1].trim();
          addRequirement({
            description: `Unresolved ownership/responsibility question: ${phrase}`,
            category: 'content_ownership',
            classification: 'unclear',
            relStart: m.index,
            relEnd: m.index + m[0].length,
            coreDecision: 'content_owner',
            reason: 'Ownership of content, hosting, domain, or source code is explicitly undecided.',
            questionText: getClarificationQuestionTemplate('hi', 'genericClarify', phrase),
            expectedAnswer: 'choice',
            skipDecisionOverride: true,
          });
        }
      }

      if (enableHinglishRules) {
        const hinglishOwnershipOpen =
          /\b((?:content|photos?|hosting|domain|source\s+code|code)\s+(?:kaun\s+(?:dega|lega|karega|handle\s+karega)|kiska\s+hoga|baad\s+mein\s+decide\s+karenge))\b/gi;
        while ((m = hinglishOwnershipOpen.exec(s)) !== null) {
          const phrase = m[1].trim();
          addRequirement({
            description: `Unresolved Hinglish ownership question: ${phrase}`,
            category: /hosting|domain/i.test(phrase) ? 'platform' : 'content_ownership',
            classification: 'unclear',
            relStart: m.index,
            relEnd: m.index + m[0].length,
            coreDecision: /hosting|domain/i.test(phrase) ? 'platform' : 'content_owner',
            reason: 'Ownership/responsibility raised in Hinglish without a confirmed owner.',
            questionText: getClarificationQuestionTemplate(effectiveLanguage, 'genericClarify', phrase),
            expectedAnswer: 'choice',
            skipDecisionOverride: true,
          });
        }

        const hinglishClientOwns =
          /\b((?:content|photos?|logo|text)\s+(?:hum|main|client)\s+(?:denge|dega|bhejenge|bhejdunga))\b/gi;
        while ((m = hinglishClientOwns.exec(s)) !== null) {
          const phrase = m[1].trim();
          addRequirement({
            description: `Content ownership stated (Hinglish): ${phrase}`,
            category: 'content_ownership',
            classification: 'confirmed',
            relStart: m.index,
            relEnd: m.index + m[0].length,
            coreDecision: 'content_owner',
          });
        }
      }

      // -----------------------------------------------------------------------
      // 10. PLATFORMS & MEDIA CHANNELS
      // -----------------------------------------------------------------------
      const platformRegex =
        /\b(Android|iOS|WordPress|Shopify|Webflow|React(?:\s+Native)?|Flutter|Next\.js|mobile[- ]friendly|responsive|desktop\s+and\s+mobile|iPhone|Instagram|YouTube|TikTok|LinkedIn|Facebook|Shorts|Reels)\b/gi;
      while ((m = platformRegex.exec(s)) !== null) {
        addRequirement({
          description: `Platform / technical requirement: ${m[0].trim()}`,
          category: 'platform',
          classification: 'confirmed',
          relStart: m.index,
          relEnd: m.index + m[0].length,
          coreDecision: 'platform',
        });
      }

      const xPlatformRegex =
        /(?:(?:on|for|and|or|,|\/)\s+)(X)\b|\b(X)(?=\s+(?:and|or|reels?|shorts?|video|campaign|ads?|posts?|platform)\b)/g;
      while ((m = xPlatformRegex.exec(s)) !== null) {
        const sym = (m[1] || m[2] || '').trim();
        if (sym === 'X') {
          const xStart = m.index + m[0].indexOf('X');
          addRequirement({
            description: 'Platform / technical requirement: X',
            category: 'platform',
            classification: 'confirmed',
            relStart: xStart,
            relEnd: xStart + 1,
            coreDecision: 'platform',
          });
        }
      }

      // -----------------------------------------------------------------------
      // 11. CONTEXT-AWARE VAGUE TERMINOLOGY (English + Basic Hindi + Hinglish)
      // -----------------------------------------------------------------------
      const hasTimeExpr = clauseHasTimeExpression(s);

      for (const entry of vagueLexicon.en as VagueLexiconEntry[]) {
        if (hitItemCap) break;
        if (entry.attachedOnly) continue;

        const termRegex = new RegExp(`\\b${escapeRegex(entry.term)}\\b`, 'gi');
        while (!hitItemCap && (m = termRegex.exec(s)) !== null) {
          const mStart = m.index;
          const mEnd = m.index + m[0].length;
          if (clauseVagueSkipIntervals.overlaps(mStart, mEnd)) continue;
          if (sentenceHasConcreteValueForTerm(s, entry.term)) {
            continue;
          }

          const matchedWord = m[0];
          const termLower = entry.term.toLowerCase();
          if (termLower === 'good') {
            const afterGood = s.slice(mEnd, mEnd + 20);
            const beforeGood = s.slice(Math.max(0, mStart - 16), mStart);
            if (
              /^\s+(?:morning|afternoon|evening|night|day|luck|bye)\b/i.test(afterGood) ||
              /\b(?:sounds?|looks?|all)\s+$/i.test(beforeGood)
            ) {
              continue;
            }
          } else if (termLower === 'soon') {
            const beforeSoon = s.slice(Math.max(0, mStart - 28), mStart);
            if (
              /\b(?:talk|speak|chat|see\s+you|hear\s+from\s+you|back\s+to\s+you)\s+$/i.test(
                beforeSoon
              )
            ) {
              continue;
            }
          } else if (termLower === 'nice') {
            const afterNice = s.slice(mEnd, mEnd + 24);
            if (/^\s+(?:talking|speaking|chatting|meeting|working|to\s+meet|to\s+talk)\b/i.test(afterNice)) {
              continue;
            }
          }
          const negHit = findNegationCueForSpan(ctx, mStart, mEnd);

          // Speed/quality words ("fast", "quickly", "soon") are only 'deadline' when paired with
          // a time expression in the same clause; otherwise 'non_functional' (and never deadline if negated).
          const isExplicitUrgency = entry.term === 'asap' || entry.term === 'urgent';
          const isSpeedWithTime =
            (entry.term === 'quickly' || entry.term === 'fast' || entry.term === 'soon') &&
            hasTimeExpr &&
            !negHit;
          const isLaterTiming = entry.term === 'later';
          const isTimeline = !negHit && (isExplicitUrgency || isSpeedWithTime || isLaterTiming);
          const isBudget = entry.term === 'affordable';

          const req = addRequirement({
            description: negHit
              ? `Explicitly not required (${negHit.cue}): ${matchedWord}`
              : `Vague term: "${matchedWord}"`,
            category: isTimeline ? 'deadline' : isBudget ? 'budget' : 'non_functional',
            classification: negHit ? 'confirmed' : 'unclear',
            polarity: negHit ? 'exclude' : 'include',
            relStart: mStart,
            relEnd: mEnd,
            cue: negHit ? negHit.cue : undefined,
            coreDecision: isTimeline ? 'deadline' : isBudget ? 'budget' : 'scope',
            reason: negHit
              ? `Client explicitly stated this is not needed (${negHit.cue}).`
              : entry.reason,
            questionText: negHit
              ? undefined
              : makeQuestionForUnclear(entry.term, matchedWord, effectiveLanguage),
            expectedAnswer: isTimeline ? 'date' : isBudget ? 'number' : 'free_text',
            skipDecisionOverride: true,
          });

          if (req && req.polarity !== 'exclude') {
            if (/^(?:simple|minimal)$/i.test(matchedWord)) activeSimpleReqs.push(req);
            if (/^(?:asap|urgent|quickly|fast)$/i.test(matchedWord) && !ctx.conditional) {
              activeUrgentReqs.push(req);
            }
          }
        }
      }

      if (hasDevanagari) {
        for (const entry of vagueLexicon.hi as VagueLexiconEntry[]) {
          if (entry.attachedOnly) continue;
          const idx = s.indexOf(entry.term);
          if (idx !== -1) {
            if (overlapsRange(clauseVagueSkipSpans, idx, idx + entry.term.length)) continue;
            const negHit = findNegationCueForSpan(ctx, idx, idx + entry.term.length);
            const isTimeline =
              !negHit &&
              ((entry.term === 'जल्दी' && hasTimeExpr) ||
                entry.term === 'बाद में' ||
                entry.term === 'जल्द से जल्द');
            const isBudget = entry.term === 'सस्ता';
            addRequirement({
              description: negHit
                ? `Explicitly not required (${negHit.cue}): ${entry.term}`
                : `Vague term (Hindi): "${entry.term}"`,
              category: isTimeline ? 'deadline' : isBudget ? 'budget' : 'non_functional',
              classification: negHit ? 'confirmed' : 'unclear',
              polarity: negHit ? 'exclude' : 'include',
              relStart: idx,
              relEnd: idx + entry.term.length,
              cue: negHit?.cue,
              coreDecision: isTimeline ? 'deadline' : isBudget ? 'budget' : 'scope',
              reason: negHit
                ? `Client explicitly stated this is not needed (${negHit.cue}).`
                : entry.reason,
              questionText: negHit
                ? undefined
                : makeQuestionForUnclear(entry.term, entry.term, 'hi'),
              expectedAnswer: isTimeline ? 'date' : isBudget ? 'number' : 'free_text',
              skipDecisionOverride: true,
            });
          }
        }
      }

      if (enableHinglishRules) {
        const hinglishLexicon =
          (vagueLexicon as unknown as { hinglish?: VagueLexiconEntry[] }).hinglish ?? [];
        for (const entry of hinglishLexicon) {
          if (entry.attachedOnly) continue;
          const termRegex = new RegExp(`\\b${escapeRegex(entry.term)}\\b`, 'gi');
          while ((m = termRegex.exec(s)) !== null) {
            const mStart = m.index;
            const mEnd = m.index + m[0].length;
            if (overlapsRange(clauseVagueSkipSpans, mStart, mEnd)) continue;
            const negHit = findNegationCueForSpan(ctx, mStart, mEnd);
            const matchedWord = m[0];
            const isTimeline =
              !negHit &&
              (((entry.term === 'jaldi' || entry.term === 'jaldi kar dena') && hasTimeExpr) ||
                entry.term === 'baad mein' ||
                entry.term === 'dekh lenge');
            const isBudget = entry.term === 'sasta';
            const isAcceptance = entry.term === 'pasand aana chahiye';
            addRequirement({
              description: negHit
                ? `Explicitly not required (${negHit.cue}): ${matchedWord}`
                : `Vague term (Hinglish): "${matchedWord}"`,
              category: isTimeline
                ? 'deadline'
                : isBudget
                  ? 'budget'
                  : isAcceptance
                    ? 'acceptance'
                    : 'non_functional',
              classification: negHit ? 'confirmed' : 'unclear',
              polarity: negHit ? 'exclude' : 'include',
              relStart: mStart,
              relEnd: mEnd,
              cue: negHit?.cue,
              coreDecision: isTimeline
                ? 'deadline'
                : isBudget
                  ? 'budget'
                  : isAcceptance
                    ? 'acceptance'
                    : 'scope',
              reason: negHit
                ? `Client explicitly stated this is not needed (${negHit.cue}).`
                : entry.reason,
              questionText: negHit
                ? undefined
                : makeQuestionForUnclear(entry.term, matchedWord, effectiveLanguage),
              expectedAnswer: isTimeline ? 'date' : isBudget ? 'number' : 'free_text',
              skipDecisionOverride: true,
            });
          }
        }
      }

      // -----------------------------------------------------------------------
      // 11b. ANAPHORA ("it") RESOLUTION ACROSS CLAUSES OF THE SAME SENTENCE
      // ("The old site had a blog but we want to remove it." -> blog exclude;
      //  "Our current site has a blog and we want to keep it." -> blog confirmed)
      // -----------------------------------------------------------------------
      if (sentenceEntities.length > 0 && !ctx.question && !ctx.conditional && !ctx.uncertain) {
        const removeItMatch =
          !ctx.doubleNegationResolved
            ? s.match(
                /\b(remove|delete|drop|exclude|get\s+rid\s+of|disable|turn\s+off|strip\s+out|hide|skip)\s+it\b/i
              )
            : null;
        const keepItMatch =
          !removeItMatch && !ctx.negated
            ? s.match(
                /\b(keep|retain|preserve|migrate|bring\s+over|carry\s+over|include)\s+it\b/i
              )
            : null;

        if (removeItMatch || keepItMatch) {
          const target = sentenceEntities[sentenceEntities.length - 1];
          const sentenceVer = verifyQuoteFast(sentence.text);
          const resolvedQuote = sentenceVer.matchedText ?? sentence.text;

          if (removeItMatch) {
            target.req.polarity = 'exclude';
            target.req.classification = 'confirmed';
            target.req.cue = removeItMatch[0];
            target.req.description = `Explicitly not required (${removeItMatch[1].toLowerCase()}): ${target.noun}`;
            target.req.reason = `Client explicitly stated to ${removeItMatch[1].toLowerCase()} this existing item.`;
          } else if (keepItMatch) {
            target.req.polarity = 'include';
            target.req.classification = 'confirmed';
            target.req.cue = keepItMatch[0];
            if (/^Existing\b/i.test(target.req.description)) {
              target.req.description = `Keep existing item: ${target.noun}`;
            }
            target.req.reason = 'Client explicitly stated to keep this existing item.';
          }

          target.req.quote = resolvedQuote;
          target.req.start = sentenceVer.start;
          target.req.end = sentenceVer.end;
          target.req.verification = sentenceVer.status;
          target.req.multipleMatches = sentenceVer.multipleMatches;

          if (target.req.questionId) {
            const qIdx = questions.findIndex((q) => q.id === target.req.questionId);
            if (qIdx !== -1) questions.splice(qIdx, 1);
            target.req.questionId = undefined;
          }
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 12. CONTRADICTION DETECTOR (Flags for human review, never conclusions)
  // -------------------------------------------------------------------------
  let contradictionCounter = 1;

  // Contradiction A: "simple" / "minimal" combined with 10+ active non-excluded features
  const simpleReq = activeSimpleReqs[0];
  if (simpleReq && foundFeaturesCount.length >= 10) {
    const bigFeatureQuote = foundFeaturesCount[0];
    const vB = verifyQuoteFast(bigFeatureQuote);
    contradictions.push({
      id: `c${contradictionCounter++}`,
      quoteA: simpleReq.quote ?? 'simple',
      startA: simpleReq.start,
      endA: simpleReq.end,
      verificationA: simpleReq.verification,
      quoteB: vB.matchedText ?? bigFeatureQuote,
      startB: vB.start,
      endB: vB.end,
      verificationB: vB.status,
      note: 'The request describes the project as simple/minimal while also requesting 10 or more features. Clarify which features belong in version 1.',
      source: 'rules',
    });
  }

  // Contradiction B: "ASAP" / "quickly" with large scope (5+ features) and no concrete date
  const urgentReq = activeUrgentReqs[0];
  const hasConcreteDeadline = requirements.some(
    (r) => r.polarity !== 'exclude' && r.category === 'deadline' && r.classification === 'confirmed'
  );
  if (urgentReq && foundFeaturesCount.length >= 5 && !hasConcreteDeadline) {
    const featSample = foundFeaturesCount[0];
    const vB = verifyQuoteFast(featSample);
    contradictions.push({
      id: `c${contradictionCounter++}`,
      quoteA: urgentReq.quote ?? 'quickly',
      startA: urgentReq.start,
      endA: urgentReq.end,
      verificationA: urgentReq.verification,
      quoteB: vB.matchedText ?? featSample,
      startB: vB.start,
      endB: vB.end,
      verificationB: vB.status,
      note: 'Urgent timeline wording appears alongside a broad feature scope without a concrete target date. Confirm milestone phasing.',
      source: 'rules',
    });
  }

  // Contradiction C: Two different dates in the same request
  const uniqueDates = Array.from(new Map(foundDeadlines.map((d) => [d.text, d])).values());
  if (uniqueDates.length >= 2) {
    const vA = verifyQuoteFast(uniqueDates[0].quote);
    const vB = verifyQuoteFast(uniqueDates[1].quote);
    contradictions.push({
      id: `c${contradictionCounter++}`,
      quoteA: vA.matchedText ?? uniqueDates[0].quote,
      startA: vA.start,
      endA: vA.end,
      verificationA: vA.status,
      quoteB: vB.matchedText ?? uniqueDates[1].quote,
      startB: vB.start,
      endB: vB.end,
      verificationB: vB.status,
      note: 'Multiple different dates appear in the request. Confirm which date is the final delivery deadline versus an interim milestone.',
      source: 'rules',
    });
  }

  // Contradiction C2: "ASAP" / "urgent" together with a single target date more than 60 days away
  if (urgentReq && uniqueDates.length === 1) {
    const targetEntry = uniqueDates[0];
    const anchorNow = new Date();
    const targetMs = parseTargetDateMs(targetEntry.quote, anchorNow);
    if (targetMs !== null) {
      const daysAway = (targetMs - anchorNow.getTime()) / 86_400_000;
      if (daysAway > 60) {
        const vB = verifyQuoteFast(targetEntry.quote);
        contradictions.push({
          id: `c${contradictionCounter++}`,
          quoteA: urgentReq.quote ?? 'ASAP',
          startA: urgentReq.start,
          endA: urgentReq.end,
          verificationA: urgentReq.verification,
          quoteB: vB.matchedText ?? targetEntry.quote,
          startB: vB.start,
          endB: vB.end,
          verificationB: vB.status,
          note: 'Urgent wording ("ASAP"/"urgent") appears alongside a delivery date more than 60 days away. Clarify the expected priority and kickoff timeline.',
          source: 'rules',
        });
      }
    }
  }

  // Contradiction D: Both "no budget limit" or "flexible budget" and a stated fixed numeric budget
  const noLimitEntry = foundBudgets.find((b) => b.isNoLimit);
  const flexibleBudgetEntry = foundBudgets.find((b) => b.isFlexible);
  const fixedBudgetEntry = foundBudgets.find((b) => !b.isNoLimit && !b.isHedged && !b.isFlexible);
  if ((noLimitEntry || flexibleBudgetEntry) && fixedBudgetEntry) {
    const openEntry = (flexibleBudgetEntry ?? noLimitEntry)!;
    const vA = verifyQuoteFast(openEntry.quote);
    const vB = verifyQuoteFast(fixedBudgetEntry.quote);
    contradictions.push({
      id: `c${contradictionCounter++}`,
      quoteA: vA.matchedText ?? openEntry.quote,
      startA: vA.start,
      endA: vA.end,
      verificationA: vA.status,
      quoteB: vB.matchedText ?? fixedBudgetEntry.quote,
      startB: vB.start,
      endB: vB.end,
      verificationB: vB.status,
      note: 'Both an open/flexible budget statement and a fixed budget figure were mentioned. Clarify the actual budget cap.',
      source: 'rules',
    });
  }

  // Contradiction E: "unlimited revisions" together with a fixed price / budget
  const fixedPriceQuote = fixedBudgetEntry?.quote ?? fixedPriceClauseQuote ?? null;
  if (unlimitedRevisionQuotes.length > 0 && fixedPriceQuote) {
    const vA = verifyQuoteFast(unlimitedRevisionQuotes[0]);
    const vB = verifyQuoteFast(fixedPriceQuote);
    contradictions.push({
      id: `c${contradictionCounter++}`,
      quoteA: vA.matchedText ?? unlimitedRevisionQuotes[0],
      startA: vA.start,
      endA: vA.end,
      verificationA: vA.status,
      quoteB: vB.matchedText ?? fixedPriceQuote,
      startB: vB.start,
      endB: vB.end,
      verificationB: vB.status,
      note: 'Unlimited revisions paired with a fixed price creates unbounded scope risk. Define a finite revision round allowance.',
      source: 'rules',
    });
  }

  return {
    requirements,
    questions,
    contradictions,
    truncated: hitItemCap ? true : undefined,
    truncationNotice: hitItemCap ? TRUNCATION_NOTICE : undefined,
    languageNote,
    detectedLanguage: detection,
  };
}
