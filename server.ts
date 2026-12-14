import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { AI_CONFIG } from './src/config/ai.ts';
import {
  createGeminiProvider,
  handleAiAssistRequest,
  type AiProvider,
} from './src/server/aiHandler.ts';
import {
  createScopeDriftGeminiProvider,
  handleScopeDriftAssistRequest,
  type ScopeDriftAiProvider,
} from './src/server/scopeDriftAiHandler.ts';
import {
  createFirestoreRestReviewLinkStore,
  handleGetClientReview,
  handleSubmitClientReview,
  type ReviewLinkStore,
} from './src/server/clientReviewHandler.ts';
import {
  resolveRequestIdentity,
  type VerifiedFirebaseToken,
} from './src/server/firebaseAuth.ts';
import {
  createOptionalRedisRateLimitBackend,
  TransactionalRateLimiter,
} from './src/server/rateLimiter.ts';
import {
  getAppCheckRuntimeStatus,
  isAppCheckEnforced,
  validateOptionalAppCheck,
  type VerifiedAppCheckToken,
} from './src/server/appCheck.ts';
import {
  createFirestoreRestAccountDeleteStore,
  handleAccountDeleteRequest,
  type AccountDeleteStore,
} from './src/server/accountDeleteHandler.ts';
import {
  handleGetVerificationPrivacyStatus,
  handleRunVerificationSelfTest,
} from './src/server/verificationHandler.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

export interface CreateAppOptions {
  provider?: AiProvider;
  scopeDriftProvider?: ScopeDriftAiProvider;
  reviewLinkStore?: ReviewLinkStore;
  accountDeleteStore?: AccountDeleteStore;
  verifyToken?: (token: string) => Promise<VerifiedFirebaseToken | null>;
  verifyAppCheckToken?: (token: string) => Promise<VerifiedAppCheckToken | null>;
  appCheckEnforced?: boolean;
  rateLimiter?: TransactionalRateLimiter;
  readRateLimiter?: TransactionalRateLimiter;
  verificationRateLimiter?: TransactionalRateLimiter;
  accountDeleteRateLimiter?: TransactionalRateLimiter;
  requireSignInForAi?: boolean;
  globalDailyMaxRequests?: number;
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers (iframe-compatible: intentionally omits X-Frame-Options: DENY)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });

  const requireSignInForAi =
    options.requireSignInForAi ?? (process.env.AI_REQUIRE_SIGN_IN !== 'false');
  const globalDailyMaxRequests =
    options.globalDailyMaxRequests ?? AI_CONFIG.globalDailyMaxRequests;

  // Strict JSON body limit allowing max-length multi-byte UTF-8 payloads (e.g. Hindi/Arabic 8,000 + 16,000 chars) + metadata
  app.use(express.json({ limit: '160kb' }));

  const redisBackend = createOptionalRedisRateLimitBackend();
  const rateLimiter =
    options.rateLimiter ??
    new TransactionalRateLimiter(
      AI_CONFIG.rateLimitWindowMs,
      AI_CONFIG.rateLimitMaxRequests,
      AI_CONFIG.rateLimitDailyMaxRequests,
      redisBackend
    );
  const reviewReadLimiter =
    options.readRateLimiter ??
    new TransactionalRateLimiter(AI_CONFIG.rateLimitWindowMs, 60, 600, redisBackend);
  const verificationRateLimiter =
    options.verificationRateLimiter ??
    new TransactionalRateLimiter(AI_CONFIG.rateLimitWindowMs, 6, 60, redisBackend);
  const accountDeleteRateLimiter =
    options.accountDeleteRateLimiter ??
    new TransactionalRateLimiter(AI_CONFIG.rateLimitWindowMs, 5, 20, redisBackend);
  const provider = options.provider ?? createGeminiProvider(process.env.GEMINI_API_KEY);
  const scopeDriftProvider =
    options.scopeDriftProvider ?? createScopeDriftGeminiProvider(process.env.GEMINI_API_KEY);
  const reviewLinkStore = options.reviewLinkStore ?? createFirestoreRestReviewLinkStore();
  const accountDeleteStore =
    options.accountDeleteStore ?? createFirestoreRestAccountDeleteStore();
  const appCheckEnforced = options.appCheckEnforced ?? isAppCheckEnforced();
  const aiConfigured = Boolean(
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
  );

  // Health check (exposes no secrets or client data; reports real runtime rate-limiter state)
  app.get('/api/health', (_req, res) => {
    const rlStatus = rateLimiter.getStatus();
    const appCheckStatus = getAppCheckRuntimeStatus();
    res.json({
      ok: true,
      service: 'BriefReady',
      promptVersion: AI_CONFIG.promptVersion,
      schemaVersion: AI_CONFIG.schemaVersion,
      aiConfigured,
      aiRequiresSignIn: requireSignInForAi,
      appCheckEnforced,
      appCheckProjectNumberConfigured: appCheckStatus.projectNumberConfigured,
      globalCapConfigured: globalDailyMaxRequests > 0,
      distributedRateLimiter: rlStatus.redisActive,
      rateLimiterMode: rlStatus.mode,
      redisConfigured: rlStatus.redisConfigured,
      verificationEndpoints: {
        privacyStatus: '/api/verification/privacy-status',
        selfTest: '/api/verification/self-test',
      },
    });
  });

  // Backend Verification & Privacy posture endpoint (non-sensitive architectural metadata, rate-limited)
  app.get('/api/verification/privacy-status', async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const rlStatus = rateLimiter.getStatus();
    const result = await handleGetVerificationPrivacyStatus({
      clientKey: `ip:${clientIp}`,
      readRateLimiter: reviewReadLimiter,
      aiConfigured,
      aiRequiresSignIn: requireSignInForAi,
      appCheckEnforced,
      distributedRateLimiter: rlStatus.redisActive,
      rateLimiterMode: rlStatus.mode,
      redisConfigured: rlStatus.redisConfigured,
    });
    if (result.headers) {
      res.set(result.headers);
    }
    res.status(result.status).json(result.body);
  });

  // Authenticated, rate-limited backend Verification Self-Test endpoint
  app.post('/api/verification/self-test', async (req, res) => {
    const appCheckResult = await validateOptionalAppCheck({
      appCheckHeader: req.header('x-firebase-appcheck'),
      enforced: appCheckEnforced,
      verifyAppCheck: options.verifyAppCheckToken,
    });
    if (!appCheckResult.ok) {
      res.status(appCheckResult.status).json({
        ok: false,
        code: appCheckResult.code,
        message: appCheckResult.message,
        nextStep: appCheckResult.nextStep,
      });
      return;
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const identity = await resolveRequestIdentity({
      authHeader: req.header('authorization'),
      clientIp,
      verifyToken: options.verifyToken,
    });
    if (!identity.ok) {
      res.status(identity.status).json({
        ok: false,
        code: identity.code,
        message: identity.message,
        nextStep: identity.nextStep,
      });
      return;
    }

    if (!identity.uid) {
      res.status(401).json({
        ok: false,
        code: 'SIGN_IN_REQUIRED',
        message: 'Authentication is required to run backend verification self-tests.',
        nextStep: 'Provide a valid Firebase ID token in the Authorization header.',
      });
      return;
    }

    const result = await handleRunVerificationSelfTest({
      rawBody: req.body,
      clientKey: `uid:${identity.uid}`,
      rateLimiter: verificationRateLimiter,
    });
    if (result.headers) {
      res.set(result.headers);
    }
    res.status(result.status).json(result.body);
  });

  // Privileged server-side Gemini AI Assist endpoint
  // Verifies Firebase Auth ID token (never trusts spoofable UID headers)
  // and never logs client text, prompts, or AI payloads.
  app.post('/api/ai-assist', async (req, res) => {
    const appCheckResult = await validateOptionalAppCheck({
      appCheckHeader: req.header('x-firebase-appcheck'),
      enforced: appCheckEnforced,
      verifyAppCheck: options.verifyAppCheckToken,
    });
    if (!appCheckResult.ok) {
      res.status(appCheckResult.status).json({
        ok: false,
        code: appCheckResult.code,
        message: appCheckResult.message,
        nextStep: appCheckResult.nextStep,
      });
      return;
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const identity = await resolveRequestIdentity({
      authHeader: req.header('authorization'),
      clientIp,
      verifyToken: options.verifyToken,
    });
    if (!identity.ok) {
      res.status(identity.status).json({
        ok: false,
        code: identity.code,
        message: identity.message,
        nextStep: identity.nextStep,
      });
      return;
    }

    if (requireSignInForAi && !identity.uid) {
      res.status(401).json({
        ok: false,
        code: 'SIGN_IN_REQUIRED',
        message: 'Sign in to use AI assistance. The rule-based analysis works without an account.',
        nextStep:
          'Sign in to your account for AI enhancement, or continue using local rule-based analysis.',
      });
      return;
    }

    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableFinished) {
        abortController.abort();
      }
    };
    res.on('close', onClose);

    try {
      const result = await handleAiAssistRequest({
        rawBody: req.body,
        clientKey: identity.uid ? `uid:${identity.uid}` : identity.clientKey,
        rateLimiter,
        provider,
        signal: abortController.signal,
        globalDailyMaxRequests,
      });

      if (res.writableEnded || res.destroyed) return;
      if (result.headers) {
        res.set(result.headers);
      }
      res.status(result.status).json(result.body);
    } finally {
      res.off('close', onClose);
    }
  });

  // Consented Scope Drift AI comparison assist endpoint
  app.post('/api/scope-drift-assist', async (req, res) => {
    const appCheckResult = await validateOptionalAppCheck({
      appCheckHeader: req.header('x-firebase-appcheck'),
      enforced: appCheckEnforced,
      verifyAppCheck: options.verifyAppCheckToken,
    });
    if (!appCheckResult.ok) {
      res.status(appCheckResult.status).json({
        ok: false,
        code: appCheckResult.code,
        message: appCheckResult.message,
        nextStep: appCheckResult.nextStep,
      });
      return;
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const identity = await resolveRequestIdentity({
      authHeader: req.header('authorization'),
      clientIp,
      verifyToken: options.verifyToken,
    });
    if (!identity.ok) {
      res.status(identity.status).json({
        ok: false,
        code: identity.code,
        message: identity.message,
        nextStep: identity.nextStep,
      });
      return;
    }

    if (requireSignInForAi && !identity.uid) {
      res.status(401).json({
        ok: false,
        code: 'SIGN_IN_REQUIRED',
        message: 'Sign in to use AI assistance. The rule-based analysis works without an account.',
        nextStep:
          'Sign in to your account for AI comparison, or continue using local rule-based analysis.',
      });
      return;
    }

    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableFinished) {
        abortController.abort();
      }
    };
    res.on('close', onClose);

    try {
      const result = await handleScopeDriftAssistRequest({
        rawBody: req.body,
        clientKey: identity.uid ? `uid:${identity.uid}` : identity.clientKey,
        rateLimiter,
        provider: scopeDriftProvider,
        signal: abortController.signal,
        globalDailyMaxRequests,
      });

      if (res.writableEnded || res.destroyed) return;
      if (result.headers) {
        res.set(result.headers);
      }
      res.status(result.status).json(result.body);
    } finally {
      res.off('close', onClose);
    }
  });

  // Token-gated public Client Approval Review endpoints (returns zero PII/owner data)
  app.get('/api/client-review/:token', async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const result = await handleGetClientReview({
      token: req.params.token,
      store: reviewLinkStore,
      clientKey: `ip:${clientIp}`,
      readRateLimiter: reviewReadLimiter,
    });
    if (result.headers) {
      res.set(result.headers);
    }
    res.status(result.status).json(result.body);
  });

  app.post('/api/client-review/:token/respond', async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const result = await handleSubmitClientReview({
      token: req.params.token,
      rawBody: req.body,
      clientKey: `ip:${clientIp}`,
      rateLimiter,
      store: reviewLinkStore,
    });
    if (result.headers) {
      res.set(result.headers);
    }
    res.status(result.status).json(result.body);
  });

  // Verified, rate-limited server-side recursive account deletion endpoint
  app.post('/api/account/delete', async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const limit = await accountDeleteRateLimiter.consumeAsync(`acct-del:ip:${clientIp}`);
    if (!limit.allowed) {
      const waitSec = Math.max(1, limit.retryAfterSeconds);
      res.set('Retry-After', String(waitSec));
      res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        message: `Too many account deletion requests. Please wait ${waitSec} seconds before retrying.`,
        nextStep: 'Wait briefly and retry from Settings & Privacy.',
      });
      return;
    }

    const result = await handleAccountDeleteRequest({
      authHeader: req.header('authorization'),
      clientIp,
      store: accountDeleteStore,
      verifyToken: options.verifyToken,
    });
    res.status(result.status).json(result.body);
  });

  // Catch invalid JSON syntax errors, payload size errors, and unexpected /api/* failures cleanly without leaking stack traces
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    const errObj = err as { type?: string; status?: number };
    if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
      res.status(413).json({
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds the 160 KB server size limit.',
        nextStep: 'Shorten the request payload and try again.',
      });
      return;
    }
    if (err instanceof SyntaxError && 'status' in err) {
      res.status(400).json({
        ok: false,
        code: 'MALFORMED_JSON',
        message: 'Malformed JSON request body.',
        nextStep: 'Check your request payload and try again.',
      });
      return;
    }
    if (req.path.startsWith('/api/')) {
      res.status(500).json({
        ok: false,
        code: 'INTERNAL_ERROR',
        message: 'An unexpected server error occurred. Please try again.',
        nextStep: 'Your local browser analysis remains available without interruption.',
      });
      return;
    }
    next(err);
  });

  return app;
}

async function startServer() {
  const app = createApp();

  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.NODE_ENV !== 'development' && process.env.npm_lifecycle_event === 'start');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BriefReady server listening on http://localhost:${PORT}`);
  });
}

// Start server only when executed directly (not when imported by unit tests)
if (process.env.VITEST !== 'true') {
  startServer().catch((err) => {
    console.error('Failed to start BriefReady server:', err instanceof Error ? err.message : 'Unknown error');
    process.exit(1);
  });
}
