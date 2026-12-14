import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const FIREBASE_APP_CHECK_JWKS_URL = 'https://firebaseappcheck.googleapis.com/v1/jwks';

interface JwkKey {
  kid?: string;
  kty?: string;
  n?: string;
  e?: string;
  alg?: string;
  use?: string;
}

interface JwksCache {
  keysByKid: Record<string, crypto.JsonWebKey>;
  expiresAtMs: number;
}

let cachedJwks: JwksCache | null = null;

function readConfiguredProjectId(): string | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as { projectId?: string };
    if (!raw.projectId || raw.projectId === 'remixed-project-id') return null;
    return raw.projectId;
  } catch {
    return null;
  }
}

function decodeBase64UrlToBuffer(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

function parseCacheMaxAgeMs(cacheControlHeader: string | null): number {
  if (!cacheControlHeader) return 3600_000;
  const match = cacheControlHeader.match(/max-age=(\d+)/i);
  if (!match) return 3600_000;
  return Math.max(60_000, Number(match[1]) * 1000);
}

async function fetchAppCheckJwks(
  nowMs = Date.now(),
  options: { forceRefresh?: boolean; fetchImpl?: typeof fetch } = {}
): Promise<Record<string, crypto.JsonWebKey>> {
  if (!options.forceRefresh && cachedJwks && cachedJwks.expiresAtMs > nowMs) {
    return cachedJwks.keysByKid;
  }
  const fetchFn = options.fetchImpl ?? fetch;
  const res = await fetchFn(FIREBASE_APP_CHECK_JWKS_URL, {
    method: 'GET',
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    if (cachedJwks && !options.forceRefresh) return cachedJwks.keysByKid;
    throw new Error(`APP_CHECK_JWKS_FETCH_FAILED_${res.status}`);
  }
  const json = (await res.json()) as { keys?: JwkKey[] };
  const keysByKid: Record<string, crypto.JsonWebKey> = {};
  for (const key of json.keys ?? []) {
    if (typeof key.kid === 'string' && key.kid) {
      keysByKid[key.kid] = key as crypto.JsonWebKey;
    }
  }
  const maxAgeMs = parseCacheMaxAgeMs(res.headers.get('cache-control'));
  cachedJwks = {
    keysByKid,
    expiresAtMs: nowMs + maxAgeMs,
  };
  return keysByKid;
}

export function isAppCheckEnforced(): boolean {
  return process.env.APP_CHECK_ENFORCED === 'true';
}

export function getAppCheckRuntimeStatus(): {
  enforced: boolean;
  projectNumberConfigured: boolean;
  projectIdConfigured: boolean;
} {
  return {
    enforced: isAppCheckEnforced(),
    projectNumberConfigured: Boolean(process.env.FIREBASE_PROJECT_NUMBER?.trim()),
    projectIdConfigured: Boolean(readConfiguredProjectId()),
  };
}

export interface VerifiedAppCheckToken {
  appId: string;
  issuer: string;
}

export interface VerifyAppCheckOptions {
  projectNumber?: string | null;
  projectId?: string | null;
  nowMs?: number;
  keysByKid?: Record<string, crypto.JsonWebKey | string>;
  fetchImpl?: typeof fetch;
}

/**
 * Verifies a Firebase App Check JWT token (RS256) against Firebase App Check public JWKS.
 */
export async function verifyFirebaseAppCheckToken(
  token: string,
  options: VerifyAppCheckOptions = {}
): Promise<VerifiedAppCheckToken | null> {
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = parts;
  if (!headerB64 || !payloadB64 || !signatureB64) return null;

  let header: { alg?: unknown; kid?: unknown };
  let payload: {
    iss?: unknown;
    aud?: unknown;
    sub?: unknown;
    exp?: unknown;
    iat?: unknown;
  };
  try {
    header = JSON.parse(decodeBase64UrlToBuffer(headerB64).toString('utf8'));
    payload = JSON.parse(decodeBase64UrlToBuffer(payloadB64).toString('utf8'));
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return null;
  }

  const nowSec = Math.floor((options.nowMs ?? Date.now()) / 1000);
  if (typeof payload.iss !== 'string' || !payload.iss.startsWith('https://firebaseappcheck.googleapis.com/')) {
    return null;
  }

  const projectNumber =
    options.projectNumber !== undefined
      ? options.projectNumber
      : process.env.FIREBASE_PROJECT_NUMBER?.trim() || null;
  const projectId =
    options.projectId !== undefined ? options.projectId : readConfiguredProjectId();

  // Fail closed when neither projectNumber nor projectId is configured
  if (!projectNumber && !projectId) {
    return null;
  }

  if (projectNumber && payload.iss !== `https://firebaseappcheck.googleapis.com/${projectNumber}`) {
    return null;
  }

  const audList = Array.isArray(payload.aud)
    ? payload.aud.filter((item): item is string => typeof item === 'string')
    : typeof payload.aud === 'string'
      ? [payload.aud]
      : [];

  if (audList.length === 0) return null;
  const allowedAudiences = [
    ...(projectNumber ? [`projects/${projectNumber}`] : []),
    ...(projectId ? [`projects/${projectId}`] : []),
  ];
  if (!audList.some((a) => allowedAudiences.includes(a))) {
    return null;
  }

  if (typeof payload.sub !== 'string' || payload.sub.length < 4 || payload.sub.length > 256) {
    return null;
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return null;
  }
  if (typeof payload.iat === 'number' && payload.iat > nowSec + 300) {
    return null;
  }

  let keysByKid =
    options.keysByKid ??
    (await fetchAppCheckJwks(options.nowMs, { fetchImpl: options.fetchImpl }));
  let rawKey = keysByKid[header.kid];
  if (!rawKey && !options.keysByKid) {
    // Handle Firebase App Check signing key rotation with a single forced JWKS refresh
    keysByKid = await fetchAppCheckJwks(options.nowMs, {
      forceRefresh: true,
      fetchImpl: options.fetchImpl,
    });
    rawKey = keysByKid[header.kid];
  }
  if (!rawKey) return null;

  try {
    const publicKey =
      typeof rawKey === 'string'
        ? crypto.createPublicKey(rawKey)
        : crypto.createPublicKey({ key: rawKey, format: 'jwk' });
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signatureBuf = decodeBase64UrlToBuffer(signatureB64);
    const valid = verifier.verify(publicKey, signatureBuf);
    if (!valid) return null;
    return {
      appId: payload.sub,
      issuer: payload.iss,
    };
  } catch {
    return null;
  }
}

export type AppCheckCheckResult =
  | { ok: true; enforced: boolean; appId: string | null }
  | {
      ok: false;
      status: 401;
      code: 'APP_CHECK_REQUIRED' | 'INVALID_APP_CHECK_TOKEN';
      message: string;
      nextStep: string;
    };

export async function validateOptionalAppCheck(params: {
  appCheckHeader: string | undefined;
  enforced?: boolean;
  verifyAppCheck?: (token: string) => Promise<VerifiedAppCheckToken | null>;
}): Promise<AppCheckCheckResult> {
  const {
    appCheckHeader,
    enforced = isAppCheckEnforced(),
    verifyAppCheck = verifyFirebaseAppCheckToken,
  } = params;

  if (!enforced) {
    return { ok: true, enforced: false, appId: null };
  }

  const token = appCheckHeader?.trim();
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: 'APP_CHECK_REQUIRED',
      message: 'App verification token (Firebase App Check) is required for AI requests.',
      nextStep: 'Reload the app or verify Firebase App Check configuration before retrying.',
    };
  }

  try {
    const verified = await verifyAppCheck(token);
    if (!verified) {
      return {
        ok: false,
        status: 401,
        code: 'INVALID_APP_CHECK_TOKEN',
        message: 'App Check token could not be verified or has expired.',
        nextStep: 'Refresh the page and retry your request.',
      };
    }
    return { ok: true, enforced: true, appId: verified.appId };
  } catch {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_APP_CHECK_TOKEN',
      message: 'Unable to verify App Check token right now.',
      nextStep: 'Refresh the page and retry your request.',
    };
  }
}

export function resetAppCheckCacheForTesting(): void {
  cachedJwks = null;
}
