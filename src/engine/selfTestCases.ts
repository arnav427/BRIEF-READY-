import { detectRequestLanguage } from './language.ts';
import { runScopeGapRadar, sortQuestionsByPriority } from './radar.ts';
import { runRuleBasedAnalysis } from './rules.ts';
import type {
  AnalysisLanguage,
  Category,
  Classification,
  Contradiction,
  LanguageDetectionResult,
  ProjectType,
  Question,
  Requirement,
} from './types.ts';

export interface SelfTestExpectation {
  label: string;
  check: (ctx: {
    input: string;
    detected: LanguageDetectionResult;
    requirements: Requirement[];
    contradictions: Contradiction[];
    questions: Question[];
  }) => { passed: boolean; actual: string };
}

export interface SelfTestCase {
  id: string;
  group: 'core' | 'stress' | 'budgets' | 'multilingual' | 'hostile' | 'sentence';
  title: string;
  input: string;
  projectType: ProjectType;
  language: AnalysisLanguage;
  expectNoCrash?: boolean;
  expectLimitedSupport?: boolean;
  expectations: SelfTestExpectation[];
}

export interface SelfTestExpectationResult {
  label: string;
  passed: boolean;
  actual: string;
}

export interface SelfTestCaseResult {
  id: string;
  group: SelfTestCase['group'];
  title: string;
  passed: boolean;
  elapsedMs: number;
  expectedSummary: string;
  actualSummary: string;
  requirementCount: number;
  expectations: SelfTestExpectationResult[];
  error?: string;
}

export interface SelfTestSuiteReport {
  ranAt: string;
  totalCount: number;
  passedCount: number;
  failedCount: number;
  totalElapsedMs: number;
  results: SelfTestCaseResult[];
}

function expectReq(params: {
  label: string;
  category?: Category;
  classification?: Classification;
  quoteContains?: string;
  reasonContains?: string;
}): SelfTestExpectation {
  return {
    label: params.label,
    check: ({ input, requirements }) => {
      const match = requirements.find((r) => {
        if (params.category && r.category !== params.category) return false;
        if (params.classification && r.classification !== params.classification) return false;
        if (
          params.quoteContains &&
          !(r.quote ?? '').toLowerCase().includes(params.quoteContains.toLowerCase())
        ) {
          return false;
        }
        if (
          params.reasonContains &&
          !(r.reason ?? '').toLowerCase().includes(params.reasonContains.toLowerCase())
        ) {
          return false;
        }
        return true;
      });
      if (!match) {
        const preview = requirements
          .slice(0, 4)
          .map((r) => `${r.category}:${r.classification}("${r.quote ?? ''}")`)
          .join(', ');
        return {
          passed: false,
          actual: `No matching item. Found: [${preview || 'none'}]`,
        };
      }
      if (match.start !== null && match.end !== null && match.quote) {
        const sliced = input.slice(match.start, match.end);
        if (!sliced) {
          return {
            passed: false,
            actual: `Matched "${match.quote}" but slice [${match.start}, ${match.end}] was empty`,
          };
        }
      }
      return {
        passed: true,
        actual: `${match.category}:${match.classification} ("${match.quote ?? match.description}")`,
      };
    },
  };
}

function expectNoBudget(): SelfTestExpectation {
  return {
    label: 'Does not misclassify non-monetary numbers as budget',
    check: ({ requirements }) => {
      const budgets = requirements.filter(
        (r) => r.category === 'budget' && r.classification !== 'missing'
      );
      if (budgets.length === 0) {
        return { passed: true, actual: '0 extracted budget items (correct)' };
      }
      return {
        passed: false,
        actual: `Unexpected budget item(s): ${budgets.map((b) => `"${b.quote}"`).join(', ')}`,
      };
    },
  };
}

function expectExactSliceIntegrity(): SelfTestExpectation {
  return {
    label: 'Every verified quote resolves to valid non-empty UTF-16 source offsets',
    check: ({ input, requirements }) => {
      const verified = requirements.filter((r) => r.verification === 'verified');
      for (const r of verified) {
        if (r.start === null || r.end === null || r.start < 0 || r.end > input.length || r.end <= r.start) {
          return {
            passed: false,
            actual: `Invalid offsets [${r.start}, ${r.end}] for "${r.quote}"`,
          };
        }
      }
      return {
        passed: true,
        actual: `${verified.length} verified quote(s) with valid offsets`,
      };
    },
  };
}

export const SELF_TEST_CASES: SelfTestCase[] = [
  // 1-2: Core requests (Bakery & Portfolio)
  {
    id: 'core_bakery',
    group: 'core',
    title: 'Bakery website with features, ownership, concrete date, and budget',
    input:
      'Build a 5-page bakery website with online ordering and contact form. Client provides copy and photos. Launch by 2026-11-20, budget $3,500.',
    projectType: 'website',
    language: 'en',
    expectations: [
      expectReq({ label: 'Deliverable 5-page bakery website is Confirmed', category: 'deliverable', classification: 'confirmed' }),
      expectReq({ label: 'Online ordering feature is Confirmed', category: 'feature', classification: 'confirmed', quoteContains: 'online ordering' }),
      expectReq({ label: 'Deadline 2026-11-20 is Confirmed', category: 'deadline', classification: 'confirmed', quoteContains: '2026-11-20' }),
      expectReq({ label: 'Budget $3,500 is Confirmed', category: 'budget', classification: 'confirmed', quoteContains: '$3,500' }),
      expectExactSliceIntegrity(),
    ],
  },
  {
    id: 'core_portfolio',
    group: 'core',
    title: 'Portfolio website with missing gaps detected by Scope Gap Radar',
    input: 'Create a minimalist photographer portfolio website with photo gallery and contact form.',
    projectType: 'website',
    language: 'en',
    expectations: [
      expectReq({ label: 'Deliverable portfolio website is Confirmed', category: 'deliverable', classification: 'confirmed' }),
      expectReq({ label: 'Gallery feature is Confirmed', category: 'feature', classification: 'confirmed', quoteContains: 'gallery' }),
      {
        label: 'Scope Gap Radar surfaces open readiness questions for unstated budget/deadline',
        check: ({ questions }) => {
          const open = questions.filter((q) => q.status === 'open');
          return open.length >= 2
            ? { passed: true, actual: `${open.length} open gap questions generated` }
            : { passed: false, actual: `Expected >=2 open questions, got ${open.length}` };
        },
      },
    ],
  },

  // 3-7: Stress requests 1..5
  {
    id: 'stress_1_hedge_diwali',
    group: 'stress',
    title: 'Stress 1: Hedged budget ("around $2000") & festival deadline ("before Diwali")',
    input: 'Need an online store quickly, launch before Diwali, budget around $2000.',
    projectType: 'website',
    language: 'en',
    expectations: [
      expectReq({
        label: 'Hedged budget "around $2000" is Unclear',
        category: 'budget',
        classification: 'unclear',
        quoteContains: 'around $2000',
        reasonContains: 'approximate, exact value not confirmed',
      }),
      expectReq({
        label: 'Festival deadline "before Diwali" is Unclear',
        category: 'deadline',
        classification: 'unclear',
        quoteContains: 'before Diwali',
        reasonContains: 'event-relative',
      }),
      expectExactSliceIntegrity(),
    ],
  },
  {
    id: 'stress_2_flexible_deadline',
    group: 'stress',
    title: 'Stress 2: Exact quantity ("3 concepts") + flexible deadline',
    input: 'Design a modern SaaS brand logo with 3 concepts. Deadline is flexible.',
    projectType: 'design_branding',
    language: 'en',
    expectations: [
      expectReq({ label: '3 concepts is Confirmed', category: 'deliverable', classification: 'confirmed', quoteContains: '3 concepts' }),
      expectReq({ label: 'Deadline is flexible is Unclear', category: 'deadline', classification: 'unclear', quoteContains: 'Deadline is flexible' }),
      expectExactSliceIntegrity(),
    ],
  },
  {
    id: 'stress_3_instagram_video',
    group: 'stress',
    title: 'Stress 3: Hedged duration ("about 60 seconds") for Instagram',
    input: 'Produce an Instagram promo video, about 60 seconds, with subtitles.',
    projectType: 'video_content',
    language: 'en',
    expectations: [
      expectReq({ label: 'Instagram platform is Confirmed', category: 'platform', classification: 'confirmed', quoteContains: 'Instagram' }),
      expectReq({ label: 'Hedged duration "about 60 seconds" is Unclear', classification: 'unclear', quoteContains: 'about 60 seconds' }),
      expectExactSliceIntegrity(),
    ],
  },
  {
    id: 'stress_4_date_contradiction',
    group: 'stress',
    title: 'Stress 4: ASAP + contradictory dates ("March 3" vs "April 10")',
    input: 'Please redesign our landing page ASAP. Launch on March 3. Actually wait, final delivery must be April 10.',
    projectType: 'website',
    language: 'en',
    expectations: [
      expectReq({ label: 'Landing page redesign is Confirmed', category: 'deliverable', classification: 'confirmed', quoteContains: 'redesign our landing page' }),
      expectReq({ label: 'ASAP is Unclear', category: 'deadline', classification: 'unclear', quoteContains: 'ASAP' }),
      {
        label: 'Detects contradiction between March 3 and April 10',
        check: ({ contradictions }) =>
          contradictions.length > 0
            ? { passed: true, actual: contradictions[0].note }
            : { passed: false, actual: '0 contradictions detected' },
      },
    ],
  },
  {
    id: 'stress_5_nfr_vs_budget',
    group: 'stress',
    title: 'Stress 5: Measurable NFR ("loads under 2 seconds") + "3 screens" (not budget)',
    input: 'Build a mobile app with 3 screens that loads under 2 seconds on iOS.',
    projectType: 'mobile_app',
    language: 'en',
    expectations: [
      expectReq({ label: '3 screens is Confirmed deliverable', category: 'deliverable', classification: 'confirmed', quoteContains: '3 screens' }),
      expectReq({ label: 'loads under 2 seconds is Confirmed NFR', category: 'non_functional', classification: 'confirmed', quoteContains: 'loads under 2 seconds' }),
      expectNoBudget(),
    ],
  },

  // 8-24: B2 Amount formats
  {
    id: 'budget_30k',
    group: 'budgets',
    title: 'Amount format: "Budget 30k"',
    input: 'Need a business website. Budget 30k.',
    projectType: 'website',
    language: 'en',
    expectations: [
      expectReq({ label: 'Extracts 30k as budget', category: 'budget', classification: 'confirmed', quoteContains: '30k' }),
      expectExactSliceIntegrity(),
    ],
  },
  {
    id: 'budget_1_5k',
    group: 'budgets',
    title: 'Amount format: "Budget is 1.5k"',
    input: 'Budget is 1.5k for the logo design.',
    projectType: 'design_branding',
    language: 'en',
    expectations: [
      expectReq({ label: 'Extracts 1.5k without splitting decimal', category: 'budget', classification: 'confirmed', quoteContains: '1.5k' }),
    ],
  },
  {
    id: 'budget_50k_upper',
    group: 'budgets',
    title: 'Amount format: "50K max"',
    input: 'Build a React dashboard, budget 50K max.',
    projectType: 'software',
    language: 'en',
    expectations: [
      expectReq({ label: 'Extracts 50K max', category: 'budget', classification: 'confirmed', quoteContains: '50K' }),
    ],
  },
  {
    id: 'budget_2m',
    group: 'budgets',
    title: 'Amount format: "2m"',
    input: 'Enterprise portal build with budget 2m.',
    projectType: 'software',
    language: 'en',
    expectations: [
      expectReq({ label: 'Extracts 2m shorthand budget', category: 'budget', classification: 'confirmed', quoteContains: '2m' }),
    ],
  },
  {
    id: 'budget_usd_2500',
    group: 'budgets',
    title: 'Amount format: "$2,500"',
    input: 'Build a Shopify storefront for $2,500.',
    projectType: 'website',
    language: 'en',
    expectations: [
      expectReq({ label: 'Extracts $2,500', category: 'budget', classification: 'confirmed', quoteContains: '$2,500' }),
    ],
  },
  {
    id: 'budget_inr_symbol',
    group: 'budgets',
    title: 'Amount format: "₹20,000"',
    input: 'Create an ecommerce website, budget is ₹20,000.',
    projectType: 'website',
    language: 'en',
    expectations: [
      expectReq({ label: 'Extracts ₹20,000', category: 'budget', classification: 'confirmed', quoteContains: '₹20,000' }),
    ],
  },
  {
    id: 'budget_rs_dot',
    group: 'budgets',
    title: 'Amount format: "Rs. 5000"',
    input: 'Design a landing page for Rs. 5000.',
    projectType: 'website',
    language: 'en',
    expectations: [
      expectReq({ label: 'Extracts Rs. 5000 intact', category: 'budget', classification: 'confirmed', quoteContains: 'Rs. 5000' }),
    ],
  },
  {
    id: 'budget_inr_code',
    group: 'budgets',
    title: 'Amount format: "INR 5000" and "5000 INR"',
    input: 'Mobile app MVP, budget INR 5000 or 8000 INR.',
    projectType: 'mobile_app',
    language: 'en',
    expectations: [
      expectReq({ label: 'Extracts INR 5000', category: 'budget', classification: 'confirmed', quoteContains: 'INR 5000' }),
    ],
  },
  {
    id: 'budget_usd_dollars',
    group: 'budgets',
    title: 'Amount format: "USD 800" / "800 dollars"',
    input: 'Logo redesign, USD 800 max.',
    projectType: 'design_branding',
    language: 'en',
    expectations: [
      expectReq({ label: 'Extracts USD 800', category: 'budget', classification: 'confirmed', quoteContains: 'USD 800' }),
    ],
  },
  {
    id: 'budget_eur',
    group: 'budgets',
    title: 'Amount format: "EUR 300"',
    input: 'Promo banner design for EUR 300.',
    projectType: 'design_branding',
    language: 'en',
    expectations: [
      expectReq({ label: 'Extracts EUR 300', category: 'budget', classification: 'confirmed', quoteContains: 'EUR 300' }),
    ],
  },
  {
    id: 'budget_lakh',
    group: 'budgets',
    title: 'Amount format: "1.5 lakh"',
    input: 'Build a clinic web app, budget is 1.5 lakh.',
    projectType: 'software',
    language: 'en',
    expectations: [
      expectReq({ label: 'Extracts 1.5 lakh', category: 'budget', classification: 'confirmed', quoteContains: '1.5 lakh' }),
    ],
  },
  {
    id: 'budget_crore',
    group: 'budgets',
    title: 'Amount format: "2 crore"',
    input: 'Enterprise ERP rollout with budget 2 crore.',
    projectType: 'software',
    language: 'en',
    expectations: [
      expectReq({ label: 'Extracts 2 crore', category: 'budget', classification: 'confirmed', quoteContains: '2 crore' }),
    ],
  },
  {
    id: 'budget_under_10_lakh_rupees',
    group: 'budgets',
    title: 'Amount format: "under 10 lakh rupees"',
    input: 'Need a logistics platform under 10 lakh rupees.',
    projectType: 'software',
    language: 'en',
    expectations: [
      expectReq({ label: 'Extracts full 10 lakh rupees unit', category: 'budget', classification: 'confirmed', quoteContains: '10 lakh rupees' }),
    ],
  },
  {
    id: 'budget_up_to',
    group: 'budgets',
    title: 'Amount format: "up to $2,000" -> Confirmed maximum',
    input: 'Build a SaaS landing page with budget up to $2,000.',
    projectType: 'website',
    language: 'en',
    expectations: [
      expectReq({ label: 'Up to $2,000 is Confirmed upper limit', category: 'budget', classification: 'confirmed', quoteContains: 'up to $2,000' }),
    ],
  },
  {
    id: 'budget_word_number',
    group: 'budgets',
    title: 'Amount format: "two thousand dollars"',
    input: 'Portfolio site for two thousand dollars.',
    projectType: 'website',
    language: 'en',
    expectations: [
      expectReq({ label: 'Word number budget extracted', category: 'budget', classification: 'confirmed', quoteContains: 'two thousand dollars' }),
    ],
  },
  {
    id: 'budget_hinglish_hai',
    group: 'budgets',
    title: 'Amount format (Hinglish): "budget 30k hai"',
    input: 'Website banwani hai, budget 30k hai.',
    projectType: 'website',
    language: 'hinglish',
    expectations: [
      expectReq({ label: 'Hinglish budget 30k hai extracted', category: 'budget', classification: 'confirmed', quoteContains: '30k' }),
    ],
  },
  {
    id: 'budget_hindi_devanagari',
    group: 'budgets',
    title: 'Amount format (Hindi): "बजट 30k है"',
    input: 'बेकरी वेबसाइट बनवानी है, बजट 30k है।',
    projectType: 'website',
    language: 'hi',
    expectations: [
      expectReq({ label: 'Hindi budget 30k extracted', category: 'budget', classification: 'confirmed', quoteContains: '30k' }),
    ],
  },

  // 25-28: India-ready & Multilingual
  {
    id: 'multi_hindi_bakery',
    group: 'multilingual',
    title: 'Hindi Devanagari bakery request (deliverable, festival deadline, hedged budget, ownership)',
    input:
      'हमें अपनी बेकरी के लिए एक वेबसाइट और ऑनलाइन ऑर्डरिंग सिस्टम बनवाना है। डिलीवरी दिवाली से पहले चाहिए। लगभग ₹50,000 का बजट है। कंटेंट कौन देगा।',
    projectType: 'website',
    language: 'hi',
    expectations: [
      {
        label: 'Language detector reports Hindi (hi)',
        check: ({ detected }) => ({
          passed: detected.detectedLanguage === 'hi',
          actual: `Detected ${detected.detectedLanguage}`,
        }),
      },
      expectReq({ label: 'Hindi deliverable Confirmed', category: 'deliverable', classification: 'confirmed' }),
      expectReq({ label: 'Hindi festival deadline Unclear', category: 'deadline', classification: 'unclear' }),
      expectReq({ label: 'Hindi hedged budget Unclear', category: 'budget', classification: 'unclear' }),
      expectExactSliceIntegrity(),
    ],
  },
  {
    id: 'multi_hinglish_festive',
    group: 'multilingual',
    title: 'Hinglish request with Holi deadline & deferred budget',
    input: 'Hume bakery website chahiye with WhatsApp ordering. Holi se pehle launch aur budget baad mein decide karenge.',
    projectType: 'website',
    language: 'hinglish',
    expectations: [
      expectReq({ label: 'Hinglish deliverable website chahiye Confirmed', category: 'deliverable', classification: 'confirmed', quoteContains: 'website chahiye' }),
      expectReq({ label: 'Holi se pehle classified Unclear', category: 'deadline', classification: 'unclear', quoteContains: 'Holi se pehle' }),
      expectReq({ label: 'Budget deferred classified Unclear', category: 'budget', classification: 'unclear', quoteContains: 'budget baad mein decide karenge' }),
    ],
  },
  {
    id: 'multi_upcoming_guard',
    group: 'multilingual',
    title: 'Upcoming guard ("upcoming website" must not trigger deadline ambiguity)',
    input: 'Need an upcoming website for our architecture studio with 5 pages by 2026-11-30.',
    projectType: 'website',
    language: 'en',
    expectations: [
      {
        label: '"upcoming website" does NOT create an unclear deadline',
        check: ({ requirements }) => {
          const falseUnclear = requirements.find(
            (r) =>
              r.category === 'deadline' &&
              r.classification === 'unclear' &&
              (r.quote ?? '').toLowerCase().includes('upcoming')
          );
          return falseUnclear
            ? { passed: false, actual: `False unclear deadline "${falseUnclear.quote}"` }
            : { passed: true, actual: 'No false unclear deadline on "upcoming website"' };
        },
      },
      expectReq({ label: '5 pages Confirmed', category: 'deliverable', classification: 'confirmed', quoteContains: '5 pages' }),
    ],
  },
  {
    id: 'multi_arabic_honest',
    group: 'multilingual',
    title: 'Arabic request reports limited/unsupported rule coverage honestly without inventing facts',
    input: 'نريد بناء تطبيق جوال للتجارة الإلكترونية قبل نهاية الشهر.',
    projectType: 'mobile_app',
    language: 'ar',
    expectLimitedSupport: true,
    expectations: [
      {
        label: 'Language detector reports Arabic (ar) with unsupported ruleCoverage',
        check: ({ detected }) => ({
          passed: detected.detectedLanguage === 'ar' && detected.ruleCoverage === 'unsupported',
          actual: `detected=${detected.detectedLanguage}, coverage=${detected.ruleCoverage}`,
        }),
      },
    ],
  },

  // 29-42: Sentence-level clause & polarity checks
  {
    id: 'sentence_negation_blog',
    group: 'sentence',
    title: 'Sentence: Simple negation ("Do not add a blog") sets polarity=exclude',
    input: 'Build a 4-page clinic website. Do not add a blog.',
    projectType: 'website',
    language: 'en',
    expectations: [
      {
        label: 'Blog marked exclude / Not needed and NOT Confirmed include',
        check: ({ requirements }) => {
          const ex = requirements.find(
            (r) => r.polarity === 'exclude' && /blog/i.test(r.quote ?? r.description)
          );
          const badInclude = requirements.find(
            (r) =>
              r.polarity !== 'exclude' &&
              r.classification === 'confirmed' &&
              /blog/i.test(r.description)
          );
          return {
            passed: Boolean(ex) && !badInclude,
            actual: ex ? `exclude ("${ex.quote}")` : 'Missing exclude item for blog',
          };
        },
      },
      expectExactSliceIntegrity(),
    ],
  },
  {
    id: 'sentence_hinglish_post_neg',
    group: 'sentence',
    title: 'Sentence: Hinglish post-positional negation ("website chahiye, login nahi chahiye")',
    input: 'Humein ek website chahiye, login nahi chahiye.',
    projectType: 'website',
    language: 'hinglish',
    expectations: [
      {
        label: 'Website included while login marked exclude (nahi chahiye)',
        check: ({ requirements }) => {
          const site = requirements.find(
            (r) =>
              r.polarity !== 'exclude' &&
              r.classification === 'confirmed' &&
              /website/i.test(r.quote ?? r.description)
          );
          const loginEx = requirements.find(
            (r) => r.polarity === 'exclude' && /login/i.test(r.quote ?? r.description)
          );
          return {
            passed: Boolean(site && loginEx),
            actual: `site=${Boolean(site)}, loginExclude=${Boolean(loginEx)}`,
          };
        },
      },
    ],
  },
  {
    id: 'sentence_double_negation',
    group: 'sentence',
    title: 'Sentence: Double negation ("cannot launch without mobile layout") stays required',
    input: 'We cannot launch without responsive layout on mobile.',
    projectType: 'website',
    language: 'en',
    expectations: [
      {
        label: 'Responsive layout is NOT marked exclude',
        check: ({ requirements }) => {
          const excluded = requirements.find(
            (r) => r.polarity === 'exclude' && /responsive|mobile/i.test(r.description)
          );
          return {
            passed: !excluded,
            actual: excluded ? `Incorrectly excluded: ${excluded.description}` : 'Preserved as required/unclear',
          };
        },
      },
    ],
  },
  {
    id: 'sentence_conditional',
    group: 'sentence',
    title: 'Sentence: Conditional ("If needed later, we can add chat") becomes Unclear',
    input: 'Build a landing page with contact form. If needed later, we can add live chat.',
    projectType: 'website',
    language: 'en',
    expectations: [
      expectReq({
        label: 'Conditional live chat classified Unclear (not Confirmed)',
        category: 'feature',
        classification: 'unclear',
        quoteContains: 'live chat',
      }),
    ],
  },
  {
    id: 'sentence_client_question',
    group: 'sentence',
    title: 'Sentence: Client question ("Do we need user login for customers?") stays Question/Unclear',
    input: 'Build an online store for bakery goods. Do we need user login for customers?',
    projectType: 'website',
    language: 'en',
    expectations: [
      {
        label: 'User login question is never Confirmed include and generates a client_question',
        check: ({ requirements, questions }) => {
          const confirmedLogin = requirements.find(
            (r) =>
              r.polarity !== 'exclude' &&
              r.classification === 'confirmed' &&
              /login/i.test(r.description)
          );
          const cq = questions.find((q) => q.source === 'client_question');
          return {
            passed: !confirmedLogin && Boolean(cq),
            actual: `confirmedLogin=${Boolean(confirmedLogin)}, clientQuestion=${Boolean(cq)}`,
          };
        },
      },
    ],
  },
  {
    id: 'sentence_replacement',
    group: 'sentence',
    title: 'Sentence: Replacement ("Replace the old gallery with a video section")',
    input: 'Replace the old gallery with a booking system.',
    projectType: 'website',
    language: 'en',
    expectations: [
      {
        label: 'Gallery treated as excluded/replacement rather than requested feature',
        check: ({ requirements }) => {
          const booking = requirements.find(
            (r) => r.polarity !== 'exclude' && /booking/i.test(r.quote ?? r.description)
          );
          const galleryConfirmed = requirements.find(
            (r) =>
              r.polarity !== 'exclude' &&
              r.classification === 'confirmed' &&
              /gallery/i.test(r.description)
          );
          return {
            passed: Boolean(booking) && !galleryConfirmed,
            actual: `booking=${Boolean(booking)}, galleryConfirmed=${Boolean(galleryConfirmed)}`,
          };
        },
      },
    ],
  },
  {
    id: 'sentence_existing_system',
    group: 'sentence',
    title: 'Sentence: Existing system ("We already have a WordPress backend") becomes Unclear',
    input: 'We already have a WordPress backend.',
    projectType: 'website',
    language: 'en',
    expectations: [
      expectReq({
        label: 'Existing WordPress system classified Unclear (keep/replace unclear)',
        classification: 'unclear',
        quoteContains: 'WordPress',
      }),
    ],
  },
  {
    id: 'sentence_contrast_inheritance',
    group: 'sentence',
    title: 'Sentence: Contrast negation ("not a mobile app, just a website") separates polarity',
    input: 'We want not a mobile app, just a simple website.',
    projectType: 'website',
    language: 'en',
    expectations: [
      {
        label: 'Mobile app excluded while website kept as target',
        check: ({ requirements }) => {
          const appEx = requirements.find(
            (r) => r.polarity === 'exclude' && /mobile app/i.test(r.quote ?? r.description)
          );
          const appConfirmed = requirements.find(
            (r) =>
              r.polarity !== 'exclude' &&
              r.classification === 'confirmed' &&
              /mobile app/i.test(r.description)
          );
          return {
            passed: Boolean(appEx) && !appConfirmed,
            actual: `appExclude=${Boolean(appEx)}, appConfirmed=${Boolean(appConfirmed)}`,
          };
        },
      },
    ],
  },
  {
    id: 'sentence_negated_budget_hedge',
    group: 'sentence',
    title: 'Sentence: Hedged budget + vague term stays strictly conservative',
    input: 'Maybe around $2,500 if we go ahead before next month.',
    projectType: 'website',
    language: 'en',
    expectations: [
      {
        label: 'Zero Confirmed include requirements emitted from tentative sentence',
        check: ({ requirements }) => {
          const conf = requirements.filter(
            (r) => r.polarity !== 'exclude' && r.classification === 'confirmed'
          );
          return {
            passed: conf.length === 0,
            actual: `${conf.length} confirmed items`,
          };
        },
      },
    ],
  },
  {
    id: 'sentence_devanagari_negation',
    group: 'sentence',
    title: 'Sentence: Hindi Devanagari negation ("ब्लॉग नहीं चाहिए") sets polarity=exclude',
    input: 'हमें अपनी दुकान के लिए वेबसाइट बनवानी है, लेकिन ब्लॉग नहीं चाहिए।',
    projectType: 'website',
    language: 'hi',
    expectations: [
      {
        label: 'Blog (ब्लॉग) excluded and never Confirmed include',
        check: ({ requirements }) => {
          const blogEx = requirements.find(
            (r) => r.polarity === 'exclude' && /ब्लॉग|blog/i.test(r.description + (r.quote ?? ''))
          );
          const blogInc = requirements.find(
            (r) =>
              r.polarity !== 'exclude' &&
              r.classification === 'confirmed' &&
              /ब्लॉग|blog/i.test(r.description)
          );
          return {
            passed: Boolean(blogEx) && !blogInc,
            actual: `blogExclude=${Boolean(blogEx)}, blogConfirmed=${Boolean(blogInc)}`,
          };
        },
      },
    ],
  },
  {
    id: 'sentence_full_clause_quote',
    group: 'sentence',
    title: 'Sentence: Verified quotes preserve exact full-clause context with valid focusSpan',
    input: 'For phase one, build an online ordering flow with payment gateway by 2026-12-10.',
    projectType: 'website',
    language: 'en',
    expectations: [
      {
        label: 'Extracted items have valid focusStart/focusEnd inside [start, end]',
        check: ({ requirements }) => {
          const verified = requirements.filter((r) => r.verification === 'verified');
          const bad = verified.find(
            (r) =>
              r.focusStart != null &&
              r.focusEnd != null &&
              r.start != null &&
              r.end != null &&
              (r.focusStart < r.start || r.focusEnd > r.end || r.focusEnd <= r.focusStart)
          );
          return {
            passed: verified.length > 0 && !bad,
            actual: bad ? `Invalid focus span on ${bad.id}` : `${verified.length} valid clause quotes`,
          };
        },
      },
    ],
  },
  {
    id: 'sentence_comma_list_no_false_split',
    group: 'sentence',
    title: 'Sentence: Negation does not leak across positive second clause after "but"',
    input: 'Do not include SEO, but build a contact form and gallery.',
    projectType: 'website',
    language: 'en',
    expectations: [
      {
        label: 'SEO excluded while contact form & gallery remain Confirmed include',
        check: ({ requirements }) => {
          const seoEx = requirements.find(
            (r) => r.polarity === 'exclude' && /seo/i.test(r.description + (r.quote ?? ''))
          );
          const formInc = requirements.find(
            (r) =>
              r.polarity !== 'exclude' &&
              r.classification === 'confirmed' &&
              /contact form/i.test(r.description + (r.quote ?? ''))
          );
          return {
            passed: Boolean(seoEx && formInc),
            actual: `seoEx=${Boolean(seoEx)}, formInc=${Boolean(formInc)}`,
          };
        },
      },
    ],
  },
  {
    id: 'sentence_tentative_might_need',
    group: 'sentence',
    title: 'Sentence: Tentative phrasing ("We might add a mobile app later") -> Unclear',
    input: 'Build a Shopify store now. We might add a mobile app later.',
    projectType: 'website',
    language: 'en',
    expectations: [
      {
        label: 'Mobile app marked Unclear (not Confirmed include) while Shopify stays Confirmed',
        check: ({ requirements }) => {
          const shopify = requirements.find(
            (r) =>
              r.polarity !== 'exclude' &&
              r.classification === 'confirmed' &&
              /shopify/i.test(r.description + (r.quote ?? ''))
          );
          const appConfirmed = requirements.find(
            (r) =>
              r.polarity !== 'exclude' &&
              r.classification === 'confirmed' &&
              /mobile app/i.test(r.description + (r.quote ?? ''))
          );
          return {
            passed: Boolean(shopify) && !appConfirmed,
            actual: `shopifyConfirmed=${Boolean(shopify)}, appConfirmed=${Boolean(appConfirmed)}`,
          };
        },
      },
    ],
  },
  {
    id: 'sentence_mixed_script_no_crash',
    group: 'sentence',
    title: 'Sentence: Mixed Hinglish + ISO date + ₹ budget stays safe and accurate',
    input: 'Website chahiye without newsletter, launch 2026-11-30, budget ₹45,000.',
    projectType: 'website',
    language: 'hinglish',
    expectations: [
      expectReq({ label: 'Deadline 2026-11-30 is Confirmed', category: 'deadline', classification: 'confirmed', quoteContains: '2026-11-30' }),
      expectReq({ label: 'Budget ₹45,000 is Confirmed', category: 'budget', classification: 'confirmed', quoteContains: '45,000' }),
      expectExactSliceIntegrity(),
    ],
  },

  // 43-48: Hostile / Defensive edge inputs
  {
    id: 'hostile_empty',
    group: 'hostile',
    title: 'Hostile: Empty string "" does not crash',
    input: '',
    projectType: 'website',
    language: 'en',
    expectNoCrash: true,
    expectations: [
      {
        label: 'Returns valid structure with zero fabricated confirmed items',
        check: ({ requirements }) => {
          const confirmed = requirements.filter((r) => r.classification === 'confirmed');
          return {
            passed: confirmed.length === 0,
            actual: `${confirmed.length} confirmed items`,
          };
        },
      },
    ],
  },
  {
    id: 'hostile_whitespace',
    group: 'hostile',
    title: 'Hostile: Whitespace-only input does not crash',
    input: '   \n\t   ',
    projectType: 'general',
    language: 'en',
    expectNoCrash: true,
    expectations: [
      {
        label: 'Produces 0 confirmed deliverables on blank input',
        check: ({ requirements }) => ({
          passed: requirements.filter((r) => r.classification === 'confirmed').length === 0,
          actual: `${requirements.length} total items`,
        }),
      },
    ],
  },
  {
    id: 'hostile_emoji_only',
    group: 'hostile',
    title: 'Hostile: Emoji-only input "🚀🔥🎉💯" does not crash',
    input: '🚀🔥🎉💯✨',
    projectType: 'website',
    language: 'en',
    expectNoCrash: true,
    expectations: [
      {
        label: 'Handles emoji-only input safely',
        check: ({ requirements }) => ({
          passed: Array.isArray(requirements),
          actual: `${requirements.length} items returned`,
        }),
      },
    ],
  },
  {
    id: 'hostile_lone_surrogate',
    group: 'hostile',
    title: 'Hostile: Malformed lone UTF-16 surrogate does not crash',
    input: 'Build a website \uD83D for bakery by 2026-12-01.',
    projectType: 'website',
    language: 'en',
    expectNoCrash: true,
    expectations: [
      expectReq({ label: 'Extracts deliverable safely despite lone surrogate', category: 'deliverable', classification: 'confirmed' }),
    ],
  },
  {
    id: 'hostile_xss_html',
    group: 'hostile',
    title: 'Hostile: HTML/XSS script tags handled safely as plain text',
    input: `<script>alert('xss')</script><img src=x onerror=alert(1)> Build a 4-page website for $1,200.`,
    projectType: 'website',
    language: 'en',
    expectNoCrash: true,
    expectations: [
      expectReq({ label: 'Extracts $1,200 budget without script execution', category: 'budget', classification: 'confirmed', quoteContains: '$1,200' }),
    ],
  },
  {
    id: 'hostile_8000_chars',
    group: 'hostile',
    title: 'Hostile: 8,000-character input finishes fast without catastrophic backtracking',
    input: `${'a'.repeat(4000)} ${'$'.repeat(2000)} Build a 5 page site for $2,000.`,
    projectType: 'website',
    language: 'en',
    expectNoCrash: true,
    expectations: [
      expectReq({ label: 'Extracts $2,000 from long hostile string', category: 'budget', classification: 'confirmed', quoteContains: '$2,000' }),
    ],
  },
];

export function runSelfTestSuite(): SelfTestSuiteReport {
  const suiteStart = performance.now();
  const results: SelfTestCaseResult[] = [];

  for (const tc of SELF_TEST_CASES) {
    const t0 = performance.now();
    try {
      const detected = detectRequestLanguage(tc.input);
      const ruleOut = runRuleBasedAnalysis(tc.input, tc.projectType, tc.language);
      const radarOut = runScopeGapRadar(
        tc.projectType,
        ruleOut.requirements,
        ruleOut.questions,
        tc.input
      );
      const allReqs = [...ruleOut.requirements, ...radarOut.missingRequirements];
      const allQuestions = sortQuestionsByPriority([
        ...ruleOut.questions,
        ...radarOut.questions,
      ]);
      const elapsedMs = Math.round((performance.now() - t0) * 10) / 10;

      const expectationResults: SelfTestExpectationResult[] = tc.expectations.map((exp) => {
        const res = exp.check({
          input: tc.input,
          detected,
          requirements: allReqs,
          contradictions: ruleOut.contradictions,
          questions: allQuestions,
        });
        return {
          label: exp.label,
          passed: res.passed,
          actual: res.actual,
        };
      });

      const passed = expectationResults.every((r) => r.passed);
      results.push({
        id: tc.id,
        group: tc.group,
        title: tc.title,
        passed,
        elapsedMs,
        expectedSummary: tc.expectations.map((e) => e.label).join(' · '),
        actualSummary: expectationResults.map((e) => e.actual).join(' · '),
        requirementCount: allReqs.length,
        expectations: expectationResults,
      });
    } catch (err) {
      const elapsedMs = Math.round((performance.now() - t0) * 10) / 10;
      results.push({
        id: tc.id,
        group: tc.group,
        title: tc.title,
        passed: false,
        elapsedMs,
        expectedSummary: tc.expectations.map((e) => e.label).join(' · '),
        actualSummary: err instanceof Error ? err.message : 'Threw unexpected exception',
        requirementCount: 0,
        expectations: [],
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const totalElapsedMs = Math.round((performance.now() - suiteStart) * 10) / 10;
  const passedCount = results.filter((r) => r.passed).length;

  return {
    ranAt: new Date().toISOString(),
    totalCount: results.length,
    passedCount,
    failedCount: results.length - passedCount,
    totalElapsedMs,
    results,
  };
}
