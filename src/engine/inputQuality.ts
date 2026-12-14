export type InputQualityCode =
  | 'ok'
  | 'empty'
  | 'symbols_only'
  | 'repeated_chars'
  | 'gibberish';

export interface InputQualityAssessment {
  isAnalysable: boolean;
  code: InputQualityCode;
  reason: string | null;
}

const KNOWN_SAFE_ACRONYMS = new Set([
  'html',
  'css',
  'http',
  'https',
  'smtp',
  'crm',
  'erp',
  'pdf',
  'svg',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'mvp',
  'uiux',
  'gdpr',
  'jwt',
  'oauth',
  'saas',
  'b2b',
  'b2c',
  'ios',
  'android',
  'php',
  'sql',
  'api',
  'sdk',
  'seo',
  'cms',
  'lms',
  'pos',
  'tbd',
  'asap',
  'usd',
  'inr',
  'eur',
  'gbp',
]);

const RECOGNIZED_SCOPE_WORDS = new Set([
  'website',
  'web',
  'site',
  'app',
  'mobile',
  'software',
  'portal',
  'dashboard',
  'ecommerce',
  'store',
  'shop',
  'landing',
  'page',
  'pages',
  'screen',
  'screens',
  'logo',
  'brand',
  'branding',
  'design',
  'redesign',
  'video',
  'marketing',
  'seo',
  'blog',
  'login',
  'auth',
  'payment',
  'stripe',
  'razorpay',
  'paypal',
  'budget',
  'cost',
  'price',
  'deadline',
  'date',
  'launch',
  'delivery',
  'need',
  'want',
  'build',
  'create',
  'make',
  'develop',
  'include',
  'client',
  'project',
  'scope',
  'brief',
  'revision',
  'revisions',
  'wordpress',
  'shopify',
  'react',
  'figma',
  'chahiye',
  'chaiye',
  'banwana',
  'banani',
  'karna',
  'paisa',
  'rupees',
  'lakh',
  'hazar',
]);

const KEYBOARD_WALK_RE =
  /(asdf|sdfg|dfgh|fghj|ghjk|hjkl|jkl;|qwer|wert|erty|rtyu|tyui|yuio|uiop|zxcv|xcvb|cvbn|vbnm|qazw|wsxe|edcr)/i;

/**
 * Checks whether raw pasted text contains a readable, analysable request rather than
 * empty whitespace, symbol/emoji-only noise, repeated-character spam, or keyboard smash.
 * Never rejects valid English, Hindi, Hinglish, or Arabic scope briefs.
 */
export function assessInputQuality(rawText: string): InputQualityAssessment {
  const safeText = typeof rawText === 'string' ? rawText : '';
  const trimmed = safeText.trim();

  if (!trimmed) {
    return {
      isAnalysable: false,
      code: 'empty',
      reason: 'Please enter or paste a project request before running analysis.',
    };
  }

  const letters = trimmed.match(/\p{L}/gu) ?? [];
  if (letters.length === 0) {
    return {
      isAnalysable: false,
      code: 'symbols_only',
      reason:
        'No readable project text was detected (only numbers, punctuation, or symbols). Paste a client message or brief describing what is needed.',
    };
  }

  const nonSpaceChars = trimmed.replace(/\s+/g, '');
  // Long repeated single-character spam (e.g., "aaaaaaaaaaaa", "zzzzzzzzzz")
  const repeatedRuns = nonSpaceChars.match(/(.)\1{7,}/gu) ?? [];
  const repeatedTotalLen = repeatedRuns.reduce((sum, r) => sum + r.length, 0);
  if (
    repeatedRuns.length > 0 &&
    (repeatedTotalLen >= nonSpaceChars.length * 0.45 || letters.length < 24)
  ) {
    return {
      isAnalysable: false,
      code: 'repeated_chars',
      reason:
        'This input appears to contain repeated characters rather than a project request. Describe the deliverables, timeline, or budget clearly.',
    };
  }

  // Non-Latin scripts (Hindi Devanagari, Arabic, Bengali, Tamil, Telugu, etc.):
  // Skip Latin keyboard-smash heuristics so multilingual briefs are never rejected falsely.
  const nonLatinLetters =
    trimmed.match(/[\p{Script=Devanagari}\p{Script=Arabic}\p{Script=Bengali}\p{Script=Tamil}\p{Script=Telugu}]/gu) ??
    [];
  if (nonLatinLetters.length >= 2) {
    return { isAnalysable: true, code: 'ok', reason: null };
  }

  // Mostly symbols/digits with tiny scattered letters (e.g., "!!! @@@ ### 12345 xyz")
  if (nonSpaceChars.length >= 12 && letters.length / nonSpaceChars.length < 0.25) {
    return {
      isAnalysable: false,
      code: 'symbols_only',
      reason:
        'This text contains mostly symbols or numbers with too few readable words to extract a scope brief.',
    };
  }

  const rawTokens = trimmed.split(/\s+/).filter(Boolean);
  const alphaTokens = rawTokens
    .map((t) => t.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, ''))
    .filter((t) => t.length >= 2);

  if (alphaTokens.length === 0) {
    return {
      isAnalysable: false,
      code: 'symbols_only',
      reason:
        'No readable words were found in this input. Paste a client email, chat message, or requirement list.',
    };
  }

  let recognizedCount = 0;
  let suspiciousCount = 0;
  let keyboardWalkOrFloodCount = 0;

  for (const token of alphaTokens) {
    const lower = token.toLowerCase();
    if (RECOGNIZED_SCOPE_WORDS.has(lower) || KNOWN_SAFE_ACRONYMS.has(lower)) {
      recognizedCount++;
      continue;
    }

    const hasVowel = /[aeiouy]/i.test(lower);
    const hasLongConsonantCluster = /[bcdfghjklmnpqrstvwxyz]{5,}/i.test(lower);
    const hasKeyboardWalk = KEYBOARD_WALK_RE.test(lower);
    const hasCharFlood = /(.)\1{3,}/i.test(lower);

    if (hasKeyboardWalk || hasCharFlood) {
      keyboardWalkOrFloodCount++;
    }

    if (
      hasKeyboardWalk ||
      hasCharFlood ||
      hasLongConsonantCluster ||
      (lower.length >= 4 && !hasVowel)
    ) {
      suspiciousCount++;
    }
  }

  const hasCurrencyCue = /(?:\$|₹|€|£)\s*\d/.test(trimmed);
  const suspiciousRatio = suspiciousCount / alphaTokens.length;
  if (
    suspiciousRatio >= 0.5 ||
    (recognizedCount === 0 && suspiciousCount >= 1 && alphaTokens.length <= 5) ||
    (recognizedCount === 0 && keyboardWalkOrFloodCount >= 1 && !hasCurrencyCue)
  ) {
    return {
      isAnalysable: false,
      code: 'gibberish',
      reason:
        'This input looks like random or unreadable text rather than a project request. Replace it with the client email, WhatsApp thread, or requirement notes.',
    };
  }

  return { isAnalysable: true, code: 'ok', reason: null };
}
