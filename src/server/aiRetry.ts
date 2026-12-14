import { AI_CONFIG } from '../config/ai.ts';

export type RetryableAiErrorCode =
  | 'GEMINI_NOT_CONFIGURED'
  | 'AI_CANCELLED'
  | 'AI_TIMEOUT'
  | 'PROVIDER_QUOTA_EXCEEDED'
  | 'PROVIDER_UNAVAILABLE'
  | 'INVALID_AI_JSON'
  | 'AI_SCHEMA_REJECTED'
  | 'AI_PROVIDER_ERROR';

export interface ClassifiedAiError {
  code: RetryableAiErrorCode;
  status: number;
  retryable: boolean;
  message: string;
  nextStep: string;
}

export interface AiRetryOptions {
  maxRetries?: number;
  requestTimeoutMs?: number;
  overallTimeoutMs?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  signal?: AbortSignal;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
}

export class AiAttemptError extends Error {
  readonly code: RetryableAiErrorCode;
  readonly retryable: boolean;

  constructor(code: RetryableAiErrorCode, message: string, retryable: boolean) {
    super(message);
    this.name = 'AiAttemptError';
    this.code = code;
    this.retryable = retryable;
  }
}

export class AiRetryExhaustedError extends Error {
  readonly code: RetryableAiErrorCode;
  readonly status: number;
  readonly nextStep: string;
  readonly attempts: number;
  readonly retriedCount: number;
  readonly elapsedMs: number;

  constructor(params: {
    classified: ClassifiedAiError;
    attempts: number;
    retriedCount: number;
    elapsedMs: number;
  }) {
    super(params.classified.message);
    this.name = 'AiRetryExhaustedError';
    this.code = params.classified.code;
    this.status = params.classified.status;
    this.nextStep = params.classified.nextStep;
    this.attempts = params.attempts;
    this.retriedCount = params.retriedCount;
    this.elapsedMs = params.elapsedMs;
  }
}

function extractNumericStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const obj = err as Record<string, unknown>;
  for (const key of ['status', 'statusCode', 'code']) {
    const val = obj[key];
    if (typeof val === 'number' && val >= 100 && val < 600) {
      return val;
    }
  }
  const nested = obj.error;
  if (nested && typeof nested === 'object') {
    const nestedCode = (nested as Record<string, unknown>).code;
    if (typeof nestedCode === 'number' && nestedCode >= 100 && nestedCode < 600) {
      return nestedCode;
    }
  }
  return null;
}

function extractErrorCodeString(err: unknown): string {
  if (!err || typeof err !== 'object') return '';
  const obj = err as Record<string, unknown>;
  if (typeof obj.code === 'string') return obj.code;
  if (typeof obj.status === 'string') return obj.status;
  const cause = obj.cause;
  if (cause && typeof cause === 'object' && typeof (cause as Record<string, unknown>).code === 'string') {
    return String((cause as Record<string, unknown>).code);
  }
  return '';
}

export function classifyAiError(err: unknown, context: 'analysis' | 'scope_drift' = 'analysis'): ClassifiedAiError {
  const fallbackPreserve =
    context === 'scope_drift'
      ? 'Your deterministic local scope comparison remains active and ready to review.'
      : 'Your browser-based deterministic analysis results are intact and ready to review.';

  if (err instanceof AiAttemptError) {
    switch (err.code) {
      case 'INVALID_AI_JSON':
        return {
          code: 'INVALID_AI_JSON',
          status: 502,
          retryable: true,
          message: 'The AI provider returned malformed JSON that failed strict parsing.',
          nextStep: fallbackPreserve,
        };
      case 'AI_SCHEMA_REJECTED':
        return {
          code: 'AI_SCHEMA_REJECTED',
          status: 502,
          retryable: true,
          message: err.message || 'The AI response did not conform to BriefReady’s strict evidence schema.',
          nextStep: fallbackPreserve,
        };
      case 'AI_CANCELLED':
        return {
          code: 'AI_CANCELLED',
          status: 499,
          retryable: false,
          message: 'AI enhancement was cancelled.',
          nextStep: fallbackPreserve,
        };
      case 'AI_TIMEOUT':
        return {
          code: 'AI_TIMEOUT',
          status: 504,
          retryable: true,
          message: 'AI enhancement timed out before completing. Deterministic results are preserved.',
          nextStep: fallbackPreserve,
        };
      case 'GEMINI_NOT_CONFIGURED':
        return {
          code: 'GEMINI_NOT_CONFIGURED',
          status: 503,
          retryable: false,
          message: 'Gemini API is not configured on the server.',
          nextStep: fallbackPreserve,
        };
      default:
        break;
    }
  }

  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const upperMsg = rawMessage.toUpperCase();
  const status = extractNumericStatus(err);
  const strCode = extractErrorCodeString(err).toUpperCase();
  const errName = err instanceof Error ? err.name.toUpperCase() : '';

  if (upperMsg === 'GEMINI_NOT_CONFIGURED') {
    return {
      code: 'GEMINI_NOT_CONFIGURED',
      status: 503,
      retryable: false,
      message: 'Gemini API is not configured on the server.',
      nextStep: fallbackPreserve,
    };
  }

  if (upperMsg === 'AI_CANCELLED' || errName === 'ABORTERROR') {
    return {
      code: 'AI_CANCELLED',
      status: 499,
      retryable: false,
      message: 'AI enhancement was cancelled.',
      nextStep: fallbackPreserve,
    };
  }

  if (upperMsg === 'AI_TIMEOUT' || upperMsg.includes('TIMEOUT') || strCode === 'ETIMEDOUT' || strCode === 'UND_ERR_CONNECT_TIMEOUT') {
    return {
      code: 'AI_TIMEOUT',
      status: 504,
      retryable: true,
      message: 'AI enhancement timed out after bounded retries. Deterministic results are preserved.',
      nextStep: fallbackPreserve,
    };
  }

  if (
    status === 429 ||
    upperMsg.includes('429') ||
    upperMsg.includes('RESOURCE_EXHAUSTED') ||
    upperMsg.includes('RATE LIMIT') ||
    upperMsg.includes('QUOTA')
  ) {
    return {
      code: 'PROVIDER_QUOTA_EXCEEDED',
      status: 429,
      retryable: true,
      message: 'AI enhancement is temporarily busy due to provider rate limits. Deterministic results are preserved.',
      nextStep: fallbackPreserve,
    };
  }

  if (
    status === 503 ||
    upperMsg.includes('503') ||
    upperMsg.includes('UNAVAILABLE') ||
    upperMsg.includes('SERVICE_UNAVAILABLE') ||
    upperMsg.includes('OVERLOADED')
  ) {
    return {
      code: 'PROVIDER_UNAVAILABLE',
      status: 503,
      retryable: true,
      message: 'AI enhancement is temporarily unavailable. Deterministic results are preserved.',
      nextStep: fallbackPreserve,
    };
  }

  if (
    status === 500 ||
    status === 502 ||
    status === 504 ||
    upperMsg.includes('500') ||
    upperMsg.includes('502') ||
    upperMsg.includes('504') ||
    upperMsg.includes('INTERNAL') ||
    upperMsg.includes('BAD_GATEWAY') ||
    upperMsg.includes('AI_EMPTY_RESPONSE')
  ) {
    return {
      code: 'AI_PROVIDER_ERROR',
      status: 502,
      retryable: true,
      message: 'AI enhancement encountered a temporary server error. Deterministic results are preserved.',
      nextStep: fallbackPreserve,
    };
  }

  if (
    strCode === 'ECONNRESET' ||
    strCode === 'ECONNREFUSED' ||
    strCode === 'EAI_AGAIN' ||
    strCode === 'ENOTFOUND' ||
    strCode === 'UND_ERR_SOCKET' ||
    upperMsg.includes('FETCH FAILED') ||
    upperMsg.includes('NETWORK') ||
    upperMsg.includes('SOCKET HANG UP') ||
    upperMsg.includes('ECONNRESET') ||
    upperMsg.includes('ECONNREFUSED')
  ) {
    return {
      code: 'PROVIDER_UNAVAILABLE',
      status: 503,
      retryable: true,
      message: 'A transient network error interrupted AI enhancement. Deterministic results are preserved.',
      nextStep: fallbackPreserve,
    };
  }

  if (
    status === 400 ||
    status === 401 ||
    status === 403 ||
    status === 404 ||
    upperMsg.includes('API_KEY_INVALID') ||
    upperMsg.includes('INVALID_ARGUMENT') ||
    upperMsg.includes('PERMISSION_DENIED')
  ) {
    return {
      code: 'AI_PROVIDER_ERROR',
      status: 502,
      retryable: false,
      message: 'AI enhancement could not be completed due to a server configuration error.',
      nextStep: fallbackPreserve,
    };
  }

  return {
    code: 'AI_PROVIDER_ERROR',
    status: 502,
    retryable: false,
    message: 'Optional AI enhancement could not be completed. Deterministic results are preserved.',
    nextStep: fallbackPreserve,
  };
}

export function defaultSleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return signal?.aborted ? Promise.reject(new AiAttemptError('AI_CANCELLED', 'Cancelled', false)) : Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AiAttemptError('AI_CANCELLED', 'Cancelled', false));
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(new AiAttemptError('AI_CANCELLED', 'Cancelled', false));
    };
    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function computeBackoffWithJitterMs(params: {
  retryIndex: number; // 1 for first retry, 2 for second retry...
  baseDelayMs: number;
  maxDelayMs: number;
  random: () => number;
}): number {
  const { retryIndex, baseDelayMs, maxDelayMs, random } = params;
  const exponential = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, Math.max(0, retryIndex - 1)));
  // Equal jitter: [0.5 * exp, 1.0 * exp] so backoff grows predictably while avoiding thundering herd
  const rand = Math.max(0, Math.min(1, random()));
  return Math.max(0, Math.round(exponential * (0.5 + 0.5 * rand)));
}

export async function executeWithGeminiResilience<T>(params: {
  context: 'analysis' | 'scope_drift';
  options?: AiRetryOptions;
  runAttempt: (attemptCtx: {
    attempt: number;
    attemptTimeoutMs: number;
    signal: AbortSignal;
  }) => Promise<T>;
}): Promise<{ value: T; attempts: number; retriedCount: number; elapsedMs: number }> {
  const { context, options = {}, runAttempt } = params;

  const maxRetries = Math.max(0, Math.min(4, Math.floor(options.maxRetries ?? AI_CONFIG.maxRetries)));
  const maxAttempts = 1 + maxRetries;
  const requestTimeoutMs = Math.max(50, options.requestTimeoutMs ?? AI_CONFIG.requestTimeoutMs);
  const overallTimeoutMs = Math.max(requestTimeoutMs, options.overallTimeoutMs ?? AI_CONFIG.overallTimeoutMs);
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? AI_CONFIG.retryBaseDelayMs);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? AI_CONFIG.retryMaxDelayMs);
  const sleepFn = options.sleep ?? defaultSleepWithAbort;
  const randomFn = options.random ?? Math.random;
  const externalSignal = options.signal;

  const startedAt = Date.now();
  const deadlineAt = startedAt + overallTimeoutMs;

  if (externalSignal?.aborted) {
    throw new AiRetryExhaustedError({
      classified: classifyAiError(new AiAttemptError('AI_CANCELLED', 'Cancelled', false), context),
      attempts: 0,
      retriedCount: 0,
      elapsedMs: 0,
    });
  }

  let lastClassified: ClassifiedAiError = classifyAiError(new Error('AI_PROVIDER_ERROR'), context);
  let attemptsDone = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const remainingBudgetMs = deadlineAt - Date.now();
    if (remainingBudgetMs <= 0) {
      lastClassified = classifyAiError(new Error('AI_TIMEOUT'), context);
      break;
    }

    if (externalSignal?.aborted) {
      lastClassified = classifyAiError(new AiAttemptError('AI_CANCELLED', 'Cancelled', false), context);
      break;
    }

    attemptsDone = attempt;
    const attemptTimeoutMs = Math.max(1, Math.min(requestTimeoutMs, remainingBudgetMs));
    const attemptController = new AbortController();
    let timedOut = false;
    let cancelledByCaller = false;

    const onExternalAbort = () => {
      cancelledByCaller = true;
      attemptController.abort();
    };
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    const attemptTimer = setTimeout(() => {
      timedOut = true;
      attemptController.abort();
    }, attemptTimeoutMs);

    try {
      const value = await Promise.race([
        runAttempt({
          attempt,
          attemptTimeoutMs,
          signal: attemptController.signal,
        }),
        new Promise<never>((_, reject) => {
          attemptController.signal.addEventListener(
            'abort',
            () => {
              if (cancelledByCaller || externalSignal?.aborted) {
                reject(new AiAttemptError('AI_CANCELLED', 'Cancelled by user', false));
              } else {
                reject(new Error('AI_TIMEOUT'));
              }
            },
            { once: true }
          );
        }),
      ]);

      return {
        value,
        attempts: attempt,
        retriedCount: attempt - 1,
        elapsedMs: Math.max(0, Date.now() - startedAt),
      };
    } catch (err) {
      if (cancelledByCaller || externalSignal?.aborted) {
        lastClassified = classifyAiError(new AiAttemptError('AI_CANCELLED', 'Cancelled', false), context);
        break;
      }
      if (timedOut) {
        lastClassified = classifyAiError(new Error('AI_TIMEOUT'), context);
      } else {
        lastClassified = classifyAiError(err, context);
      }

      const canRetryMore = lastClassified.retryable && attempt < maxAttempts;
      if (!canRetryMore) {
        break;
      }

      const remainingAfterAttempt = deadlineAt - Date.now();
      if (remainingAfterAttempt <= 25) {
        lastClassified = classifyAiError(new Error('AI_TIMEOUT'), context);
        break;
      }

      const plannedBackoffMs = computeBackoffWithJitterMs({
        retryIndex: attempt,
        baseDelayMs,
        maxDelayMs,
        random: randomFn,
      });
      const boundedSleepMs = Math.min(plannedBackoffMs, Math.max(0, remainingAfterAttempt - 25));

      try {
        await sleepFn(boundedSleepMs, externalSignal);
      } catch {
        lastClassified = classifyAiError(new AiAttemptError('AI_CANCELLED', 'Cancelled', false), context);
        break;
      }
    } finally {
      clearTimeout(attemptTimer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }

  throw new AiRetryExhaustedError({
    classified: lastClassified,
    attempts: attemptsDone,
    retriedCount: Math.max(0, attemptsDone - 1),
    elapsedMs: Math.max(0, Date.now() - startedAt),
  });
}
