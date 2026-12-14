import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  assessInputQuality,
  mergeVerifiedAiResults,
  runLocalAnalysisPipeline,
  type Requirement,
} from '../src/engine/core';
import {
  classifyAiError,
  computeBackoffWithJitterMs,
  executeWithGeminiResilience,
} from '../src/server/aiRetry';
import { handleAiAssistRequest, type AiProvider } from '../src/server/aiHandler';
import {
  handleScopeDriftAssistRequest,
  type ScopeDriftAiProvider,
} from '../src/server/scopeDriftAiHandler';
import { TransactionalRateLimiter } from '../src/server/rateLimiter';
import { ReviewPanel } from '../src/components/ReviewPanel';
import { ScopeDriftView } from '../src/components/ScopeDriftView';
import { getDictionary } from '../src/i18n';

describe('Focused Reliability Upgrade — Priority 1: Gemini Failure Resilience', () => {
  it('retries transient 503 / 429 / network errors with bounded exponential backoff + jitter and succeeds', async () => {
    const sleepCalls: number[] = [];
    let attempts = 0;

    const result = await executeWithGeminiResilience({
      context: 'analysis',
      options: {
        maxRetries: 2,
        baseDelayMs: 200,
        maxDelayMs: 2000,
        requestTimeoutMs: 2000,
        overallTimeoutMs: 5000,
        random: () => 0.5,
        sleep: async (ms) => {
          sleepCalls.push(ms);
        },
      },
      runAttempt: async () => {
        attempts++;
        if (attempts === 1) {
          const err = Object.assign(new Error('503 UNAVAILABLE: upstream overloaded'), { status: 503 });
          throw err;
        }
        if (attempts === 2) {
          const err = Object.assign(new Error('fetch failed ECONNRESET'), { code: 'ECONNRESET' });
          throw err;
        }
        return 'recovered';
      },
    });

    expect(result.value).toBe('recovered');
    expect(result.attempts).toBe(3);
    expect(result.retriedCount).toBe(2);
    expect(sleepCalls).toHaveLength(2);
    // Equal jitter with random=0.5 gives 0.75 * base * 2^(k-1): 150ms then 300ms
    expect(sleepCalls[0]).toBe(150);
    expect(sleepCalls[1]).toBe(300);
    expect(sleepCalls[1]).toBeGreaterThan(sleepCalls[0]);
  });

  it('caps retries strictly (never infinite retries) and respects overall timeout budget', async () => {
    let attempts = 0;
    const rateLimiter = new TransactionalRateLimiter(60_000, 10);
    const failingProvider: AiProvider = {
      async generateStructuredAnalysis() {
        attempts++;
        throw Object.assign(new Error('503 UNAVAILABLE key=AIzaFakeSecret123'), { status: 503 });
      },
    };

    const res = await handleAiAssistRequest({
      rawBody: {
        text: 'We need a 5-page website by 20 March for $2,000.',
        projectType: 'website',
        sourceLanguage: 'en',
        outputLanguage: 'en',
        consentConfirmed: true,
      },
      clientKey: 'uid:test-bounded',
      rateLimiter,
      provider: failingProvider,
      retryOptions: {
        maxRetries: 2,
        baseDelayMs: 5,
        maxDelayMs: 20,
        sleep: async () => {},
      },
    });

    expect(attempts).toBe(3); // 1 initial + 2 retries
    expect(res.status).toBe(503);
    expect(res.body.ok).toBe(false);
    if (!res.body.ok) {
      expect(res.body.code).toBe('PROVIDER_UNAVAILABLE');
      expect(res.body.message).not.toContain('AIzaFakeSecret123');
      expect(res.body.message.toLowerCase()).toContain('deterministic');
      expect(res.body.meta).toEqual({ attempts: 3, retriedCount: 2 });
    }
  });

  it('stops retrying when overall timeout budget expires', async () => {
    let attempts = 0;
    await expect(
      executeWithGeminiResilience({
        context: 'analysis',
        options: {
          maxRetries: 3,
          requestTimeoutMs: 60,
          overallTimeoutMs: 80,
          baseDelayMs: 10,
          maxDelayMs: 20,
        },
        runAttempt: async () => {
          attempts++;
          await new Promise((resolve) => setTimeout(resolve, 200));
          return 'never';
        },
      })
    ).rejects.toMatchObject({
      code: 'AI_TIMEOUT',
      status: 504,
    });

    expect(attempts).toBeLessThanOrEqual(2);
  });

  it('cancels promptly via AbortSignal without making further retry attempts', async () => {
    const controller = new AbortController();
    let attempts = 0;
    const rateLimiter = new TransactionalRateLimiter(60_000, 10);

    const provider: AiProvider = {
      async generateStructuredAnalysis({ signal }) {
        attempts++;
        if (attempts === 1) {
          controller.abort();
          if (signal?.aborted) {
            throw new Error('AI_CANCELLED');
          }
          throw Object.assign(new Error('503 UNAVAILABLE'), { status: 503 });
        }
        return '{}';
      },
    };

    const res = await handleAiAssistRequest({
      rawBody: {
        text: 'Humein ek e-commerce website chahiye lagbhag 1.2 lakh mein.',
        projectType: 'website',
        sourceLanguage: 'hinglish',
        outputLanguage: 'en',
        consentConfirmed: true,
      },
      clientKey: 'uid:test-cancel',
      rateLimiter,
      provider,
      signal: controller.signal,
      retryOptions: {
        maxRetries: 2,
        baseDelayMs: 50,
      },
    });

    expect(attempts).toBe(1);
    expect(res.status).toBe(499);
    expect(res.body.ok).toBe(false);
    if (!res.body.ok) {
      expect(res.body.code).toBe('AI_CANCELLED');
    }
  });

  it('does not retry non-retryable 400/403/config errors and never leaks sensitive details', () => {
    const err403 = classifyAiError(
      Object.assign(new Error('PERMISSION_DENIED: API_KEY_INVALID AIzaSecret999'), { status: 403 }),
      'analysis'
    );
    expect(err403.retryable).toBe(false);
    expect(err403.message).not.toContain('AIzaSecret999');
    expect(err403.message).not.toContain('API_KEY_INVALID');

    const err429 = classifyAiError(
      Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429 }),
      'scope_drift'
    );
    expect(err429.retryable).toBe(true);
    expect(err429.code).toBe('PROVIDER_QUOTA_EXCEEDED');
    expect(err429.nextStep.toLowerCase()).toContain('deterministic');

    // Backoff stays strictly inside [0.5 * exp, 1.0 * exp]
    const low = computeBackoffWithJitterMs({ retryIndex: 2, baseDelayMs: 250, maxDelayMs: 2000, random: () => 0 });
    const high = computeBackoffWithJitterMs({ retryIndex: 2, baseDelayMs: 250, maxDelayMs: 2000, random: () => 1 });
    expect(low).toBe(250);
    expect(high).toBe(500);
  });

  it('retries transient failures in scope-drift assist and verifies verbatim quotes on recovery', async () => {
    let attempts = 0;
    const rateLimiter = new TransactionalRateLimiter(60_000, 10);
    const provider: ScopeDriftAiProvider = {
      async compareScope() {
        attempts++;
        if (attempts === 1) {
          throw Object.assign(new Error('503 SERVICE_UNAVAILABLE'), { status: 503 });
        }
        return JSON.stringify({
          changes: [
            {
              title: 'Add WhatsApp checkout',
              description: 'Client asked to add WhatsApp order checkout.',
              classification: 'new',
              new_quote: 'Also add WhatsApp checkout for mobile buyers',
              reason: 'New feature not in baseline.',
            },
          ],
        });
      },
    };

    const res = await handleScopeDriftAssistRequest({
      rawBody: {
        baselineRequirements: [
          {
            id: 'req-1',
            description: 'Deliverable: website',
            category: 'deliverable',
            quote: 'We need a website',
          },
        ],
        newMessage: 'Also add WhatsApp checkout for mobile buyers.',
        consentConfirmed: true,
      },
      clientKey: 'uid:test-drift-retry',
      rateLimiter,
      provider,
      retryOptions: {
        maxRetries: 2,
        baseDelayMs: 5,
        sleep: async () => {},
      },
    });

    expect(attempts).toBe(2);
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    if (res.body.ok) {
      expect(res.body.meta).toEqual({ attempts: 2, retriedCount: 1 });
      expect(res.body.data.changes).toHaveLength(1);
      expect(res.body.data.changes[0].newQuote).toBe('Also add WhatsApp checkout for mobile buyers');
    }
  });

  it('renders clear deterministic vs AI-enhanced labels and friendly AI unavailable notices in UI', () => {
    const dict = getDictionary('en');
    const localState = runLocalAnalysisPipeline({
      originalText: 'We need a 5-page business website. Budget approximately ₹1,20,000. Around 15 March.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const baseReviewProps = {
      dict,
      projectTitle: 'Demo Site',
      selectedRequirementId: null,
      onSelectRequirement: () => {},
      onApproveNeedsReview: () => {},
      onUpdateRequirement: () => {},
      onDeleteRequirement: () => {},
      onAddManualRequirement: () => {},
      onAnswerQuestion: () => {},
      onUpdateQuestion: () => {},
      onRegenerateQuestion: () => {},
      onDismissOrDeleteQuestion: () => {},
      onAddCustomQuestion: () => {},
      onDismissContradiction: () => {},
      onUpdateBriefOverride: () => {},
      onToggleDeliverableCheck: () => {},
      onResetBriefOverrides: () => {},
    };

    const deterministicHtml = renderToStaticMarkup(
      React.createElement(ReviewPanel, {
        ...baseReviewProps,
        analysis: localState,
        aiUnavailableNotice:
          'AI enhancement is temporarily unavailable. Deterministic results are preserved.',
      })
    );

    expect(deterministicHtml).toContain('Deterministic Analysis (Local Rules)');
    expect(deterministicHtml).toContain(
      'AI enhancement is temporarily unavailable. Deterministic results are preserved.'
    );

    const enhancedState = { ...localState, aiUsed: true };
    const enhancedHtml = renderToStaticMarkup(
      React.createElement(ReviewPanel, {
        ...baseReviewProps,
        analysis: enhancedState,
      })
    );

    expect(enhancedHtml).toContain('AI-Enhanced Analysis');

    const driftHtml = renderToStaticMarkup(
      React.createElement(ScopeDriftView, {
        analysis: localState,
        projectTitle: 'Demo Site',
        projects: [],
        newMessageText: 'Add a blog section',
        onNewMessageTextChange: () => {},
        comparingAi: false,
        isSignedIn: true,
        aiUnavailableNotice: 'AI drift assist is temporarily unavailable — deterministic results are preserved.',
        onStartNewAnalysis: () => {},
        onReopenProject: () => {},
        onOpenAnalyseWorkspace: () => {},
        onCompareMessage: async () => {},
        onDecideScopeChange: () => {},
        onSendToCommunication: () => {},
        onCreateChangeRequest: () => {},
      })
    );
    expect(driftHtml).toContain(
      'AI drift assist is temporarily unavailable — deterministic results are preserved.'
    );
  });
});

describe('Focused Reliability Upgrade — Priority 2: Approximate Value Detection (EN / HI / Hinglish)', () => {
  const approxBudgetCases = [
    'We need a website. Budget approximately ₹1,20,000.',
    'We need a website. Budget around 50,000.',
    'Website chahiye. Lagbhag 1.2 lakh.',
    'Website banwani hai, budget karib 50,000 hai.',
    'Website chahiye. Budget takreeban ₹80,000.',
    'We need a website. Budget ₹1,20,000 ke aas paas hai.',
    'We need a website. 50,000 ke aas paas budget hai.',
    'We need a website. Budget ~₹50,000.',
    'We need a website. Budget ₹1,20,000 approx.',
    'We need a website. Budget roughly $5,000.',
    'हमें एक वेबसाइट चाहिए। बजट लगभग 1.2 लाख रुपये है।',
    'हमें वेबसाइट चाहिए। बजट ₹50,000 के करीब है।',
  ];

  for (const text of approxBudgetCases) {
    it(`marks approximate budget as unclear (never confirmed): "${text}"`, () => {
      const result = runLocalAnalysisPipeline({
        originalText: text,
        projectType: 'website',
        sourceLanguage: 'en',
        outputLanguage: 'en',
      });
      const budgetItems = result.requirements.filter(
        (r) => r.category === 'budget' && r.classification !== 'missing'
      );
      expect(budgetItems.length).toBeGreaterThanOrEqual(1);
      expect(budgetItems.every((r) => r.classification === 'unclear')).toBe(true);
      expect(budgetItems.some((r) => r.classification === 'confirmed')).toBe(false);
    });
  }

  const approxDeadlineCases = [
    'We need a website. Around 15 March.',
    'We need a website. Target date approx 20 Jan.',
    'We need a website. 15 March approx.',
    'We need a website. Delivery around 2 weeks.',
    'Website chahiye. Lagbhag 3 weeks lagenge.',
    'Website banwani hai, 20 April ke aas paas chahiye.',
    'Website chahiye. Launch shayad 10 May tak.',
    'हमें एक वेबसाइट चाहिए। 15 मार्च के आसपास डिलीवरी चाहिए।',
  ];

  for (const text of approxDeadlineCases) {
    it(`marks approximate deadline as unclear (never confirmed): "${text}"`, () => {
      const result = runLocalAnalysisPipeline({
        originalText: text,
        projectType: 'website',
        sourceLanguage: 'en',
        outputLanguage: 'en',
      });
      const deadlineItems = result.requirements.filter(
        (r) => r.category === 'deadline' && r.classification !== 'missing'
      );
      expect(deadlineItems.length).toBeGreaterThanOrEqual(1);
      expect(deadlineItems.every((r) => r.classification === 'unclear')).toBe(true);
      expect(deadlineItems.some((r) => r.classification === 'confirmed')).toBe(false);
    });
  }

  it('keeps exact unconditional budget and calendar deadline as confirmed', () => {
    const result = runLocalAnalysisPipeline({
      originalText: 'We need a website. Budget is ₹1,20,000 fixed. Launch on 15 March 2026.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const budget = result.requirements.find(
      (r) => r.category === 'budget' && r.classification !== 'missing'
    );
    const deadline = result.requirements.find(
      (r) => r.category === 'deadline' && r.classification !== 'missing'
    );

    expect(budget?.classification).toBe('confirmed');
    expect(deadline?.classification).toBe('confirmed');
  });
});

describe('Focused Reliability Upgrade — Priority 3: Random / Gibberish / Non-Project Input Handling', () => {
  const unanalysableInputs = [
    'asdfghjkl qwerty zxcvbnm',
    'klsdjflksdjf lksdjflksdjf',
    '!!! ??? @@@ ### 123456',
    'aaaaaaaaaaaaaaa bbbbbbbbbbbbbbb',
    'Good morning! Hope you had a great weekend with family.',
    'Namaste, aaj mausam bahut achha hai!',
  ];

  for (const text of unanalysableInputs) {
    it(`flags non-project or gibberish input cleanly without fabricating requirements: "${text}"`, () => {
      const result = runLocalAnalysisPipeline({
        originalText: text,
        projectType: 'website',
        sourceLanguage: 'en',
        outputLanguage: 'en',
      });

      expect(result.isUnanalysable).toBe(true);
      expect(result.inputQualityWarning).toBeTruthy();
      expect(result.requirements).toHaveLength(0);
      expect(result.questions).toHaveLength(0);
      expect(result.clarity.score).toBeNull();

      // Merging empty AI response must not fabricate checklist items or flip isUnanalysable
      const afterEmptyAi = mergeVerifiedAiResults(result, {
        requirements: [] as Requirement[],
        questions: [],
        contradictions: [],
      });
      expect(afterEmptyAi.isUnanalysable).toBe(true);
      expect(afterEmptyAi.requirements).toHaveLength(0);
    });
  }

  it('never falsely rejects valid English, Hindi, Hinglish, or Arabic project briefs', () => {
    const validBriefs = [
      'We need a 5-page marketing website with contact form by 20 March.',
      'हमें अपने कैफे के लिए एक वेबसाइट और ऑनलाइन मेन्यू चाहिए।',
      'Humein ek e-commerce website banwani hai, budget 1.5 lakh hai.',
      'نحتاج إلى تصميم موقع إلكتروني لشركتنا مع نموذج تواصل.',
    ];
    for (const brief of validBriefs) {
      expect(assessInputQuality(brief).isAnalysable).toBe(true);
    }
  });
});
