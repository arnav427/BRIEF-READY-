import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const GOOGLE_CERT_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let cachedCerts: CertCache | null = null;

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

async function fetchGooglePublicCerts(nowMs = Date.now()): Promise<Record<string, string>> {
  if (cachedCerts && cachedCerts.expiresAtMs > nowMs) {
    return cachedCerts.certs;
  }
  const res = await fetch(GOOGLE_CERT_URL, {
    method: 'GET',
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    if (cachedCerts) return cachedCerts.certs;
    throw new Error(`CERT_FETCH_FAILED_${res.status}`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const maxAgeMs = parseCacheMaxAgeMs(res.headers.get('cache-control'));
  cachedCerts = {
    certs,
    expiresAtMs: nowMs + maxAgeMs,
  };
  return certs;
}

export interface VerifiedFirebaseToken {
  uid: string;
  emailVerified: boolean;
}

export interface VerifyIdTokenOptions {
  projectId?: string | null;
  nowMs?: number;
  certsByKid?: Record<string, string>;
}

/**
 * Cryptographically verifies a Firebase Auth ID token (RS256) using Google's public
 * Secure Token x509 certificates without requiring IAM permissions.
 */
export async function verifyFirebaseIdToken(
  token: string,
  options: VerifyIdTokenOptions = {}
): Promise<VerifiedFirebaseToken | null> {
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
    auth_time?: unknown;
    email_verified?: unknown;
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

  const projectId = options.projectId ?? readConfiguredProjectId();
  if (!projectId) return null;

  const nowSec = Math.floor((options.nowMs ?? Date.now()) / 1000);
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;

  if (payload.iss !== expectedIssuer || payload.aud !== projectId) {
    return null;
  }
  if (typeof payload.sub !== 'string' || !/^[a-zA-Z0-9_-]{4,128}$/.test(payload.sub)) {
    return null;
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return null;
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    return null;
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) {
    return null;
  }

  const certs = options.certsByKid ?? (await fetchGooglePublicCerts(options.nowMs));
  const pemCert = certs[header.kid];
  if (!pemCert || typeof pemCert !== 'string') {
    return null;
  }

  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signatureBuf = decodeBase64UrlToBuffer(signatureB64);
    const valid = verifier.verify(pemCert, signatureBuf);
    if (!valid) return null;

    return {
      uid: payload.sub,
      emailVerified: Boolean(payload.email_verified),
    };
  } catch {
    return null;
  }
}

export type RequestIdentityResolution =
  | {
      ok: true;
      uid: string | null;
      emailVerified: boolean;
      clientKey: string;
    }
  | {
      ok: false;
      status: 401;
      code: 'INVALID_AUTH_TOKEN';
      message: string;
      nextStep: string;
    };

/**
 * Resolves verified caller identity from `Authorization: Bearer <idToken>`.
 * - Unauthenticated requests (no Authorization header) fall back strictly to IP rate-limit keying.
 * - Any supplied Authorization header MUST verify cleanly, preventing header-spoofing bypasses.
 */
export async function resolveRequestIdentity(params: {
  authHeader: string | undefined;
  clientIp: string;
  verifyToken?: (token: string) => Promise<VerifiedFirebaseToken | null>;
}): Promise<RequestIdentityResolution> {
  const { authHeader, clientIp, verifyToken = verifyFirebaseIdToken } = params;
  const safeIp = clientIp.trim() || 'unknown';

  if (!authHeader || !authHeader.trim()) {
    return {
      ok: true,
      uid: null,
      emailVerified: false,
      clientKey: `ip:${safeIp}`,
    };
  }

  const match = authHeader.trim().match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_AUTH_TOKEN',
      message: 'Malformed authorization header.',
      nextStep: 'Sign in again or omit the authorization header for local analysis.',
    };
  }

  try {
    const verified = await verifyToken(match[1]);
    if (!verified) {
      return {
        ok: false,
        status: 401,
        code: 'INVALID_AUTH_TOKEN',
        message: 'Authentication session expired or token could not be verified.',
        nextStep: 'Refresh your session or sign in again and retry.',
      };
    }
    return {
      ok: true,
      uid: verified.uid,
      emailVerified: verified.emailVerified,
      clientKey: `uid:${verified.uid}`,
    };
  } catch {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_AUTH_TOKEN',
      message: 'Unable to verify authentication token right now.',
      nextStep: 'Sign in again and retry.',
    };
  }
}

export function resetCertCacheForTesting(): void {
  cachedCerts = null;
}
