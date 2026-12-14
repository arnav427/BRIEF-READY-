import type { AnalysisLanguage, LanguageDetectionResult } from './types.ts';

/**
 * Deterministic multilingual language identification & honest coverage reporting.
 * Supports:
 * - English (`en`)
 * - Hindi in Devanagari (`hi`)
 * - Hinglish in Roman script (`hinglish`)
 * - Mixed English + Hindi/Hinglish (`mixed`)
 * - Arabic (`ar`) / other unsupported scripts (`other`) with explicit coverage warning
 */

const HINGLISH_MARKERS = new Set([
  'chahiye',
  'chaahiye',
  'banani',
  'banana',
  'banwana',
  'banwani',
  'karna',
  'karni',
  'karwana',
  'karenge',
  'karege',
  'jaldi',
  'baad',
  'mein',
  'me',
  'se',
  'pehle',
  'tak',
  'kaun',
  'dega',
  'bhejunga',
  'bhejungi',
  'bhejenge',
  'bhejdunga',
  'achha',
  'accha',
  'badiya',
  'badhiya',
  'pasand',
  'zarurat',
  'pade',
  'toh',
  'dekh',
  'lenge',
  'hum',
  'hume',
  'mujhe',
  'hamari',
  'hamara',
  'mera',
  'meri',
  'aana',
  'honi',
  'hona',
  'kitne',
  'kitna',
  'paise',
  'rupaye',
  'rupees',
  'lakh',
  'lakhs',
  'hazar',
  'kuch',
  'thoda',
  'abhi',
  'nahi',
  'nhi',
  'hain',
  'hai',
  'aur',
  'bhi',
  'kya',
  'kaise',
  'kab',
  'ke',
  'liye',
  'wala',
  'wali',
  'chhota',
  'sasta',
]);

const ENGLISH_COMMON_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'need',
  'want',
  'build',
  'create',
  'website',
  'app',
  'mobile',
  'budget',
  'deadline',
  'payment',
  'delivery',
  'launch',
  'before',
  'after',
  'pages',
  'screen',
  'screens',
  'features',
  'hosting',
  'domain',
  'revision',
  'revisions',
  'approval',
  'client',
  'please',
  'modern',
  'clean',
  'quickly',
  'fast',
  'later',
  'should',
  'must',
]);

export interface MultilingualCapabilityEntry {
  language: string;
  code: AnalysisLanguage;
  ruleExtraction: 'Full deterministic rules' | 'Partial deterministic rules' | 'Unsupported (verbatim quotes + optional AI)';
  ambiguityDetection: 'Full' | 'Partial' | 'Unsupported locally';
  clarificationTemplates: 'Supported' | 'English fallback';
  notes: string;
}

export const MULTILINGUAL_CAPABILITY_MATRIX: MultilingualCapabilityEntry[] = [
  {
    language: 'English',
    code: 'en',
    ruleExtraction: 'Full deterministic rules',
    ambiguityDetection: 'Full',
    clarificationTemplates: 'Supported',
    notes: 'Covers all 12 scope categories, hedged values, flexibility phrases, relative dates, and contradictions.',
  },
  {
    language: 'Hindi (Devanagari / हिन्दी)',
    code: 'hi',
    ruleExtraction: 'Full deterministic rules',
    ambiguityDetection: 'Full',
    clarificationTemplates: 'Supported',
    notes: 'Extracts Devanagari deliverables, features, INR budgets, relative/festival dates, ownership, payment/revisions, and Hindi vague words with NFC/NFD nukta verification.',
  },
  {
    language: 'Hinglish (Romanized Hindi)',
    code: 'hinglish',
    ruleExtraction: 'Full deterministic rules',
    ambiguityDetection: 'Full',
    clarificationTemplates: 'Supported',
    notes: 'Extracts Romanized Hindi scope statements ("website chahiye", "budget baad mein decide karenge", "Diwali se pehle", "content kaun dega") without misclassifying as pure English.',
  },
  {
    language: 'Mixed (English + Hindi / Hinglish)',
    code: 'mixed',
    ruleExtraction: 'Full deterministic rules',
    ambiguityDetection: 'Full',
    clarificationTemplates: 'Supported',
    notes: 'Applies English, Devanagari, and Hinglish rules simultaneously over code-switched client requests while preserving original UTF-16 offsets.',
  },
  {
    language: 'Arabic / Spanish / French / German / Bengali / Tamil / Telugu / Other',
    code: 'other',
    ruleExtraction: 'Unsupported (verbatim quotes + optional AI)',
    ambiguityDetection: 'Unsupported locally',
    clarificationTemplates: 'English fallback',
    notes: 'Deterministic extraction is not yet implemented for this script/language. Original text is preserved verbatim and can be reviewed manually or via verified optional AI assist.',
  },
];

export function detectRequestLanguage(text: string): LanguageDetectionResult {
  const safeText = typeof text === 'string' ? text : '';
  const trimmed = (safeText ?? '').trim();
  if (!trimmed) {
    return {
      detectedLanguage: 'en',
      confidence: 0,
      isMixedScript: false,
      scriptBreakdown: { latinChars: 0, devanagariChars: 0, arabicChars: 0, otherScriptChars: 0 },
      ruleCoverage: 'full',
      limitationsNotice: 'Enter text to detect language automatically.',
      uncertainOrAmbiguous: true,
    };
  }

  let latinChars = 0;
  let devanagariChars = 0;
  let arabicChars = 0;
  let otherScriptChars = 0;

  for (const ch of trimmed) {
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) {
      latinChars++;
    } else if (code >= 0x0900 && code <= 0x097f) {
      devanagariChars++;
    } else if ((code >= 0x0600 && code <= 0x06ff) || (code >= 0x0750 && code <= 0x077f)) {
      arabicChars++;
    } else if (/\p{L}/u.test(ch)) {
      otherScriptChars++;
    }
  }

  const totalLetters = latinChars + devanagariChars + arabicChars + otherScriptChars;
  if (totalLetters === 0) {
    return {
      detectedLanguage: 'other',
      confidence: 0.2,
      isMixedScript: false,
      scriptBreakdown: { latinChars, devanagariChars, arabicChars, otherScriptChars },
      ruleCoverage: 'unsupported',
      limitationsNotice:
        'Input contains mostly numbers or symbols; language could not be reliably identified. Select a language manually if needed.',
      uncertainOrAmbiguous: true,
    };
  }

  const hasLatin = latinChars > 0;
  const hasDevanagari = devanagariChars > 0;
  const hasArabic = arabicChars > 0;
  const hasOther = otherScriptChars > 0;
  const isMixedScript =
    [hasLatin, hasDevanagari, hasArabic, hasOther].filter(Boolean).length >= 2;

  // Token analysis on Latin words to distinguish English vs Hinglish vs Mixed
  const latinTokens = (trimmed.toLowerCase().match(/[a-z]+/g) ?? []);
  let hinglishHits = 0;
  let englishHits = 0;
  for (const tok of latinTokens) {
    if (HINGLISH_MARKERS.has(tok)) hinglishHits++;
    if (ENGLISH_COMMON_WORDS.has(tok)) englishHits++;
  }

  // Unsupported scripts (Arabic, CJK, Tamil, Bengali, etc.)
  if (hasArabic && !hasDevanagari && arabicChars / totalLetters >= 0.35) {
    return {
      detectedLanguage: hasLatin ? 'mixed' : 'ar',
      confidence: Number((arabicChars / totalLetters).toFixed(2)),
      isMixedScript,
      scriptBreakdown: { latinChars, devanagariChars, arabicChars, otherScriptChars },
      ruleCoverage: 'unsupported',
      limitationsNotice:
        'Arabic script detected. Deterministic rule extraction currently covers English, Hindi (Devanagari), and Hinglish only; original Arabic quotes stay verbatim and optional AI assist is recommended.',
      uncertainOrAmbiguous: hasLatin,
    };
  }

  if (hasOther && otherScriptChars / totalLetters >= 0.35 && !hasDevanagari) {
    return {
      detectedLanguage: 'other',
      confidence: Number((otherScriptChars / totalLetters).toFixed(2)),
      isMixedScript,
      scriptBreakdown: { latinChars, devanagariChars, arabicChars, otherScriptChars },
      ruleCoverage: 'unsupported',
      limitationsNotice:
        'This script/language is outside deterministic rule coverage (English, Hindi Devanagari, and Hinglish). Original quotes remain verbatim; add items manually or enable optional AI assist.',
      uncertainOrAmbiguous: true,
    };
  }

  // Devanagari + Latin code-switching
  if (hasDevanagari && hasLatin) {
    const devRatio = devanagariChars / totalLetters;
    return {
      detectedLanguage: devRatio >= 0.78 && hinglishHits === 0 && englishHits <= 2 ? 'hi' : 'mixed',
      confidence: 0.9,
      isMixedScript: true,
      scriptBreakdown: { latinChars, devanagariChars, arabicChars, otherScriptChars },
      ruleCoverage: 'full',
      limitationsNotice:
        'Mixed Devanagari + Latin text detected. Applying Hindi, Hinglish, and English deterministic extraction rules together.',
      uncertainOrAmbiguous: false,
    };
  }

  // Pure Devanagari Hindi
  if (hasDevanagari) {
    return {
      detectedLanguage: 'hi',
      confidence: 0.95,
      isMixedScript: false,
      scriptBreakdown: { latinChars, devanagariChars, arabicChars, otherScriptChars },
      ruleCoverage: 'full',
      limitationsNotice:
        'Hindi (Devanagari) detected. Deterministic rules extract deliverables, features, dates, budgets, ownership, and Hindi ambiguity phrases with exact UTF-16 offsets.',
      uncertainOrAmbiguous: false,
    };
  }

  // Roman script: check Hinglish vs Mixed English+Hinglish vs pure English
  if (
    hinglishHits >= 2 &&
    englishHits >= 4 &&
    englishHits / Math.max(1, englishHits + hinglishHits) >= 0.42
  ) {
    return {
      detectedLanguage: 'mixed',
      confidence: 0.86,
      isMixedScript: false,
      scriptBreakdown: { latinChars, devanagariChars, arabicChars, otherScriptChars },
      ruleCoverage: 'full',
      limitationsNotice:
        'Mixed English + Hinglish detected. Applying both English and Romanized Hindi rules without dropping code-switched clauses.',
      uncertainOrAmbiguous: false,
    };
  }

  if (hinglishHits >= 1) {
    const ratio = hinglishHits / Math.max(1, latinTokens.length);
    const isMixed = englishHits >= 3 && hinglishHits === 1;
    return {
      detectedLanguage: isMixed ? 'mixed' : 'hinglish',
      confidence: Number(Math.min(0.94, 0.72 + ratio * 0.5).toFixed(2)),
      isMixedScript: false,
      scriptBreakdown: { latinChars, devanagariChars, arabicChars, otherScriptChars },
      ruleCoverage: 'full',
      limitationsNotice: isMixed
        ? 'Mixed English + Hinglish wording detected. Running combined multilingual extraction.'
        : 'Hinglish (Romanized Hindi) detected. Running Hinglish + English scope and ambiguity rules.',
      uncertainOrAmbiguous: latinTokens.length < 4,
    };
  }

  // Short ambiguous Latin text with few recognized English keywords
  const uncertainShort = latinTokens.length >= 2 && latinTokens.length <= 5 && englishHits === 0;

  return {
    detectedLanguage: 'en',
    confidence: uncertainShort ? 0.62 : 0.93,
    isMixedScript: false,
    scriptBreakdown: { latinChars, devanagariChars, arabicChars, otherScriptChars },
    ruleCoverage: 'full',
    limitationsNotice: uncertainShort
      ? 'Short Latin-script text with low keyword signal — defaulting to English rules. Use manual language override if needed.'
      : 'English detected with full deterministic rule coverage across all 12 scope categories.',
    uncertainOrAmbiguous: uncertainShort,
  };
}

export function resolveEffectiveAnalysisLanguage(
  text: string,
  selectedLanguage: AnalysisLanguage,
  manualOverride = false
): { effectiveLanguage: AnalysisLanguage; detection: LanguageDetectionResult } {
  const detection = detectRequestLanguage(text);
  if (manualOverride) {
    return { effectiveLanguage: selectedLanguage, detection };
  }
  if (selectedLanguage === 'en' && (detection.detectedLanguage === 'hinglish' || detection.detectedLanguage === 'mixed' || detection.detectedLanguage === 'hi')) {
    return { effectiveLanguage: detection.detectedLanguage, detection };
  }
  if (selectedLanguage === 'hi' && detection.detectedLanguage === 'mixed') {
    return { effectiveLanguage: 'mixed', detection };
  }
  return { effectiveLanguage: selectedLanguage, detection };
}

export interface ClarificationPromptPack {
  targetDate: (quote: string) => string;
  openTiming: (quote: string) => string;
  visualDesign: (quote: string) => string;
  scopeCount: (quote: string) => string;
  security: (quote: string) => string;
  budget: (quote: string) => string;
  flexibleTopic: (quote: string) => string;
  genericClarify: (quote: string) => string;
}

export function getClarificationQuestionTemplate(
  lang: AnalysisLanguage,
  kind: keyof ClarificationPromptPack,
  quote: string
): string {
  const useHindi = lang === 'hi';
  const useHinglish = lang === 'hinglish' || lang === 'mixed';

  if (useHindi) {
    switch (kind) {
      case 'targetDate':
        return `आपने "${quote}" लिखा है — कृपया सटीक कैलेंडर तारीख (जैसे 20 जनवरी) बताएं जिस पर डिलीवरी तय की जाए।`;
      case 'openTiming':
        return `आपने "${quote}" लिखा है — यह सामग्री/फ़ोटो किस निश्चित तारीख तक मिल जाएगी?`;
      case 'visualDesign':
        return `"${quote}" के लिए कृपया 2–3 उदाहरण वेबसाइट या डिज़ाइन रेफरेंस साझा करें।`;
      case 'scopeCount':
        return `"${quote}" को स्पष्ट करने के लिए पहले वर्ज़न में कुल कितने पेज, स्क्रीन या मुख्य फ़ीचर चाहिए?`;
      case 'security':
        return `"${quote}" के अंतर्गत कौन-से सुरक्षा नियम या लॉगिन मानक आवश्यक हैं?`;
      case 'budget':
        return `आपने "${quote}" लिखा है — कृपया स्पष्ट बजट सीमा या अनुमानित राशि बताएं।`;
      case 'flexibleTopic':
        return `आपने "${quote}" लिखा है — काम शुरू करने से पहले हम किस न्यूनतम लक्ष्य या सीमा पर सहमत हों?`;
      case 'genericClarify':
        return `कृपया "${quote}" से जुड़ी सटीक अपेक्षाएं या मापने योग्य मानदंड स्पष्ट करें।`;
    }
  }

  if (useHinglish) {
    switch (kind) {
      case 'targetDate':
        return `Aapne "${quote}" likha hai — please exact calendar delivery date confirm karein (jaise 20 Jan).`;
      case 'openTiming':
        return `Aapne "${quote}" likha hai — yeh content/photos exact kis date tak mil jayenge?`;
      case 'visualDesign':
        return `"${quote}" design style samajhne ke liye 2–3 reference links ya examples share kar sakte hain?`;
      case 'scopeCount':
        return `"${quote}" ko lock karne ke liye version 1 mein exact kitne pages, screens ya features chahiye?`;
      case 'security':
        return `"${quote}" ke liye exact kaunse login ya security standards chahiye?`;
      case 'budget':
        return `Aapne "${quote}" mention kiya hai — please exact budget figure ya confirmed range batayein.`;
      case 'flexibleTopic':
        return `Aapne "${quote}" likha hai — shuru karne se pehle iska base target confirm kar lein?`;
      case 'genericClarify':
        return `Please "${quote}" ke baare mein exact measurable requirement confirm karein.`;
    }
  }

  switch (kind) {
    case 'targetDate':
      return `You mentioned "${quote}" — what exact calendar date or performance benchmark should we plan for?`;
    case 'openTiming':
      return `You mentioned "${quote}" — by what exact calendar date should we align on this milestone?`;
    case 'visualDesign':
      return `Could you share 2–3 visual references or examples that show what "${quote}" means to you?`;
    case 'scopeCount':
      return `To keep "${quote}" concrete, how many pages, screens, or core features should be included in version 1?`;
    case 'security':
      return `You asked for "${quote}" — what concrete authentication, compliance, or security standards are required?`;
    case 'budget':
      return `You mentioned "${quote}" — what specific budget range are you targeting?`;
    case 'flexibleTopic':
      return `You noted "${quote}" — can we define an expected target or baseline before starting?`;
    case 'genericClarify':
      return `Could you clarify the specific requirements or measurable criteria behind "${quote}"?`;
  }
}
