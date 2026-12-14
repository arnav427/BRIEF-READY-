export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAtMs: number;
  retryAfterSeconds: number;
  dailyRemaining?: number;
  limitReason?: 'minute_window' | 'daily_quota';
}

export interface DistributedRateLimitBackend {
  consume(params: {
    key: string;
    windowMs: number;
    maxRequests: number;
    dailyMaxRequests: number | null;
    nowMs: number;
  }): Promise<RateLimitResult>;
  consumeDailyOnly?(params: {
    key: string;
    dailyMaxRequests: number;
    nowMs: number;
  }): Promise<RateLimitResult>;
}

export type RateLimiterBackendMode = 'redis' | 'memory' | 'redis_degraded_fallback';

export interface RateLimiterHealthStatus {
  mode: RateLimiterBackendMode;
  redisConfigured: boolean;
  redisActive: boolean;
  fallbackCount: number;
  lastFallbackAt: string | null;
}

const DAILY_WINDOW_MS = 86_400_000;

/**
 * Atomic sliding-window rate limiter supporting both short burst windows (e.g., per-minute)
 * and daily quotas keyed by verified UID or client IP.
 * Supports optional external Redis REST backend (`RATE_LIMIT_REDIS_REST_URL` +
 * `RATE_LIMIT_REDIS_REST_TOKEN`) with per-key async mutex serialization and honest
 * runtime degradation reporting if Redis becomes unreachable.
 */
export class TransactionalRateLimiter {
  private readonly windows = new Map<string, number[]>();
  private readonly dailyWindows = new Map<string, number[]>();
  private readonly keyLocks = new Map<string, Promise<void>>();
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly dailyMaxRequests: number | null;
  private readonly backend?: DistributedRateLimitBackend;
  private redisDegraded = false;
  private fallbackCount = 0;
  private lastFallbackAt: string | null = null;

  constructor(
    windowMs: number,
    maxRequests: number,
    dailyMaxRequests: number | null = null,
    backend?: DistributedRateLimitBackend
  ) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
    this.dailyMaxRequests = dailyMaxRequests;
    this.backend = backend;
  }

  getStatus(): RateLimiterHealthStatus {
    if (!this.backend) {
      return {
        mode: 'memory',
        redisConfigured: false,
        redisActive: false,
        fallbackCount: 0,
        lastFallbackAt: null,
      };
    }
    if (this.redisDegraded) {
      return {
        mode: 'redis_degraded_fallback',
        redisConfigured: true,
        redisActive: false,
        fallbackCount: this.fallbackCount,
        lastFallbackAt: this.lastFallbackAt,
      };
    }
    return {
      mode: 'redis',
      redisConfigured: true,
      redisActive: true,
      fallbackCount: this.fallbackCount,
      lastFallbackAt: this.lastFallbackAt,
    };
  }

  private recordRedisSuccess(): void {
    this.redisDegraded = false;
  }

  private recordRedisFallback(nowMs: number): void {
    const wasDegraded = this.redisDegraded;
    this.redisDegraded = true;
    this.fallbackCount += 1;
    this.lastFallbackAt = new Date(nowMs).toISOString();
    if (!wasDegraded || this.fallbackCount % 50 === 0) {
      console.warn(
        `[BriefReady][RateLimiter] Distributed Redis backend unavailable; falling back to single-instance in-memory limiter (fallbackCount=${this.fallbackCount}).`
      );
    }
  }

  consume(key: string, nowMs = Date.now()): RateLimitResult {
    const cutoff = nowMs - this.windowMs;
    const timestamps = (this.windows.get(key) ?? []).filter((ts) => ts > cutoff);

    if (timestamps.length >= this.maxRequests) {
      const oldest = timestamps[0] ?? nowMs;
      const resetAtMs = oldest + this.windowMs;
      this.windows.set(key, timestamps);
      return {
        allowed: false,
        remaining: 0,
        resetAtMs,
        retryAfterSeconds: Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000)),
        limitReason: 'minute_window',
      };
    }

    let dailyTimestamps: number[] = [];
    if (this.dailyMaxRequests !== null) {
      const dailyCutoff = nowMs - DAILY_WINDOW_MS;
      dailyTimestamps = (this.dailyWindows.get(key) ?? []).filter((ts) => ts > dailyCutoff);
      if (dailyTimestamps.length >= this.dailyMaxRequests) {
        const oldestDaily = dailyTimestamps[0] ?? nowMs;
        const resetAtMs = oldestDaily + DAILY_WINDOW_MS;
        this.dailyWindows.set(key, dailyTimestamps);
        return {
          allowed: false,
          remaining: 0,
          dailyRemaining: 0,
          resetAtMs,
          retryAfterSeconds: Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000)),
          limitReason: 'daily_quota',
        };
      }
      dailyTimestamps.push(nowMs);
      this.dailyWindows.set(key, dailyTimestamps);
    }

    timestamps.push(nowMs);
    this.windows.set(key, timestamps);

    // Opportunistic cleanup to keep memory bounded
    if (this.windows.size > 5000) {
      for (const [k, list] of this.windows.entries()) {
        if (list.every((ts) => ts <= cutoff)) {
          this.windows.delete(k);
        }
      }
    }
    if (this.dailyWindows.size > 5000) {
      const dailyCutoff = nowMs - DAILY_WINDOW_MS;
      for (const [k, list] of this.dailyWindows.entries()) {
        if (list.every((ts) => ts <= dailyCutoff)) {
          this.dailyWindows.delete(k);
        }
      }
    }

    const resetAtMs = nowMs + this.windowMs;
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - timestamps.length),
      dailyRemaining:
        this.dailyMaxRequests !== null
          ? Math.max(0, this.dailyMaxRequests - dailyTimestamps.length)
          : undefined,
      resetAtMs,
      retryAfterSeconds: 0,
    };
  }

  async consumeAsync(key: string, nowMs = Date.now()): Promise<RateLimitResult> {
    const previous = this.keyLocks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const lockPromise = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.keyLocks.set(key, lockPromise);

    await previous;
    try {
      if (this.backend) {
        try {
          const result = await this.backend.consume({
            key,
            windowMs: this.windowMs,
            maxRequests: this.maxRequests,
            dailyMaxRequests: this.dailyMaxRequests,
            nowMs,
          });
          this.recordRedisSuccess();
          return result;
        } catch {
          this.recordRedisFallback(nowMs);
          return this.consume(key, nowMs);
        }
      }
      return this.consume(key, nowMs);
    } finally {
      release();
      if (this.keyLocks.get(key) === lockPromise) {
        this.keyLocks.delete(key);
      }
    }
  }

  consumeGlobalDaily(key: string, dailyMaxRequests: number, nowMs = Date.now()): RateLimitResult {
    const dailyCutoff = nowMs - DAILY_WINDOW_MS;
    const dailyTimestamps = (this.dailyWindows.get(key) ?? []).filter((ts) => ts > dailyCutoff);
    if (dailyTimestamps.length >= dailyMaxRequests) {
      const oldestDaily = dailyTimestamps[0] ?? nowMs;
      const resetAtMs = oldestDaily + DAILY_WINDOW_MS;
      this.dailyWindows.set(key, dailyTimestamps);
      return {
        allowed: false,
        remaining: 0,
        dailyRemaining: 0,
        resetAtMs,
        retryAfterSeconds: Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000)),
        limitReason: 'daily_quota',
      };
    }

    dailyTimestamps.push(nowMs);
    this.dailyWindows.set(key, dailyTimestamps);
    const resetAtMs = (Math.floor(nowMs / DAILY_WINDOW_MS) + 1) * DAILY_WINDOW_MS;
    const remaining = Math.max(0, dailyMaxRequests - dailyTimestamps.length);
    return {
      allowed: true,
      remaining,
      dailyRemaining: remaining,
      resetAtMs,
      retryAfterSeconds: 0,
    };
  }

  async consumeGlobalDailyAsync(
    key: string,
    dailyMaxRequests: number,
    nowMs = Date.now()
  ): Promise<RateLimitResult> {
    const lockKey = `daily:${key}`;
    const previous = this.keyLocks.get(lockKey) ?? Promise.resolve();
    let release!: () => void;
    const lockPromise = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.keyLocks.set(lockKey, lockPromise);

    await previous;
    try {
      if (this.backend?.consumeDailyOnly) {
        try {
          const result = await this.backend.consumeDailyOnly({
            key,
            dailyMaxRequests,
            nowMs,
          });
          this.recordRedisSuccess();
          return result;
        } catch {
          this.recordRedisFallback(nowMs);
          return this.consumeGlobalDaily(key, dailyMaxRequests, nowMs);
        }
      }
      return this.consumeGlobalDaily(key, dailyMaxRequests, nowMs);
    } finally {
      release();
      if (this.keyLocks.get(lockKey) === lockPromise) {
        this.keyLocks.delete(lockKey);
      }
    }
  }

  reset(key?: string): void {
    if (key) {
      this.windows.delete(key);
      this.dailyWindows.delete(key);
    } else {
      this.windows.clear();
      this.dailyWindows.clear();
    }
  }
}

const PLACEHOLDER_TOKEN_REGEX = /^(?:MY_|YOUR_|REPLACE_|CHANGE_ME|<.+>)/i;

function isValidRedisRestUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') {
      return Boolean(parsed.hostname) && !/example\.com$/i.test(parsed.hostname);
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function parseRedisCounter(value: unknown): number {
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+$/.test(value.trim())
        ? Number(value.trim())
        : Number.NaN;
  if (!Number.isInteger(num) || num < 0) {
    throw new Error('REDIS_INVALID_COUNTER');
  }
  return num;
}

/**
 * Optional Upstash-compatible Redis REST distributed backend when
 * RATE_LIMIT_REDIS_REST_URL and RATE_LIMIT_REDIS_REST_TOKEN are validly configured.
 */
export function createOptionalRedisRateLimitBackend(overrides?: {
  url?: string;
  token?: string;
  fetchImpl?: typeof fetch;
}): DistributedRateLimitBackend | undefined {
  const restUrl = (overrides?.url ?? process.env.RATE_LIMIT_REDIS_REST_URL)?.trim();
  const restToken = (overrides?.token ?? process.env.RATE_LIMIT_REDIS_REST_TOKEN)?.trim();
  if (!restUrl || !restToken) return undefined;
  if (PLACEHOLDER_TOKEN_REGEX.test(restToken) || PLACEHOLDER_TOKEN_REGEX.test(restUrl)) {
    return undefined;
  }
  if (!isValidRedisRestUrl(restUrl)) return undefined;

  const baseUrl = restUrl.replace(/\/+$/, '');
  const fetchFn = overrides?.fetchImpl ?? fetch;

  const runPipeline = async (commands: unknown[][]) => {
    const res = await fetchFn(`${baseUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${restToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) {
      throw new Error(`REDIS_REST_${res.status}`);
    }
    const payload = (await res.json()) as Array<{ result?: unknown; error?: string }>;
    if (!Array.isArray(payload) || payload.length < commands.length) {
      throw new Error('REDIS_PIPELINE_INVALID_RESPONSE');
    }
    if (payload.some((entry) => entry && typeof entry.error === 'string' && entry.error.length > 0)) {
      throw new Error('REDIS_PIPELINE_COMMAND_ERROR');
    }
    return payload;
  };

  return {
    async consume({ key, windowMs, maxRequests, dailyMaxRequests, nowMs }) {
      const bucket = Math.floor(nowMs / windowMs);
      const minKey = `br:rl:m:${key}:${bucket}`;
      const minTtlSec = Math.max(2, Math.ceil(windowMs / 1000) + 5);

      const commands: unknown[][] = [
        ['INCR', minKey],
        ['EXPIRE', minKey, minTtlSec],
      ];

      let dayKey = '';
      if (dailyMaxRequests !== null) {
        const dayBucket = Math.floor(nowMs / DAILY_WINDOW_MS);
        dayKey = `br:rl:d:${key}:${dayBucket}`;
        commands.push(['INCR', dayKey], ['EXPIRE', dayKey, 86_460]);
      }

      const results = await runPipeline(commands);
      const minCount = parseRedisCounter(results[0]?.result);
      const minResetAt = (bucket + 1) * windowMs;

      if (minCount > maxRequests) {
        return {
          allowed: false,
          remaining: 0,
          resetAtMs: minResetAt,
          retryAfterSeconds: Math.max(1, Math.ceil((minResetAt - nowMs) / 1000)),
          limitReason: 'minute_window',
        };
      }

      let dailyRemaining: number | undefined;
      if (dailyMaxRequests !== null) {
        const dayCount = parseRedisCounter(results[2]?.result);
        const dayResetAt = (Math.floor(nowMs / DAILY_WINDOW_MS) + 1) * DAILY_WINDOW_MS;
        if (dayCount > dailyMaxRequests) {
          return {
            allowed: false,
            remaining: 0,
            dailyRemaining: 0,
            resetAtMs: dayResetAt,
            retryAfterSeconds: Math.max(1, Math.ceil((dayResetAt - nowMs) / 1000)),
            limitReason: 'daily_quota',
          };
        }
        dailyRemaining = Math.max(0, dailyMaxRequests - dayCount);
      }

      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - minCount),
        dailyRemaining,
        resetAtMs: minResetAt,
        retryAfterSeconds: 0,
      };
    },
    async consumeDailyOnly({ key, dailyMaxRequests, nowMs }) {
      const dayBucket = Math.floor(nowMs / DAILY_WINDOW_MS);
      const dayKey = `br:rl:d:${key}:${dayBucket}`;
      const results = await runPipeline([
        ['INCR', dayKey],
        ['EXPIRE', dayKey, 86_460],
      ]);
      const dayCount = parseRedisCounter(results[0]?.result);
      const dayResetAt = (dayBucket + 1) * DAILY_WINDOW_MS;
      if (dayCount > dailyMaxRequests) {
        return {
          allowed: false,
          remaining: 0,
          dailyRemaining: 0,
          resetAtMs: dayResetAt,
          retryAfterSeconds: Math.max(1, Math.ceil((dayResetAt - nowMs) / 1000)),
          limitReason: 'daily_quota',
        };
      }
      const dailyRemaining = Math.max(0, dailyMaxRequests - dayCount);
      return {
        allowed: true,
        remaining: dailyRemaining,
        dailyRemaining,
        resetAtMs: dayResetAt,
        retryAfterSeconds: 0,
      };
    },
  };
}
