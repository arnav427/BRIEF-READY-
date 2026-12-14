import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';
import { AI_CONFIG, getServerGeminiModel } from '../config/ai.ts';
import { validateAndVerifyAiResponse, type VerifiedAiOutput } from '../engine/aiSchema.ts';
import type { AnalysisLanguage, ProjectType } from '../engine/types.ts';
import {
  AiAttemptError,
  AiRetryExhaustedError,
  executeWithGeminiResilience,
  type AiRetryOptions,
} from './aiRetry.ts';
import { TransactionalRateLimiter } from './rateLimiter.ts';

const AiRequestBodySchema = z
  .object({
    text: z.string().trim().min(1, 'Client request text is required.').max(
      AI_CONFIG.maxInputChars,
      `Input exceeds the ${AI_CONFIG.maxInputChars}-character limit.`
    ),
    projectType: z.enum([
      'website',
      'mobile_app',
      'software',
      'design_branding',
      'video_content',
      'digital_marketing',
      'general',
    ]),
    sourceLanguage: z
      .enum(['en', 'hi', 'hinglish', 'mixed', 'ar', 'es', 'fr', 'de', 'bn', 'ta', 'te', 'other'])
      .default('en'),
    outputLanguage: z.enum(['en', 'hi', 'ar']).default('en'),
    consentConfirmed: z.literal(true),
  })
  .strict();

export type AiAssistRequest = z.infer<typeof AiRequestBodySchema>;

export interface AiProvider {
  generateStructuredAnalysis(params: {
    text: string;
    projectType: ProjectType;
    sourceLanguage: AnalysisLanguage;
    outputLanguage: string;
    timeoutMs: number;
    signal?: AbortSignal;
  }): Promise<string>;
}

const GEMINI_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          description: { type: Type.STRING },
          category: {
            type: Type.STRING,
            enum: [
              'deliverable',
              'feature',
              'functional',
              'non_functional',
              'constraint',
              'deadline',
              'responsibility',
              'content_ownership',
              'budget',
              'platform',
              'integration',
              'revision',
              'acceptance',
            ],
          },
          status: { type: Type.STRING, enum: ['confirmed', 'unclear'] },
          quote: { type: Type.STRING },
          reason: { type: Type.STRING },
        },
        required: ['description', 'category', 'status', 'quote'],
      },
    },
    suggested_gaps: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          question: { type: Type.STRING },
          why: { type: Type.STRING },
        },
        required: ['label', 'question'],
      },
    },
    contradictions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          quote_a: { type: Type.STRING },
          quote_b: { type: Type.STRING },
          note: { type: Type.STRING },
        },
        required: ['quote_a', 'quote_b'],
      },
    },
  },
  required: ['items'],
};

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  hi: 'Hindi (Devanagari)',
  hinglish: 'Hinglish (Romanized Hindi)',
  mixed: 'Mixed English and Hindi / Hinglish',
  ar: 'Arabic',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  bn: 'Bengali',
  ta: 'Tamil',
  te: 'Telugu',
  other: 'the source language',
};

export function createGeminiProvider(
  apiKey: string | undefined,
  modelOverride?: string
): AiProvider {
  const resolvedModel = getServerGeminiModel(modelOverride);
  return {
    async generateStructuredAnalysis({
      text,
      projectType,
      sourceLanguage,
      outputLanguage,
      timeoutMs,
      signal,
    }) {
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

      const userPrompt = [
        `Project type: ${projectType}`,
        `Source language: ${LANGUAGE_NAMES[sourceLanguage] ?? sourceLanguage}`,
        `Write descriptions, reasons, and suggested gap questions in: ${LANGUAGE_NAMES[outputLanguage] ?? 'English'}`,
        `Keep every quote verbatim in the original text's exact language and characters.`,
        `Client request:`,
        `"""`,
        text,
        `"""`,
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
          contents: userPrompt,
          config: {
            abortSignal: controller.signal,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction: AI_CONFIG.systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: GEMINI_RESPONSE_SCHEMA,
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
        if (!rawText || !rawText.trim()) {
          throw new Error('AI_EMPTY_RESPONSE');
        }
        return rawText;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onCallerAbort);
      }
    },
  };
}

export interface AiHandlerHttpResult {
  status: number;
  headers?: Record<string, string>;
  body:
    | {
        ok: true;
        data: VerifiedAiOutput;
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

/**
 * Pure, testable server handler for POST /api/ai-assist.
 * - Validates input strictly (length cap, explicit consent flag, allowed enums).
 * - Applies sliding-window rate limiting once per request.
 * - Retries transiently failing calls (429/500/502/503/network/timeout/JSON) with
 *   bounded exponential backoff, jitter, and a strict overall timeout budget.
 * - Cancels cleanly when caller AbortSignal triggers.
 * - Validates AI response against strict versioned schema AND runs deterministic
 *   `verifyQuote` before returning anything to the client.
 * - NEVER logs original client text, API keys, or raw provider errors.
 */
export async function handleAiAssistRequest(params: {
  rawBody: unknown;
  clientKey: string;
  rateLimiter: TransactionalRateLimiter;
  provider: AiProvider;
  timeoutMs?: number;
  overallTimeoutMs?: number;
  signal?: AbortSignal;
  retryOptions?: AiRetryOptions;
  globalDailyMaxRequests?: number;
}): Promise<AiHandlerHttpResult> {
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

  // 1. Validate request payload
  const parsedBody = AiRequestBodySchema.safeParse(rawBody);
  if (!parsedBody.success) {
    const firstIssue = parsedBody.error.issues[0];
    const isTooLong = firstIssue?.code === 'too_big';
    return {
      status: 400,
      body: {
        ok: false,
        code: isTooLong ? 'INPUT_TOO_LONG' : 'INVALID_INPUT',
        message: firstIssue?.message || 'Invalid analysis request payload.',
        nextStep: isTooLong
          ? `Shorten the client request to ${AI_CONFIG.maxInputChars} characters or fewer and try again.`
          : 'Check your input text and confirm explicit AI consent before submitting.',
      },
    };
  }

  // 2. Enforce per-user rate limit (minute burst + daily quota)
  const limit = await rateLimiter.consumeAsync(clientKey);
  if (!limit.allowed) {
    const waitSec = Math.max(1, limit.retryAfterSeconds || Math.ceil((limit.resetAtMs - Date.now()) / 1000));
    const quotaText =
      limit.limitReason === 'daily_quota'
        ? 'Daily AI assist quota reached.'
        : 'Too many AI assist requests.';
    return {
      status: 429,
      headers: { 'Retry-After': String(waitSec) },
      body: {
        ok: false,
        code: limit.limitReason === 'daily_quota' ? 'DAILY_QUOTA_EXCEEDED' : 'RATE_LIMITED',
        message: `${quotaText} Please wait ${waitSec} seconds before retrying.`,
        nextStep: 'Your local rule-based analysis remains available immediately with no rate limit.',
      },
    };
  }

  // 3. Enforce global daily AI request cap across all users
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
          nextStep: 'Continue using the instant local rule-based analysis with no account or AI needed.',
        },
      };
    }
  }

  const { text, projectType, sourceLanguage, outputLanguage } = parsedBody.data;

  try {
    const resilientResult = await executeWithGeminiResilience<VerifiedAiOutput>({
      context: 'analysis',
      options: {
        requestTimeoutMs: timeoutMs,
        overallTimeoutMs,
        signal,
        ...retryOptions,
      },
      runAttempt: async ({ attemptTimeoutMs, signal: attemptSignal }) => {
        const rawText = await provider.generateStructuredAnalysis({
          text,
          projectType,
          sourceLanguage,
          outputLanguage,
          timeoutMs: attemptTimeoutMs,
          signal: attemptSignal,
        });

        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(rawText);
        } catch {
          throw new AiAttemptError(
            'INVALID_AI_JSON',
            'The AI provider returned malformed JSON that failed strict parsing.',
            true
          );
        }

        const verified = validateAndVerifyAiResponse(
          parsedJson,
          text,
          projectType,
          sourceLanguage,
          outputLanguage
        );

        if (!verified.ok) {
          throw new AiAttemptError(
            'AI_SCHEMA_REJECTED',
            'The AI response did not conform to BriefReady’s strict evidence schema.',
            true
          );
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
        message: 'Optional AI enhancement could not be completed. Deterministic results are preserved.',
        nextStep:
          'Your deterministic browser-based analysis results are intact. You can continue reviewing or try AI assist again later.',
      },
    };
  }
}
