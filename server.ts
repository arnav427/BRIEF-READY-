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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

export interface CreateAppOptions {
  provider?: AiProvider;
  scopeDriftProvider?: ScopeDriftAiProvider;
  reviewLinkStore?: ReviewLinkStore;
  verifyToken?: (token: string) => Promise<VerifiedFirebaseToken | null>;
  rateLimiter?: TransactionalRateLimiter;
  readRateLimiter?: TransactionalRateLimiter;
  requireSignInForAi?: boolean;
  globalDailyMaxRequests?: number;
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const requireSignInForAi =
    options.requireSignInForAi ?? (process.env.AI_REQUIRE_SIGN_IN !== 'false');
  const globalDailyMaxRequests =
    options.globalDailyMaxRequests ?? AI_CONFIG.globalDailyMaxRequests;

  // Strict JSON body limit (slightly above 8,000-char payload + baseline items + metadata)
  app.use(express.json({ limit: '64kb' }));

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
  const provider = options.provider ?? createGeminiProvider(process.env.GEMINI_API_KEY);
  const scopeDriftProvider =
    options.scopeDriftProvider ?? createScopeDriftGeminiProvider(process.env.GEMINI_API_KEY);
  const reviewLinkStore = options.reviewLinkStore ?? createFirestoreRestReviewLinkStore();

  // Health check (exposes no secrets or client data)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'BriefReady',
      promptVersion: AI_CONFIG.promptVersion,
      schemaVersion: AI_CONFIG.schemaVersion,
      aiConfigured: Boolean(
        process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
      aiRequiresSignIn: requireSignInForAi,
      globalCapConfigured: globalDailyMaxRequests > 0,
      distributedRateLimiter: Boolean(redisBackend),
    });
  });

  // Privileged server-side Gemini AI Assist endpoint
  // Verifies Firebase Auth ID token (never trusts spoofable UID headers)
  // and never logs client text, prompts, or AI payloads.
  app.post('/api/ai-assist', async (req, res) => {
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

    const result = await handleAiAssistRequest({
      rawBody: req.body,
      clientKey: identity.uid ? `uid:${identity.uid}` : identity.clientKey,
      rateLimiter,
      provider,
      globalDailyMaxRequests,
    });

    if (result.headers) {
      res.set(result.headers);
    }
    res.status(result.status).json(result.body);
  });

  // Consented Scope Drift AI comparison assist endpoint
  app.post('/api/scope-drift-assist', async (req, res) => {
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

    const result = await handleScopeDriftAssistRequest({
      rawBody: req.body,
      clientKey: identity.uid ? `uid:${identity.uid}` : identity.clientKey,
      rateLimiter,
      provider: scopeDriftProvider,
      globalDailyMaxRequests,
    });

    if (result.headers) {
      res.set(result.headers);
    }
    res.status(result.status).json(result.body);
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

  // Catch invalid JSON syntax errors and payload size errors cleanly without leaking stack traces
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    const errObj = err as { type?: string; status?: number };
    if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
      res.status(413).json({
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds the 64 KB server size limit.',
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
    next(err);
  });

  return app;
}

async function startServer() {
  const app = createApp();

  if (process.env.NODE_ENV !== 'production') {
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
