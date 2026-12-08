import type {
  AnalysisLanguage,
  Category,
  Contradiction,
  CoreDecision,
  ProjectType,
  Question,
  Requirement,
} from './types';
import vagueLexicon from './vagueLexicon.json';
import { normalise, verifyQuote } from './verify';

interface SentenceSpan {
  text: string;
  start: number;
  end: number;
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
  languageNote?: string;
}

const HEDGE_WORDS_PATTERN =
  '(?:\\b(?:around|about|approximately|roughly|nearly|almost|up\\s+to|maybe|circa)\\b|~)';

const NUMBER_WORDS_TO_20 =
  'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty';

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

function splitSentencesWithOffsets(text: string): SentenceSpan[] {
  const spans: SentenceSpan[] = [];
  // Split on English/Devanagari/Arabic sentence terminators or newlines while keeping offsets
  const regex = /[^.!?\u0964\u061F\n]+(?:[.!?\u0964\u061F]+)?/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const raw = match[0];
    const leadTrim = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (trimmed.length > 0) {
      const start = match.index + leadTrim;
      spans.push({
        text: trimmed,
        start,
        end: start + trimmed.length,
      });
    }
  }
  return spans;
}

function sentenceHasConcreteValueForTerm(sentence: string, term: string): boolean {
  const lower = sentence.toLowerCase();
  const escaped = term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Explicit specification pattern: "fast: loads under 2 seconds", "simple (3 screens)", "fast - under 500ms"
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
  // Keep skipping "simple" / "minimal" when the same sentence provides a concrete screen/page/section count
  // (e.g. "Keep the design simple with 3 screens.") so clients are not asked twice for a boundary already stated.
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

  // Explicit ISO date yyyy-mm-dd
  const iso = lower.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) {
    const dt = Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return Number.isNaN(dt) ? null : dt;
  }

  // Day Month [Year]
  const dmy = lower.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:,?\s*(\d{4}))?\b/
  );
  if (dmy) {
    const day = Number(dmy[1]);
    const month = MONTH_INDEX[dmy[2]];
    const year = dmy[3] ? Number(dmy[3]) : null;
    return resolveCandidateDateMs(day, month, year, anchorDate);
  }

  // Month Day [Year]
  const mdy = lower.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?\b/
  );
  if (mdy) {
    const month = MONTH_INDEX[mdy[1]];
    const day = Number(mdy[2]);
    const year = mdy[3] ? Number(mdy[3]) : null;
    return resolveCandidateDateMs(day, month, year, anchorDate);
  }

  // Relative duration in days/weeks/months ("within 90 days", "in 3 months")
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

function makeQuestionForUnclear(term: string, quote: string, _language: AnalysisLanguage): string {
  const t = term.toLowerCase();
  if (t === 'quickly' || t === 'fast' || t === 'asap' || t === 'urgent' || t === 'soon' || t === 'जल्दी') {
    return `You mentioned "${quote}" — what exact target date or performance benchmark should we plan for?`;
  }
  if (t === 'later' || t === 'upcoming' || t === 'बाद में') {
    return `You mentioned "${quote}" — by what exact calendar date should we align on this milestone?`;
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
    t === 'क्लीन'
  ) {
    return `Could you share 2–3 visual references or examples that show what "${quote}" means to you?`;
  }
  if (t === 'simple' || t === 'minimal' || t === 'सरल') {
    return `To keep "${quote}" concrete, how many pages, screens, or core features should be included in version 1?`;
  }
  if (t === 'secure') {
    return `You asked for "${quote}" — what concrete authentication, compliance, or security standards are required?`;
  }
  if (t === 'affordable' || t === 'सस्ता') {
    return `You mentioned "${quote}" — what specific budget range are you targeting?`;
  }
  return `Could you clarify the specific requirements or measurable criteria behind "${quote}"?`;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function overlapsRange(
  ranges: Array<{ start: number; end: number }>,
  start: number,
  end: number
): boolean {
  return ranges.some((r) => Math.max(r.start, start) < Math.min(r.end, end));
}

/**
 * Deterministic, browser-first rule engine.
 * Executes 100% locally with zero network calls and no AI dependency.
 * Every extracted requirement with a quote is verified through `verifyQuote`.
 */
export function runRuleBasedAnalysis(
  originalText: string,
  _projectType: ProjectType,
  sourceLanguage: AnalysisLanguage = 'en'
): RuleEngineOutput {
  const requirements: Requirement[] = [];
  const questions: Question[] = [];
  const contradictions: Contradiction[] = [];

  if (!originalText || !originalText.trim()) {
    return { requirements, questions, contradictions };
  }

  let reqCounter = 1;
  let qCounter = 1;
  const seenKeys = new Set<string>();

  const addRequirement = (params: {
    description: string;
    category: Category;
    classification: 'confirmed' | 'unclear';
    quote: string;
    coreDecision?: CoreDecision;
    reason?: string;
    questionText?: string;
    expectedAnswer?: Question['expectedAnswer'];
    linkedToId?: string;
  }): Requirement | null => {
    const cleanQuote = params.quote.trim();
    if (!cleanQuote) return null;

    const dedupeKey = `${params.classification}:${params.category}:${normalise(cleanQuote)}`;
    if (seenKeys.has(dedupeKey)) return null;

    const verification = verifyQuote(originalText, cleanQuote);
    // Strict central rule: only verified items may be Confirmed
    const finalClassification =
      params.classification === 'confirmed' && verification.status !== 'verified'
        ? 'unclear'
        : params.classification;

    const id = `r${reqCounter++}`;
    let questionId: string | undefined;

    if (finalClassification === 'unclear' && params.questionText) {
      questionId = `q_rule_${qCounter++}`;
      questions.push({
        id: questionId,
        text: params.questionText,
        priority:
          params.coreDecision === 'deadline' ||
          params.coreDecision === 'budget' ||
          params.coreDecision === 'scope'
            ? 'important'
            : 'optional',
        relatedRequirementId: id,
        coreDecision: params.coreDecision,
        reason: params.reason ?? 'Clarifies ambiguous client wording before work begins.',
        expectedAnswer: params.expectedAnswer ?? 'free_text',
        status: 'open',
        source: 'rules',
        defaultTemplate: params.questionText,
      });
    }

    const req: Requirement = {
      id,
      description: params.description,
      category: params.category,
      classification: finalClassification,
      quote: verification.matchedText ?? cleanQuote,
      start: verification.start,
      end: verification.end,
      verification: verification.status,
      multipleMatches: verification.multipleMatches,
      diff: verification.diff,
      matchedSourceSnippet: verification.matchedText,
      similarity: verification.similarity,
      userApproved: false,
      source: 'rules',
      coreDecision: params.coreDecision,
      reason: params.reason,
      questionId,
      linkedToId: params.linkedToId,
      originalLanguage: sourceLanguage,
    };

    seenKeys.add(dedupeKey);
    requirements.push(req);
    return req;
  };

  const sentences = splitSentencesWithOffsets(originalText);

  // Detect whether text contains Devanagari characters (handles Hindi or mixed Hindi-English)
  const hasDevanagari = /[\u0900-\u097F]/.test(originalText);
  const hasLatin = /[A-Za-z]/.test(originalText);

  let languageNote: string | undefined;
  if (sourceLanguage === 'hi' || (hasDevanagari && sourceLanguage === 'en')) {
    languageNote =
      'Hindi rule-based extraction is basic (dates, vague terms, ownership, and key deliverables). Enable optional AI assist for deeper multilingual interpretation.';
  } else if (sourceLanguage !== 'en' && !hasLatin) {
    languageNote =
      'Deterministic rule extraction currently has full coverage for English and basic coverage for Hindi. For this language, enable optional AI assist or add items manually; original quotes remain preserved verbatim.';
  }

  const foundDeadlines: Array<{ quote: string; text: string; isConfirmed: boolean }> = [];
  const foundBudgets: Array<{ quote: string; isNoLimit: boolean; isHedged: boolean; isFlexible: boolean }> = [];
  const foundFeaturesCount: string[] = [];
  const unlimitedRevisionQuotes: string[] = [];

  for (const sentence of sentences) {
    const s = sentence.text;
    let m: RegExpExecArray | null;

    // -----------------------------------------------------------------------
    // 1. QUANTITIES & EXPLICIT DELIVERABLES (English & Mixed)
    // -----------------------------------------------------------------------
    const qtyDeliverableSpans: Array<{ start: number; end: number }> = [];
    const qtyDeliverableRegex = new RegExp(
      `\\b(\\d+|${NUMBER_WORDS_TO_20})\\s*[- ]?\\s*(page|pages|screen|screens|section|sections)\\s+([a-z0-9\\- ]{0,30}?\\b(?:website|web\\s*site|site|portfolio(?:\\s+site)?|landing\\s+page|web\\s+app|mobile\\s+app|app|application|online\\s+store|store|shop|portal))\\b`,
      'gi'
    );
    let matchedSpecificDeliverable = false;

    while ((m = qtyDeliverableRegex.exec(s)) !== null) {
      matchedSpecificDeliverable = true;
      qtyDeliverableSpans.push({ start: m.index, end: m.index + m[0].length });
      addRequirement({
        description: `Deliverable: ${m[0].trim()}`,
        category: 'deliverable',
        classification: 'confirmed',
        quote: m[0].trim(),
        coreDecision: 'scope',
      });
    }

    if (!matchedSpecificDeliverable) {
      // Verb + deliverable (supports full set of deliverable verbs & nouns;
      // trailing timeline words like ASAP are NOT captured unless followed by "for my/our/a/the <target>")
      const deliverableVerbs =
        '(?:build|create|design|redesign|revamp|refresh|develop|make|need|want|produce|edit|write|shoot|record|set\\s+up|fix|looking\\s+for)';
      const deliverableNouns =
        '(?:landing\\s+page|mobile\\s+app(?:lication)?|web\\s+app(?:lication)?|online\\s+store|brand\\s+identity|portfolio(?:\\s+(?:website|site))?|e-commerce(?:\\s+(?:site|store))?|website|web\\s*site|site|app|shop|logo|brochure|poster|flyer|video|reel|animation|ad|campaign|report|proposal|dashboard|newsletter|presentation|deck)';
      const deliverableRegex = new RegExp(
        `\\b${deliverableVerbs}\\b[^.!?\\n]{0,45}?\\b(${deliverableNouns})\\b(?:(?:\\s+(?:quickly|fast|asap|soon))?\\s+for\\s+(?:my|our|a|the)\\s+(?!upcoming\\b)[a-z0-9][a-z0-9 '&-]{1,30})?`,
        'gi'
      );

      while ((m = deliverableRegex.exec(s)) !== null) {
        const fullPhrase = m[0].trim();
        const noun = m[1].trim();
        const forMatch = fullPhrase.match(/\bfor\s+(?:my|our|a|the)\s+([a-z0-9][a-z0-9 '&-]{1,30})$/i);
        const desc = forMatch
          ? `Deliverable: ${forMatch[1].trim()} ${noun}`
          : `Deliverable: ${noun}`;
        addRequirement({
          description: desc,
          category: 'deliverable',
          classification: 'confirmed',
          quote: fullPhrase,
          coreDecision: 'scope',
        });
      }
    }

    // Standalone "Website चाहिए" (Mixed Hindi-English)
    const mixedDeliverableRegex =
      /\b(website|app|logo|video|landing\s+page)\s+(?:चाहिए|बनानी\s+है|बनवाना\s+है)/gi;
    while ((m = mixedDeliverableRegex.exec(s)) !== null) {
      addRequirement({
        description: `Deliverable: ${m[1].trim()}`,
        category: 'deliverable',
        classification: 'confirmed',
        quote: m[0].trim(),
        coreDecision: 'scope',
      });
    }

    // Hindi deliverables: "बेकरी के लिए ... वेबसाइट" or "वेबसाइट ... चाहिए"
    if (hasDevanagari) {
      const hiDeliverableRegex =
        /([^\u0964.!?\n]{0,35}?(?:वेबसाइट|ऐप|लोगो|वीडियो)[^\u0964.!?\n]{0,20}?(?:चाहिए|बनाना|बनानी|बनवाना))/g;
      while ((m = hiDeliverableRegex.exec(s)) !== null) {
        const phrase = m[1].trim();
        const hasBakery = /बेकरी/.test(phrase);
        addRequirement({
          description: hasBakery
            ? 'Deliverable: Bakery website (वेबसाइट)'
            : `Deliverable mentioned in Hindi: ${phrase}`,
          category: 'deliverable',
          classification: 'confirmed',
          quote: phrase,
          coreDecision: 'scope',
        });
      }
    }

    // -----------------------------------------------------------------------
    // 2. QUANTITIES (hedged -> UNCLEAR, vague -> UNCLEAR, exact -> CONFIRMED)
    // -----------------------------------------------------------------------
    const qtyUnitPattern =
      '(concepts?|screens?|pages?|variations?|drafts?|posts?|options?|logos?|videos?|banners?)';

    const hedgedQtySpans: Array<{ start: number; end: number }> = [];
    const hedgedQtyRegex = new RegExp(
      `(${HEDGE_WORDS_PATTERN}\\s*(?:\\d+|${NUMBER_WORDS_TO_20})\\s*[- ]?\\s*${qtyUnitPattern})\\b`,
      'gi'
    );
    while ((m = hedgedQtyRegex.exec(s)) !== null) {
      const phrase = m[1].trim();
      const spanStart = m.index;
      const spanEnd = m.index + m[0].length;
      if (overlapsRange(qtyDeliverableSpans, spanStart, spanEnd)) continue;
      hedgedQtySpans.push({ start: spanStart, end: spanEnd });
      addRequirement({
        description: `Approximate quantity: ${phrase}`,
        category: 'deliverable',
        classification: 'unclear',
        quote: phrase,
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
    while ((m = exactQtyRegex.exec(s)) !== null) {
      const spanStart = m.index;
      const spanEnd = m.index + m[0].length;
      if (
        overlapsRange(qtyDeliverableSpans, spanStart, spanEnd) ||
        overlapsRange(hedgedQtySpans, spanStart, spanEnd)
      ) {
        continue;
      }
      const phrase = m[1].trim();
      addRequirement({
        description: `Quantity: ${phrase}`,
        category: 'deliverable',
        classification: 'confirmed',
        quote: phrase,
        coreDecision: 'scope',
      });
    }

    const vagueQtyRegex = new RegExp(
      `\\b((?:a\\s+few|several|some|many)\\s+${qtyUnitPattern})\\b`,
      'gi'
    );
    while ((m = vagueQtyRegex.exec(s)) !== null) {
      const phrase = m[1].trim();
      addRequirement({
        description: `Unquantified scope quantity: ${phrase}`,
        category: 'deliverable',
        classification: 'unclear',
        quote: phrase,
        coreDecision: 'scope',
        reason: 'Vague quantity ("a few", "several", "some", "many") with no exact number.',
        questionText: `You mentioned "${phrase}" — could you confirm the exact number needed?`,
        expectedAnswer: 'number',
      });
    }

    // Revisions
    const revRegex =
      /\b(\d+|unlimited|two|three|four|five|one)\s+(?:rounds?\s+of\s+)?(revisions?|changes?|edits?)\b/gi;
    while ((m = revRegex.exec(s)) !== null) {
      const isUnlimited = m[1].toLowerCase() === 'unlimited';
      const phrase = m[0].trim();
      addRequirement({
        description: isUnlimited
          ? 'Client requested unlimited revisions (scope risk — clarify limits)'
          : `Revision allowance: ${phrase}`,
        category: 'revision',
        classification: isUnlimited ? 'unclear' : 'confirmed',
        quote: phrase,
        coreDecision: 'acceptance',
        reason: isUnlimited
          ? 'Unlimited revisions create unbounded scope and timeline risk.'
          : undefined,
        questionText: isUnlimited
          ? 'Instead of unlimited revisions, would you accept a defined number of revision rounds (for example 2 or 3) per milestone?'
          : undefined,
        expectedAnswer: 'number',
      });
      if (isUnlimited) {
        unlimitedRevisionQuotes.push(phrase);
      }
    }

    const numFeaturesRegex = /\b(\d+)\s+(?:advanced\s+|custom\s+|extra\s+)?(features?|modules?|integrations?)\b/gi;
    while ((m = numFeaturesRegex.exec(s)) !== null) {
      const count = parseInt(m[1], 10);
      addRequirement({
        description: `Quantity mentioned: ${m[0].trim()} (individual items not yet enumerated)`,
        category: 'feature',
        classification: 'unclear',
        quote: m[0].trim(),
        coreDecision: 'features',
        reason: 'A count of features was stated, but each feature needs explicit definition.',
        questionText: `You mentioned "${m[0].trim()}" — could you list each specific feature required?`,
        expectedAnswer: 'free_text',
      });
      if (count >= 10) {
        for (let k = 0; k < count; k++) foundFeaturesCount.push(m[0].trim());
      }
    }

    // -----------------------------------------------------------------------
    // 3. FLEXIBILITY WORDS ATTACHED TO BUDGET, DEADLINE, SCOPE OR PLATFORM
    // -----------------------------------------------------------------------
    const flexWordPattern = '(?:flexible|negotiable|open\\s+to\\s+suggestions|not\\s+sure\\s+yet|tbd|depends)';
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

    for (const grp of domainGroups) {
      const flexPatterns = [
        new RegExp(`\\b(${grp.nounPattern}(?:\\s+(?:is|are|remains?|seems?|:))?\\s+${flexWordPattern})\\b`, 'gi'),
        new RegExp(`\\b(${flexWordPattern}\\s+(?:on\\s+(?:the\\s+)?)?${grp.nounPattern})\\b`, 'gi'),
      ];
      for (const fp of flexPatterns) {
        while ((m = fp.exec(s)) !== null) {
          const phrase = m[1].trim();
          addRequirement({
            description: `${grp.label} is open / flexible: ${phrase}`,
            category: grp.category,
            classification: 'unclear',
            quote: phrase,
            coreDecision: grp.coreDecision,
            reason: `${grp.label} is marked flexible or undecided with no confirmed target.`,
            questionText: `You noted "${phrase}" — can we define an expected target or baseline before starting?`,
            expectedAnswer: grp.expectedAnswer,
          });
          if (grp.isBudget) {
            foundBudgets.push({ quote: phrase, isNoLimit: false, isHedged: false, isFlexible: true });
          }
        }
      }
    }

    // -----------------------------------------------------------------------
    // 4. FEATURES (English + Hindi)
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
      'dashboard',
      'cms',
      'search bar',
      'live chat',
      'chat',
      'push notifications',
      'notifications',
      'newsletter',
      'gallery',
      'menu',
      'analytics',
      'seo',
      'multilingual',
      'dark mode',
      'pdf export',
      'calendar sync',
    ];

    for (const feat of featureTerms) {
      const featRegex = new RegExp(`\\b${escapeRegex(feat)}\\b`, 'gi');
      while ((m = featRegex.exec(s)) !== null) {
        if (
          feat === 'payment' &&
          /\b(payment gateway|online payments|payments)\b/i.test(s)
        ) {
          continue;
        }
        if (feat === 'booking' && /\b(booking system|appointment booking)\b/i.test(s)) {
          continue;
        }
        if (feat === 'dashboard' && /\badmin dashboard\b/i.test(s)) {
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

        const isIntegration = [
          'payment gateway',
          'online payments',
          'payments',
          'payment',
          'analytics',
          'calendar sync',
        ].includes(feat);
        addRequirement({
          description: `Feature requested: ${m[0].trim()}`,
          category: isIntegration ? 'integration' : 'feature',
          classification: 'confirmed',
          quote: m[0].trim(),
          coreDecision: isIntegration ? 'integrations' : 'features',
        });
        foundFeaturesCount.push(m[0].trim());
      }
    }

    if (hasDevanagari) {
      const hiFeatures = [
        { pattern: /ऑनलाइन\s+ऑर्डरिंग/g, desc: 'Feature requested: Online ordering (ऑनलाइन ऑर्डरिंग)' },
        { pattern: /ऑनलाइन\s+पेमेंट/g, desc: 'Feature requested: Online payment (ऑनलाइन पेमेंट)' },
        { pattern: /कॉन्टैक्ट\s+फॉर्म/g, desc: 'Feature requested: Contact form (कॉन्टैक्ट फॉर्म)' },
        { pattern: /लॉगिन/g, desc: 'Feature requested: User login (लॉगिन)' },
        { pattern: /बुकिंग/g, desc: 'Feature requested: Booking (बुकिंग)' },
      ];
      for (const hf of hiFeatures) {
        while ((m = hf.pattern.exec(s)) !== null) {
          addRequirement({
            description: hf.desc,
            category: 'feature',
            classification: 'confirmed',
            quote: m[0].trim(),
            coreDecision: 'features',
          });
          foundFeaturesCount.push(m[0].trim());
        }
      }
    }

    // -----------------------------------------------------------------------
    // 5. MEASURABLE NON-FUNCTIONAL REQUIREMENTS (before media duration check)
    // -----------------------------------------------------------------------
    const nfrSpans: Array<{ start: number; end: number }> = [];
    const nfrPatterns: Array<{ regex: RegExp; label: string }> = [
      {
        regex: /\b(?:loads?|loading|renders?|responds?|runs?)\s+(?:in\s+)?(?:under|within|less\s+than|<)\s+\d+(?:\.\d+)?\s*(?:ms|milliseconds?|seconds?|secs?|s)\b/gi,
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
        regex: /\b(?:supports?|handles?|up\s+to)\s+\d[\d,]*\+?\s*(?:concurrent\s+)?(?:users?|visitors?|requests?(?:\/s|s)?)\b/gi,
        label: 'Capacity requirement',
      },
      {
        regex: /\bworks?\s+offline\b/gi,
        label: 'Offline capability',
      },
      {
        regex: /\b(?:WCAG\s+(?:2\.[012]\s+)?(?:A|AA|AAA)|GDPR\s+compliant|HIPAA\s+compliant|SOC\s*2(?:\s+Type\s+(?:I|II|1|2))?|ISO\s*27001)\b/gi,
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
          quote: phrase,
          coreDecision: 'scope',
        });
      }
    }

    // -----------------------------------------------------------------------
    // 6. MEDIA SPECS (Durations, Aspect Ratios, Platforms)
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
        quote: phrase,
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
      // Skip if immediately preceded by performance/latency phrasing ("within 3 seconds", "under 2 seconds")
      const before = s.slice(Math.max(0, start - 20), start);
      if (/\b(?:loads?|under|within|less\s+than)\s*$/i.test(before)) continue;
      const phrase = m[1].trim();
      addRequirement({
        description: `Media duration: ${phrase}`,
        category: 'constraint',
        classification: 'confirmed',
        quote: phrase,
        coreDecision: 'scope',
      });
    }

    // Aspect ratios: 9:16, 16:9, 1:1, square, vertical
    const ratioRegex = /\b(?:9:16|16:9|1:1)\b|\b(?:square|vertical)\b(?=\s+(?:format|video|reel|short|ad|post|posts|aspect|ratio|layout)|(?<=(?:in|format|ratio|aspect)\s+(?:square|vertical)))/gi;
    while ((m = ratioRegex.exec(s)) !== null) {
      addRequirement({
        description: `Aspect ratio: ${m[0].trim()}`,
        category: 'constraint',
        classification: 'confirmed',
        quote: m[0].trim(),
        coreDecision: 'scope',
      });
    }
    // Also detect lowercase standalone "square" / "vertical" when comma/list paired in media sentences
    const simpleAspectRegex = /\b(square|vertical)\b/g;
    if (/\b(?:video|reel|reels|short|shorts|instagram|youtube|tiktok|aspect|format|9:16|16:9|1:1)\b/i.test(s)) {
      while ((m = simpleAspectRegex.exec(s)) !== null) {
        addRequirement({
          description: `Aspect ratio: ${m[1]}`,
          category: 'constraint',
          classification: 'confirmed',
          quote: m[1],
          coreDecision: 'scope',
        });
      }
    }

    // -----------------------------------------------------------------------
    // 7. DATES & DEADLINES (Hedged -> UNCLEAR, Relative/Event -> UNCLEAR, Concrete -> CONFIRMED)
    // -----------------------------------------------------------------------
    const hedgedDateSpans: Array<{ start: number; end: number }> = [];
    const hedgedDatePatterns = [
      new RegExp(
        `(${HEDGE_WORDS_PATTERN}\\s+(?:\\d{1,2}(?:st|nd|rd|th)?\\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?:\\s+\\d{4})?|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*\\d{4})?|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?|\\d+\\s+(?:days?|weeks?|months?)|next\\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|week|month)))`,
        'gi'
      ),
    ];
    for (const hdp of hedgedDatePatterns) {
      while ((m = hdp.exec(s)) !== null) {
        const phrase = m[1].trim();
        hedgedDateSpans.push({ start: m.index, end: m.index + m[0].length });
        addRequirement({
          description: `Approximate deadline: ${phrase}`,
          category: 'deadline',
          classification: 'unclear',
          quote: phrase,
          coreDecision: 'deadline',
          reason: 'approximate, exact value not confirmed',
          questionText: `You mentioned "${phrase}" — what exact calendar deadline should we lock in?`,
          expectedAnswer: 'date',
        });
        foundDeadlines.push({ quote: phrase, text: normalise(phrase), isConfirmed: false });
      }
    }

    // Event-based and relative deadlines -> UNCLEAR ("event-relative or relative date, no calendar date given")
    const eventRelativeDeadlines: RegExp[] = [
      /\b(?:before|after|by|until)\s+(?:Diwali|Christmas|Easter|Eid|Holi|Thanksgiving|New\s+Year(?:'s)?|the\s+holidays?|the\s+launch|launch|the\s+event|the\s+conference)\b/gi,
      /\b(?:by\s+(?:the\s+)?)?end\s+of\s+(?:the\s+|this\s+)?(?:week|month|quarter|year)\b/gi,
      /\b(?:next|this)\s+(?:week|month|quarter|year|spring|summer|autumn|fall|winter|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/gi,
      /\b(?:by|before|until)\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b(?!\s*,?\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|\d))/gi,
      /\bwhen\s+you\s+can\b/gi,
    ];
    const relativeDeadlineSpans: Array<{ start: number; end: number }> = [];
    for (const erp of eventRelativeDeadlines) {
      while ((m = erp.exec(s)) !== null) {
        const start = m.index;
        const end = m.index + m[0].length;
        if (overlapsRange(hedgedDateSpans, start, end)) continue;
        const phrase = m[0].trim();
        relativeDeadlineSpans.push({ start, end });
        addRequirement({
          description: `Relative or event-based deadline: ${phrase}`,
          category: 'deadline',
          classification: 'unclear',
          quote: phrase,
          coreDecision: 'deadline',
          reason: 'event-relative or relative date, no calendar date given',
          questionText: `You mentioned "${phrase}" — what exact calendar date should we lock in as the deadline?`,
          expectedAnswer: 'date',
        });
        foundDeadlines.push({ quote: phrase, text: normalise(phrase), isConfirmed: false });
      }
    }

    const concreteDatePatterns = [
      /\b(?:by|before|on|deadline(?:\s+is)?|due(?:\s+on)?|launch(?:\s+by)?)\s+(\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?:\s+\d{4})?)/gi,
      /\b(?:by|before|on|deadline(?:\s+is)?|due(?:\s+on)?|launch(?:\s+by)?)\s+((?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s*\d{4})?)/gi,
      /\b(?:by|before|on|deadline(?:\s+is)?)\s+(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/gi,
      /\bwithin\s+(\d+\s+(?:days?|weeks?|months?))\b/gi,
    ];

    for (const dp of concreteDatePatterns) {
      while ((m = dp.exec(s)) !== null) {
        const start = m.index;
        const end = m.index + m[0].length;
        if (
          overlapsRange(hedgedDateSpans, start, end) ||
          overlapsRange(relativeDeadlineSpans, start, end)
        ) {
          continue;
        }
        // Also ensure no hedge word immediately precedes the matched date keyword
        const pre = s.slice(Math.max(0, start - 22), start);
        if (new RegExp(`${HEDGE_WORDS_PATTERN}\\s*$`, 'i').test(pre)) {
          continue;
        }
        const phrase = m[0].trim();
        addRequirement({
          description: `Target deadline: ${phrase}`,
          category: 'deadline',
          classification: 'confirmed',
          quote: phrase,
          coreDecision: 'deadline',
          expectedAnswer: 'date',
        });
        foundDeadlines.push({ quote: phrase, text: normalise(phrase), isConfirmed: true });
      }
    }

    // -----------------------------------------------------------------------
    // 8. BUDGET REFERENCES (No-limit -> UNCLEAR, Hedged -> UNCLEAR, Exact -> CONFIRMED)
    // -----------------------------------------------------------------------
    const noBudgetLimitRegex = /\b(no\s+budget\s+limit|unlimited\s+budget|budget\s+is\s+not\s+an\s+issue)\b/gi;
    while ((m = noBudgetLimitRegex.exec(s)) !== null) {
      const phrase = m[0].trim();
      addRequirement({
        description: `Budget statement: ${phrase} (confirm expected ceiling)`,
        category: 'budget',
        classification: 'unclear',
        quote: phrase,
        coreDecision: 'budget',
        reason: 'Open-ended budget wording still benefits from a target estimate range.',
        questionText: `You noted "${phrase}" — is there a comfortable target range we should align our proposal with?`,
        expectedAnswer: 'number',
      });
      foundBudgets.push({ quote: phrase, isNoLimit: true, isHedged: false, isFlexible: false });
    }

    const hedgedBudgetSpans: Array<{ start: number; end: number }> = [];
    const hedgedBudgetRegex = new RegExp(
      `(${HEDGE_WORDS_PATTERN}\\s*(?:(?:\\$|₹|€|£)\\s*\\d+(?:,\\d{3})*(?:\\.\\d{1,2})?(?:\\s*[kKmM])?|\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*(?:lakh|lakhs|crore|usd|inr|eur|gbp|dollars?|rupees?)))`,
      'gi'
    );
    while ((m = hedgedBudgetRegex.exec(s)) !== null) {
      const phrase = m[1].trim();
      hedgedBudgetSpans.push({ start: m.index, end: m.index + m[0].length });
      addRequirement({
        description: `Approximate budget reference: ${phrase}`,
        category: 'budget',
        classification: 'unclear',
        quote: phrase,
        coreDecision: 'budget',
        reason: 'approximate, exact value not confirmed',
        questionText: `You mentioned "${phrase}" — what exact budget or ceiling should we plan around?`,
        expectedAnswer: 'number',
      });
      foundBudgets.push({ quote: phrase, isNoLimit: false, isHedged: true, isFlexible: false });
    }

    const exactBudgetRegex =
      /(?:budget\s+(?:of|is)?\s*)?(?:(?:\$|₹|€|£)\s*\d+(?:,\d{3})*(?:\.\d{1,2})?(?:\s*[kKmM])?|\b\d+(?:,\d{3})*(?:\.\d+)?\s*(?:usd|inr|eur|gbp|lakh|lakhs|crore|dollars?|rupees?)\b)/gi;
    while ((m = exactBudgetRegex.exec(s)) !== null) {
      const start = m.index;
      const end = m.index + m[0].length;
      if (overlapsRange(hedgedBudgetSpans, start, end)) continue;
      // Double-check if a hedge word sits immediately before this exact number ("around $2000", "budget is ~2000 usd")
      const pre = s.slice(Math.max(0, start - 22), start);
      if (new RegExp(`${HEDGE_WORDS_PATTERN}\\s*$`, 'i').test(pre)) continue;
      const phrase = m[0].trim();
      addRequirement({
        description: `Budget reference: ${phrase}`,
        category: 'budget',
        classification: 'confirmed',
        quote: phrase,
        coreDecision: 'budget',
      });
      foundBudgets.push({ quote: phrase, isNoLimit: false, isHedged: false, isFlexible: false });
    }

    // -----------------------------------------------------------------------
    // 9. RESPONSIBILITIES & CONTENT OWNERSHIP (Confirmed + partly-open)
    // -----------------------------------------------------------------------
    const ownershipRegex =
      /\b((?:I['’]ll|I\s+will|we['’]ll|we\s+will|our\s+team\s+will|client\s+will)\s+(?:send|provide|supply|share|give|deliver)\s+(?:the\s+|my\s+|our\s+)?[a-z0-9 ,&-]{2,45}?)(?=(?:\s+(?:later|soon|asap|next\s+week))?(?:[.,;!?]|$))/gi;
    while ((m = ownershipRegex.exec(s)) !== null) {
      const baseClause = m[1].trim();
      const afterSlice = s.slice(m.index + m[1].length);
      const openTimingMatch = afterSlice.match(/^\s+(later|soon|asap)\b/i);
      const fullQuote = openTimingMatch ? `${baseClause} ${openTimingMatch[1]}` : baseClause;

      const confirmedReq = addRequirement({
        description: openTimingMatch
          ? `Client responsibility (timing open): ${baseClause}`
          : `Client responsibility: ${baseClause}`,
        category: 'content_ownership',
        classification: 'confirmed',
        quote: fullQuote,
        coreDecision: 'content_owner',
      });

      if (openTimingMatch && confirmedReq) {
        addRequirement({
          description: `Unclear delivery timing for client materials: "${openTimingMatch[1]}"`,
          category: 'deadline',
          classification: 'unclear',
          quote: openTimingMatch[1],
          coreDecision: 'content_owner',
          reason: 'Timing for client-supplied materials is open-ended ("later") and may block delivery.',
          questionText: makeQuestionForUnclear(openTimingMatch[1], openTimingMatch[1], sourceLanguage),
          expectedAnswer: 'date',
          linkedToId: confirmedReq.id,
        });
      }
    }

    const ownAssetsRegex =
      /\b(I\s+have\s+(?:the\s+|my\s+)?(?:content|photos|images|logo|copy|text|branding)|you\s+will\s+(?:handle|write|provide|create|shoot|edit|design)\s+[a-z0-9 &-]{2,35})\b/gi;
    while ((m = ownAssetsRegex.exec(s)) !== null) {
      const phrase = m[0].trim();
      const isTeamResponsibility = /^you\s+will\b/i.test(phrase);
      addRequirement({
        description: isTeamResponsibility
          ? `Responsibility stated: ${phrase}`
          : `Content / responsibility stated: ${phrase}`,
        category: isTeamResponsibility ? 'responsibility' : 'content_ownership',
        classification: 'confirmed',
        quote: phrase,
        coreDecision: 'content_owner',
      });
    }

    if (hasDevanagari) {
      const hiOwnerRegex =
        /((?:फ़ोटो|फोटो|तस्वीरें|कंटेंट|लोगो)\s+मैं\s+(?:बाद में\s+)?(?:भेजूँगा|भेजूंगा|भेजूँगी|दूँगा|दूंगा))/g;
      while ((m = hiOwnerRegex.exec(s)) !== null) {
        const phrase = m[1].trim();
        const isLater = /बाद में/.test(phrase);
        const confirmedReq = addRequirement({
          description: isLater
            ? 'Client will supply photos/assets (timing open: "बाद में")'
            : 'Client will supply photos/assets',
          category: 'content_ownership',
          classification: 'confirmed',
          quote: phrase,
          coreDecision: 'content_owner',
        });
        if (isLater && confirmedReq) {
          addRequirement({
            description: 'Unclear timing for client photos ("बाद में" / later)',
            category: 'deadline',
            classification: 'unclear',
            quote: 'बाद में',
            coreDecision: 'content_owner',
            reason: 'Open-ended timing ("later") for client-supplied photos.',
            questionText: makeQuestionForUnclear('बाद में', 'बाद में', 'hi'),
            expectedAnswer: 'date',
            linkedToId: confirmedReq.id,
          });
        }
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
        quote: m[0].trim(),
        coreDecision: 'platform',
      });
    }

    // Match Twitter/X platform conservatively when uppercase X is paired with social/platform cues
    const xPlatformRegex = /(?:(?:on|for|and|or|,|\/)\s+)(X)\b|\b(X)(?=\s+(?:and|or|reels?|shorts?|video|campaign|ads?|posts?|platform)\b)/g;
    while ((m = xPlatformRegex.exec(s)) !== null) {
      const sym = (m[1] || m[2] || '').trim();
      if (sym === 'X') {
        addRequirement({
          description: 'Platform / technical requirement: X',
          category: 'platform',
          classification: 'confirmed',
          quote: 'X',
          coreDecision: 'platform',
        });
      }
    }

    // -----------------------------------------------------------------------
    // 11. CONTEXT-AWARE VAGUE TERMINOLOGY (English + Basic Hindi)
    // -----------------------------------------------------------------------
    for (const entry of vagueLexicon.en as VagueLexiconEntry[]) {
      // "flexible" is attachedOnly in vagueLexicon.json: only flagged when paired with budget/deadline/scope/platform
      if (entry.attachedOnly) continue;

      const termRegex = new RegExp(`\\b${escapeRegex(entry.term)}\\b`, 'gi');
      while ((m = termRegex.exec(s)) !== null) {
        if (sentenceHasConcreteValueForTerm(s, entry.term)) {
          continue;
        }
        const matchedWord = m[0];
        const isTimeline = ['quickly', 'fast', 'asap', 'urgent', 'soon', 'later', 'upcoming'].includes(
          entry.term
        );
        const isBudget = entry.term === 'affordable';
        addRequirement({
          description: `Vague term: "${matchedWord}"`,
          category: isTimeline ? 'deadline' : isBudget ? 'budget' : 'non_functional',
          classification: 'unclear',
          quote: matchedWord,
          coreDecision: isTimeline ? 'deadline' : isBudget ? 'budget' : 'scope',
          reason: entry.reason,
          questionText: makeQuestionForUnclear(entry.term, matchedWord, sourceLanguage),
          expectedAnswer: isTimeline ? 'date' : isBudget ? 'number' : 'free_text',
        });
      }
    }

    if (hasDevanagari) {
      for (const entry of vagueLexicon.hi) {
        const idx = s.indexOf(entry.term);
        if (idx !== -1) {
          const isTimeline = entry.term === 'जल्दी' || entry.term === 'बाद में';
          const isBudget = entry.term === 'सस्ता';
          addRequirement({
            description: `Vague term (Hindi): "${entry.term}"`,
            category: isTimeline ? 'deadline' : isBudget ? 'budget' : 'non_functional',
            classification: 'unclear',
            quote: entry.term,
            coreDecision: isTimeline ? 'deadline' : isBudget ? 'budget' : 'scope',
            reason: entry.reason,
            questionText: makeQuestionForUnclear(entry.term, entry.term, 'hi'),
            expectedAnswer: isTimeline ? 'date' : isBudget ? 'number' : 'free_text',
          });
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 12. CONTRADICTION DETECTOR (Flags for human review, never conclusions)
  // -------------------------------------------------------------------------
  let contradictionCounter = 1;

  // Contradiction A: "simple" / "minimal" combined with 10+ features
  const simpleReq = requirements.find(
    (r) => r.quote && /\b(simple|minimal)\b/i.test(r.quote)
  );
  if (simpleReq && foundFeaturesCount.length >= 10) {
    const bigFeatureQuote = foundFeaturesCount[0];
    const vB = verifyQuote(originalText, bigFeatureQuote);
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
  const urgentReq = requirements.find(
    (r) => r.quote && /\b(asap|urgent|quickly|fast)\b/i.test(r.quote)
  );
  const hasConcreteDeadline = requirements.some(
    (r) => r.category === 'deadline' && r.classification === 'confirmed'
  );
  if (urgentReq && foundFeaturesCount.length >= 5 && !hasConcreteDeadline) {
    const featSample = foundFeaturesCount[0];
    const vB = verifyQuote(originalText, featSample);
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
    const vA = verifyQuote(originalText, uniqueDates[0].quote);
    const vB = verifyQuote(originalText, uniqueDates[1].quote);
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
  // Skipped when multiple conflicting dates are already present (uniqueDates.length >= 2).
  if (urgentReq && uniqueDates.length === 1) {
    const targetEntry = uniqueDates[0];
    const anchorNow = new Date();
    const targetMs = parseTargetDateMs(targetEntry.quote, anchorNow);
    if (targetMs !== null) {
      const daysAway = (targetMs - anchorNow.getTime()) / 86_400_000;
      if (daysAway > 60) {
        const vB = verifyQuote(originalText, targetEntry.quote);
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
    const vA = verifyQuote(originalText, openEntry.quote);
    const vB = verifyQuote(originalText, fixedBudgetEntry.quote);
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
  const explicitFixedPriceMatch = originalText.match(/\bfixed\s+price\b/i);
  const fixedPriceQuote = fixedBudgetEntry?.quote ?? explicitFixedPriceMatch?.[0] ?? null;
  if (unlimitedRevisionQuotes.length > 0 && fixedPriceQuote) {
    const vA = verifyQuote(originalText, unlimitedRevisionQuotes[0]);
    const vB = verifyQuote(originalText, fixedPriceQuote);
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
    languageNote,
  };
}
