import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import { AI_CONFIG } from '../config/ai.ts';
import { validateAndVerifyAiResponse, type VerifiedAiOutput } from '../engine/aiSchema.ts';
import type { AnalysisLanguage, ProjectType } from '../engine/types.ts';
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
      .enum(['en', 'hi', 'ar', 'es', 'fr', 'de', 'bn', 'ta', 'te', 'other'])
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
  hi: 'Hindi',
  ar: 'Arabic',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  bn: 'Bengali',
  ta: 'Tamil',
  te: 'Telugu',
  other: 'the source language',
};

export function createGeminiProvider(apiKey: string | undefined): AiProvider {
  return {
    async generateStructuredAnalysis({ text, projectType, sourceLanguage, outputLanguage, timeoutMs }) {
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        throw new Error('GEMINI_NOT_CONFIGURED');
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
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const callPromise = ai.models.generateContent({
          model: AI_CONFIG.model,
          contents: userPrompt,
          config: {
            systemInstruction: AI_CONFIG.systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: GEMINI_RESPONSE_SCHEMA,
            maxOutputTokens: AI_CONFIG.maxOutputTokens,
          },
        });

        const timeoutPromise = new Promise<never>((_, reject) => {
          controller.signal.addEventListener('abort', () => {
            reject(new Error('AI_TIMEOUT'));
          });
        });

        const response = await Promise.race([callPromise, timeoutPromise]);
        const rawText = response.text;
        if (!rawText || !rawText.trim()) {
          throw new Error('AI_EMPTY_RESPONSE');
        }
        return rawText;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export interface AiHandlerHttpResult {
  status: number;
  headers?: Record<string, string>;
  body:
    | { ok: true; data: VerifiedAiOutput; rateLimitRemaining: number }
    | { ok: false; code: string; message: string; nextStep: string };
}

/**
 * Pure, testable server handler for POST /api/ai-assist.
 * - Validates input strictly (length cap, explicit consent flag, allowed enums).
 * - Applies sliding-window rate limiting.
 * - Retries once on invalid JSON or timeout.
 * - Validates AI response against strict versioned schema AND runs deterministic
 *   `verifyQuote` before returning anything to the client.
 * - NEVER logs original client text or AI payloads.
 */
export async function handleAiAssistRequest(params: {
  rawBody: unknown;
  clientKey: string;
  rateLimiter: TransactionalRateLimiter;
  provider: AiProvider;
  timeoutMs?: number;
  globalDailyMaxRequests?: number;
}): Promise<AiHandlerHttpResult> {
  const {
    rawBody,
    clientKey,
    rateLimiter,
    provider,
    timeoutMs = AI_CONFIG.requestTimeoutMs,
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
  const maxAttempts = 1 + AI_CONFIG.maxRetries;
  let lastErrorCode = 'AI_UNAVAILABLE';
  let lastErrorMessage = 'AI assistance could not be completed.';

  // 3. Call provider with 1 retry on timeout or malformed JSON
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const rawText = await provider.generateStructuredAnalysis({
        text,
        projectType,
        sourceLanguage,
        outputLanguage,
        timeoutMs,
      });

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        lastErrorCode = 'INVALID_AI_JSON';
        lastErrorMessage = 'The AI provider returned malformed JSON that failed strict parsing.';
        if (attempt < maxAttempts) continue;
        break;
      }

      const verified = validateAndVerifyAiResponse(
        parsedJson,
        text,
        projectType,
        sourceLanguage,
        outputLanguage
      );

      if (!verified.ok) {
        lastErrorCode = 'AI_SCHEMA_REJECTED';
        lastErrorMessage = 'The AI response did not conform to BriefReady’s strict evidence schema.';
        if (attempt < maxAttempts) continue;
        break;
      }

      return {
        status: 200,
        body: {
          ok: true,
          data: verified.data,
          rateLimitRemaining: limit.remaining,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      if (msg === 'GEMINI_NOT_CONFIGURED') {
        return {
          status: 503,
          body: {
            ok: false,
            code: 'GEMINI_NOT_CONFIGURED',
            message: 'Gemini API is not configured on the server.',
            nextStep: 'Your browser-based deterministic analysis is already complete and ready to edit.',
          },
        };
      }
      if (msg === 'AI_TIMEOUT') {
        lastErrorCode = 'AI_TIMEOUT';
        lastErrorMessage = 'The AI assist request timed out before returning a verified response.';
        if (attempt < maxAttempts) continue;
        break;
      }
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        return {
          status: 429,
          headers: { 'Retry-After': '60' },
          body: {
            ok: false,
            code: 'PROVIDER_QUOTA_EXCEEDED',
            message: 'The Gemini API quota limit was reached.',
            nextStep: 'Continue with the local deterministic results or retry later.',
          },
        };
      }
      lastErrorCode = 'AI_PROVIDER_ERROR';
      lastErrorMessage = 'The AI provider encountered an unexpected error.';
      if (attempt < maxAttempts) continue;
      break;
    }
  }

  return {
    status: 502,
    body: {
      ok: false,
      code: lastErrorCode,
      message: lastErrorMessage,
      nextStep: 'Your deterministic browser-based analysis results are intact. You can continue reviewing or try AI assist again later.',
    },
  };
}
