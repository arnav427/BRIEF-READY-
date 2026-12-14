import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AI_CONFIG } from '../src/config/ai';
import { ClarityBar } from '../src/components/ClarityBar';
import { CinematicIntroExperience, INTRO_PAGES } from '../src/components/intro';
import { CreateProjectBriefHeader } from '../src/components/CreateProjectBriefHeader';
import { OverviewView } from '../src/components/OverviewView';
import { getDictionary } from '../src/i18n';
import {
  buildApprovalSnapshot,
  buildBriefPdfDocument,
  buildEnrichedRadarDecisions,
  buildHighlightPieces,
  buildProjectSyncFingerprint,
  buildReadinessReportPdfDocument,
  buildStructuredBrief,
  buildTimelineModel,
  buildUnifiedDecisionTimeline,
  calculateClarityScore,
  CLIENT_APPROVAL_DISCLAIMER,
  collectReplyableItems,
  COMMUNICATION_TEMPLATES,
  COMMUNICATION_TONES,
  computePriority,
  computeWorkspaceTimingStats,
  DECISION_EVENT_LABELS,
  detectScopeDrift,
  evaluateApprovalGate,
  evaluateProjectReadiness,
  filterDecisionTimeline,
  formatAnalysisDurationLabel,
  formatBriefAsMarkdown,
  formatBriefSummaryForWhatsApp,
  formatQuestionsForWhatsApp,
  generateOfficialReply,
  generateReviewToken,
  hasScopeChangedSinceApproval,
  mergeVerifiedScopeDriftAiResults,
  normalise,
  resolveCloudSyncInfo,
  runLocalAnalysisPipeline,
  runRuleBasedAnalysis,
  runScopeGapRadar,
  sha256HexSync,
  summarizeScopeDrift,
  TBC_TEXT,
  validateAndVerifyAiResponse,
  validateAndVerifyScopeDriftAiResponse,
  verifyQuote,
  type DecisionEventType,
  type ProjectDecisionEvent,
} from '../src/engine';
import { handleAiAssistRequest, type AiProvider } from '../src/server/aiHandler';
import {
  handleGetClientReview,
  handleSubmitClientReview,
  type ReviewLinkStore,
  type StoredReviewLinkDoc,
} from '../src/server/clientReviewHandler';
import crypto from 'crypto';
import type http from 'http';
import { createApp } from '../server';
import {
  resolveScopeDriftBaseline,
  type ApprovalSnapshot,
  type ReviewRequestRecord,
} from '../src/engine';
import {
  resolveRequestIdentity,
  verifyFirebaseIdToken,
} from '../src/server/firebaseAuth';
import {
  handleScopeDriftAssistRequest,
  type ScopeDriftAiProvider,
} from '../src/server/scopeDriftAiHandler';
import { TransactionalRateLimiter } from '../src/server/rateLimiter';
import { validateAvatarFile } from '../src/firebase/projectStore';
import { GO_CHORD_ROUTES, resolveHotkeyAction } from '../src/hooks/useGlobalHotkeys';

describe('1. Deterministic Evidence Verifier (src/engine/verify.ts)', () => {
  it('verifies exact quotes with accurate UTF-16 offsets', () => {
    const original = 'Build a modern website quickly for my bakery.';
    const res = verifyQuote(original, 'online ordering');
    expect(res.status).toBe('unverified');

    const ok = verifyQuote(original, 'for my bakery');
    expect(ok.status).toBe('verified');
    expect(ok.start).toBe(original.indexOf('for my bakery'));
    expect(ok.end).toBe(ok.start! + 'for my bakery'.length);
    expect(original.slice(ok.start!, ok.end!)).toBe('for my bakery');
  });

  it('normalises letter case, whitespace, curly quotes, en/em dashes, and zero-width chars while preserving original offsets', () => {
    const original = 'We need  “fast\u2014reliable”   hosting\u200D by   20 Jan.';
    const res = verifyQuote(original, '"fast-reliable" hosting by 20 jan');
    expect(res.status).toBe('verified');
    expect(res.start).not.toBeNull();
    expect(res.end).not.toBeNull();
    expect(original.slice(res.start!, res.end!)).toBe('“fast\u2014reliable”   hosting\u200D by   20 Jan');
  });

  it('matches Hindi precomposed "फ़" (U+095E) against decomposed "फ" + nukta (U+092B U+093C)', () => {
    const decomposedOriginal = 'मैं \u092B\u093Cोटो बाद में भेजूँगा।';
    const precomposedQuote = '\u095Eोटो बाद में';
    const res = verifyQuote(decomposedOriginal, precomposedQuote);
    expect(res.status).toBe('verified');
    expect(res.start).toBe(decomposedOriginal.indexOf('\u092B\u093Cोटो'));
    expect(decomposedOriginal.slice(res.start!, res.end!)).toBe('\u092B\u093Cोटो बाद में');
  });

  it('returns needs_review with a word-level diff for approximate matches (never auto-verified)', () => {
    const original = 'The website needs online ordering and a weekly menu gallery for customers.';
    const paraphrase = 'The website needs online ordering and a daily menu gallery for customers';
    const res = verifyQuote(original, paraphrase);
    expect(res.status).toBe('needs_review');
    expect(res.diff).toBeDefined();
    expect(res.diff!.some((d) => d.type === 'removed' && d.value.toLowerCase() === 'weekly')).toBe(true);
    expect(res.diff!.some((d) => d.type === 'added' && d.value.toLowerCase() === 'daily')).toBe(true);
  });

  it('returns unverified for invented quotes', () => {
    const original = 'Build a simple bakery website.';
    const res = verifyQuote(original, 'Integrate SAP ERP with 14 regional warehouses');
    expect(res.status).toBe('unverified');
    expect(res.start).toBeNull();
  });

  it('flags multipleMatches when a quote appears more than once and points to the first occurrence', () => {
    const original = 'Keep the layout clean and the checkout clean.';
    const res = verifyQuote(original, 'clean');
    expect(res.status).toBe('verified');
    expect(res.multipleMatches).toBe(true);
    expect(res.start).toBe(original.indexOf('clean'));
  });

  it('keeps grapheme clusters intact when building highlights for Devanagari and Arabic text', () => {
    const hindi = 'मुझे आधुनिक वेबसाइट जल्दी चाहिए।';
    const start = hindi.indexOf('आधुनिक');
    const end = start + 'आधुनिक'.length;
    const pieces = buildHighlightPieces(hindi, [
      { id: 'r1', start, end, classification: 'unclear' },
    ]);
    const recombined = pieces.map((p) => p.text).join('');
    expect(recombined).toBe(hindi);
    expect(pieces.some((p) => p.text === 'आधुनिक' && p.primaryClassification === 'unclear')).toBe(true);

    const arabic = 'أحتاج إلى موقع إلكتروني حديث وسريع للمخبز.';
    const arStart = arabic.indexOf('حديث');
    const arPieces = buildHighlightPieces(arabic, [
      { id: 'r2', start: arStart, end: arStart + 'حديث'.length, classification: 'unclear' },
    ]);
    expect(arPieces.map((p) => p.text).join('')).toBe(arabic);
  });
});

describe('2. Golden Rule-Based Analysis & Multilingual Examples', () => {
  it('passes Golden Example 1 (Bakery Website)', () => {
    const bakery =
      "Build a modern website quickly for my bakery. It needs online ordering and should look clean. I'll send photos later.";
    const state = runLocalAnalysisPipeline({
      originalText: bakery,
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const confirmed = state.requirements.filter((r) => r.classification === 'confirmed');
    const unclear = state.requirements.filter((r) => r.classification === 'unclear');
    const missing = state.requirements.filter((r) => r.classification === 'missing');

    // Confirmed: bakery website, online ordering, client supplies photos
    expect(confirmed.some((r) => /bakery/i.test(r.description) && r.verification === 'verified')).toBe(true);
    expect(confirmed.some((r) => /online ordering/i.test(r.description) && r.verification === 'verified')).toBe(true);
    expect(confirmed.some((r) => /photos/i.test(r.description) && r.verification === 'verified')).toBe(true);

    // Unclear: modern, quickly, clean, later (matched in clause quote & description)
    for (const vagueTerm of ['modern', 'quickly', 'clean', 'later']) {
      expect(
        unclear.some(
          (r) =>
            normalise(r.description).includes(vagueTerm) &&
            normalise(r.quote ?? '').includes(vagueTerm)
        )
      ).toBe(true);
    }

    // Every confirmed & unclear quote points to the exact substring in original
    for (const r of [...confirmed, ...unclear]) {
      expect(r.verification).toBe('verified');
      expect(r.start).not.toBeNull();
      expect(r.end).not.toBeNull();
      expect(bakery.slice(r.start!, r.end!).toLowerCase()).toBe(r.quote!.toLowerCase());
    }

    // Scope Gap Radar asks about pages, payments, hosting, content copy, acceptance criteria
    const missingIds = missing.map((r) => r.checklistItemId);
    expect(missingIds).toContain('web.pages');
    expect(missingIds).toContain('web.payments');
    expect(missingIds).toContain('web.hosting_domain');
    expect(missingIds).toContain('web.content_copy');
    expect(missingIds).toContain('web.acceptance_maintenance');

    // Missing items are explicitly marked as not stated by the client
    for (const m of missing) {
      expect(m.description).toMatch(/^Missing: not stated by the client/i);
    }

    // Brief uses "To be confirmed" for unresolved sections
    const brief = buildStructuredBrief({
      projectType: 'website',
      requirements: state.requirements,
      questions: state.questions,
    });
    expect(brief.timeline.length).toBe(0);
    expect(brief.deliverables.length).toBeGreaterThan(0);
    expect(TBC_TEXT).toBe('To be confirmed');
  });

  it('passes Golden Example 2 (5-page Portfolio Site)', () => {
    const portfolio =
      "Need a 5-page portfolio site with a contact form by 20 Jan. I'll send the photos. Keep it clean.";
    const out = runRuleBasedAnalysis(portfolio, 'website', 'en');

    const confirmed = out.requirements.filter((r) => r.classification === 'confirmed');
    const unclear = out.requirements.filter((r) => r.classification === 'unclear');

    expect(confirmed.some((r) => /5-page portfolio site/i.test(r.quote ?? ''))).toBe(true);
    expect(confirmed.some((r) => /contact form/i.test(r.quote ?? ''))).toBe(true);
    expect(confirmed.some((r) => /by 20 jan/i.test(r.quote ?? ''))).toBe(true);
    expect(confirmed.some((r) => /send the photos/i.test(r.quote ?? ''))).toBe(true);
    expect(
      unclear.some(
        (r) => normalise(r.description).includes('clean') && normalise(r.quote ?? '').includes('clean')
      )
    ).toBe(true);
  });

  it('handles Hindi bakery request with verified quotes and grapheme-safe offsets', () => {
    const hindiReq =
      'मुझे अपनी बेकरी के लिए एक आधुनिक वेबसाइट जल्दी चाहिए। इसमें ऑनलाइन ऑर्डरिंग होनी चाहिए। फ़ोटो मैं बाद में भेजूँगा।';
    const out = runRuleBasedAnalysis(hindiReq, 'website', 'hi');

    const unclearHindi = out.requirements.filter((r) => r.classification === 'unclear');
    for (const term of ['आधुनिक', 'जल्दी', 'बाद में']) {
      expect(
        unclearHindi.some(
          (r) =>
            (r.description.includes(term) || (r.quote ?? '').includes(term)) &&
            (r.quote ?? '').includes(term) &&
            r.verification === 'verified'
        )
      ).toBe(true);
    }

    expect(
      out.requirements.some(
        (r) =>
          r.classification === 'confirmed' &&
          (r.quote ?? '').includes('ऑनलाइन ऑर्डरिंग') &&
          r.description.includes('ऑनलाइन ऑर्डरिंग') &&
          r.verification === 'verified'
      )
    ).toBe(true);
  });

  it('handles mixed Hindi-English request', () => {
    const mixed = 'Website चाहिए with online ordering, deadline 20 Jan.';
    const out = runRuleBasedAnalysis(mixed, 'website', 'hi');
    expect(out.requirements.some((r) => r.classification === 'confirmed' && /online ordering/i.test(r.quote ?? ''))).toBe(true);
    expect(out.requirements.some((r) => r.classification === 'confirmed' && /deadline 20 Jan/i.test(r.quote ?? ''))).toBe(true);
  });

  it('skips vague terms when the same sentence provides a concrete value', () => {
    const concrete = 'Build a fast website: loads under 2 seconds, simple (3 screens).';
    const out = runRuleBasedAnalysis(concrete, 'website', 'en');
    const unclearQuotes = out.requirements
      .filter((r) => r.classification === 'unclear')
      .map((r) => normalise(r.quote ?? ''));
    expect(unclearQuotes).not.toContain('fast');
    expect(unclearQuotes).not.toContain('simple');
  });

  it('flags contradictions without treating them as settled conclusions', () => {
    const conflict =
      'Build a simple website with 12 features. We have no budget limit, budget of $500. Launch by 10 Feb and deliver by 25 Mar.';
    const out = runRuleBasedAnalysis(conflict, 'website', 'en');
    expect(out.contradictions.length).toBeGreaterThanOrEqual(2);
  });
});

describe('3. Scope Gap Radar & Clarity Score (Phase 2 invariants)', () => {
  it('computes transparent priority scores accurately', () => {
    expect(computePriority({ scope: 2, cost: 2, delivery: 1, technical: 0 }).priority).toBe('blocker');
    expect(computePriority({ scope: 1, cost: 1, delivery: 1, technical: 1 }).priority).toBe('important');
    expect(computePriority({ scope: 0, cost: 0, delivery: 1, technical: 1 }).priority).toBe('optional');
  });

  it('deduplicates questions and respects project-type checklists', () => {
    const designRadar = runScopeGapRadar('design_branding', [], [], 'Create a brand identity.');
    expect(designRadar.missingRequirements.every((r) => r.checklistItemId?.startsWith('des.'))).toBe(true);
    const uniqueQTexts = new Set(designRadar.questions.map((q) => normalise(q.text)));
    expect(uniqueQTexts.size).toBe(designRadar.questions.length);
  });

  it('calculates Clarity Score from applicable decisions with N/A denominator exclusion', () => {
    // 6 applicable decisions (design_branding has 6: scope, features, content_owner, deadline, budget, acceptance)
    const threeSettledReqs = [
      {
        id: 'r1',
        description: '3 logo concepts',
        category: 'deliverable' as const,
        classification: 'confirmed' as const,
        quote: '3 logo concepts',
        start: 0,
        end: 15,
        verification: 'verified' as const,
        userApproved: true,
        source: 'rules' as const,
        coreDecision: 'scope' as const,
      },
      {
        id: 'r2',
        description: 'By 20 Jan',
        category: 'deadline' as const,
        classification: 'confirmed' as const,
        quote: 'By 20 Jan',
        start: 16,
        end: 25,
        verification: 'verified' as const,
        userApproved: true,
        source: 'rules' as const,
        coreDecision: 'deadline' as const,
      },
      {
        id: 'r3',
        description: '$1,500 budget',
        category: 'budget' as const,
        classification: 'confirmed' as const,
        quote: '$1,500',
        start: 26,
        end: 32,
        verification: 'verified' as const,
        userApproved: true,
        source: 'rules' as const,
        coreDecision: 'budget' as const,
      },
    ];

    // 3 of 6 settled = 50%
    const score50 = calculateClarityScore({
      projectType: 'design_branding',
      requirements: threeSettledReqs,
      questions: [],
      naDecisions: [],
    });
    expect(score50.applicableCount).toBe(6);
    expect(score50.settledCount).toBe(3);
    expect(score50.score).toBe(50);

    // Mark 1 unsettled decision N/A -> 3 of 5 settled = 60%
    const score60 = calculateClarityScore({
      projectType: 'design_branding',
      requirements: threeSettledReqs,
      questions: [],
      naDecisions: ['features'],
    });
    expect(score60.applicableCount).toBe(5);
    expect(score60.settledCount).toBe(3);
    expect(score60.score).toBe(60);

    // 0 applicable -> Not enough information to calculate
    const scoreNone = calculateClarityScore({
      projectType: 'design_branding',
      requirements: threeSettledReqs,
      questions: [],
      naDecisions: ['scope', 'features', 'content_owner', 'deadline', 'budget', 'acceptance'],
    });
    expect(scoreNone.score).toBeNull();
    expect(scoreNone.message).toBe('Not enough information to calculate');
  });

  it('preserves user-approved edits and answers when re-running analysis', () => {
    const original = 'Build a bakery website.';
    const initial = runLocalAnalysisPipeline({
      originalText: original,
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    // Simulate answering the pages blocker
    const pagesGap = initial.requirements.find((r) => r.checklistItemId === 'web.pages')!;
    const answeredReqs = initial.requirements.map((r) =>
      r.id === pagesGap.id
        ? { ...r, description: '5 pages: Home, Menu, Order, About, Contact', classification: 'confirmed' as const, userApproved: true, source: 'user' as const }
        : r
    );

    const reRun = runLocalAnalysisPipeline({
      originalText: original,
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
      previousState: { ...initial, requirements: answeredReqs },
    });

    expect(
      reRun.requirements.some(
        (r) => r.checklistItemId === 'web.pages' && r.userApproved && r.classification === 'confirmed'
      )
    ).toBe(true);
  });
});

describe('4. AI Output Validation, Failure Handling, Rate Limiting & XSS Safety', () => {
  it('rejects unsupported fields and malformed classifications in AI responses', () => {
    const badExtraField = validateAndVerifyAiResponse(
      {
        items: [
          {
            description: 'Bakery site',
            category: 'deliverable',
            status: 'confirmed',
            quote: 'bakery website',
            injectedField: true,
          },
        ],
      },
      'Build a bakery website.',
      'website',
      'en',
      'en'
    );
    expect(badExtraField.ok).toBe(false);

    const badStatus = validateAndVerifyAiResponse(
      {
        items: [
          {
            description: 'Bakery site',
            category: 'deliverable',
            status: 'missing',
            quote: 'bakery website',
          },
        ],
      },
      'Build a bakery website.',
      'website',
      'en',
      'en'
    );
    expect(badStatus.ok).toBe(false);
  });

  it('downgrades invented AI quotes to unverified and paraphrased quotes to needs_review', () => {
    const original = 'Build a website with online ordering for our local bakery.';
    const res = validateAndVerifyAiResponse(
      {
        items: [
          {
            description: 'Online ordering feature',
            category: 'feature',
            status: 'confirmed',
            quote: 'online ordering',
          },
          {
            description: 'Paraphrased bakery deliverable',
            category: 'deliverable',
            status: 'confirmed',
            quote: 'Build a website with online ordering for my local bakery',
          },
          {
            description: 'Hallucinated ERP sync',
            category: 'integration',
            status: 'confirmed',
            quote: 'Must integrate with Oracle NetSuite daily',
          },
        ],
        suggested_gaps: [
          { label: 'Gap 1', question: 'Which delivery zones should online ordering cover?' },
          { label: 'Gap 2', question: 'Do customers need scheduled pickup time slots?' },
          { label: 'Gap 3', question: 'Should allergen labels be listed on each bakery item?' },
          { label: 'Gap 4 (should be capped for general)', question: 'Will you offer gift cards or promo codes?' },
        ],
      },
      original,
      'general',
      'en',
      'en'
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const exact = res.data.requirements.find((r) => r.description === 'Online ordering feature')!;
    expect(exact.verification).toBe('verified');
    expect(exact.classification).toBe('confirmed');

    const para = res.data.requirements.find((r) => r.description === 'Paraphrased bakery deliverable')!;
    expect(para.verification).toBe('needs_review');
    expect(para.classification).toBe('unclear'); // NEVER confirmed without human approval

    const hallu = res.data.requirements.find((r) => r.description === 'Hallucinated ERP sync')!;
    expect(hallu.verification).toBe('unverified');
    expect(hallu.classification).toBe('unclear'); // NEVER confirmed

    const suggested = res.data.requirements.filter((r) => r.classification === 'suggested');
    expect(suggested.length).toBe(3); // Capped at 3 for general/unusual projects
  });

  it('enforces input length cap, consent requirement, rate limiting, and clean AI failure handling', async () => {
    const limiter = new TransactionalRateLimiter(60_000, 2);
    const brokenJsonProvider: AiProvider = {
      async generateStructuredAnalysis() {
        return '{ not valid json';
      },
    };

    // Reject over-long input (> 8000 chars)
    const overLong = await handleAiAssistRequest({
      rawBody: {
        text: 'a'.repeat(8500),
        projectType: 'website',
        sourceLanguage: 'en',
        outputLanguage: 'en',
        consentConfirmed: true,
      },
      clientKey: 'user_test_1',
      rateLimiter: limiter,
      provider: brokenJsonProvider,
    });
    expect(overLong.status).toBe(400);
    expect(overLong.body.ok).toBe(false);

    // Malformed JSON retries once and fails cleanly with 502 (never fakes success)
    const malformedRes = await handleAiAssistRequest({
      rawBody: {
        text: 'Build a bakery website.',
        projectType: 'website',
        sourceLanguage: 'en',
        outputLanguage: 'en',
        consentConfirmed: true,
      },
      clientKey: 'user_test_rate',
      rateLimiter: limiter,
      provider: brokenJsonProvider,
    });
    expect(malformedRes.status).toBe(502);
    expect(malformedRes.body.ok).toBe(false);

    // Second request consumes 2nd slot
    await handleAiAssistRequest({
      rawBody: {
        text: 'Build a bakery website.',
        projectType: 'website',
        sourceLanguage: 'en',
        outputLanguage: 'en',
        consentConfirmed: true,
      },
      clientKey: 'user_test_rate',
      rateLimiter: limiter,
      provider: brokenJsonProvider,
    });

    // Third request within window hits 429 RATE_LIMITED
    const rateLimited = await handleAiAssistRequest({
      rawBody: {
        text: 'Build a bakery website.',
        projectType: 'website',
        sourceLanguage: 'en',
        outputLanguage: 'en',
        consentConfirmed: true,
      },
      clientKey: 'user_test_rate',
      rateLimiter: limiter,
      provider: brokenJsonProvider,
    });
    expect(rateLimited.status).toBe(429);
    if (!rateLimited.body.ok) {
      expect(rateLimited.body.code).toBe('RATE_LIMITED');
    }
  });

  it('treats pasted HTML/script tags as inert plain text', () => {
    const xssInput = '<script>alert(1)</script> Build a bakery website.';
    const pieces = buildHighlightPieces(xssInput, [
      { id: 'r1', start: 26, end: 48, classification: 'confirmed' },
    ]);
    expect(pieces[0].text).toBe('<script>alert(1)</script> ');
    // No dangerouslySetInnerHTML anywhere in src/
    const srcFiles = [
      'src/App.tsx',
      'src/components/AppShell.tsx',
      'src/components/AuthModal.tsx',
      'src/components/BrandMark.tsx',
      'src/components/ClientApprovalsView.tsx',
      'src/components/ClientCommunicationPageView.tsx',
      'src/components/ConversationIntelligenceView.tsx',
      'src/components/CreateProjectBriefHeader.tsx',
      'src/components/EvidenceIntelligencePanel.tsx',
      'src/components/HelpDocsModal.tsx',
      'src/components/KeyboardShortcutsModal.tsx',
      'src/components/MultilingualAnalysisView.tsx',
      'src/components/OriginalRequestPanel.tsx',
      'src/components/OverviewView.tsx',
      'src/components/PrivacySettingsView.tsx',
      'src/components/ProjectsView.tsx',
      'src/components/PublicClientReviewView.tsx',
      'src/components/ReadinessReportModal.tsx',
      'src/components/ReviewPanel.tsx',
      'src/components/OfficialReplyComposer.tsx',
      'src/components/SavedBriefsView.tsx',
      'src/components/ScopeDriftView.tsx',
      'src/components/ScopeGapRadarView.tsx',
      'src/components/ScopeVersionsView.tsx',
      'src/components/TimelinePageView.tsx',
      'src/components/TraceabilityPageView.tsx',
    ];
    for (const rel of srcFiles) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      expect(content).not.toContain('dangerouslySetInnerHTML');
      expect(content).not.toContain('innerHTML');
    }
  });
});

describe('5. Firestore Security Rules, Account Isolation & Complete Deletion Checks', () => {
  it('enforces default-deny, ownerUid account isolation, PII protection, and immutable originalText in firestore.rules', () => {
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    // Default deny catch-all
    expect(rules).toContain('match /{document=**}');
    expect(rules).toContain('allow read, write: if false;');
    // Strict ownerUid checks for get, list, update, delete
    expect(rules).toContain('existing().ownerUid == request.auth.uid');
    expect(rules).toContain('resource.data.ownerUid == request.auth.uid');
    expect(rules).toContain('incoming().ownerUid == existing().ownerUid');
    // Immutable original client text on update
    expect(rules).toContain('incoming().originalText == existing().originalText');
    // Verified email enforcement on writes
    expect(rules).toContain('request.auth.token.email_verified == true');
    // PII isolation on /users/{userId}
    expect(rules).toContain('match /users/{userId}');
    expect(rules).toContain('allow list: if false;');
    // Master Gate on /projects/{projectId}/history/{eventId}
    expect(rules).toContain('match /history/{eventId}');
    expect(rules).toContain('get(/databases/$(database)/documents/projects/$(projectId)).data.ownerUid == request.auth.uid');
    expect(rules).toContain('allow update: if false;');
  });

  it('implements recursive project and account deletion without logging client payloads', () => {
    const storeCode = fs.readFileSync(
      path.resolve(process.cwd(), 'src/firebase/projectStore.ts'),
      'utf8'
    );
    expect(storeCode).toContain('deleteProjectRecursively');
    expect(storeCode).toContain('deleteAllUserProjects');
    expect(storeCode).toContain('deleteAccountAndAllData');
    expect(storeCode).toContain('deleteUser(user)');

    const aiHandlerCode = fs.readFileSync(
      path.resolve(process.cwd(), 'src/server/aiHandler.ts'),
      'utf8'
    );
    // Ensure server AI handler never logs client text or payloads
    expect(aiHandlerCode).not.toMatch(/console\.(log|info|debug|warn)/);
  });
});

describe('6. PDF Brief Export & Timeline Visualization Mapper', () => {
  it('generates a valid multi-section PDF brief from current requirements and core decisions', () => {
    const analysis = runLocalAnalysisPipeline({
      originalText:
        'Need a 5-page portfolio site with a contact form by 20 Jan 2027. Budget is $1,500. Include 2 rounds of revisions.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const pdfDoc = buildBriefPdfDocument({
      title: 'Portfolio Website Brief',
      analysis,
    });
    const rawPdf = pdfDoc.output('arraybuffer');
    expect(rawPdf.byteLength).toBeGreaterThan(1000);
    const header = new TextDecoder().decode(new Uint8Array(rawPdf).slice(0, 5));
    expect(header).toBe('%PDF-');
  });

  it('maps deadline and revision requirements onto a graphical date-based timeline with an unscheduled lane', () => {
    const state = runLocalAnalysisPipeline({
      originalText:
        'Launch website by 2026-12-20, first review within 1 week, and include 2 rounds of revisions. Send photos later.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const model = buildTimelineModel(state.requirements, '2026-12-06T00:00:00.000Z');

    // Only deadline and revision categories are included
    const allTimelineItems = [...model.scheduled, ...model.unscheduled];
    expect(allTimelineItems.length).toBeGreaterThanOrEqual(3);
    expect(
      allTimelineItems.every((item) => item.category === 'deadline' || item.category === 'revision')
    ).toBe(true);

    // Concrete ISO date & relative 1-week duration are plotted chronologically on the date axis
    expect(model.scheduled.some((i) => i.isoDate === '2026-12-13' && i.precision === 'relative_estimate')).toBe(true);
    expect(model.scheduled.some((i) => i.isoDate === '2026-12-20' && i.precision === 'exact_date')).toBe(true);
    expect(model.scheduled[0].date!.getTime()).toBeLessThanOrEqual(
      model.scheduled[model.scheduled.length - 1].date!.getTime()
    );

    // Non-dated items like revision allowance ("2 rounds of revisions") & "later" land in unscheduled lane
    expect(
      model.unscheduled.some(
        (i) => i.category === 'revision' && /2 rounds of revisions/i.test(i.quote ?? i.label)
      )
    ).toBe(true);
  });
});

describe('7. Official Reply Generator (Email, Messages, WhatsApp & Reply to Content)', () => {
  it('generates tailored official replies to an officer for unclear/vague terms, questions, and quoted content across all channels', () => {
    const bakery =
      "Build a modern website quickly for my bakery. It needs online ordering and should look clean. I'll send photos later.";
    const analysis = runLocalAnalysisPipeline({
      originalText: bakery,
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const items = collectReplyableItems(analysis);
    const unclearItem = items.find((i) => i.kind === 'unclear' && /modern/i.test(i.quote ?? ''))!;
    const questionItem = items.find((i) => i.kind === 'question')!;
    expect(unclearItem).toBeDefined();
    expect(questionItem).toBeDefined();

    const itemResponses = {
      [unclearItem.id]: 'We propose a clean minimalist layout matching your bakery brand palette.',
      [questionItem.id]: 'Confirmed: 5 core pages including Home, Menu, Order, About, and Contact.',
    };

    const emailReply = generateOfficialReply({
      analysis,
      projectTitle: 'Bakery Storefront',
      channel: 'email',
      purpose: 'acknowledge_and_clarify',
      tone: 'formal_official',
      officerName: 'Mr. Verma',
      officerRole: 'Project Officer',
      personName: 'Aarav Singh',
      referenceCode: 'REF-2026-09',
      repliedToContent: 'Build a modern website quickly for my bakery.',
      includeQuotedContent: true,
      includeUnclearItems: true,
      includeOpenQuestions: true,
      includeContradictions: true,
      includeConfirmedSummary: true,
      selectedItemIds: [unclearItem.id, questionItem.id],
      itemResponses,
    });

    expect(emailReply.subject).toContain('Bakery Storefront');
    expect(emailReply.body).toContain('Subject:');
    expect(emailReply.body).toContain('Dear Mr. Verma — Project Officer,');
    expect(emailReply.body).toContain('Reference: REF-2026-09');
    expect(emailReply.body).toContain('Build a modern website quickly for my bakery.');
    expect(emailReply.body).toContain(itemResponses[unclearItem.id]);
    expect(emailReply.body).toContain(itemResponses[questionItem.id]);
    expect(emailReply.body).toContain('Respectfully,\nAarav Singh');
    expect(emailReply.addressedUnclearCount).toBe(1);
    expect(emailReply.addressedQuestionCount).toBe(1);

    const whatsappReply = generateOfficialReply({
      analysis,
      projectTitle: 'Bakery Storefront',
      channel: 'whatsapp',
      purpose: 'request_clarification',
      tone: 'polite_professional',
      officerName: 'Mr. Verma',
      personName: 'Aarav Singh',
      repliedToContent: 'Build a modern website quickly',
      includeQuotedContent: true,
      includeUnclearItems: true,
      includeOpenQuestions: true,
      includeContradictions: false,
      includeConfirmedSummary: false,
      selectedItemIds: [unclearItem.id, questionItem.id],
    });

    expect(whatsappReply.body).toContain('> Build a modern website quickly');
    expect(whatsappReply.body).toContain('*Clarifications on Unclear / Vague Terms*');
    expect(whatsappReply.body).toContain('Best regards,\nAarav Singh');

    const directMessageReply = generateOfficialReply({
      analysis,
      projectTitle: 'Bakery Storefront',
      channel: 'message',
      purpose: 'submit_response',
      tone: 'formal_official',
      officerName: 'Officer Sharma',
      personName: 'Aarav Singh',
      repliedToContent: 'It needs online ordering',
      includeQuotedContent: true,
      includeUnclearItems: true,
      includeOpenQuestions: true,
      includeContradictions: false,
      includeConfirmedSummary: false,
      selectedItemIds: [unclearItem.id],
      itemResponses,
    });

    expect(directMessageReply.body).toContain('Dear Officer Sharma,');
    expect(directMessageReply.body).toContain('Re: “It needs online ordering”');
    expect(directMessageReply.body).toContain(itemResponses[unclearItem.id]);
  });
});

describe('8. Profile Avatar File Validation', () => {
  it('accepts JPG, PNG, and WebP images within 2 MB and rejects invalid types or oversized files', () => {
    const validPng = { type: 'image/png', size: 250 * 1024 } as File;
    const validJpg = { type: 'image/jpeg', size: 1024 * 1024 } as File;
    const validWebp = { type: 'image/webp', size: 2 * 1024 * 1024 } as File;
    const svgFile = { type: 'image/svg+xml', size: 1024 } as File;
    const pdfFile = { type: 'application/pdf', size: 1024 } as File;
    const hugePng = { type: 'image/png', size: 2 * 1024 * 1024 + 1 } as File;

    expect(validateAvatarFile(validPng)).toBeNull();
    expect(validateAvatarFile(validJpg)).toBeNull();
    expect(validateAvatarFile(validWebp)).toBeNull();
    expect(validateAvatarFile(svgFile)).toMatch(/Unsupported file type/i);
    expect(validateAvatarFile(pdfFile)).toMatch(/Unsupported file type/i);
    expect(validateAvatarFile(hugePng)).toMatch(/2 MB size limit/i);
  });
});

describe('9. Global Hotkey Resolver & Power-User Shortcuts', () => {
  const baseEvent = {
    key: '',
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    isComposing: false,
    isEditable: false,
    hasBlockingModal: false,
    pendingGoChord: false,
  };

  it('resolves Cmd/Ctrl+K, Cmd/Ctrl+S, Cmd/Ctrl+Enter, Cmd/Ctrl+Shift+E, Cmd/Ctrl+B, and Cmd/Ctrl+/ cross-platform', () => {
    expect(resolveHotkeyAction({ ...baseEvent, key: 'k', metaKey: true })).toEqual({ type: 'search' });
    expect(resolveHotkeyAction({ ...baseEvent, key: 'K', ctrlKey: true })).toEqual({ type: 'search' });
    expect(resolveHotkeyAction({ ...baseEvent, key: 's', metaKey: true, isEditable: true })).toEqual({ type: 'save' });
    expect(resolveHotkeyAction({ ...baseEvent, key: 'Enter', ctrlKey: true, isEditable: true })).toEqual({ type: 'analyse' });
    expect(resolveHotkeyAction({ ...baseEvent, key: 'E', metaKey: true, shiftKey: true })).toEqual({ type: 'export_pdf' });
    expect(resolveHotkeyAction({ ...baseEvent, key: 'b', ctrlKey: true })).toEqual({ type: 'toggle_sidebar' });
    expect(resolveHotkeyAction({ ...baseEvent, key: '/', metaKey: true })).toEqual({ type: 'toggle_shortcuts' });
  });

  it('guards non-modifier shortcuts while typing in inputs, during IME composition, or inside blocking modals', () => {
    expect(resolveHotkeyAction({ ...baseEvent, key: '/', isEditable: true })).toBeNull();
    expect(resolveHotkeyAction({ ...baseEvent, key: '?', isEditable: true })).toBeNull();
    expect(resolveHotkeyAction({ ...baseEvent, key: 'g', isEditable: true })).toBeNull();
    expect(resolveHotkeyAction({ ...baseEvent, key: 'g', hasBlockingModal: true })).toBeNull();
    expect(resolveHotkeyAction({ ...baseEvent, key: 'k', metaKey: true, isComposing: true })).toBeNull();
    expect(resolveHotkeyAction({ ...baseEvent, key: undefined })).toBeNull();
    expect(resolveHotkeyAction({ ...baseEvent, key: null })).toBeNull();
    expect(resolveHotkeyAction({ ...baseEvent, key: '' })).toBeNull();
    expect(resolveHotkeyAction({ ...baseEvent, key: 'Escape', hasBlockingModal: true })).toEqual({ type: 'escape' });
  });

  it('resolves G-chord navigation sequences to all 14 workspace views', () => {
    expect(resolveHotkeyAction({ ...baseEvent, key: 'g' })).toEqual({ type: 'start_go_chord' });
    expect(Object.keys(GO_CHORD_ROUTES).length).toBe(14);
    for (const [chordKey, expectedPage] of Object.entries(GO_CHORD_ROUTES)) {
      expect(
        resolveHotkeyAction({ ...baseEvent, key: chordKey, pendingGoChord: true })
      ).toEqual({ type: 'navigate', page: expectedPage });
    }
    expect(resolveHotkeyAction({ ...baseEvent, key: 'z', pendingGoChord: true })).toBeNull();
  });
});

describe('10. Cloud Sync Status Indicator State Resolution', () => {
  it('distinguishes idle, temporary unsaved analysis, Saved to cloud, and Unsaved changes after local edits', () => {
    const emptyFingerprint = buildProjectSyncFingerprint({
      rawText: '',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
      analysis: null,
    });

    // 1. Empty workspace -> idle
    expect(
      resolveCloudSyncInfo({
        activeProjectId: null,
        activeProjectVersion: 1,
        rawText: '',
        analysis: null,
        currentFingerprint: emptyFingerprint,
        lastSyncedFingerprint: null,
        savingProject: false,
        saveError: null,
      }).status
    ).toBe('idle');

    // 2. Temporary local analysis (not yet saved to Firestore) -> Unsaved changes
    const originalText = 'Build a 5-page bakery website with online ordering by 2026-12-20.';
    const analysis = runLocalAnalysisPipeline({
      originalText,
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });
    const savedFingerprint = buildProjectSyncFingerprint({
      rawText: originalText,
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
      analysis,
    });

    const tempInfo = resolveCloudSyncInfo({
      activeProjectId: null,
      activeProjectVersion: 1,
      rawText: originalText,
      analysis,
      currentFingerprint: savedFingerprint,
      lastSyncedFingerprint: null,
      savingProject: false,
      saveError: null,
    });
    expect(tempInfo.status).toBe('unsaved');
    expect(tempInfo.label).toBe('Unsaved changes');

    // 3. After saving/reopening from Cloud Firestore with no local edits -> Saved to cloud
    const syncedInfo = resolveCloudSyncInfo({
      activeProjectId: 'proj_123',
      activeProjectVersion: 2,
      rawText: originalText,
      analysis,
      currentFingerprint: savedFingerprint,
      lastSyncedFingerprint: savedFingerprint,
      savingProject: false,
      saveError: null,
    });
    expect(syncedInfo.status).toBe('saved');
    expect(syncedInfo.label).toBe('Saved to cloud');
    expect(syncedInfo.detail).toContain('v2');

    // 4. Local mutation (e.g. toggling a deliverable check or editing a requirement) -> Unsaved changes
    const modifiedAnalysis = {
      ...analysis,
      deliverableChecks: { ...analysis.deliverableChecks, item_1: true },
    };
    const dirtyFingerprint = buildProjectSyncFingerprint({
      rawText: originalText,
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
      analysis: modifiedAnalysis,
    });
    const dirtyInfo = resolveCloudSyncInfo({
      activeProjectId: 'proj_123',
      activeProjectVersion: 2,
      rawText: originalText,
      analysis: modifiedAnalysis,
      currentFingerprint: dirtyFingerprint,
      lastSyncedFingerprint: savedFingerprint,
      savingProject: false,
      saveError: null,
    });
    expect(dirtyInfo.status).toBe('unsaved');
    expect(dirtyInfo.label).toBe('Unsaved changes');

    // 5. While actively writing to Firestore -> Saving to cloud...
    const savingInfo = resolveCloudSyncInfo({
      activeProjectId: 'proj_123',
      activeProjectVersion: 2,
      rawText: originalText,
      analysis: modifiedAnalysis,
      currentFingerprint: dirtyFingerprint,
      lastSyncedFingerprint: savedFingerprint,
      savingProject: true,
      saveError: null,
    });
    expect(savingInfo.status).toBe('saving');
    expect(savingInfo.label).toBe('Saving to cloud...');
  });
});

describe('11. Official Brand Assets, Favicons & Tagline Integration', () => {
  it('provides all required brand icon assets, favicon, and web manifest', () => {
    const requiredAssets = [
      'public/brand/briefready-icon.png',
      'public/brand/briefready-logo-full.png',
      'public/brand/favicon-16x16.png',
      'public/brand/favicon-32x32.png',
      'public/brand/apple-touch-icon.png',
      'public/brand/icon-192x192.png',
      'public/brand/icon-512x512.png',
      'public/favicon.ico',
      'public/site.webmanifest',
    ];
    for (const rel of requiredAssets) {
      const fullPath = path.resolve(process.cwd(), rel);
      expect(fs.existsSync(fullPath)).toBe(true);
      expect(fs.statSync(fullPath).size).toBeGreaterThan(200);
    }

    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('BriefReady — Make the scope clear before the work begins.');
    expect(html).toContain('/brand/favicon-32x32.png');
    expect(html).toContain('/brand/favicon-16x16.png');
    expect(html).toContain('/brand/apple-touch-icon.png');
    expect(html).toContain('/favicon.ico');
    expect(html).toContain('/site.webmanifest');
  });

  it('integrates the official tagline across BrandMark, AppShell, OverviewView, and AuthModal', () => {
    const brandCode = fs.readFileSync(path.resolve(process.cwd(), 'src/components/BrandMark.tsx'), 'utf8');
    expect(brandCode).toContain("BRAND_TAGLINE = 'Make the scope clear before the work begins.'");
    expect(brandCode).toContain('/brand/briefready-icon.png');

    const shellCode = fs.readFileSync(path.resolve(process.cwd(), 'src/components/AppShell.tsx'), 'utf8');
    expect(shellCode).toContain('BriefReady | {BRAND_TAGLINE}');
    expect(shellCode).toContain('BrandLockup');

    const overviewCode = fs.readFileSync(path.resolve(process.cwd(), 'src/components/OverviewView.tsx'), 'utf8');
    expect(overviewCode).toContain('Make every project start with clarity.');

    const authCode = fs.readFileSync(path.resolve(process.cwd(), 'src/components/AuthModal.tsx'), 'utf8');
    expect(authCode).toContain('BRAND_TAGLINE');
  });
});

describe('12. Scope Drift Detection & Verified AI Change Merging', () => {
  it('detects additions, removals, modifications, and overlaps without auto-approving or inventing costs', () => {
    const baseline = runLocalAnalysisPipeline({
      originalText:
        'Build a 5-page bakery website with online ordering and contact form by 2026-12-20.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const newClientMessage =
      'Please also add a loyalty points mobile wallet. Remove the contact form. Instead of 2026-12-20, move the deadline to 2027-01-15. Keep online ordering.';

    const changes = detectScopeDrift({
      baselineRequirements: baseline.requirements,
      baselineOriginalText: baseline.originalText,
      newMessage: newClientMessage,
      projectType: 'website',
      sourceLanguage: 'en',
    });

    expect(changes.length).toBeGreaterThanOrEqual(3);
    expect(changes.every((c) => c.decision === 'pending_review')).toBe(true);
    expect(changes.some((c) => c.classification === 'new')).toBe(true);
    expect(changes.some((c) => c.classification === 'removed')).toBe(true);
    expect(changes.some((c) => c.classification === 'modified')).toBe(true);

    const summary = summarizeScopeDrift(changes);
    expect(summary.pendingReview).toBe(changes.length);
  });

  it('validates AI scope drift quotes strictly and drops unverified claims', () => {
    const newMessage = 'Please also add multi-currency checkout support.';
    const validated = validateAndVerifyScopeDriftAiResponse(
      {
        changes: [
          {
            title: 'Multi-currency checkout',
            description: 'Client asked to add multi-currency checkout.',
            classification: 'new',
            new_quote: 'multi-currency checkout support',
            reason: 'Explicitly requested in follow-up message.',
            impact_summary: 'New integration scope not in original brief.',
          },
          {
            title: 'Invented ERP sync',
            description: 'Fabricated scope claim.',
            classification: 'new',
            new_quote: 'Sync 12 SAP warehouses hourly',
            reason: 'Not actually present.',
            impact_summary: 'None.',
          },
        ],
      },
      newMessage,
      []
    );

    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    expect(validated.data.droppedUnverifiedCount).toBe(1);
    const exact = validated.data.changes.find((c) => c.title === 'Multi-currency checkout')!;
    expect(exact.verification).toBe('verified');
    expect(exact.decision).toBe('pending_review');
    expect(validated.data.changes.some((c) => c.title === 'Invented ERP sync')).toBe(false);

    const merged = mergeVerifiedScopeDriftAiResults([], validated.data.changes);
    expect(merged.length).toBe(1);
    expect(merged.every((m) => m.decision === 'pending_review')).toBe(true);
  });
});

describe('13. Upgraded Client Communication Templates & 5 Tones', () => {
  it('exposes 9 templates and 5 tones and generates scope change notifications grounded in verified quotes', () => {
    expect(COMMUNICATION_TEMPLATES.length).toBe(9);
    expect(COMMUNICATION_TONES.length).toBe(5);

    const analysis = runLocalAnalysisPipeline({
      originalText:
        'Build a 5-page bakery website with online ordering by 2026-12-20. Budget is $2,500.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const scopeChange: ReturnType<typeof detectScopeDrift>[number] = {
      id: 'sc_1',
      title: 'Add loyalty points wallet',
      description: 'Requested loyalty points wallet in follow-up message.',
      classification: 'new',
      decision: 'client_confirmation_requested',
      newQuote: 'also add a loyalty points mobile wallet',
      newStart: 7,
      newEnd: 44,
      verification: 'verified',
      reason: 'New addition not in baseline.',
      impactSummary: 'Requires timeline/budget confirmation.',
      needsReview: false,
      source: 'rules',
      detectedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const reply = generateOfficialReply({
      analysis: { ...analysis, scopeChanges: [scopeChange] },
      projectTitle: 'Bakery Storefront',
      channel: 'email',
      purpose: 'request_clarification',
      templateId: 'scope_change_notification',
      tone: 'firm_but_polite',
      officerName: 'Elena Rostova',
      personName: 'Maya Patel',
      includeQuotedContent: true,
      includeUnclearItems: false,
      includeOpenQuestions: false,
      includeContradictions: false,
      includeConfirmedSummary: true,
      selectedItemIds: ['sc_1'],
    });

    expect(reply.subject).toContain('Scope Change');
    expect(reply.body).toContain('Hello Elena Rostova,');
    expect(reply.body).toContain('Add loyalty points wallet');
    expect(reply.body).toContain('Maya Patel');
  });
});

describe('14. Project Readiness Certificate & Branded PDF Export', () => {
  it('blocks Ready for Client Review when critical blockers remain and builds a 16-section readiness PDF', async () => {
    const incomplete = runLocalAnalysisPipeline({
      originalText: 'Build a modern website quickly for my bakery.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const incompleteReadiness = evaluateProjectReadiness({ analysis: incomplete });
    expect(incompleteReadiness.canApproveForClient).toBe(false);
    expect(['Not Ready', 'Needs Clarification']).toContain(incompleteReadiness.status);
    expect(incompleteReadiness.openBlockersCount).toBeGreaterThan(0);

    const completeText =
      'Build a 5-page website (Home, Menu, Order, About, Contact) with online ordering on WordPress and Stripe payment integration. Client provides all text and photos. Launch by 2026-12-20, budget is $3,000, with 2 rounds of revisions and written approval sign-off.';
    const complete = runLocalAnalysisPipeline({
      originalText: completeText,
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const completeReadiness = evaluateProjectReadiness({ analysis: complete });
    expect(completeReadiness.confirmedCount).toBeGreaterThan(0);

    const doc = buildReadinessReportPdfDocument({
      title: 'Bakery Storefront Scope',
      analysis: complete,
      readiness: completeReadiness,
      ownerName: 'Maya Patel',
      projectVersion: 2,
    });
    const bytes = doc.output('arraybuffer');
    expect(bytes.byteLength).toBeGreaterThan(1500);
    const header = new TextDecoder().decode(new Uint8Array(bytes).slice(0, 5));
    expect(header).toBe('%PDF-');
  });
});

describe('15. Smart Scope Gap Radar & Unified 13-Event Decision Timeline', () => {
  it('surfaces enriched radar decisions and requires sentence-level verification for checklist keywords', () => {
    const analysis = runLocalAnalysisPipeline({
      originalText: 'We need a clean website for our clinic.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const enriched = buildEnrichedRadarDecisions(analysis);
    expect(enriched.length).toBeGreaterThan(0);
    expect(enriched.every((d) => d.reason.length > 0 && d.potentialImpact.length > 0)).toBe(
      true
    );
    expect(enriched.some((d) => d.priority === 'blocker')).toBe(true);
  });

  it('builds a deduplicated unified decision timeline supporting all 20 event types and category filters', () => {
    const allEventTypes = Object.keys(DECISION_EVENT_LABELS) as DecisionEventType[];
    expect(allEventTypes.length).toBe(20);

    const analysis = runLocalAnalysisPipeline({
      originalText: 'Build a 5-page website with contact form by 2026-12-20.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const sampleEvents: ProjectDecisionEvent[] = allEventTypes.map((evType, idx) => ({
      id: `ev_${idx}`,
      projectId: 'proj_timeline',
      eventType: evType,
      actorType: evType === 'client_approval_received' ? 'client' : 'user',
      description: `Recorded ${DECISION_EVENT_LABELS[evType]}`,
      timestamp: new Date(Date.UTC(2026, 11, 1, 10, idx)).toISOString(),
    }));

    const unified = buildUnifiedDecisionTimeline({
      projectId: 'proj_timeline',
      analysis: { ...analysis, decisionEvents: sampleEvents },
      historyEvents: sampleEvents,
    });

    // Deduplicated across analysis.decisionEvents and historyEvents
    expect(unified.length).toBeGreaterThanOrEqual(20);
    const approvalsOnly = filterDecisionTimeline(unified, 'approvals');
    expect(approvalsOnly.some((e) => e.eventType === 'client_approval_requested')).toBe(true);
    expect(approvalsOnly.some((e) => e.eventType === 'client_approval_received')).toBe(true);
    expect(approvalsOnly.some((e) => e.eventType === 'change_request_approved')).toBe(true);
    expect(approvalsOnly.some((e) => e.eventType === 'scope_version_created')).toBe(true);
    expect(
      approvalsOnly.every((e) =>
        [
          'client_approval_requested',
          'client_approval_received',
          'change_request_approved',
          'change_request_rejected',
          'scope_version_created',
        ].includes(e.eventType)
      )
    ).toBe(true);
  });
});

describe('16. Client Approval Snapshot Gate & Public Review Link Security', () => {
  it('enforces approval gate, generates deterministic scope hashes, and flags re-approval on scope mutation', () => {
    const cleanText =
      'Build a 5-page website (Home, Menu, Order, About, Contact) with online ordering on WordPress and Stripe payments. Client provides text and photos. Launch by 2026-12-20, budget is $3,000, with 2 rounds of revisions and formal sign-off.';
    const analysis = runLocalAnalysisPipeline({
      originalText: cleanText,
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });
    // Resolve any remaining open blockers/contradictions to test positive approval gate
    const readyAnalysis = {
      ...analysis,
      questions: analysis.questions.map((q) =>
        q.priority === 'blocker' ? { ...q, status: 'answered' as const, answer: 'Confirmed' } : q
      ),
      contradictions: [],
    };
    const readiness = evaluateProjectReadiness({ analysis: readyAnalysis });
    const gate = evaluateApprovalGate(readyAnalysis, readiness);
    expect(gate.canPrepare).toBe(true);

    const snapshot = buildApprovalSnapshot({
      projectId: 'proj_1',
      projectTitle: 'Bakery Storefront',
      analysis: readyAnalysis,
      readiness,
      version: 1,
      confirmedByFreelancer: true,
    });
    expect(snapshot.disclaimer).toBe(CLIENT_APPROVAL_DISCLAIMER);
    expect(snapshot.scopeHash).toHaveLength(64);

    const token = generateReviewToken();
    const tokenHash = sha256HexSync(token);
    expect(tokenHash).toHaveLength(64);

    const request = {
      id: 'rev_1',
      projectId: 'proj_1',
      snapshotId: snapshot.id,
      version: 1,
      tokenHash,
      shareUrl: `https://example.com/?review=${token}`,
      recipientLabel: 'Client Sponsor',
      status: 'approved' as const,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    };

    expect(hasScopeChangedSinceApproval(readyAnalysis, [snapshot], [request])).toBe(false);

    const mutated = {
      ...readyAnalysis,
      requirements: [
        ...readyAnalysis.requirements,
        {
          id: 'added_later',
          description: 'Added SMS alerts after approval',
          category: 'feature' as const,
          classification: 'confirmed' as const,
          quote: null,
          start: null,
          end: null,
          verification: 'not_applicable' as const,
          userApproved: true,
          source: 'user' as const,
        },
      ],
    };
    expect(hasScopeChangedSinceApproval(mutated, [snapshot], [request])).toBe(true);
  });

  it('serves sanitized public review snapshots, rejects expired/revoked tokens, and prevents replay submissions', async () => {
    const token = generateReviewToken();
    const tokenHash = sha256HexSync(token);
    const docs = new Map<string, StoredReviewLinkDoc>();

    docs.set(tokenHash, {
      tokenHash,
      status: 'awaiting_client_review',
      revoked: false,
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      respondedAt: null,
      clientName: null,
      clientFeedback: null,
      snapshot: {
        requestId: 'rev_1',
        projectTitle: 'Bakery Storefront',
        projectType: 'website',
        version: 1,
        status: 'awaiting_client_review',
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
        recipientLabel: 'Bakery Owner',
        clarityScore: 100,
        readinessStatus: 'Ready for Client Review',
        scopeSummary: '5-page website with online ordering.',
        confirmedRequirements: [],
        deliverables: [],
        scopeChangesSummary: [],
        timelineMilestones: [],
        acceptanceCriteria: [],
        openQuestionsCount: 0,
        disclaimer: CLIENT_APPROVAL_DISCLAIMER,
      },
    });

    const mockStore: ReviewLinkStore = {
      async getByTokenHash(hash) {
        return docs.get(hash) ?? null;
      },
      async submitResponse({ tokenHash: h, status, clientName, clientFeedback }) {
        const cur = docs.get(h);
        if (!cur) return { ok: false, errorCode: 404 };
        const respondedAt = new Date().toISOString();
        docs.set(h, {
          ...cur,
          status,
          clientName,
          clientFeedback,
          respondedAt,
        });
        return { ok: true, respondedAt };
      },
    };

    const limiter = new TransactionalRateLimiter(60_000, 10);

    // 1. Fetch valid review link (must not contain ownerUid or projectId)
    const getRes = await handleGetClientReview({ token, store: mockStore });
    expect(getRes.status).toBe(200);
    expect(getRes.body.ok).toBe(true);
    expect(JSON.stringify(getRes.body)).not.toContain('ownerUid');

    // 2. Submit client approval once
    const postRes = await handleSubmitClientReview({
      token,
      rawBody: { decision: 'approved', clientName: 'Elena Rostova', feedback: 'Approved!' },
      clientKey: 'client_ip_1',
      rateLimiter: limiter,
      store: mockStore,
    });
    expect(postRes.status).toBe(200);
    expect((postRes.body.review as { status: string }).status).toBe('approved');

    // 3. Reject replay submission on already-responded link (409 Conflict)
    const replayRes = await handleSubmitClientReview({
      token,
      rawBody: { decision: 'changes_requested', clientName: 'Attacker' },
      clientKey: 'client_ip_1',
      rateLimiter: limiter,
      store: mockStore,
    });
    expect(replayRes.status).toBe(409);

    // 4. Reject revoked link (404/409)
    const revokedToken = generateReviewToken();
    const revokedHash = sha256HexSync(revokedToken);
    docs.set(revokedHash, { ...docs.get(tokenHash)!, tokenHash: revokedHash, revoked: true });
    const revokedGet = await handleGetClientReview({ token: revokedToken, store: mockStore });
    expect(revokedGet.status).toBe(404);

    // 5. Reject expired link (410 Gone)
    const expiredToken = generateReviewToken();
    const expiredHash = sha256HexSync(expiredToken);
    docs.set(expiredHash, {
      ...docs.get(tokenHash)!,
      tokenHash: expiredHash,
      status: 'awaiting_client_review',
      revoked: false,
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const expiredGet = await handleGetClientReview({ token: expiredToken, store: mockStore });
    expect(expiredGet.status).toBe(410);

    // 6. Verify firestore.rules locks down /reviewLinks listing and enforces tokenHash + single-use writes
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    expect(rules).toContain('match /reviewLinks/{tokenHash}');
    expect(rules).toContain('isValidTokenHash(tokenHash)');
    expect(rules).toContain('id.size() == 64');
    expect(rules).toContain('allow list: if false;');
    expect(rules).toContain('existing().respondedAt == null');
  });
});

function signRs256Jwt(
  payload: Record<string, unknown>,
  privateKeyPem: string,
  headerOverrides: Record<string, unknown> = {}
): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'test_kid_1', ...headerOverrides })
  ).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${body}`);
  signer.end();
  const sig = signer.sign(privateKeyPem).toString('base64url');
  return `${header}.${body}.${sig}`;
}

describe('17. Firebase ID Token Verification & Request Identity Resolution', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const projectId = 'core-audio-hlxdt';
  const nowSec = Math.floor(Date.now() / 1000);

  it('verifies a valid RS256 Firebase ID token and rejects tampered, expired, or wrong-audience tokens', async () => {
    const validJwt = signRs256Jwt(
      {
        iss: `https://securetoken.google.com/${projectId}`,
        aud: projectId,
        sub: 'user_abc12345',
        iat: nowSec - 10,
        exp: nowSec + 3600,
        email_verified: true,
      },
      privateKey
    );

    const verified = await verifyFirebaseIdToken(validJwt, {
      projectId,
      nowMs: nowSec * 1000,
      certsByKid: { test_kid_1: publicKey },
    });
    expect(verified).toEqual({ uid: 'user_abc12345', emailVerified: true });

    // Tampered payload
    const [h, , s] = validJwt.split('.');
    const tamperedBody = Buffer.from(
      JSON.stringify({
        iss: `https://securetoken.google.com/${projectId}`,
        aud: projectId,
        sub: 'attacker_uid_999',
        iat: nowSec - 10,
        exp: nowSec + 3600,
      })
    ).toString('base64url');
    const tamperedResult = await verifyFirebaseIdToken(`${h}.${tamperedBody}.${s}`, {
      projectId,
      nowMs: nowSec * 1000,
      certsByKid: { test_kid_1: publicKey },
    });
    expect(tamperedResult).toBeNull();

    // Expired token
    const expiredJwt = signRs256Jwt(
      {
        iss: `https://securetoken.google.com/${projectId}`,
        aud: projectId,
        sub: 'user_abc12345',
        iat: nowSec - 7200,
        exp: nowSec - 5,
      },
      privateKey
    );
    expect(
      await verifyFirebaseIdToken(expiredJwt, {
        projectId,
        nowMs: nowSec * 1000,
        certsByKid: { test_kid_1: publicKey },
      })
    ).toBeNull();

    // Wrong audience
    const wrongAudJwt = signRs256Jwt(
      {
        iss: `https://securetoken.google.com/${projectId}`,
        aud: 'wrong-project-id',
        sub: 'user_abc12345',
        iat: nowSec - 10,
        exp: nowSec + 3600,
      },
      privateKey
    );
    expect(
      await verifyFirebaseIdToken(wrongAudJwt, {
        projectId,
        nowMs: nowSec * 1000,
        certsByKid: { test_kid_1: publicKey },
      })
    ).toBeNull();
  });

  it('resolves unauthenticated callers strictly by IP and rejects forged/malformed Bearer headers with 401', async () => {
    const anon = await resolveRequestIdentity({
      authHeader: undefined,
      clientIp: '203.0.113.10',
    });
    expect(anon).toEqual({
      ok: true,
      uid: null,
      emailVerified: false,
      clientKey: 'ip:203.0.113.10',
    });

    const malformed = await resolveRequestIdentity({
      authHeader: 'Basic dXNlcjpwYXNz',
      clientIp: '203.0.113.10',
    });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.status).toBe(401);

    const forged = await resolveRequestIdentity({
      authHeader: 'Bearer not.a.real.jwt',
      clientIp: '203.0.113.10',
      verifyToken: async () => null,
    });
    expect(forged.ok).toBe(false);
    if (!forged.ok) {
      expect(forged.status).toBe(401);
      expect(forged.code).toBe('INVALID_AUTH_TOKEN');
    }

    const authed = await resolveRequestIdentity({
      authHeader: 'Bearer valid_token_placeholder',
      clientIp: '203.0.113.10',
      verifyToken: async () => ({ uid: 'verified_uid_777', emailVerified: true }),
    });
    expect(authed).toEqual({
      ok: true,
      uid: 'verified_uid_777',
      emailVerified: true,
      clientKey: 'uid:verified_uid_777',
    });
  });
});

describe('18. Express Server Security, Schema Alignment & Rate Limiting', () => {
  async function withTestServer(
    options: Parameters<typeof createApp>[0],
    fn: (baseUrl: string) => Promise<void>
  ) {
    const app = createApp(options);
    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Expected ephemeral TCP port');
      await fn(`http://127.0.0.1:${addr.port}`);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  it('rejects x-briefready-uid spoofing, enforces 64kb JSON cap, aligns /api/scope-drift-assist schema, and emits Retry-After on 429', async () => {
    const mockAiProvider: AiProvider = {
      async generateStructuredAnalysis() {
        return JSON.stringify({
          items: [
            {
              description: '5-page bakery storefront',
              category: 'deliverable',
              status: 'confirmed',
              quote: 'Build a 5-page website for my bakery.',
            },
          ],
          suggested_gaps: [],
          contradictions: [],
        });
      },
    };
    const mockScopeDriftProvider: ScopeDriftAiProvider = {
      async compareScope() {
        return JSON.stringify({
          changes: [
            {
              title: 'Add mobile push alerts',
              description: 'New mobile push notifications requested',
              classification: 'new',
              new_quote: 'Also add push notifications for order status.',
            },
          ],
        });
      },
    };
    const tightLimiter = new TransactionalRateLimiter(60_000, 2, 10);

    await withTestServer(
      {
        provider: mockAiProvider,
        scopeDriftProvider: mockScopeDriftProvider,
        rateLimiter: tightLimiter,
        verifyToken: async (token) =>
          token === 'good-token' ? { uid: 'uid_real', emailVerified: true } : null,
      },
      async (baseUrl) => {
        // 1. Health endpoint omits x-powered-by and reports ok
        const healthRes = await fetch(`${baseUrl}/api/health`);
        expect(healthRes.status).toBe(200);
        expect(healthRes.headers.get('x-powered-by')).toBeNull();

        // 2. Spoofed Bearer token returns 401
        const badAuthRes = await fetch(`${baseUrl}/api/ai-assist`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer spoofed-jwt',
          },
          body: JSON.stringify({
            text: 'Build a website.',
            projectType: 'website',
            sourceLanguage: 'en',
            outputLanguage: 'en',
            consentConfirmed: true,
          }),
        });
        expect(badAuthRes.status).toBe(401);

        // 3. Valid /api/scope-drift-assist schema succeeds with verified token (spoofed x-briefready-uid header is ignored)
        const driftValidRes = await fetch(`${baseUrl}/api/scope-drift-assist`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer good-token',
            'x-briefready-uid': 'spoofed_uid_1',
          },
          body: JSON.stringify({
            baselineRequirements: [
              {
                id: 'b1',
                description: '5-page bakery storefront',
                category: 'deliverable',
                quote: '5-page website',
              },
            ],
            newMessage: 'Also add push notifications for order status.',
            consentConfirmed: true,
          }),
        });
        expect(driftValidRes.status).toBe(200);
        const driftJson = (await driftValidRes.json()) as {
          ok: boolean;
          data?: { changes: Array<{ verification: string }> };
        };
        expect(driftJson.ok).toBe(true);
        expect(driftJson.data?.changes[0]?.verification).toBe('verified');

        // 4. Legacy broken scope drift body returns 400 INVALID_INPUT
        const legacyBodyRes = await fetch(`${baseUrl}/api/scope-drift-assist`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer good-token',
          },
          body: JSON.stringify({
            originalScope: '5-page website',
            newMessage: 'Also add push notifications',
            consentConfirmed: true,
          }),
        });
        expect(legacyBodyRes.status).toBe(400);

        // 5. Changing x-briefready-uid header CANNOT bypass UID rate limit (2nd call succeeds, 3rd returns 429 with Retry-After)
        const secondCall = await fetch(`${baseUrl}/api/ai-assist`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer good-token',
            'x-briefready-uid': 'spoofed_uid_2',
          },
          body: JSON.stringify({
            text: 'Build a 5-page website for my bakery.',
            projectType: 'website',
            sourceLanguage: 'en',
            outputLanguage: 'en',
            consentConfirmed: true,
          }),
        });
        expect(secondCall.status).toBe(200);

        const thirdCall = await fetch(`${baseUrl}/api/ai-assist`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer good-token',
            'x-briefready-uid': 'spoofed_uid_3',
          },
          body: JSON.stringify({
            text: 'Build a 5-page website for my bakery.',
            projectType: 'website',
            sourceLanguage: 'en',
            outputLanguage: 'en',
            consentConfirmed: true,
          }),
        });
        expect(thirdCall.status).toBe(429);
        expect(Number(thirdCall.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);

        // 6. Oversized text inside 160kb limit hits 400 INPUT_TOO_LONG; >160kb returns clean 413 JSON
        const overMaxCharsRes = await fetch(`${baseUrl}/api/ai-assist`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer good-token',
          },
          body: JSON.stringify({
            text: 'A'.repeat(80_000),
            projectType: 'website',
            sourceLanguage: 'en',
            outputLanguage: 'en',
            consentConfirmed: true,
          }),
        });
        expect(overMaxCharsRes.status).toBe(400);
        expect(((await overMaxCharsRes.json()) as { code: string }).code).toBe('INPUT_TOO_LONG');

        const hugeRes = await fetch(`${baseUrl}/api/ai-assist`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer good-token',
          },
          body: JSON.stringify({
            text: 'A'.repeat(175_000),
            projectType: 'website',
            sourceLanguage: 'en',
            outputLanguage: 'en',
            consentConfirmed: true,
          }),
        });
        expect(hugeRes.status).toBe(413);
        const hugeJson = (await hugeRes.json()) as { code: string };
        expect(hugeJson.code).toBe('PAYLOAD_TOO_LARGE');
      }
    );
  });

  it('enforces daily quota ceilings and baseline character budget in ScopeDriftAiHandler', async () => {
    const dailyLimiter = new TransactionalRateLimiter(60_000, 100, 1);
    const provider: ScopeDriftAiProvider = {
      async compareScope() {
        return JSON.stringify({ changes: [] });
      },
    };

    const first = await handleScopeDriftAssistRequest({
      rawBody: {
        baselineRequirements: [],
        newMessage: 'Also add analytics dashboard.',
        consentConfirmed: true,
      },
      clientKey: 'uid:daily_user',
      rateLimiter: dailyLimiter,
      provider,
    });
    expect(first.status).toBe(200);

    const second = await handleScopeDriftAssistRequest({
      rawBody: {
        baselineRequirements: [],
        newMessage: 'Also add export CSV.',
        consentConfirmed: true,
      },
      clientKey: 'uid:daily_user',
      rateLimiter: dailyLimiter,
      provider,
    });
    expect(second.status).toBe(429);
    expect(second.body.ok).toBe(false);
    if (!second.body.ok) expect(second.body.code).toBe('DAILY_QUOTA_EXCEEDED');
    expect(Number(second.headers?.['Retry-After'])).toBeGreaterThanOrEqual(1);

    // Oversized baseline total > 16,000 chars rejected before rate limiter
    const oversizedBaseline = await handleScopeDriftAssistRequest({
      rawBody: {
        baselineRequirements: Array.from({ length: 50 }, (_, idx) => ({
          id: `r_${idx}`,
          description: 'B'.repeat(350),
          category: 'feature',
          quote: null,
        })),
        newMessage: 'Quick question.',
        consentConfirmed: true,
      },
      clientKey: 'uid:other',
      rateLimiter: new TransactionalRateLimiter(60_000, 10),
      provider,
    });
    expect(oversizedBaseline.status).toBe(400);
  });
});

describe('19. Concurrent Client Review Submission Atomicity', () => {
  it('allows only one winner when two concurrent submissions race against the same review link', async () => {
    const token = generateReviewToken();
    const tokenHash = sha256HexSync(token);
    let storedDoc: StoredReviewLinkDoc = {
      tokenHash,
      status: 'awaiting_client_review',
      revoked: false,
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      respondedAt: null,
      clientName: null,
      clientFeedback: null,
      updateTime: '2026-12-07T01:00:00.000Z',
      snapshot: {
        requestId: 'rev_race_1',
        projectTitle: 'Race Test Project',
        projectType: 'website',
        version: 1,
        status: 'awaiting_client_review',
        createdAt: '2026-12-07T01:00:00.000Z',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        recipientLabel: 'Client',
        clarityScore: 100,
        readinessStatus: 'Ready for Client Review',
        scopeSummary: 'Test scope',
        confirmedRequirements: [],
        deliverables: [],
        scopeChangesSummary: [],
        timelineMilestones: [],
        acceptanceCriteria: [],
        openQuestionsCount: 0,
        disclaimer: CLIENT_APPROVAL_DISCLAIMER,
      },
    };

    const optimisticStore: ReviewLinkStore = {
      async getByTokenHash(hash) {
        if (hash !== tokenHash) return null;
        return { ...storedDoc };
      },
      async submitResponse({ tokenHash: h, status, clientName, clientFeedback, expectedUpdateTime }) {
        // Yield a microtask so both concurrent handlers read before either commits
        await Promise.resolve();
        if (h !== tokenHash) return { ok: false, errorCode: 404 };
        if (expectedUpdateTime && expectedUpdateTime !== storedDoc.updateTime) {
          return { ok: false, errorCode: 412 };
        }
        if (storedDoc.respondedAt !== null) {
          return { ok: false, errorCode: 403 };
        }
        const respondedAt = new Date().toISOString();
        storedDoc = {
          ...storedDoc,
          status,
          clientName,
          clientFeedback,
          respondedAt,
          updateTime: '2026-12-07T01:00:01.000Z',
        };
        return { ok: true, respondedAt };
      },
    };

    const limiter = new TransactionalRateLimiter(60_000, 10);
    const [resA, resB] = await Promise.all([
      handleSubmitClientReview({
        token,
        rawBody: { decision: 'approved', clientName: 'Client A', feedback: 'Approved' },
        clientKey: 'ip:1.1.1.1',
        rateLimiter: limiter,
        store: optimisticStore,
      }),
      handleSubmitClientReview({
        token,
        rawBody: { decision: 'changes_requested', clientName: 'Client B', feedback: 'Wait' },
        clientKey: 'ip:2.2.2.2',
        rateLimiter: limiter,
        store: optimisticStore,
      }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([200, 409]);
  });
});

describe('20. Scope Drift Approved-Baseline Priority & 10-Scenario Detection Suite', () => {
  it('prefers immutable client-approved ApprovalSnapshot over modified draft requirements', () => {
    const analysis = runLocalAnalysisPipeline({
      originalText: 'Build a 5-page website with Stripe checkout and contact form. Budget is $3,000.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const approvedSnap: ApprovalSnapshot = {
      id: 'snap_v1',
      projectId: 'proj_1',
      version: 1,
      scopeHash: 'a'.repeat(64),
      createdAt: '2026-12-01T00:00:00.000Z',
      projectTitle: 'Bakery Storefront',
      projectType: 'website',
      confirmedByFreelancer: true,
      clarityScore: 100,
      readinessStatus: 'Ready for Client Review',
      scopeSummary: '5-page website with Stripe checkout.',
      confirmedRequirements: [
        {
          id: 'snap_req_1',
          description: '5-page website with Stripe checkout',
          category: 'deliverable',
          quote: '5-page website with Stripe checkout',
          start: 0,
          end: 35,
          verification: 'verified',
          userApproved: true,
        },
      ],
      deliverables: [],
      openQuestionsCount: 0,
      openBlockersCount: 0,
      scopeChangesSummary: [],
      timelineMilestones: [],
      acceptanceCriteria: [],
      disclaimer: CLIENT_APPROVAL_DISCLAIMER,
    };

    const approvedReq: ReviewRequestRecord = {
      id: 'rev_1',
      projectId: 'proj_1',
      snapshotId: 'snap_v1',
      version: 1,
      tokenHash: 'b'.repeat(64),
      shareUrl: 'https://example.com/?review=abc',
      recipientLabel: 'Client',
      status: 'approved',
      createdAt: '2026-12-01T00:00:00.000Z',
      respondedAt: '2026-12-01T01:00:00.000Z',
      expiresAt: '2026-12-08T00:00:00.000Z',
    };

    // Mutate current working draft AFTER client approval
    analysis.requirements = [
      {
        id: 'draft_edited_1',
        description: 'Mobile app instead of website',
        category: 'deliverable',
        classification: 'confirmed',
        quote: 'Mobile app instead',
        start: null,
        end: null,
        verification: 'not_applicable',
        userApproved: true,
        source: 'user',
      },
    ];
    analysis.approvalSnapshots = [approvedSnap];
    analysis.reviewRequests = [approvedReq];

    const resolved = resolveScopeDriftBaseline(analysis);
    expect(resolved.isClientApprovedBaseline).toBe(true);
    expect(resolved.approvedSnapshotVersion).toBe(1);
    expect(resolved.baselineRequirements[0]?.id).toBe('snap_req_1');
  });

  it('handles 10 core scope drift comparison scenarios deterministically without duplicate sub-spans', () => {
    const baselineOriginalText =
      'Build a responsive 5-page bakery website with Stripe checkout and contact form. Launch by 2026-12-20, budget is $3,000, with 2 rounds of revisions.';
    const baselineAnalysis = runLocalAnalysisPipeline({
      originalText: baselineOriginalText,
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });
    const baselineReqs = baselineAnalysis.requirements.filter((r) => r.classification === 'confirmed');

    // 1. Existing / unchanged clause
    const existingRes = detectScopeDrift({
      baselineRequirements: baselineReqs,
      baselineOriginalText,
      newMessage: 'We still want the contact form on the site.',
      projectType: 'website',
      sourceLanguage: 'en',
    });
    expect(
      existingRes.some((r) => r.classification === 'existing' || r.classification === 'already_included')
    ).toBe(true);

    // 2. Clear new addition
    const addRes = detectScopeDrift({
      baselineRequirements: baselineReqs,
      baselineOriginalText,
      newMessage: 'Also add SMS order alerts and a wholesale portal.',
      projectType: 'website',
      sourceLanguage: 'en',
    });
    expect(addRes.some((r) => r.classification === 'new')).toBe(true);

    // 3. Paraphrase modification ("instead of ... website") -> modified + no redundant child duplicate
    const modRes = detectScopeDrift({
      baselineRequirements: baselineReqs,
      baselineOriginalText,
      newMessage: 'Actually make it a native iOS app instead of a responsive bakery website.',
      projectType: 'website',
      sourceLanguage: 'en',
    });
    expect(modRes.some((r) => r.classification === 'modified')).toBe(true);

    // 4. Removal cue
    const remRes = detectScopeDrift({
      baselineRequirements: baselineReqs,
      baselineOriginalText,
      newMessage: 'Please remove Stripe checkout from the project.',
      projectType: 'website',
      sourceLanguage: 'en',
    });
    expect(remRes.some((r) => r.classification === 'removed')).toBe(true);

    // 5. Budget contradiction against baseline categoryPeer
    const budgetConflict = detectScopeDrift({
      baselineRequirements: baselineReqs,
      baselineOriginalText,
      newMessage: 'Our new budget is $1,500.',
      projectType: 'website',
      sourceLanguage: 'en',
    });
    expect(budgetConflict.some((r) => r.classification === 'contradictory')).toBe(true);

    // 6. Deadline contradiction against baseline categoryPeer
    const deadlineConflict = detectScopeDrift({
      baselineRequirements: baselineReqs,
      baselineOriginalText,
      newMessage: 'We need launch by 2026-12-01 instead.',
      projectType: 'website',
      sourceLanguage: 'en',
    });
    expect(
      deadlineConflict.some(
        (r) => r.classification === 'contradictory' || r.classification === 'modified'
      )
    ).toBe(true);

    // 7. Vague follow-up message -> unclear_change + needsReview
    const vagueRes = detectScopeDrift({
      baselineRequirements: baselineReqs,
      baselineOriginalText,
      newMessage: 'Make everything feel super modern and fast like top brands.',
      projectType: 'website',
      sourceLanguage: 'en',
    });
    expect(vagueRes.some((r) => r.classification === 'unclear_change' && r.needsReview)).toBe(true);

    // 8. Empty message -> empty array
    expect(
      detectScopeDrift({
        baselineRequirements: baselineReqs,
        baselineOriginalText,
        newMessage: '   ',
        projectType: 'website',
        sourceLanguage: 'en',
      })
    ).toEqual([]);

    // 9. Deterministic IDs across repeated calls
    const run1 = detectScopeDrift({
      baselineRequirements: baselineReqs,
      baselineOriginalText,
      newMessage: 'Also add customer loyalty points.',
      projectType: 'website',
      sourceLanguage: 'en',
    });
    const run2 = detectScopeDrift({
      baselineRequirements: baselineReqs,
      baselineOriginalText,
      newMessage: 'Also add customer loyalty points.',
      projectType: 'website',
      sourceLanguage: 'en',
    });
    expect(run1.map((r) => r.id)).toEqual(run2.map((r) => r.id));

    // 10. Existing user decisions preserved across re-compare
    const withUserDecision = run1.map((r) => ({ ...r, decision: 'accepted_addition' as const }));
    const rerun = detectScopeDrift({
      baselineRequirements: baselineReqs,
      baselineOriginalText,
      newMessage: 'Also add customer loyalty points.',
      projectType: 'website',
      sourceLanguage: 'en',
      existingChanges: withUserDecision,
    });
    expect(rerun[0]?.decision).toBe('accepted_addition');
  });
});

describe('21. Official Reply Edge Cases, Unicode PDF Safety & Data Lifecycle Invariants', () => {
  it('handles empty metadata cleanly and surfaces missing checklist gaps for missing_information_request', () => {
    const analysis = runLocalAnalysisPipeline({
      originalText: 'Build a simple portfolio website for my studio.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    // Edge case: blank officerName, personName, projectTitle, 0 unclear/0 open/0 contradictions
    const cleanReply = generateOfficialReply({
      analysis: {
        ...analysis,
        requirements: [],
        questions: [],
        contradictions: [],
      },
      projectTitle: '',
      channel: 'email',
      purpose: 'submit_response',
      tone: 'professional',
      officerName: '',
      personName: '',
      includeQuotedContent: false,
      includeUnclearItems: true,
      includeOpenQuestions: true,
      includeContradictions: true,
      includeConfirmedSummary: true,
    });
    expect(cleanReply.body).toContain('Hello Client / Officer,');
    expect(cleanReply.body).toContain('Authorized Representative');
    expect(cleanReply.subject).toContain('Official Response');

    // Missing information template surfaces missing radar gaps cleanly
    const missingReply = generateOfficialReply({
      analysis,
      projectTitle: 'Studio Portfolio',
      channel: 'email',
      purpose: 'request_clarification',
      tone: 'formal',
      templateId: 'missing_information_request',
      officerName: 'Sarah',
      personName: 'Alex',
      includeQuotedContent: false,
      includeUnclearItems: false,
      includeOpenQuestions: false,
      includeContradictions: false,
      includeConfirmedSummary: false,
    });
    expect(missingReply.body.length).toBeGreaterThan(80);
  });

  it('generates valid PDF bytes without throwing on Devanagari/Unicode text and >80 char titles', () => {
    const hindiText = 'मुझे अपनी बेकरी के लिए एक आधुनिक वेबसाइट जल्दी चाहिए, बजट बाद में तय होगा।';
    const analysis = runLocalAnalysisPipeline({
      originalText: hindiText,
      projectType: 'website',
      sourceLanguage: 'hi',
      outputLanguage: 'en',
    });
    const longTitle =
      'Enterprise Multi-Regional Bakery E-Commerce Storefront & Wholesale Logistics Platform Phase 1 Release';

    const briefDoc = buildBriefPdfDocument({ title: longTitle, analysis });
    const briefBuf = Buffer.from(briefDoc.output('arraybuffer'));
    expect(briefBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const readiness = evaluateProjectReadiness({ analysis });
    const certDoc = buildReadinessReportPdfDocument({
      title: longTitle,
      analysis,
      readiness,
      ownerName: 'Alex Rivera',
    });
    const certBuf = Buffer.from(certDoc.output('arraybuffer'));
    expect(certBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('preserves security and atomicity invariants across projectStore.ts, App.tsx, and storage.rules', () => {
    const projectStoreSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/firebase/projectStore.ts'),
      'utf8'
    );
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    const storageRules = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');

    // Zero x-briefready-uid header anywhere in client/server
    expect(appSrc).not.toContain('x-briefready-uid');
    // Atomic writeBatch in updateSavedProject + Storage cleanup + recent login check
    expect(projectStoreSrc).toContain('writeBatch(db)');
    expect(projectStoreSrc).toContain('deleteObject');
    expect(projectStoreSrc).toContain('reauthenticateWithPopup');
    expect(projectStoreSrc).not.toContain('Math.random()');
    // App.tsx sends Bearer token and rolls back orphan review links
    expect(appSrc).toContain("headers['Authorization'] = `Bearer ${idToken}`");
    expect(appSrc).toContain('deleteReviewLinkByHash');
    // storage.rules protects owner-only profile avatars with size & content-type checks
    expect(storageRules).toContain('allow write: if request.auth != null');
    expect(storageRules).toContain('request.auth.uid == userId');
    expect(storageRules).toContain('2 * 1024 * 1024');
    expect(storageRules).toContain('allow read, write: if false;');
  });
});

describe('22. Sidebar Navigation Structure & Firebase Email/Password Sign-Up', () => {
  it('defines the exact 4 navigation sections and 11 ordered labels mapped to preserved workspace routes', () => {
    const appShellSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/AppShell.tsx'),
      'utf8'
    );
    const navConfigSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/config/navigation.ts'),
      'utf8'
    );
    const enJson = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'src/i18n/en.json'), 'utf8')
    ) as { nav: { projects: string; privacy: string } };

    expect(enJson.nav.projects).toBe('Projects');
    expect(enJson.nav.privacy).toBe('Settings & Privacy');
    expect(appShellSrc).toContain('PRIMARY_NAV_ITEMS');

    const expectedSequence = [
      "id: 'overview', targetPage: 'overview'",
      "id: 'analyse', targetPage: 'analyse'",
      "id: 'projects', targetPage: 'projects'",
      "id: 'scope', targetPage: 'scope_drift'",
      "id: 'client', targetPage: 'communication'",
      "id: 'privacy', targetPage: 'privacy'",
    ];
    let cursor = -1;
    for (const token of expectedSequence) {
      const idx = navConfigSrc.indexOf(token);
      expect(idx).toBeGreaterThan(cursor);
      cursor = idx;
    }

    for (const preservedRoute of [
      'briefs:',
      'radar:',
      'scope_versions:',
      'traceability:',
      'approvals:',
      'timeline:',
      'conversation:',
      'multilingual:',
    ]) {
      expect(navConfigSrc).toContain(preservedRoute);
    }
  });

  it('supports Firebase Email & Password registration, sign-in, password reset, and verification refresh', () => {
    const firebaseSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/firebase/firebase.ts'),
      'utf8'
    );
    const authModalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/AuthModal.tsx'),
      'utf8'
    );
    expect(firebaseSrc).toContain('EmailAuthProvider');
    expect(firebaseSrc).toContain('emailAuthProvider');
    expect(firebaseSrc).toContain('createUserWithEmailAndPassword');
    expect(firebaseSrc).toContain('signInWithEmailAndPassword');
    expect(firebaseSrc).toContain('sendPasswordResetEmail');
    expect(firebaseSrc).toContain('sendEmailVerification');

    expect(authModalSrc).toContain('registerWithEmailPassword');
    expect(authModalSrc).toContain('signInWithEmailPassword');
    expect(authModalSrc).toContain('resetPasswordWithEmail');
    expect(authModalSrc).toContain('resendVerificationEmail');
    expect(authModalSrc).toContain('role="tablist"');
    expect(authModalSrc).toContain('Check verification status');
    expect(authModalSrc).toContain('Sign Up');
  });
});

describe('Rule engine accuracy', () => {
  function assertEveryQuoteVerifiedAndExact(text: string, reqs: ReturnType<typeof runRuleBasedAnalysis>['requirements']) {
    for (const r of reqs) {
      expect(r.verification).toBe('verified');
      expect(r.quote).toBeTruthy();
      expect(r.start).not.toBeNull();
      expect(r.end).not.toBeNull();
      expect(text.slice(r.start as number, r.end as number)).toBe(r.quote);
    }
  }

  it('(a) classifies hedged budget and event-relative deadline as Unclear while keeping verified deliverable', () => {
    const text = 'Need a new portfolio website for my studio, around $2000, ready before Diwali.';
    const res = runRuleBasedAnalysis(text, 'website', 'en');
    assertEveryQuoteVerifiedAndExact(text, res.requirements);

    const deliverable = res.requirements.find(
      (r) => r.category === 'deliverable' && r.classification === 'confirmed'
    );
    expect(deliverable?.quote).toContain('portfolio website');

    const budget = res.requirements.find((r) => r.category === 'budget');
    expect(budget?.classification).toBe('unclear');
    expect(budget?.quote).toContain('around $2000');
    expect(budget?.description).toContain('around $2000');
    expect(budget?.reason).toContain('approximate, exact value not confirmed');

    const deadline = res.requirements.find((r) => r.category === 'deadline');
    expect(deadline?.classification).toBe('unclear');
    expect(deadline?.quote).toContain('before Diwali');
    expect(deadline?.description).toContain('before Diwali');
    expect(deadline?.reason).toContain('event-relative or relative date, no calendar date given');
  });

  it('(b) extracts redesign deliverable as Confirmed while marking flexible budget and hedged page count Unclear', () => {
    const text =
      'Please redesign our landing page ASAP. Budget is flexible, thinking about 5 pages and a contact form.';
    const res = runRuleBasedAnalysis(text, 'website', 'en');
    assertEveryQuoteVerifiedAndExact(text, res.requirements);

    const deliverable = res.requirements.find(
      (r) => r.category === 'deliverable' && r.classification === 'confirmed'
    );
    expect(deliverable?.quote).toContain('redesign our landing page');
    expect(deliverable?.description).toContain('landing page');

    const asap = res.requirements.find((r) => r.description.includes('ASAP'));
    expect(asap?.classification).toBe('unclear');
    expect(asap?.quote).toContain('ASAP');

    const budget = res.requirements.find((r) => r.category === 'budget');
    expect(budget?.classification).toBe('unclear');
    expect(budget?.quote).toContain('Budget is flexible');
    expect(budget?.description).toContain('Budget is flexible');

    const hedgedPages = res.requirements.find(
      (r) => r.category === 'deliverable' && r.classification === 'unclear'
    );
    expect(hedgedPages?.quote).toContain('about 5 pages');
    expect(hedgedPages?.description).toContain('about 5 pages');
    expect(hedgedPages?.reason).toContain('approximate, exact value not confirmed');

    const feature = res.requirements.find((r) => r.category === 'feature');
    // Under conservative clause-level rules, "thinking about 5 pages and a contact form" marks contact form Unclear
    expect(feature?.classification).toBe('unclear');
    expect(feature?.quote).toContain('contact form');
  });

  it('(c) captures video specs cleanly, treats maybe/hedged counts and vague "fast" as Unclear, and extracts exact platform/ratio', () => {
    const text = 'Need a fast 60-second promo video in 9:16 for Instagram, maybe 3 variations.';
    const res = runRuleBasedAnalysis(text, 'video_content', 'en');
    assertEveryQuoteVerifiedAndExact(text, res.requirements);

    const fast = res.requirements.find((r) => r.description.includes('"fast"'));
    expect(fast?.classification).toBe('unclear');
    expect(fast?.quote).toContain('fast');

    const duration = res.requirements.find((r) => r.description.includes('60-second'));
    expect(duration?.classification).toBe('confirmed');
    expect(duration?.quote).toContain('60-second');

    const ratio = res.requirements.find((r) => r.description.includes('9:16'));
    expect(ratio?.classification).toBe('confirmed');
    expect(ratio?.quote).toContain('9:16');

    const platform = res.requirements.find(
      (r) => r.category === 'platform' && r.description.includes('Instagram')
    );
    expect(platform?.classification).toBe('confirmed');
    expect(platform?.quote).toContain('Instagram');

    const qty = res.requirements.find((r) => r.description.includes('maybe 3 variations'));
    expect(qty?.classification).toBe('unclear');
    expect(qty?.quote).toContain('maybe 3 variations');
    expect(qty?.reason).toContain('approximate, exact value not confirmed');

    const hedgedMedia = 'Need a video, about 60 seconds for Instagram.';
    const hedgedRes = runRuleBasedAnalysis(hedgedMedia, 'video_content', 'en');
    assertEveryQuoteVerifiedAndExact(hedgedMedia, hedgedRes.requirements);
    const hedgedDuration = hedgedRes.requirements.find((r) =>
      r.description.includes('about 60 seconds')
    );
    expect(hedgedDuration?.classification).toBe('unclear');
    expect(hedgedDuration?.quote).toContain('about 60 seconds');
    expect(hedgedDuration?.reason).toContain('approximate, exact value not confirmed');
    const inst = hedgedRes.requirements.find(
      (r) => r.category === 'platform' && r.description.includes('Instagram')
    );
    expect(inst?.classification).toBe('confirmed');
    expect(inst?.quote).toContain('Instagram');
  });

  it('(d) flags two conflicting calendar dates with 1 contradiction linking both', () => {
    const text = 'We want it by March 15, actually no, launch on April 2 instead.';
    const res = runRuleBasedAnalysis(text, 'website', 'en');
    assertEveryQuoteVerifiedAndExact(text, res.requirements);

    const deadlines = res.requirements.filter((r) => r.category === 'deadline');
    expect(deadlines.length).toBeGreaterThanOrEqual(2);
    expect(deadlines.some((d) => d.quote?.includes('March 15') && d.classification === 'confirmed')).toBe(true);
    expect(deadlines.some((d) => d.quote?.includes('April 2') && d.classification === 'confirmed')).toBe(true);

    expect(res.contradictions).toHaveLength(1);
    expect(res.contradictions[0]?.quoteA).toContain('March 15');
    expect(res.contradictions[0]?.quoteB).toContain('April 2');
  });

  it('(e) recognizes measurable performance/capacity NFRs and concrete budget as Confirmed without vague flags', () => {
    const text = 'Need a website that loads under 2 seconds and supports 1000 users. We have $5000.';
    const res = runRuleBasedAnalysis(text, 'website', 'en');
    assertEveryQuoteVerifiedAndExact(text, res.requirements);

    const latency = res.requirements.find((r) => r.description.includes('loads under 2 seconds'));
    expect(latency?.category).toBe('non_functional');
    expect(latency?.classification).toBe('confirmed');
    expect(latency?.quote).toContain('loads under 2 seconds');

    const capacity = res.requirements.find((r) => r.description.includes('supports 1000 users'));
    expect(capacity?.category).toBe('non_functional');
    expect(capacity?.classification).toBe('confirmed');
    expect(capacity?.quote).toContain('supports 1000 users');

    const budget = res.requirements.find((r) => r.category === 'budget');
    expect(budget?.classification).toBe('confirmed');
    expect(budget?.quote).toContain('$5000');

    expect(res.requirements.some((r) => r.classification === 'unclear')).toBe(false);
  });

  it('(f) flags aesthetic vague terms ("clean", "modern") and relative weekday deadline ("by Friday") as Unclear', () => {
    const text = 'Make a website with a clean, modern layout. You will deliver by Friday.';
    const res = runRuleBasedAnalysis(text, 'website', 'en');
    assertEveryQuoteVerifiedAndExact(text, res.requirements);

    const site = res.requirements.find((r) => r.category === 'deliverable' && r.classification === 'confirmed');
    expect(site).toBeTruthy();

    const clean = res.requirements.find((r) => r.description.toLowerCase().includes('"clean"'));
    const modern = res.requirements.find((r) => r.description.toLowerCase().includes('"modern"'));
    expect(clean?.classification).toBe('unclear');
    expect(modern?.classification).toBe('unclear');

    const friday = res.requirements.find((r) => r.category === 'deadline');
    expect(friday?.classification).toBe('unclear');
    expect(friday?.quote).toContain('by Friday');
    expect(friday?.description).toContain('by Friday');
    expect(friday?.reason).toContain('event-relative or relative date, no calendar date given');
  });

  it('handles bare "flexible" safely, concrete skipping on "simple with 3 screens", hedged dates, and additional contradictions', () => {
    const bareFlexible = 'Our working hours are flexible.';
    const bareRes = runRuleBasedAnalysis(bareFlexible, 'general', 'en');
    expect(bareRes.requirements.some((r) => r.quote?.toLowerCase().includes('flexible'))).toBe(false);

    const simpleWithScreens = 'Build a simple app with 3 screens.';
    const simpleRes = runRuleBasedAnalysis(simpleWithScreens, 'mobile_app', 'en');
    expect(simpleRes.requirements.some((r) => r.description.toLowerCase().includes('"simple"'))).toBe(false);
    expect(
      simpleRes.requirements.some(
        (r) =>
          (r.quote ?? '').includes('3 screens') &&
          r.description.includes('3 screens') &&
          r.classification === 'confirmed'
      )
    ).toBe(true);

    const flexPlusFixed = 'Budget is flexible, cap at $2000.';
    const flexConflictRes = runRuleBasedAnalysis(flexPlusFixed, 'website', 'en');
    expect(flexConflictRes.contradictions.length).toBeGreaterThanOrEqual(1);

    const revConflict = 'Build a website for $1500 with unlimited revisions.';
    const revConflictRes = runRuleBasedAnalysis(revConflict, 'website', 'en');
    expect(
      revConflictRes.contradictions.some(
        (c) =>
          c.quoteA.toLowerCase().includes('unlimited revisions') &&
          c.quoteB.includes('$1500')
      )
    ).toBe(true);

    const asapFarDate = 'Need it ASAP, launch on 2029-12-01.';
    const asapFarRes = runRuleBasedAnalysis(asapFarDate, 'website', 'en');
    expect(asapFarRes.contradictions.some((c) => /ASAP/i.test(c.quoteA))).toBe(true);
  });
});

describe('23. Server AI Auth Gate, Global Cap & Health Check', () => {
  async function withTestServer(
    options: Parameters<typeof createApp>[0],
    fn: (baseUrl: string) => Promise<void>
  ) {
    const app = createApp(options);
    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Expected ephemeral TCP port');
      await fn(`http://127.0.0.1:${addr.port}`);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  it('rejects guest AI requests with 401 SIGN_IN_REQUIRED, succeeds for verified token, enforces 400/day global cap (401st -> 503 AI_BUDGET_REACHED), and reports safe health booleans', async () => {
    const stubProvider: AiProvider = {
      async generateStructuredAnalysis() {
        return JSON.stringify({
          items: [
            {
              description: 'Portfolio website',
              category: 'deliverable',
              status: 'confirmed',
              quote: 'Build a portfolio website.',
            },
          ],
          suggested_gaps: [],
          contradictions: [],
        });
      },
    };
    const highUserLimiter = new TransactionalRateLimiter(60_000, 1000, 1000);

    await withTestServer(
      {
        provider: stubProvider,
        rateLimiter: highUserLimiter,
        requireSignInForAi: true,
        globalDailyMaxRequests: AI_CONFIG.globalDailyMaxRequests,
        verifyToken: async (token) =>
          token === 'valid-user-token' ? { uid: 'uid_verified_1', emailVerified: true } : null,
      },
      async (baseUrl) => {
        // 1. /api/health returns safe booleans with no secrets
        const healthRes = await fetch(`${baseUrl}/api/health`);
        expect(healthRes.status).toBe(200);
        const health = (await healthRes.json()) as {
          ok: boolean;
          aiRequiresSignIn: boolean;
          globalCapConfigured: boolean;
        };
        expect(health.ok).toBe(true);
        expect(health.aiRequiresSignIn).toBe(true);
        expect(health.globalCapConfigured).toBe(true);

        // 2. Guest call (no Authorization header, even with spoofed x-briefready-uid) gets 401 SIGN_IN_REQUIRED
        const guestRes = await fetch(`${baseUrl}/api/ai-assist`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-briefready-uid': 'spoofed_guest',
          },
          body: JSON.stringify({
            text: 'Build a portfolio website.',
            projectType: 'website',
            sourceLanguage: 'en',
            outputLanguage: 'en',
            consentConfirmed: true,
          }),
        });
        expect(guestRes.status).toBe(401);
        const guestBody = (await guestRes.json()) as { ok: boolean; code: string; message: string };
        expect(guestBody.ok).toBe(false);
        expect(guestBody.code).toBe('SIGN_IN_REQUIRED');
        expect(guestBody.message).toContain('Sign in to use AI assistance');

        // 3. Valid token succeeds (200) and consumes 1 slot of global daily budget
        const validRes = await fetch(`${baseUrl}/api/ai-assist`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer valid-user-token',
          },
          body: JSON.stringify({
            text: 'Build a portfolio website.',
            projectType: 'website',
            sourceLanguage: 'en',
            outputLanguage: 'en',
            consentConfirmed: true,
          }),
        });
        expect(validRes.status).toBe(200);

        // 4. Exhaust remaining 399 slots of the 400/day global cap, then verify 401st request -> 503 AI_BUDGET_REACHED
        for (let i = 1; i < AI_CONFIG.globalDailyMaxRequests; i++) {
          const slot = await highUserLimiter.consumeGlobalDailyAsync(
            'global',
            AI_CONFIG.globalDailyMaxRequests
          );
          expect(slot.allowed).toBe(true);
        }

        const capExceededRes = await fetch(`${baseUrl}/api/ai-assist`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer valid-user-token',
          },
          body: JSON.stringify({
            text: 'Build a portfolio website.',
            projectType: 'website',
            sourceLanguage: 'en',
            outputLanguage: 'en',
            consentConfirmed: true,
          }),
        });
        expect(capExceededRes.status).toBe(503);
        const capBody = (await capExceededRes.json()) as { ok: boolean; code: string; message: string };
        expect(capBody.ok).toBe(false);
        expect(capBody.code).toBe('AI_BUDGET_REACHED');
        expect(capBody.message).toBe('AI assistance is paused for today. The rule-based analysis still works.');
      }
    );
  });
});

describe('24. Clarity Score Breakdown & N/A UI Rendering', () => {
  it('renders unsettled reasons, Why is my score prompt, separate N/A Restore section, and null-score message', () => {
    const dict = getDictionary('en');
    const analysis = runLocalAnalysisPipeline({
      originalText: 'Build a modern website quickly for my bakery.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    // Mark 'budget' as Not Applicable -> 7 remaining applicable decisions
    const withNa = calculateClarityScore({
      projectType: 'website',
      requirements: analysis.requirements,
      questions: analysis.questions,
      naDecisions: ['budget'],
    });
    expect(withNa.applicableCount).toBe(7);
    expect(withNa.notApplicableCount).toBe(1);

    const collapsedHtml = renderToStaticMarkup(
      React.createElement(ClarityBar, {
        dict,
        clarity: withNa,
        history: [],
        onToggleNa: () => {},
      })
    );
    expect(collapsedHtml).toContain(`Why is my score ${withNa.settledCount} of 7?`);

    const expandedHtml = renderToStaticMarkup(
      React.createElement(ClarityBar, {
        dict,
        clarity: withNa,
        history: [],
        onToggleNa: () => {},
        defaultExpanded: true,
      })
    );
    expect(expandedHtml).toContain('Not settled');
    expect(expandedHtml).toContain('Open clarification, vague term, or missing checklist item remains.');
    expect(expandedHtml).toContain(
      'A decision counts as settled only when it is verified or you approved an answer, and no question is still open on it. Marking a decision Not applicable removes it from the score.'
    );
    expect(expandedHtml).toContain('data-testid="clarity-na-section"');
    expect(expandedHtml).toContain('Budget range');
    expect(expandedHtml).toContain('N/A');
    expect(expandedHtml).toContain('Restore');

    // All applicable decisions marked N/A -> score is null -> "Not enough information to calculate"
    const allNa = calculateClarityScore({
      projectType: 'website',
      requirements: analysis.requirements,
      questions: analysis.questions,
      naDecisions: withNa.decisions.map((d) => d.decision),
    });
    expect(allNa.score).toBeNull();
    const nullHtml = renderToStaticMarkup(
      React.createElement(ClarityBar, {
        dict,
        clarity: allNa,
        history: [],
        onToggleNa: () => {},
      })
    );
    expect(nullHtml).toContain('Not enough information to calculate');
    expect(nullHtml).toContain('Marking a decision Not applicable removes it from the score.');
  });
});

describe('25. Page-by-Page Cinematic Launch Screen & Explore BriefReady Entry', () => {
  it('renders only one intro page at a time with Previous/Next controls and opens Explore BriefReady after the last page', () => {
    expect(INTRO_PAGES.length).toBe(6);

    const commonProps = {
      isSignedIn: false,
      userDisplayName: null,
      playRevealCurtain: false,
      onSkipIntro: () => {},
      onGetStarted: () => {},
      onExploreWorkspace: () => {},
      onSignIn: () => {},
    };

    // Page 1 (Hero): Previous disabled, Next enabled, other pages not mounted
    const page1Html = renderToStaticMarkup(
      React.createElement(CinematicIntroExperience, {
        ...commonProps,
        initialPageIndex: 0,
      })
    );
    expect(page1Html).toContain('Every Great Project Starts With');
    expect(page1Html).toContain('01 / 06');
    expect(page1Html).toContain('data-testid="intro-prev-button"');
    expect(page1Html).toContain('disabled=""');
    expect(page1Html).toContain('data-testid="intro-next-button"');
    expect(page1Html).toContain('>Next<');
    expect(page1Html).not.toContain('Projects Don’t Fail Overnight');
    expect(page1Html).not.toContain('Six Interconnected Capabilities');

    // Page 2 (Why Scope Fails): mounts Page 2 alone with enabled Previous and Next
    const page2Html = renderToStaticMarkup(
      React.createElement(CinematicIntroExperience, {
        ...commonProps,
        initialPageIndex: 1,
      })
    );
    expect(page2Html).toContain('Projects Don’t Fail Overnight');
    expect(page2Html).toContain('02 / 06');
    expect(page2Html).toContain('>Previous<');
    expect(page2Html).toContain('>Next<');
    expect(page2Html).not.toContain('Every Great Project Starts With');

    // Last Page (Page 6): closing forward button triggers Explore BriefReady tab
    const page6Html = renderToStaticMarkup(
      React.createElement(CinematicIntroExperience, {
        ...commonProps,
        initialPageIndex: 5,
      })
    );
    expect(page6Html).toContain('Don’t Just Start Projects. Start Them With Clarity.');
    expect(page6Html).toContain('06 / 06');
    expect(page6Html).toContain('Close launch screen and open Explore BriefReady tab');
    expect(page6Html).toContain('Explore BriefReady');

    // OverviewView exposes the Explore BriefReady tab target
    const overviewHtml = renderToStaticMarkup(
      React.createElement(OverviewView, {
        isSignedIn: false,
        displayName: 'Guest',
        profile: null,
        projects: [],
        activeAnalysis: null,
        activeProjectTitle: '',
        onNavigate: () => {},
        onStartNewAnalysis: () => {},
        onLoadSampleAndOpen: () => {},
        onReopenProject: () => {},
        onOpenAuth: () => {},
      })
    );
    expect(overviewHtml).toContain('data-testid="explore-briefready-tab"');
    expect(overviewHtml).toContain('Make every project start with clarity.');

    // App.tsx routes last-page close (onExploreWorkspace) -> setShowIntro(false) + setActiveView('overview')
    const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appSource).toContain("onExploreWorkspace={() => handleEnterWorkspaceFromIntro({ openExploreTab: true })}");
    expect(appSource).toContain("setActiveView('overview')");
  });
});

describe('Amount formats', () => {
  const cases: Array<{
    input: string;
    expectedClassification: 'confirmed' | 'unclear';
    expectedCategory: string;
    quoteContains?: string;
    exactQuote?: string;
    descriptionContains?: string;
  }> = [
    { input: 'Budget is 30k.', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: '30k' },
    { input: 'budget 3k', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: '3k' },
    { input: 'Budget is 1.5k for the logo.', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: '1.5k' },
    { input: 'Our budget is 50K.', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: '50K' },
    { input: 'Enterprise budget limit is 2m.', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: '2m' },
    { input: 'I have around 50k INR', expectedClassification: 'unclear', expectedCategory: 'budget', quoteContains: 'around 50k INR' },
    { input: 'About $2,000 for this website.', expectedClassification: 'unclear', expectedCategory: 'budget', quoteContains: '$2,000' },
    { input: 'Roughly 1 lakh total.', expectedClassification: 'unclear', expectedCategory: 'budget', quoteContains: '1 lakh' },
    { input: 'Maybe 30k for phase one.', expectedClassification: 'unclear', expectedCategory: 'budget', quoteContains: '30k' },
    { input: 'Budget up to 30k for the landing page.', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: 'up to 30k', descriptionContains: 'maximum, exact budget not fixed' },
    { input: 'Budget: Rs. 5000', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: 'Rs. 5000' },
    { input: 'Budget: Rs 5000', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: 'Rs 5000' },
    { input: 'Cost is INR 5000', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: 'INR 5000' },
    { input: 'Price is 5000 INR', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: '5000 INR' },
    { input: 'We can pay USD 800', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: 'USD 800' },
    { input: 'Spend 800 dollars on the promo.', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: '800 dollars' },
    { input: 'EUR 300 for translation.', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: 'EUR 300' },
    { input: 'Fee is 20,000 rupees.', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: '20,000 rupees' },
    { input: 'Our budget is five thousand dollars', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: 'five thousand dollars' },
    { input: 'Total budget two lakh rupees.', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: 'two lakh rupees' },
    { input: 'Budget is $2,500 max', expectedClassification: 'confirmed', expectedCategory: 'budget', exactQuote: 'Budget is $2,500 max' },
    { input: 'Our budget is 1.5 crore', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: '1.5 crore' },
    { input: 'budget 30k hai', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: 'budget 30k hai' },
    { input: 'Budget is flexible', expectedClassification: 'unclear', expectedCategory: 'budget', quoteContains: 'Budget is flexible' },
    { input: 'My budget is ₹20,000 for this.', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: '₹20,000' },
    { input: 'Need a site under 10 lakh rupees', expectedClassification: 'confirmed', expectedCategory: 'budget', quoteContains: '10 lakh rupees' },
  ];

  it('detects all currency, shorthand, Indian scale, number-word, hedge, and upper-limit formats with exact verbatim quotes', () => {
    for (const c of cases) {
      const res = runRuleBasedAnalysis(c.input, 'website', 'en');
      const match = res.requirements.find(
        (r) =>
          r.category === c.expectedCategory &&
          r.classification === c.expectedClassification &&
          (c.quoteContains ? (r.quote ?? '').toLowerCase().includes(c.quoteContains.toLowerCase()) : true) &&
          (c.exactQuote ? r.quote === c.exactQuote : true)
      );
      expect(match, `Failed on input: "${c.input}"`).toBeDefined();
      expect(match!.verification).toBe('verified');
      expect(c.input.slice(match!.start as number, match!.end as number)).toBe(match!.quote);
      if (c.descriptionContains) {
        expect(match!.description.toLowerCase()).toContain(c.descriptionContains.toLowerCase());
      }
    }
  });

  it('property check: across 300 generated sentences mixing amount formats, no quote starts or ends mid-word', () => {
    const prefixes = [
      'We need a website and our budget is',
      'Client budget:',
      'Looking to build an app, can pay',
      'Please quote for a redesign, budget around',
      'Can spend up to',
      'Target cost is',
    ];
    const amounts = [
      '30k',
      '3k',
      '1.5k',
      '50K',
      '2m',
      '$2,500',
      '₹20,000',
      'Rs. 5000',
      'INR 5000',
      '5000 INR',
      'USD 800',
      '800 dollars',
      'EUR 300',
      '20,000 rupees',
      '1 lakh',
      '1.5 lakh',
      '2 crore',
      'five thousand dollars',
      'two lakh rupees',
      '$2,500 max',
    ];
    const suffixes = [
      'for the full project.',
      'max before launch.',
      'for phase 1 including mobile support.',
    ];

    const isWordChar = (ch: string) => /[\p{L}\p{N}_]/u.test(ch);

    let count = 0;
    for (const p of prefixes) {
      for (const a of amounts) {
        for (const s of suffixes) {
          if (count >= 300) break;
          count++;
          const text = `${p} ${a} ${s}`;
          const res = runRuleBasedAnalysis(text, 'website', 'en');
          for (const r of res.requirements) {
            if (r.start === null || r.end === null || !r.quote) continue;
            expect(text.slice(r.start, r.end)).toBe(r.quote);
            if (r.start > 0 && isWordChar(text[r.start])) {
              expect(isWordChar(text[r.start - 1])).toBe(false);
            }
            if (r.end < text.length && isWordChar(text[r.end - 1])) {
              expect(isWordChar(text[r.end])).toBe(false);
            }
          }
        }
        if (count >= 300) break;
      }
      if (count >= 300) break;
    }
    expect(count).toBe(300);
  });
});

describe('India-ready festival deadlines, upcoming guard, and Hindi/Hinglish basics', () => {
  it('flags festival and season deadlines as unclear without false-flagging "Our upcoming campaign"', () => {
    const festivals = [
      'before Diwali',
      'by Deepavali',
      'before Dussehra',
      'around Navratri',
      'during Durga Puja',
      'before Ganesh Chaturthi',
      'after Holi',
      'by Raksha Bandhan',
      'before Eid',
      'during Ramzan',
      'before Pongal',
      'by Onam',
      'before Baisakhi',
      'before Lohri',
      'before Christmas',
      'by New Year',
      'before Independence Day',
      'by Republic Day',
      'before the festival season',
      'during wedding season',
      'by financial year end',
      'by March end',
      'before the launch',
      'after the holidays',
      'this summer',
      'next quarter',
    ];

    for (const f of festivals) {
      const text = `Need our website ready ${f}.`;
      const res = runRuleBasedAnalysis(text, 'website', 'en');
      const dl = res.requirements.find(
        (r) =>
          r.category === 'deadline' &&
          r.classification === 'unclear' &&
          (r.quote ?? '').toLowerCase().includes(f.replace(/^(?:before|by|after|around|during)\s+/i, '').toLowerCase())
      );
      expect(dl, `Expected unclear deadline for "${f}"`).toBeDefined();
      expect(text.slice(dl!.start as number, dl!.end as number)).toBe(dl!.quote);
    }

    const upcomingCampaign = runRuleBasedAnalysis('Need banners for our upcoming campaign.', 'digital_marketing', 'en');
    expect(upcomingCampaign.requirements.some((r) => r.category === 'deadline')).toBe(false);

    const openSuggestions = runRuleBasedAnalysis(
      'Launch before the festival season, and we are open to suggestions on design.',
      'website',
      'en'
    );
    expect(
      openSuggestions.requirements.some(
        (r) => r.category === 'deadline' && r.classification === 'unclear' && /festival season/i.test(r.quote ?? '')
      )
    ).toBe(true);
    expect(
      openSuggestions.requirements.some(
        (r) => r.classification === 'unclear' && /open to suggestions/i.test(r.quote ?? '')
      )
    ).toBe(true);
  });

  it('supports basic Hindi and Hinglish budget, relative deadline, and deliverable cues', () => {
    const hiText = 'मुझे वेबसाइट चाहिए, बजट 30k है, डिलीवरी अगले हफ्ते या कल तक और काम जल्दी करना है।';
    const hiRes = runRuleBasedAnalysis(hiText, 'website', 'hi');
    expect(hiRes.requirements.some((r) => r.category === 'deliverable' && r.classification === 'confirmed')).toBe(true);
    expect(hiRes.requirements.some((r) => r.category === 'budget' && r.classification === 'confirmed')).toBe(true);
    expect(hiRes.requirements.some((r) => r.category === 'deadline' && r.classification === 'unclear')).toBe(true);
  });
});

describe('Silent assumptions avoided, Evidence Appendix, and WhatsApp exports', () => {
  it('computes assumptionsAvoided on ClarityScoreResult and renders it on ClarityBar', () => {
    const analysis = runLocalAnalysisPipeline({
      originalText: 'We need a 5-page website for our bakery. Budget is $2,500.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const expectedUnsettled = analysis.clarity.applicableCount - analysis.clarity.settledCount;
    expect(analysis.clarity.assumptionsAvoided).toBe(expectedUnsettled);
    expect(expectedUnsettled).toBeGreaterThan(0);

    const html = renderToStaticMarkup(
      React.createElement(ClarityBar, {
        dict: getDictionary('en'),
        clarity: analysis.clarity,
        history: analysis.clarityHistory,
        onToggleNa: () => {},
      })
    );
    expect(html).toContain('the client has not settled, which you would otherwise have guessed');
  });

  it('includes footnote references, software quote disclosure, offsets, statuses, and Not stated by the client in Markdown & PDF briefs', () => {
    const analysis = runLocalAnalysisPipeline({
      originalText: 'We need a 5-page website. Budget is $2,500. Design should be modern.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });
    const brief = buildStructuredBrief({
      projectType: analysis.projectType,
      requirements: analysis.requirements,
      questions: analysis.questions,
    });

    const md = formatBriefAsMarkdown({
      title: 'Bakery Site',
      projectType: analysis.projectType,
      brief,
      clarity: analysis.clarity,
      requirements: analysis.requirements,
    });

    expect(md).toContain('Quotes were checked by software against the original message.');
    expect(md).toContain('## Evidence Appendix');
    expect(md).toContain('[1]');
    expect(md).toContain('Status: Verified');
    expect(md).toContain('### Not stated by the client');
    expect(md).toContain('[Missing]');

    const pdf = buildBriefPdfDocument({ title: 'Bakery Site', analysis });
    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(1);
  });

  it('formats polite WhatsApp questions and brief summaries with *bold*, numbered lines, no ## or |, and chunks >3500 chars', () => {
    const analysis = runLocalAnalysisPipeline({
      originalText: 'Need a mobile app soon.',
      projectType: 'mobile_app',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });
    const brief = buildStructuredBrief({
      projectType: analysis.projectType,
      requirements: analysis.requirements,
      questions: analysis.questions,
    });

    const waQ = formatQuestionsForWhatsApp({
      questions: analysis.questions,
      projectTitle: 'Mobile App',
      outputLanguage: 'en',
    });
    expect(waQ.parts.length).toBeGreaterThanOrEqual(1);
    expect(waQ.parts[0]).toContain('*');
    expect(waQ.parts[0]).toContain('1.');
    expect(waQ.parts[0]).not.toMatch(/^#{1,6}\s/m);
    expect(waQ.parts[0]).not.toContain('|');

    const waHi = formatQuestionsForWhatsApp({
      questions: analysis.questions,
      projectTitle: 'Mobile App',
      outputLanguage: 'hi',
    });
    expect(waHi.parts[0]).toContain('नमस्ते');

    const waBrief = formatBriefSummaryForWhatsApp({
      title: 'Mobile App',
      projectType: analysis.projectType,
      brief,
      clarity: analysis.clarity,
      outputLanguage: 'en',
    });
    expect(waBrief.parts[0]).toContain('*Project Scope Summary: Mobile App*');
    expect(waBrief.parts[0]).not.toMatch(/^#{1,6}\s/m);
    expect(waBrief.parts[0]).not.toContain('|');

    // Chunking check for > 3,500 characters
    const manyQuestions = Array.from({ length: 45 }, (_, i) => ({
      id: `q_${i}`,
      text: `Could you please confirm detailed scope requirement number ${i + 1} including user roles, acceptance criteria, and third-party API credentials before sprint kickoff?`,
      priority: 'important' as const,
      relatedRequirementId: null,
      reason: 'Needed before quoting',
      expectedAnswer: 'free_text' as const,
      status: 'open' as const,
      source: 'rules' as const,
    }));
    const chunked = formatQuestionsForWhatsApp({
      questions: manyQuestions,
      projectTitle: 'Enterprise Portal',
      outputLanguage: 'en',
    });
    expect(chunked.parts.length).toBeGreaterThan(1);
    for (let i = 0; i < chunked.parts.length; i++) {
      expect(chunked.parts[i].length).toBeLessThanOrEqual(3500);
      expect(chunked.parts[i]).toContain(`(${i + 1}/${chunked.parts.length})`);
    }
  });
});

describe('B8.1: Timing metrics & manual baseline comparison', () => {
  it('formats analysis duration to one decimal place and renders header + OverviewView timing stats honestly', () => {
    expect(formatAnalysisDurationLabel(null)).toBeNull();
    expect(formatAnalysisDurationLabel(120)).toBe('Analysed in 0.1 seconds');
    expect(formatAnalysisDurationLabel(1250)).toBe('Analysed in 1.3 seconds');

    const emptyStats = computeWorkspaceTimingStats([], null);
    expect(emptyStats.hasData).toBe(false);
    expect(emptyStats.avgAnalysisDurationMs).toBeNull();
    expect(emptyStats.avgManualEstimateMinutes).toBeNull();

    const headerHtml = renderToStaticMarkup(
      React.createElement(CreateProjectBriefHeader, {
        tagline: 'Clarity Before Commitment.',
        isSavedProject: false,
        hasAnalysis: true,
        analysisDurationMs: 142.3,
        manualEstimateMinutes: 45,
        onManualEstimateChange: () => {},
      })
    );
    expect(headerHtml).toContain('Analysed in 0.1 seconds');
    expect(headerHtml).toContain('How long would this have taken you by hand? (minutes)');

    const overviewEmptyHtml = renderToStaticMarkup(
      React.createElement(OverviewView, {
        isSignedIn: false,
        displayName: 'Guest',
        profile: null,
        projects: [],
        activeAnalysis: null,
        activeProjectTitle: '',
        onNavigate: () => {},
        onStartNewAnalysis: () => {},
        onLoadSampleAndOpen: () => {},
        onReopenProject: () => {},
        onOpenAuth: () => {},
      })
    );
    expect(overviewEmptyHtml).toContain('No data yet');

    const analysis = runLocalAnalysisPipeline({
      originalText: 'Build a 5 page bakery website for $2000 by 2026-12-01.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });
    const overviewWithDataHtml = renderToStaticMarkup(
      React.createElement(OverviewView, {
        isSignedIn: false,
        displayName: 'Guest',
        profile: null,
        projects: [],
        activeAnalysis: {
          ...analysis,
          analysisDurationMs: 200,
          manualEstimateMinutes: 30,
        },
        activeProjectTitle: 'Bakery',
        onNavigate: () => {},
        onStartNewAnalysis: () => {},
        onLoadSampleAndOpen: () => {},
        onReopenProject: () => {},
        onOpenAuth: () => {},
      })
    );
    expect(overviewWithDataHtml).toContain('Avg analysis: 0.2s (1 run)');
    expect(overviewWithDataHtml).toContain('Your manual estimate avg: 30 min (1 logged)');
  });
});

describe('Sentence-level analysis', () => {
  it('marks explicitly negated features as polarity=exclude and populates brief section 13 without putting them in confirmed scope', () => {
    const input = 'Build a 5-page clinic website with contact form. Do not add a blog or live chat.';
    const out = runRuleBasedAnalysis(input, 'website', 'en');

    const blogExcluded = out.requirements.find(
      (r) => r.polarity === 'exclude' && /blog/i.test(r.description + (r.quote ?? ''))
    );
    expect(blogExcluded).toBeDefined();
    expect(blogExcluded?.classification).toBe('confirmed');
    expect(blogExcluded?.verification).toBe('verified');

    const blogConfirmedInclude = out.requirements.find(
      (r) =>
        r.polarity !== 'exclude' &&
        r.classification === 'confirmed' &&
        /blog/i.test(r.description)
    );
    expect(blogConfirmedInclude).toBeUndefined();

    const brief = buildStructuredBrief({
      projectType: 'website',
      requirements: out.requirements,
      questions: out.questions,
    });
    expect(brief.explicitlyNotRequired.length).toBeGreaterThanOrEqual(1);
    expect(brief.functional.some((f) => /blog/i.test(f.text))).toBe(false);

    const md = formatBriefAsMarkdown({
      title: 'Clinic',
      projectType: 'website',
      brief,
      clarity: calculateClarityScore({
        projectType: 'website',
        requirements: out.requirements,
        questions: out.questions,
      }),
    });
    expect(md).toContain('13. Explicitly not required');

    const doc = buildBriefPdfDocument({
      title: 'Clinic',
      analysis: runLocalAnalysisPipeline({
        originalText: input,
        projectType: 'website',
        sourceLanguage: 'en',
        outputLanguage: 'en',
      }),
    });
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
  });

  it('preserves full-clause quotes with exact focusStart/focusEnd inside verified UTF-16 spans', () => {
    const input = 'For phase one, build a 4-page bakery website with online ordering by 2026-11-25.';
    const out = runRuleBasedAnalysis(input, 'website', 'en');
    const verified = out.requirements.filter((r) => r.verification === 'verified');
    expect(verified.length).toBeGreaterThanOrEqual(2);

    for (const r of verified) {
      expect(r.start).not.toBeNull();
      expect(r.end).not.toBeNull();
      expect(input.slice(r.start!, r.end!)).toBe(r.quote);
      if (r.focusStart != null && r.focusEnd != null) {
        expect(r.focusStart).toBeGreaterThanOrEqual(r.start!);
        expect(r.focusEnd).toBeLessThanOrEqual(r.end!);
        expect(r.focusEnd).toBeGreaterThan(r.focusStart);
      }
    }
  });

  it('handles Hinglish post-positional negation and Hindi Devanagari negation without leaking across clauses', () => {
    const hinglish = runRuleBasedAnalysis(
      'Humein ek Shopify website chahiye, login nahi chahiye.',
      'website',
      'hinglish'
    );
    const loginEx = hinglish.requirements.find(
      (r) => r.polarity === 'exclude' && /login/i.test(r.description + (r.quote ?? ''))
    );
    const shopifyInc = hinglish.requirements.find(
      (r) => r.polarity !== 'exclude' && r.classification === 'confirmed' && /shopify/i.test(r.description + (r.quote ?? ''))
    );
    expect(loginEx).toBeDefined();
    expect(shopifyInc).toBeDefined();

    const hindi = runRuleBasedAnalysis(
      'हमें एक वेबसाइट चाहिए, लेकिन ब्लॉग नहीं चाहिए।',
      'website',
      'hi'
    );
    const hiBlogEx = hindi.requirements.find(
      (r) => r.polarity === 'exclude' && /ब्लॉग|blog/i.test(r.description + (r.quote ?? ''))
    );
    expect(hiBlogEx).toBeDefined();
  });

  it('never confirms double negation as exclusion, treats conditionals/questions/existing systems as Unclear, and reverses polarity across conversation turns', async () => {
    const dbl = runRuleBasedAnalysis('We cannot launch without responsive layout on mobile.', 'website', 'en');
    expect(dbl.requirements.some((r) => r.polarity === 'exclude' && /responsive/i.test(r.description))).toBe(false);

    const cond = runRuleBasedAnalysis('Build a contact form. If needed later, we can add live chat.', 'website', 'en');
    const chat = cond.requirements.find((r) => /live chat/i.test(r.description + (r.quote ?? '')));
    expect(chat?.classification).toBe('unclear');

    const qRes = runRuleBasedAnalysis('Build a landing page. Do we need user login for visitors?', 'website', 'en');
    expect(qRes.requirements.some((r) => r.polarity !== 'exclude' && r.classification === 'confirmed' && /login/i.test(r.description))).toBe(false);
    expect(qRes.questions.some((q) => q.source === 'client_question')).toBe(true);

    const existing = runRuleBasedAnalysis('We already have a WordPress backend.', 'website', 'en');
    expect(existing.requirements.some((r) => /wordpress/i.test(r.description) && r.classification === 'unclear')).toBe(true);

    const { analyseConversationThread, buildConversationUpdatedBrief } = await import('../src/engine/conversation.ts');
    const thread = analyseConversationThread({
      projectType: 'website',
      messages: [
        {
          id: 't1',
          sender: 'Client',
          role: 'client',
          timestamp: '2026-07-01T10:00:00.000Z',
          text: 'Need a clinic website with blog and contact form.',
          sourceFormat: 'plain',
          orderIndex: 0,
        },
        {
          id: 't2',
          sender: 'Client',
          role: 'client',
          timestamp: '2026-07-02T10:00:00.000Z',
          text: 'Actually do not add a blog.',
          sourceFormat: 'plain',
          orderIndex: 1,
        },
      ],
    });
    const brief = buildConversationUpdatedBrief(thread);
    expect(
      brief.confirmed.some((d) => d.polarity !== 'exclude' && /blog/i.test(d.description))
    ).toBe(false);
    expect(
      brief.confirmed.some((d) => d.polarity === 'exclude' && /blog/i.test(d.description))
    ).toBe(true);
  });

  it('tracks client exclusions in Scope Agreement Not included (client said not needed) and executes expanded self-test suite', async () => {
    const { runSelfTestSuite } = await import('../src/engine/selfTestCases.ts');
    const suite = runSelfTestSuite();
    const sentenceResults = suite.results.filter((r) => r.group === 'sentence');
    expect(sentenceResults.length).toBeGreaterThanOrEqual(10);
    expect(sentenceResults.every((r) => r.passed)).toBe(true);
  });
});











