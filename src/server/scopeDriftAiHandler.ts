import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';
import { AI_CONFIG, getServerGeminiModel } from '../config/ai.ts';
import {
  validateAndVerifyScopeDriftAiResponse,
  type VerifiedScopeDriftAiOutput,
} from '../engine/scopeDriftSchema.ts';
import type { Requirement } from '../engine/types.ts';
import {
  AiAttemptError,
  AiRetryExhaustedError,
  executeWithGeminiResilience,
  type AiRetryOptions,
} from './aiRetry.ts';
import { TransactionalRateLimiter } from './rateLimiter.ts';

const ScopeDriftRequestSchema = z
  .object({
    baselineRequirements: z
      .array(
        z.object({
          id: z.string().max(128),
          description: z.string().max(400),
          category: z.string().max(40),
          quote: z.string().max(600).nullable().optional(),
        })
      )
      .max(120),
    newMessage: z
      .string()
      .trim()
      .min(1, 'New client message is required.')
      .max(AI_CONFIG.maxInputChars),
    consentConfirmed: z.literal(true),
  })
  .strict()
  .superRefine((data, ctx) => {
    const totalBaselineChars = data.baselineRequirements.reduce(
      (sum, item) => sum + item.description.length + (item.quote?.length ?? 0),
      0
    );
    if (totalBaselineChars > AI_CONFIG.scopeDriftMaxBaselineChars) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Baseline requirements exceed the ${AI_CONFIG.scopeDriftMaxBaselineChars}-character budget.`,
      });
    }
  });

export interface ScopeDriftAiProvider {
  compareScope(params: {
    baselineListText: string;
    newMessage: string;
    timeoutMs: number;
    signal?: AbortSignal;
  }): Promise<string>;
}

const SCOPE_DRIFT_GEMINI_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    changes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          description: { type: Type.STRING },
          classification: {
            type: Type.STRING,
            enum: [
              'existing',
              'new',
              'modified',
              'removed',
              'contradictory',
              'unclear_change',
              'already_included',
            ],
          },
          new_quote: { type: Type.STRING },
          baseline_quote: { type: Type.STRING },
          reason: { type: Type.STRING },
          impact_summary: { type: Type.STRING },
        },
        required: ['title', 'description', 'classification', 'new_quote'],
      },
    },
  },
  required: ['changes'],
};

const SCOPE_DRIFT_SYSTEM_INSTRUCTION = `You are BriefReady's Scope Drift analyst.
Compare a NEW client message against an existing APPROVED / BASELINE project scope list.
Rules:
1. Every item you output MUST include "new_quote" copied VERBATIM from the NEW client message.
2. Never invent prices, dollar figures, hours, or day counts not explicitly present in the client's words.
3. Classify conservatively: if ambiguous, approximate, or conditional, use "unclear_change". If it matches an existing item, use "existing" or "already_included". If it alters or conflicts with a baseline item, use "modified" or "contradictory".
4. If the new client message is unrelated chatter or gibberish with no project scope changes, return {"changes": []}.
5. Never claim a change is approved — your output is advisory only.`;

export function createScopeDriftGeminiProvider(
  apiKey: string | undefined,
  modelOverride?: string
): ScopeDriftAiProvider {
  const resolvedModel = getServerGeminiModel(modelOverride);
  return {
    async compareScope({ baselineListText, newMessage, timeoutMs, signal }) {
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        throw new Error('GEMINI_NOT_CONFIGURED');
      }
      if (signal?.aborted) {
        throw new AiAttemptError('AI_CANCELLED', 'Cancelled', false);
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const prompt = [
        'Baseline Scope Items:',
        baselineListText,
        '',
        'New Client Message (quote verbatim):',
        '"""',
        newMessage,
        '"""',
      ].join('\n');

      const controller = new AbortController();
      let timedOut = false;
      const onCallerAbort = () => controller.abort();
      signal?.addEventListener('abort', onCallerAbort, { once: true });
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);

      try {
        const callPromise = ai.models.generateContent({
          model: resolvedModel,
          contents: prompt,
          config: {
            abortSignal: controller.signal,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction: SCOPE_DRIFT_SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: SCOPE_DRIFT_GEMINI_SCHEMA,
            maxOutputTokens: AI_CONFIG.maxOutputTokens,
          },
        });
        const abortPromise = new Promise<never>((_, reject) => {
          controller.signal.addEventListener(
            'abort',
            () => {
              if (signal?.aborted && !timedOut) {
                reject(new AiAttemptError('AI_CANCELLED', 'Cancelled', false));
              } else {
                reject(new Error('AI_TIMEOUT'));
              }
            },
            { once: true }
          );
        });
        const response = await Promise.race([callPromise, abortPromise]);
        const rawText = response.text;
        if (!rawText || !rawText.trim()) throw new Error('AI_EMPTY_RESPONSE');
        return rawText;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onCallerAbort);
      }
    },
  };
}

export interface ScopeDriftHttpResult {
  status: number;
  headers?: Record<string, string>;
  body:
    | {
        ok: true;
        data: VerifiedScopeDriftAiOutput;
        rateLimitRemaining: number;
        meta?: { attempts: number; retriedCount: number };
      }
    | {
        ok: false;
        code: string;
        message: string;
        nextStep: string;
        meta?: { attempts: number; retriedCount: number };
      };
}

export async function handleScopeDriftAssistRequest(params: {
  rawBody: unknown;
  clientKey: string;
  rateLimiter: TransactionalRateLimiter;
  provider: ScopeDriftAiProvider;
  timeoutMs?: number;
  overallTimeoutMs?: number;
  signal?: AbortSignal;
  retryOptions?: AiRetryOptions;
  globalDailyMaxRequests?: number;
}): Promise<ScopeDriftHttpResult> {
  const {
    rawBody,
    clientKey,
    rateLimiter,
    provider,
    timeoutMs = AI_CONFIG.requestTimeoutMs,
    overallTimeoutMs = AI_CONFIG.overallTimeoutMs,
    signal,
    retryOptions,
    globalDailyMaxRequests = AI_CONFIG.globalDailyMaxRequests,
  } = params;
  const parsed = ScopeDriftRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        ok: false,
        code: 'INVALID_INPUT',
        message: parsed.error.issues[0]?.message || 'Invalid scope comparison payload.',
        nextStep: 'Provide a non-empty follow-up message and confirm explicit AI consent.',
      },
    };
  }

  const limit = await rateLimiter.consumeAsync(clientKey);
  if (!limit.allowed) {
    const waitSec = Math.max(1, limit.retryAfterSeconds || Math.ceil((limit.resetAtMs - Date.now()) / 1000));
    return {
      status: 429,
      headers: { 'Retry-After': String(waitSec) },
      body: {
        ok: false,
        code: limit.limitReason === 'daily_quota' ? 'DAILY_QUOTA_EXCEEDED' : 'RATE_LIMITED',
        message: `Too many AI scope drift requests. Please wait ${waitSec} seconds before retrying.`,
        nextStep: 'Deterministic local scope comparison remains available immediately.',
      },
    };
  }

  if (globalDailyMaxRequests > 0) {
    const globalLimit = await rateLimiter.consumeGlobalDailyAsync('global', globalDailyMaxRequests);
    if (!globalLimit.allowed) {
      return {
        status: 503,
        headers: { 'Retry-After': String(Math.max(60, globalLimit.retryAfterSeconds)) },
        body: {
          ok: false,
          code: 'AI_BUDGET_REACHED',
          message: 'AI assistance is paused for today. The rule-based analysis still works.',
          nextStep: 'Your deterministic local scope comparison continues to work immediately.',
        },
      };
    }
  }

  const baselineText = parsed.data.baselineRequirements
    .map((r, i) => `${i + 1}. [${r.category}] ${r.description}${r.quote ? ` (quote: "${r.quote}")` : ''}`)
    .join('\n') || '(No baseline items confirmed yet)';

  const baselineReqsForMatch = parsed.data.baselineRequirements.map(
    (r) =>
      ({
        id: r.id,
        description: r.description,
        category: r.category,
        quote: r.quote ?? null,
        classification: 'confirmed',
        start: null,
        end: null,
        verification: 'verified',
        userApproved: true,
        source: 'user',
      }) as Requirement
  );

  try {
    const resilientResult = await executeWithGeminiResilience<VerifiedScopeDriftAiOutput>({
      context: 'scope_drift',
      options: {
        requestTimeoutMs: timeoutMs,
        overallTimeoutMs,
        signal,
        ...retryOptions,
      },
      runAttempt: async ({ attemptTimeoutMs, signal: attemptSignal }) => {
        const raw = await provider.compareScope({
          baselineListText: baselineText,
          newMessage: parsed.data.newMessage,
          timeoutMs: attemptTimeoutMs,
          signal: attemptSignal,
        });
        let json: unknown;
        try {
          json = JSON.parse(raw);
        } catch {
          throw new AiAttemptError(
            'INVALID_AI_JSON',
            'The AI provider returned malformed JSON for scope drift comparison.',
            true
          );
        }
        const verified = validateAndVerifyScopeDriftAiResponse(
          json,
          parsed.data.newMessage,
          baselineReqsForMatch
        );
        if (!verified.ok) {
          throw new AiAttemptError('AI_SCHEMA_REJECTED', verified.error, true);
        }
        return verified.data;
      },
    });

    return {
      status: 200,
      body: {
        ok: true,
        data: resilientResult.value,
        rateLimitRemaining: limit.remaining,
        meta: {
          attempts: resilientResult.attempts,
          retriedCount: resilientResult.retriedCount,
        },
      },
    };
  } catch (err) {
    if (err instanceof AiRetryExhaustedError) {
      return {
        status: err.status,
        headers: err.code === 'PROVIDER_QUOTA_EXCEEDED' ? { 'Retry-After': '60' } : undefined,
        body: {
          ok: false,
          code: err.code,
          message: err.message,
          nextStep: err.nextStep,
          meta: {
            attempts: err.attempts,
            retriedCount: err.retriedCount,
          },
        },
      };
    }

    return {
      status: 502,
      body: {
        ok: false,
        code: 'AI_PROVIDER_ERROR',
        message: 'Optional AI scope drift comparison could not be completed. Deterministic results are preserved.',
        nextStep: 'Continue reviewing your deterministic scope drift findings.',
      },
    };
  }
}
