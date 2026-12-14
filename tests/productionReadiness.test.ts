import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server';
import { AI_CONFIG, getServerGeminiModel } from '../src/config/ai';
import { runLocalAnalysisPipeline } from '../src/engine/core';
import { isValidAppCheckSiteKey } from '../src/firebase/firebase';
import {
  handleAccountDeleteRequest,
  type AccountDeleteStore,
} from '../src/server/accountDeleteHandler';
import { handleAiAssistRequest, type AiProvider } from '../src/server/aiHandler';
import {
  resetAppCheckCacheForTesting,
  verifyFirebaseAppCheckToken,
} from '../src/server/appCheck';
import {
  createOptionalRedisRateLimitBackend,
  TransactionalRateLimiter,
  type DistributedRateLimitBackend,
} from '../src/server/rateLimiter';

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function signRs256Jwt(params: {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  privateKeyPem: string;
}): string {
  const headerB64 = toBase64Url(JSON.stringify(params.header));
  const payloadB64 = toBase64Url(JSON.stringify(params.payload));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${headerB64}.${payloadB64}`);
  signer.end();
  const sig = signer.sign(params.privateKeyPem);
  return `${headerB64}.${payloadB64}.${toBase64Url(sig)}`;
}

async function withServer<T>(
  app: ReturnType<typeof createApp>,
  fn: (baseUrl: string) => Promise<T>
): Promise<T> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Phase 2 — Firebase Storage Deployment Readiness & Account Cleanup', () => {
  it('provides a valid root firebase.json referencing Firestore named DB and Storage rules', () => {
    const firebaseJsonPath = path.resolve(process.cwd(), 'firebase.json');
    expect(fs.existsSync(firebaseJsonPath)).toBe(true);
    const parsed = JSON.parse(fs.readFileSync(firebaseJsonPath, 'utf-8')) as {
      firestore?: { database?: string; rules?: string };
      storage?: { rules?: string };
    };
    expect(parsed.firestore?.rules).toBe('firestore.rules');
    expect(parsed.firestore?.database).toBe('ai-studio-cfaf5dda-93b2-4677-91e7-962888b43b30');
    expect(parsed.storage?.rules).toBe('storage.rules');
  });

  it('enforces owner-only read, verified uploads with strict type & 2MB cap, owner delete, and default deny in storage.rules', () => {
    const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf-8');
    expect(rulesText).toContain('match /users/{userId}/{fileName}');
    expect(rulesText).toContain('allow write: if request.auth != null');
    expect(rulesText).toContain('request.resource == null');
    expect(rulesText).toContain('request.auth.token.email_verified == true');
    expect(rulesText).toContain('request.resource.size <= 2 * 1024 * 1024');
    expect(rulesText).toContain("request.resource.contentType.matches('image/(jpeg|png|webp)')");
    expect(rulesText).toContain('match /{allPaths=**}');
    expect(rulesText).toContain('allow read, write: if false;');
  });

  it('cleans up Storage avatar files during server-side account deletion and tolerates Storage errors gracefully', async () => {
    const callOrder: string[] = [];
    const storeWithStorage: AccountDeleteStore = {
      listUserProjectDocs: async () => [],
      deleteReviewLinks: async () => 0,
      deleteProjectAndSubcollections: async () => 0,
      deleteUserStorageAvatars: async () => {
        callOrder.push('storage');
        return 1;
      },
      deleteUserProfileDoc: async () => {
        callOrder.push('profile');
        return true;
      },
      deleteAuthAccount: async () => {
        callOrder.push('auth');
        return { ok: true };
      },
    };

    const res = await handleAccountDeleteRequest({
      authHeader: 'Bearer valid_token',
      clientIp: '127.0.0.1',
      store: storeWithStorage,
      verifyToken: async () => ({ uid: 'uid_storage_test', emailVerified: true }),
    });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.cascade).toMatchObject({
      storageFilesDeleted: 1,
      profileDeleted: true,
      authUserDeleted: true,
    });
    expect(callOrder).toEqual(['storage', 'profile', 'auth']);

    // If Storage throws (e.g. bucket not enabled), account deletion must still succeed
    const storeStorageThrows: AccountDeleteStore = {
      ...storeWithStorage,
      deleteUserStorageAvatars: async () => {
        throw new Error('STORAGE_BUCKET_UNPROVISIONED');
      },
    };
    const resFallback = await handleAccountDeleteRequest({
      authHeader: 'Bearer valid_token',
      clientIp: '127.0.0.1',
      store: storeStorageThrows,
      verifyToken: async () => ({ uid: 'uid_storage_test', emailVerified: true }),
    });
    expect(resFallback.status).toBe(200);
    expect(resFallback.body.cascade).toMatchObject({
      storageFilesDeleted: 0,
      authUserDeleted: true,
    });
  });
});

describe('Phase 3 — Redis Rate Limiting Hardening & Honest Health Reporting', () => {
  it('rejects invalid URLs, non-https remote URLs, and placeholder Redis tokens', () => {
    expect(createOptionalRedisRateLimitBackend({ url: '', token: 'abc' })).toBeUndefined();
    expect(
      createOptionalRedisRateLimitBackend({
        url: 'http://remote-redis.upstash.io',
        token: 'real_secret_token_12345',
      })
    ).toBeUndefined();
    expect(
      createOptionalRedisRateLimitBackend({
        url: 'https://example.com',
        token: 'real_secret_token_12345',
      })
    ).toBeUndefined();
    expect(
      createOptionalRedisRateLimitBackend({
        url: 'https://valid-redis.upstash.io',
        token: 'MY_REDIS_TOKEN',
      })
    ).toBeUndefined();
    expect(
      createOptionalRedisRateLimitBackend({
        url: 'https://valid-redis.upstash.io',
        token: 'real_secret_token_12345',
      })
    ).toBeDefined();
    expect(
      createOptionalRedisRateLimitBackend({
        url: 'http://127.0.0.1:8079',
        token: 'local_dev_token',
      })
    ).toBeDefined();
  });

  it('rejects malformed non-numeric Redis INCR counters instead of silently bypassing limits', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const mockFetch = (async () =>
        new Response(JSON.stringify([{ result: 'NOT_A_NUMBER' }, { result: 1 }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch;

      const backend = createOptionalRedisRateLimitBackend({
        url: 'https://valid-redis.upstash.io',
        token: 'valid_token_123',
        fetchImpl: mockFetch,
      });
      expect(backend).toBeDefined();

      const limiter = new TransactionalRateLimiter(60_000, 1, null, backend);
      const first = await limiter.consumeAsync('uid:malformed', 1000);
      const second = await limiter.consumeAsync('uid:malformed', 1001);

      // Must fall back to in-memory limiter and enforce the limit on the 2nd request
      expect(first.allowed).toBe(true);
      expect(second.allowed).toBe(false);
      expect(limiter.getStatus()).toMatchObject({
        mode: 'redis_degraded_fallback',
        redisConfigured: true,
        redisActive: false,
        fallbackCount: 2,
      });
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('reports degraded fallback accurately in /api/health and /api/verification/privacy-status and recovers when Redis returns', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let shouldFail = true;
    const flakyBackend: DistributedRateLimitBackend = {
      async consume({ maxRequests, nowMs, windowMs }) {
        if (shouldFail) {
          throw new Error('REDIS_TIMEOUT');
        }
        return {
          allowed: true,
          remaining: maxRequests - 1,
          resetAtMs: nowMs + windowMs,
          retryAfterSeconds: 0,
        };
      },
    };

    try {
      const limiter = new TransactionalRateLimiter(60_000, 5, 50, flakyBackend);
      expect(limiter.getStatus().mode).toBe('redis');
      expect(limiter.getStatus().redisActive).toBe(true);

      // Trigger fallback
      await limiter.consumeAsync('uid:user1', 1000);
      expect(limiter.getStatus().mode).toBe('redis_degraded_fallback');
      expect(limiter.getStatus().redisActive).toBe(false);

      const app = createApp({ rateLimiter: limiter });
      await withServer(app, async (baseUrl) => {
        const healthDegraded = (await (await fetch(`${baseUrl}/api/health`)).json()) as Record<
          string,
          unknown
        >;
        expect(healthDegraded.distributedRateLimiter).toBe(false);
        expect(healthDegraded.rateLimiterMode).toBe('redis_degraded_fallback');
        expect(healthDegraded.redisConfigured).toBe(true);

        const privacyDegraded = (await (
          await fetch(`${baseUrl}/api/verification/privacy-status`)
        ).json()) as { runtime: Record<string, unknown> };
        expect(privacyDegraded.runtime.distributedRateLimiter).toBe(false);
        expect(privacyDegraded.runtime.rateLimiterMode).toBe('redis_degraded_fallback');

        // Recover Redis
        shouldFail = false;
        await limiter.consumeAsync('uid:user1', 2000);
        const healthRecovered = (await (await fetch(`${baseUrl}/api/health`)).json()) as Record<
          string,
          unknown
        >;
        expect(healthRecovered.distributedRateLimiter).toBe(true);
        expect(healthRecovered.rateLimiterMode).toBe('redis');
      });
    } finally {
      warnSpy.mockRestore();
    }
  });
});

describe('Phase 4 — Firebase App Check Hardening', () => {
  afterEach(() => {
    resetAppCheckCacheForTesting();
  });

  it('rejects empty and placeholder App Check site keys on the client', () => {
    expect(isValidAppCheckSiteKey(undefined)).toBe(false);
    expect(isValidAppCheckSiteKey('')).toBe(false);
    expect(isValidAppCheckSiteKey('YOUR_RECAPTCHA_SITE_KEY')).toBe(false);
    expect(isValidAppCheckSiteKey('MY_SITE_KEY_12345')).toBe(false);
    expect(isValidAppCheckSiteKey('short')).toBe(false);
    expect(isValidAppCheckSiteKey('6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI')).toBe(true);
  });

  it('fails closed when neither projectNumber nor projectId is configured', async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const publicJwk = publicKey.export({ format: 'jwk' }) as crypto.JsonWebKey;
    const privatePem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
    const nowMs = Date.UTC(2026, 6, 1, 12, 0, 0);
    const nowSec = Math.floor(nowMs / 1000);

    const jwt = signRs256Jwt({
      header: { alg: 'RS256', kid: 'kid-1', typ: 'JWT' },
      payload: {
        iss: 'https://firebaseappcheck.googleapis.com/999',
        aud: ['projects/999'],
        sub: '1:999:web:abc',
        iat: nowSec - 10,
        exp: nowSec + 3600,
      },
      privateKeyPem: privatePem,
    });

    const verified = await verifyFirebaseAppCheckToken(jwt, {
      projectNumber: null,
      projectId: null,
      nowMs,
      keysByKid: { 'kid-1': publicJwk },
    });
    expect(verified).toBeNull();
  });

  it('automatically performs one forced JWKS refresh on unknown kid (key rotation) and rejects expired tokens', async () => {
    const pair1 = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pair2 = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk1 = { ...(pair1.publicKey.export({ format: 'jwk' }) as crypto.JsonWebKey), kid: 'kid-old' };
    const jwk2 = { ...(pair2.publicKey.export({ format: 'jwk' }) as crypto.JsonWebKey), kid: 'kid-rotated' };
    const pem1 = pair1.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
    const pem2 = pair2.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();

    const nowMs = Date.UTC(2026, 6, 1, 12, 0, 0);
    const nowSec = Math.floor(nowMs / 1000);
    let fetchCount = 0;

    const mockFetch = (async () => {
      fetchCount += 1;
      const keys = fetchCount === 1 ? [jwk1] : [jwk1, jwk2];
      return new Response(JSON.stringify({ keys }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=3600' },
      });
    }) as typeof fetch;

    const token1 = signRs256Jwt({
      header: { alg: 'RS256', kid: 'kid-old', typ: 'JWT' },
      payload: {
        iss: 'https://firebaseappcheck.googleapis.com/12345',
        aud: ['projects/12345'],
        sub: '1:12345:web:app1',
        iat: nowSec - 10,
        exp: nowSec + 3600,
      },
      privateKeyPem: pem1,
    });
    const res1 = await verifyFirebaseAppCheckToken(token1, {
      projectNumber: '12345',
      projectId: 'demo-proj',
      nowMs,
      fetchImpl: mockFetch,
    });
    expect(res1?.appId).toBe('1:12345:web:app1');
    expect(fetchCount).toBe(1);

    // Rotated key arrives before JWKS cache expiry — must trigger forced refresh and succeed
    const token2 = signRs256Jwt({
      header: { alg: 'RS256', kid: 'kid-rotated', typ: 'JWT' },
      payload: {
        iss: 'https://firebaseappcheck.googleapis.com/12345',
        aud: ['projects/12345'],
        sub: '1:12345:web:app1',
        iat: nowSec - 10,
        exp: nowSec + 3600,
      },
      privateKeyPem: pem2,
    });
    const res2 = await verifyFirebaseAppCheckToken(token2, {
      projectNumber: '12345',
      projectId: 'demo-proj',
      nowMs: nowMs + 1000,
      fetchImpl: mockFetch,
    });
    expect(res2?.appId).toBe('1:12345:web:app1');
    expect(fetchCount).toBe(2);

    // Expired token must be rejected
    const expiredToken = signRs256Jwt({
      header: { alg: 'RS256', kid: 'kid-rotated', typ: 'JWT' },
      payload: {
        iss: 'https://firebaseappcheck.googleapis.com/12345',
        aud: ['projects/12345'],
        sub: '1:12345:web:app1',
        iat: nowSec - 7200,
        exp: nowSec - 60,
      },
      privateKeyPem: pem2,
    });
    const resExpired = await verifyFirebaseAppCheckToken(expiredToken, {
      projectNumber: '12345',
      projectId: 'demo-proj',
      nowMs: nowMs + 1000,
      fetchImpl: mockFetch,
    });
    expect(resExpired).toBeNull();
  });
});

describe('Phase 5 — Gemini Model Configuration & Malformed Response Resilience', () => {
  it('preserves gemini-4-hydrogen as default while allowing valid server-side GEMINI_MODEL overrides', () => {
    expect(AI_CONFIG.model).toBe('gemini-4-hydrogen');
    expect(getServerGeminiModel('')).toBe('gemini-4-hydrogen');
    expect(getServerGeminiModel('   ')).toBe('gemini-4-hydrogen');
    expect(getServerGeminiModel('invalid model with spaces!')).toBe('gemini-4-hydrogen');
    expect(getServerGeminiModel('gemini-2.5-flash')).toBe('gemini-2.5-flash');
  });

  it('retries malformed AI JSON within retry budget and fails safely while preserving deterministic workflow', async () => {
    let attempts = 0;
    const provider: AiProvider = {
      async generateStructuredAnalysis() {
        attempts += 1;
        return '{invalid json output';
      },
    };
    const res = await handleAiAssistRequest({
      rawBody: {
        text: 'We need a 5-page clinic website with booking form by 20 March.',
        projectType: 'website',
        sourceLanguage: 'en',
        outputLanguage: 'en',
        consentConfirmed: true,
      },
      clientKey: 'uid:malformed-json-test',
      rateLimiter: new TransactionalRateLimiter(60_000, 10),
      provider,
      retryOptions: { maxRetries: 1, baseDelayMs: 5, sleep: async () => {} },
    });

    expect(attempts).toBe(2);
    expect(res.status).toBe(502);
    expect(res.body.ok).toBe(false);
    if (!res.body.ok) {
      expect(res.body.code).toBe('INVALID_AI_JSON');
    }
  });
});

describe('Phase 6 — Multilingual Approximate Uncertainty & Edge Cases', () => {
  const requiredApproximateCases: Array<{ text: string; category: 'budget' | 'deadline' }> = [
    { text: 'We need a website. Budget approximately ₹50,000.', category: 'budget' },
    { text: 'We need a website. Budget ₹50,000 approximately.', category: 'budget' },
    { text: 'We need a website. Launch around 15 March.', category: 'deadline' },
    { text: 'We need a website. Delivery 15 March or thereabouts.', category: 'deadline' },
    { text: 'We need a website. Budget may be ₹50,000.', category: 'budget' },
    { text: 'हमें एक वेबसाइट चाहिए। बजट लगभग ₹50,000 है।', category: 'budget' },
    { text: 'हमें एक वेबसाइट चाहिए। बजट करीब ₹50,000 है।', category: 'budget' },
    { text: 'हमें एक वेबसाइट चाहिए। 15 मार्च के आसपास डिलीवरी चाहिए।', category: 'deadline' },
    { text: 'हमें एक वेबसाइट चाहिए। शायद अगले महीने तक लॉन्च करना है।', category: 'deadline' },
    { text: 'Website chahiye. Budget lagbhag 50000 hai.', category: 'budget' },
    { text: 'Website chahiye. Budget ₹50,000 ke aas-paas hai.', category: 'budget' },
    { text: 'Website chahiye. Delivery 15 March ke kareeb chahiye.', category: 'deadline' },
    { text: 'Website chahiye. Launch shayad next month tak.', category: 'deadline' },
  ];

  for (const tc of requiredApproximateCases) {
    it(`classifies "${tc.text}" as unclear (${tc.category}) with verbatim quoted evidence`, () => {
      const result = runLocalAnalysisPipeline({
        originalText: tc.text,
        projectType: 'website',
        sourceLanguage: 'en',
        outputLanguage: 'en',
      });
      const matches = result.requirements.filter(
        (r) => r.category === tc.category && r.classification !== 'missing'
      );
      expect(matches.length).toBeGreaterThanOrEqual(1);
      expect(matches.every((r) => r.classification === 'unclear')).toBe(true);
      expect(matches.some((r) => r.classification === 'confirmed')).toBe(false);
      // Every matched quote must appear verbatim inside the original text
      for (const item of matches) {
        expect(item.quote).toBeTruthy();
        if (item.quote) {
          expect(tc.text.includes(item.quote)).toBe(true);
        }
      }
    });
  }
});

describe('Phase 8 — Server Security Headers, Account Deletion Rate Limit & Secret Isolation', () => {
  it('sends iframe-safe HTTP security headers and omits X-Powered-By', async () => {
    const app = createApp();
    await withServer(app, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/health`);
      expect(res.status).toBe(200);
      expect(res.headers.get('x-powered-by')).toBeNull();
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
      expect(res.headers.get('permissions-policy')).toContain('camera=()');
      expect(res.headers.get('cross-origin-opener-policy')).toBe('same-origin-allow-popups');
      // Must NOT send X-Frame-Options: DENY (AI Studio hosts inside an iframe)
      expect(res.headers.get('x-frame-options')).toBeNull();
    });
  });

  it('rate-limits POST /api/account/delete to prevent endpoint flooding', async () => {
    const accountDeleteRateLimiter = new TransactionalRateLimiter(60_000, 1, 10);
    const app = createApp({ accountDeleteRateLimiter });
    await withServer(app, async (baseUrl) => {
      const first = await fetch(`${baseUrl}/api/account/delete`, { method: 'POST' });
      expect(first.status).toBe(401);

      const second = await fetch(`${baseUrl}/api/account/delete`, { method: 'POST' });
      expect(second.status).toBe(429);
      expect(second.headers.get('retry-after')).toBeTruthy();
    });
  });

  it('does not inject GEMINI_API_KEY into vite.config.ts client bundle', () => {
    const viteCfg = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf-8');
    expect(viteCfg).not.toContain('GEMINI_API_KEY');
  });
});
