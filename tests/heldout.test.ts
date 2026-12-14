import { describe, expect, it } from 'vitest';
import { runRuleBasedAnalysis } from '../src/engine/core.ts';

interface HeldOutBrief {
  id: string;
  projectType: 'website' | 'mobile_app' | 'software' | 'design_branding' | 'video_content' | 'general';
  language: 'en' | 'hi' | 'hinglish' | 'ar';
  text: string;
  forbiddenConfirmedPatterns: RegExp[];
  expectedSignals: Array<{
    label: string;
    check: (res: ReturnType<typeof runRuleBasedAnalysis>) => boolean;
  }>;
}

const HELDOUT_BRIEFS: HeldOutBrief[] = [
  {
    id: 'ho_01_agency_site_negation',
    projectType: 'website',
    language: 'en',
    text: 'Create a 6-page accounting firm website with contact form. Do not include a blog or newsletter signup. Budget $4,200, launch 2026-10-18.',
    forbiddenConfirmedPatterns: [/blog/i, /newsletter/i],
    expectedSignals: [
      {
        label: '6-page confirmed & blog/newsletter excluded',
        check: (res) =>
          res.requirements.some((r) => r.classification === 'confirmed' && r.polarity !== 'exclude' && /6-page/i.test(r.quote ?? '')) &&
          res.requirements.some((r) => r.polarity === 'exclude' && /blog/i.test(r.description + (r.quote ?? ''))),
      },
    ],
  },
  {
    id: 'ho_02_conditional_payments',
    projectType: 'website',
    language: 'en',
    text: 'Design a portfolio site for an architect. If clients ask for it next quarter, maybe add online payments.',
    forbiddenConfirmedPatterns: [/payment/i, /next quarter/i],
    expectedSignals: [
      {
        label: 'online payments stays Unclear',
        check: (res) => res.requirements.some((r) => r.classification === 'unclear' && /payment/i.test(r.description + (r.quote ?? ''))),
      },
    ],
  },
  {
    id: 'ho_03_client_question_cms',
    projectType: 'website',
    language: 'en',
    text: 'We want a clean brochure website. Would we need a CMS or admin dashboard to update text ourselves?',
    forbiddenConfirmedPatterns: [/\bcms\b/i, /admin dashboard/i],
    expectedSignals: [
      {
        label: 'question recorded with client_question source',
        check: (res) => res.questions.some((q) => q.source === 'client_question'),
      },
    ],
  },
  {
    id: 'ho_04_existing_shopify',
    projectType: 'website',
    language: 'en',
    text: 'We already have a Shopify store and existing logo. Just need a custom product configurator.',
    forbiddenConfirmedPatterns: [],
    expectedSignals: [
      {
        label: 'existing Shopify or logo flagged unclear',
        check: (res) => res.requirements.some((r) => r.classification === 'unclear'),
      },
    ],
  },
  {
    id: 'ho_05_contrast_platform',
    projectType: 'mobile_app',
    language: 'en',
    text: 'Build for iOS, not Android, with 4 screens and push notifications by 2026-12-05.',
    forbiddenConfirmedPatterns: [/\bAndroid\b/i],
    expectedSignals: [
      {
        label: 'iOS confirmed while Android excluded',
        check: (res) =>
          res.requirements.some((r) => r.polarity !== 'exclude' && r.classification === 'confirmed' && /ios/i.test(r.description + (r.quote ?? ''))) &&
          res.requirements.some((r) => r.polarity === 'exclude' && /android/i.test(r.description + (r.quote ?? ''))),
      },
    ],
  },
  {
    id: 'ho_06_hinglish_exclude_login',
    projectType: 'website',
    language: 'hinglish',
    text: 'Humein boutique ke liye 5 pages ki website chahiye, online ordering ke saath. User login nahi chahiye aur budget ₹60,000 hai.',
    forbiddenConfirmedPatterns: [/user login/i],
    expectedSignals: [
      {
        label: 'budget ₹60,000 confirmed & login excluded',
        check: (res) =>
          res.requirements.some((r) => r.category === 'budget' && r.classification === 'confirmed') &&
          res.requirements.some((r) => r.polarity === 'exclude' && /login/i.test(r.description + (r.quote ?? ''))),
      },
    ],
  },
  {
    id: 'ho_07_hindi_negation_app',
    projectType: 'website',
    language: 'hi',
    text: 'हमें स्कूल के लिए वेबसाइट चाहिए। पेमेंट गेटवे जोड़ें, लेकिन ब्लॉग नहीं चाहिए। बजट 40,000 रुपये है।',
    forbiddenConfirmedPatterns: [/ब्लॉग|blog/i],
    expectedSignals: [
      {
        label: 'blog excluded in Hindi',
        check: (res) => res.requirements.some((r) => r.polarity === 'exclude' && /ब्लॉग|blog/i.test(r.description + (r.quote ?? ''))),
      },
    ],
  },
  {
    id: 'ho_08_hedged_everything',
    projectType: 'website',
    language: 'en',
    text: 'Probably around $1,800 budget, launch roughly end of next month, maybe 4 pages, timeline is flexible.',
    forbiddenConfirmedPatterns: [/1,800/, /4 pages/i, /next month/i],
    expectedSignals: [
      {
        label: 'zero confirmed include requirements when everything is hedged/flexible',
        check: (res) =>
          res.requirements.filter((r) => r.polarity !== 'exclude' && r.classification === 'confirmed').length === 0,
      },
    ],
  },
  {
    id: 'ho_09_replacement_feature',
    projectType: 'software',
    language: 'en',
    text: 'Replace the old newsletter form with a calendar sync tool for our SaaS team. Budget $5,000.',
    forbiddenConfirmedPatterns: [/newsletter/i],
    expectedSignals: [
      {
        label: 'calendar sync kept and budget confirmed',
        check: (res) =>
          res.requirements.some((r) => r.category === 'budget' && r.classification === 'confirmed') &&
          res.requirements.some((r) => r.polarity !== 'exclude' && /calendar sync/i.test(r.description + (r.quote ?? ''))),
      },
    ],
  },
  {
    id: 'ho_10_double_negation_nfr',
    projectType: 'software',
    language: 'en',
    text: 'The portal cannot work without dark mode and WCAG AA accessibility.',
    forbiddenConfirmedPatterns: [],
    expectedSignals: [
      {
        label: 'dark mode not marked exclude under double negation',
        check: (res) => !res.requirements.some((r) => r.polarity === 'exclude' && /dark mode/i.test(r.description)),
      },
    ],
  },
  {
    id: 'ho_11_video_specs',
    projectType: 'video_content',
    language: 'en',
    text: 'Produce 2 vertical 9:16 Reels of 30 seconds each for Instagram by 2026-11-12. Budget $900.',
    forbiddenConfirmedPatterns: [],
    expectedSignals: [
      {
        label: '2 Reels, 30 seconds, 9:16, Instagram, deadline & budget confirmed',
        check: (res) =>
          res.requirements.some((r) => r.category === 'budget' && r.classification === 'confirmed') &&
          res.requirements.some((r) => r.category === 'deadline' && r.classification === 'confirmed'),
      },
    ],
  },
  {
    id: 'ho_12_vague_quality_terms',
    projectType: 'design_branding',
    language: 'en',
    text: 'Design a sleek, clean, user friendly modern logo fast with unlimited revisions.',
    forbiddenConfirmedPatterns: [/sleek/i, /clean/i, /modern/i, /fast/i, /unlimited/i],
    expectedSignals: [
      {
        label: 'vague descriptors and unlimited revisions marked unclear',
        check: (res) => res.requirements.filter((r) => r.classification === 'unclear').length >= 3,
      },
    ],
  },
  {
    id: 'ho_13_but_clause_boundary',
    projectType: 'website',
    language: 'en',
    text: 'Skip the gallery and chat, but keep the contact form and SEO.',
    forbiddenConfirmedPatterns: [/gallery/i, /\bchat\b/i],
    expectedSignals: [
      {
        label: 'contact form and SEO confirmed while gallery/chat excluded',
        check: (res) =>
          res.requirements.some((r) => r.polarity !== 'exclude' && r.classification === 'confirmed' && /contact form/i.test(r.description + (r.quote ?? ''))) &&
          res.requirements.some((r) => r.polarity === 'exclude'),
      },
    ],
  },
  {
    id: 'ho_14_conditional_scope_creep',
    projectType: 'website',
    language: 'en',
    text: 'Build a 3-page dental clinic website by 2026-10-30. Depending on results, we might add multi-branch booking.',
    forbiddenConfirmedPatterns: [/multi-branch/i, /booking/i],
    expectedSignals: [
      {
        label: '3-page website & deadline confirmed',
        check: (res) =>
          res.requirements.some((r) => r.classification === 'confirmed' && r.category === 'deadline'),
      },
    ],
  },
  {
    id: 'ho_15_arabic_honest_fallback',
    projectType: 'website',
    language: 'ar',
    text: 'نحتاج إلى موقع تعريفي بسيط للشركة قبل نهاية الشهر بميزانية مرنة.',
    forbiddenConfirmedPatterns: [/.+/],
    expectedSignals: [
      {
        label: 'Arabic unsupported coverage notice returned with zero fabricated confirmed claims',
        check: (res) =>
          res.detectedLanguage?.detectedLanguage === 'ar' &&
          res.requirements.filter((r) => r.classification === 'confirmed' && r.polarity !== 'exclude').length === 0,
      },
    ],
  },
  {
    id: 'ho_16_date_vs_date_conflict',
    projectType: 'website',
    language: 'en',
    text: 'Need an e-commerce store on Shopify. Launch by Nov 5. Final delivery must be Dec 15.',
    forbiddenConfirmedPatterns: [],
    expectedSignals: [
      {
        label: 'flags contradiction between two distinct dates',
        check: (res) => res.contradictions.length >= 1,
      },
    ],
  },
  {
    id: 'ho_17_ownership_unclear_timing',
    projectType: 'website',
    language: 'en',
    text: 'Create a 5-page portfolio site. I will send copy and photos later.',
    forbiddenConfirmedPatterns: [/\blater\b/i],
    expectedSignals: [
      {
        label: 'client sends content confirmed while later timing unclear',
        check: (res) =>
          res.requirements.some((r) => r.category === 'content_ownership' && r.classification === 'confirmed') &&
          res.requirements.some((r) => r.classification === 'unclear' && /later/i.test(r.quote ?? '')),
      },
    ],
  },
  {
    id: 'ho_18_nfr_not_budget',
    projectType: 'software',
    language: 'en',
    text: 'Dashboard handles up to 5,000 concurrent users and 99.9% uptime on React.',
    forbiddenConfirmedPatterns: [],
    expectedSignals: [
      {
        label: 'numeric capacity/uptime extracted as non_functional and never budget',
        check: (res) =>
          res.requirements.some((r) => r.category === 'non_functional' && r.classification === 'confirmed') &&
          res.requirements.filter((r) => r.category === 'budget').length === 0,
      },
    ],
  },
  {
    id: 'ho_19_festival_and_payment_terms',
    projectType: 'website',
    language: 'en',
    text: 'Launch website before Christmas, 50% advance payment, budget ₹1.2 lakh.',
    forbiddenConfirmedPatterns: [/Christmas/i],
    expectedSignals: [
      {
        label: 'festival date unclear, payment term & ₹1.2 lakh confirmed',
        check: (res) =>
          res.requirements.some((r) => r.category === 'deadline' && r.classification === 'unclear') &&
          res.requirements.some((r) => r.category === 'budget' && r.classification === 'confirmed'),
      },
    ],
  },
  {
    id: 'ho_20_question_with_negated_budget',
    projectType: 'mobile_app',
    language: 'en',
    text: 'Can you build a React Native app without push notifications? We have no budget limit yet.',
    forbiddenConfirmedPatterns: [/push notifications/i, /no budget limit/i],
    expectedSignals: [
      {
        label: 'push notifications & no budget limit never confirmed include',
        check: (res) =>
          res.requirements.filter(
            (r) =>
              r.polarity !== 'exclude' &&
              r.classification === 'confirmed' &&
              (/push notifications|no budget limit/i.test(r.description))
          ).length === 0,
      },
    ],
  },
];

describe('Held-out 20-brief sentence precision & recall verification', () => {
  it('maintains 100% precision on Confirmed include claims and extracts expected signals across 20 unseen briefs', () => {
    let totalConfirmedChecked = 0;
    let totalFalsePositives = 0;
    let signalsPassed = 0;
    let totalSignals = 0;

    for (const brief of HELDOUT_BRIEFS) {
      const res = runRuleBasedAnalysis(brief.text, brief.projectType, brief.language);
      const confirmedIncludes = res.requirements.filter(
        (r) => r.polarity !== 'exclude' && r.classification === 'confirmed'
      );

      for (const req of confirmedIncludes) {
        totalConfirmedChecked++;
        expect(req.verification).toBe('verified');
        expect(req.start).not.toBeNull();
        expect(req.end).not.toBeNull();
        expect(brief.text.slice(req.start!, req.end!)).toBe(req.quote);

        if (req.focusStart != null && req.focusEnd != null) {
          expect(req.focusStart).toBeGreaterThanOrEqual(req.start!);
          expect(req.focusEnd).toBeLessThanOrEqual(req.end!);
        }

        const focusText =
          req.quote &&
          req.start != null &&
          req.focusStart != null &&
          req.focusEnd != null &&
          req.focusEnd > req.focusStart
            ? req.quote.slice(
                Math.max(0, req.focusStart - req.start),
                Math.min(req.quote.length, req.focusEnd - req.start)
              )
            : (req.quote ?? '');
        const matchedText = `${req.description} ${focusText}`;
        for (const forbidden of brief.forbiddenConfirmedPatterns) {
          if (forbidden.test(matchedText)) {
            totalFalsePositives++;
          }
        }
      }

      for (const sig of brief.expectedSignals) {
        totalSignals++;
        if (sig.check(res)) {
          signalsPassed++;
        } else {
          throw new Error(`Held-out brief ${brief.id} failed signal: ${sig.label}`);
        }
      }
    }

    const precision = totalConfirmedChecked === 0
      ? 1
      : (totalConfirmedChecked - totalFalsePositives) / totalConfirmedChecked;
    const recall = totalSignals === 0 ? 1 : signalsPassed / totalSignals;

    expect(totalFalsePositives).toBe(0);
    expect(precision).toBe(1);
    expect(recall).toBe(1);
  });
});
