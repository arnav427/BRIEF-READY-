import { AI_CONFIG } from '../config/ai.ts';
import {
  runSelfTestSuite,
  SELF_TEST_CASES,
  type SelfTestCase,
  type SelfTestSuiteReport,
} from '../engine/selfTestCases.ts';
import type {
  RateLimiterBackendMode,
  TransactionalRateLimiter,
} from './rateLimiter.ts';

export type VerificationGroupFilter = 'all' | SelfTestCase['group'];

export const ALLOWED_VERIFICATION_GROUPS: readonly VerificationGroupFilter[] = [
  'all',
  'core',
  'sentence',
  'stress',
  'budgets',
  'multilingual',
  'hostile',
] as const;

export interface VerificationHandlerResponse {
  status: number;
  headers?: Record<string, string>;
  body: Record<string, unknown>;
}

export interface PrivacyStatusParams {
  clientKey: string;
  readRateLimiter: TransactionalRateLimiter;
  aiConfigured: boolean;
  aiRequiresSignIn: boolean;
  appCheckEnforced: boolean;
  distributedRateLimiter: boolean;
  rateLimiterMode?: RateLimiterBackendMode;
  redisConfigured?: boolean;
}

export async function handleGetVerificationPrivacyStatus(
  params: PrivacyStatusParams
): Promise<VerificationHandlerResponse> {
  const limit = await params.readRateLimiter.consumeAsync(`verify-status:${params.clientKey}`);
  if (!limit.allowed) {
    return {
      status: 429,
      headers: {
        'Retry-After': String(limit.retryAfterSeconds),
      },
      body: {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Too many verification status requests. Please wait a moment and try again.',
        retryAfterSeconds: limit.retryAfterSeconds,
      },
    };
  }

  return {
    status: 200,
    headers: {
      'Cache-Control': 'no-store',
    },
    body: {
      ok: true,
      service: 'BriefReady',
      deployedIn: 'backend',
      guarantees: {
        localDeterministicEngine: {
          enabled: true,
          summary: 'Rule-based analysis runs locally in the browser without sending text externally.',
        },
        cloudSync: {
          requiresSignIn: true,
          ownerOnlyIsolation: true,
          summary: 'Saved projects require a verified Firebase account and enforce owner-only Firestore rules.',
        },
        optionalAiAssistance: {
          offByDefault: true,
          explicitConsentRequired: true,
          configured: params.aiConfigured,
          requiresSignIn: params.aiRequiresSignIn,
          retentionNotice: AI_CONFIG.retentionNotice,
          serverLogsClientText: false,
        },
        evidenceVerification: {
          enabled: true,
          summary: 'Every extracted claim is checked against verbatim client quotes and UTF-16 offsets.',
        },
      },
      runtime: {
        promptVersion: AI_CONFIG.promptVersion,
        schemaVersion: AI_CONFIG.schemaVersion,
        appCheckEnforced: params.appCheckEnforced,
        distributedRateLimiter: params.distributedRateLimiter,
        rateLimiterMode:
          params.rateLimiterMode ?? (params.distributedRateLimiter ? 'redis' : 'memory'),
        redisConfigured: params.redisConfigured ?? params.distributedRateLimiter,
      },
      selfTest: {
        endpoint: '/api/verification/self-test',
        method: 'POST',
        requiresAuth: true,
        totalCases: SELF_TEST_CASES.length,
        groups: ALLOWED_VERIFICATION_GROUPS,
      },
    },
  };
}

export interface RunSelfTestParams {
  rawBody: unknown;
  clientKey: string;
  rateLimiter: TransactionalRateLimiter;
}

function parseGroupFilter(rawBody: unknown): { ok: true; group: VerificationGroupFilter } | { ok: false; message: string } {
  if (rawBody === undefined || rawBody === null) {
    return { ok: true, group: 'all' };
  }
  if (typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return { ok: false, message: 'Request body must be a JSON object.' };
  }
  const candidate = (rawBody as Record<string, unknown>).group;
  if (candidate === undefined || candidate === null || candidate === '') {
    return { ok: true, group: 'all' };
  }
  if (
    typeof candidate !== 'string' ||
    !ALLOWED_VERIFICATION_GROUPS.includes(candidate as VerificationGroupFilter)
  ) {
    return {
      ok: false,
      message: `Invalid group filter. Allowed values: ${ALLOWED_VERIFICATION_GROUPS.join(', ')}.`,
    };
  }
  return { ok: true, group: candidate as VerificationGroupFilter };
}

export async function handleRunVerificationSelfTest(
  params: RunSelfTestParams
): Promise<VerificationHandlerResponse> {
  const parsed = parseGroupFilter(params.rawBody);
  if (!parsed.ok) {
    return {
      status: 400,
      body: {
        ok: false,
        code: 'INVALID_TEST_GROUP',
        message: parsed.message,
      },
    };
  }

  const limit = await params.rateLimiter.consumeAsync(`verify-selftest:${params.clientKey}`);
  if (!limit.allowed) {
    return {
      status: 429,
      headers: {
        'Retry-After': String(limit.retryAfterSeconds),
      },
      body: {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Self-test rate limit reached. Please wait before running diagnostics again.',
        retryAfterSeconds: limit.retryAfterSeconds,
      },
    };
  }

  const fullReport = runSelfTestSuite();
  let report: SelfTestSuiteReport = fullReport;

  if (parsed.group !== 'all') {
    const filteredResults = fullReport.results.filter((r) => r.group === parsed.group);
    const passedCount = filteredResults.filter((r) => r.passed).length;
    const totalElapsedMs =
      Math.round(filteredResults.reduce((sum, r) => sum + r.elapsedMs, 0) * 10) / 10;
    report = {
      ranAt: fullReport.ranAt,
      totalCount: filteredResults.length,
      passedCount,
      failedCount: filteredResults.length - passedCount,
      totalElapsedMs,
      results: filteredResults,
    };
  }

  return {
    status: 200,
    headers: {
      'Cache-Control': 'no-store',
    },
    body: {
      ok: true,
      executedOn: 'backend',
      group: parsed.group,
      report,
    },
  };
}
