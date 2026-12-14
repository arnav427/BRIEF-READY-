import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { sha256HexSync } from '../engine/hash.ts';
import type { PublicReviewSnapshot, ReviewApprovalStatus } from '../engine/types.ts';
import type { TransactionalRateLimiter } from './rateLimiter.ts';

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId?: string;
}

export interface StoredReviewLinkDoc {
  tokenHash: string;
  status: ReviewApprovalStatus;
  revoked: boolean;
  expiresAt: string;
  respondedAt?: string | null;
  clientName?: string | null;
  clientFeedback?: string | null;
  snapshot: PublicReviewSnapshot;
  updateTime?: string;
}

export interface ReviewLinkStore {
  getByTokenHash(tokenHash: string): Promise<StoredReviewLinkDoc | null>;
  submitResponse(params: {
    tokenHash: string;
    status: 'approved' | 'changes_requested';
    clientName: string;
    clientFeedback: string | null;
    expectedUpdateTime?: string;
  }): Promise<{ ok: boolean; respondedAt?: string; errorCode?: number }>;
}

const ClientReviewResponseSchema = z
  .object({
    decision: z.enum(['approved', 'changes_requested']),
    clientName: z.string().trim().min(1).max(120),
    feedback: z.string().trim().max(2000).optional(),
  })
  .strict();

function loadFirebaseConfig(): FirebaseAppletConfig | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as FirebaseAppletConfig;
    if (
      !raw.projectId ||
      !raw.apiKey ||
      raw.projectId === 'remixed-project-id'
    ) {
      return null;
    }
    return raw;
  } catch {
    return null;
  }
}

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

function decodeFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue.values ?? []).map((item) => decodeFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields ?? {})) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

export function createFirestoreRestReviewLinkStore(): ReviewLinkStore {
  const config = loadFirebaseConfig();

  return {
    async getByTokenHash(tokenHash: string): Promise<StoredReviewLinkDoc | null> {
      if (!config) return null;
      const databaseId = config.firestoreDatabaseId || '(default)';
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(config.projectId)}/databases/${encodeURIComponent(databaseId)}/documents/reviewLinks/${encodeURIComponent(tokenHash)}?key=${encodeURIComponent(config.apiKey)}`;

      const res = await fetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 404 || res.status === 403) {
        return null;
      }
      if (!res.ok) {
        throw new Error(`Firestore REST get failed (${res.status})`);
      }

      const json = (await res.json()) as {
        fields?: Record<string, FirestoreValue>;
        updateTime?: string;
      };
      const fields = json.fields ?? {};
      const snapshotRaw = decodeFirestoreValue(fields.snapshot) as PublicReviewSnapshot | undefined;
      if (!snapshotRaw) return null;

      return {
        tokenHash: String(decodeFirestoreValue(fields.tokenHash) ?? tokenHash),
        status: String(
          decodeFirestoreValue(fields.status) ?? 'awaiting_client_review'
        ) as ReviewApprovalStatus,
        revoked: Boolean(decodeFirestoreValue(fields.revoked)),
        expiresAt: String(decodeFirestoreValue(fields.expiresAt) ?? ''),
        respondedAt: (decodeFirestoreValue(fields.respondedAt) as string | null) ?? null,
        clientName: (decodeFirestoreValue(fields.clientName) as string | null) ?? null,
        clientFeedback: (decodeFirestoreValue(fields.clientFeedback) as string | null) ?? null,
        snapshot: snapshotRaw,
        updateTime: json.updateTime,
      };
    },

    async submitResponse({ tokenHash, status, clientName, clientFeedback, expectedUpdateTime }) {
      if (!config) {
        return { ok: false, errorCode: 503 };
      }
      const databaseId = config.firestoreDatabaseId || '(default)';
      const docName = `projects/${config.projectId}/databases/${databaseId}/documents/reviewLinks/${tokenHash}`;
      const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(config.projectId)}/databases/${encodeURIComponent(databaseId)}/documents:commit?key=${encodeURIComponent(config.apiKey)}`;

      const body = {
        writes: [
          {
            currentDocument: expectedUpdateTime
              ? { updateTime: expectedUpdateTime }
              : { exists: true },
            update: {
              name: docName,
              fields: {
                status: { stringValue: status },
                clientName: { stringValue: clientName },
                clientFeedback: clientFeedback
                  ? { stringValue: clientFeedback }
                  : { nullValue: null },
              },
            },
            updateMask: {
              fieldPaths: ['status', 'clientName', 'clientFeedback'],
            },
            updateTransforms: [
              {
                fieldPath: 'respondedAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
          },
        ],
      };

      const res = await fetch(commitUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      });

      if (!res.ok) {
        return { ok: false, errorCode: res.status };
      }

      return {
        ok: true,
        respondedAt: new Date().toISOString(),
      };
    },
  };
}

function isValidRawToken(token: unknown): token is string {
  return typeof token === 'string' && /^[a-f0-9]{24,128}$/i.test(token.trim());
}

export async function handleGetClientReview(params: {
  token: string;
  store: ReviewLinkStore;
  nowMs?: number;
  clientKey?: string;
  readRateLimiter?: TransactionalRateLimiter;
}): Promise<{ status: number; headers?: Record<string, string>; body: Record<string, unknown> }> {
  const { token, store, nowMs = Date.now(), clientKey, readRateLimiter } = params;
  if (readRateLimiter && clientKey) {
    const readLimit = await readRateLimiter.consumeAsync(`review_read:${clientKey}`, nowMs);
    if (!readLimit.allowed) {
      const waitSec = Math.max(
        1,
        readLimit.retryAfterSeconds || Math.ceil((readLimit.resetAtMs - nowMs) / 1000)
      );
      return {
        status: 429,
        headers: { 'Retry-After': String(waitSec) },
        body: {
          ok: false,
          code: 'RATE_LIMITED',
          message: `Too many review lookup requests. Wait ${waitSec}s.`,
        },
      };
    }
  }
  if (!isValidRawToken(token)) {
    return {
      status: 400,
      body: {
        ok: false,
        code: 'INVALID_REVIEW_TOKEN',
        message: 'The client review link token is invalid.',
      },
    };
  }

  try {
    const tokenHash = sha256HexSync(token.trim().toLowerCase());
    const doc = await store.getByTokenHash(tokenHash);
    if (!doc || doc.revoked || doc.status === 'revoked') {
      return {
        status: 404,
        body: {
          ok: false,
          code: 'REVIEW_LINK_NOT_FOUND',
          message: 'This client review link is invalid, unavailable, or has been revoked.',
        },
      };
    }

    const expMs = doc.expiresAt ? new Date(doc.expiresAt).getTime() : Number.NaN;
    if (!Number.isFinite(expMs) || expMs <= nowMs) {
      return {
        status: 410,
        body: {
          ok: false,
          code: 'REVIEW_LINK_EXPIRED',
          message: 'This client review link has expired. Ask the project owner for a fresh review link.',
        },
      };
    }

    // Strictly return only the sanitized PublicReviewSnapshot (zero ownerUid/email/projectId)
    const sanitized: PublicReviewSnapshot = {
      ...doc.snapshot,
      status: doc.status,
      expiresAt: doc.expiresAt,
      respondedAt: doc.respondedAt ?? doc.snapshot.respondedAt ?? null,
      clientName: doc.clientName ?? doc.snapshot.clientName ?? null,
      clientFeedback: doc.clientFeedback ?? doc.snapshot.clientFeedback ?? null,
    };

    return {
      status: 200,
      body: {
        ok: true,
        review: sanitized,
      },
    };
  } catch {
    return {
      status: 500,
      body: {
        ok: false,
        code: 'REVIEW_FETCH_FAILED',
        message: 'Could not load this client review right now.',
      },
    };
  }
}

export async function handleSubmitClientReview(params: {
  token: string;
  rawBody: unknown;
  clientKey: string;
  rateLimiter: TransactionalRateLimiter;
  store: ReviewLinkStore;
  nowMs?: number;
}): Promise<{ status: number; headers?: Record<string, string>; body: Record<string, unknown> }> {
  const { token, rawBody, clientKey, rateLimiter, store, nowMs = Date.now() } = params;

  if (!isValidRawToken(token)) {
    return {
      status: 400,
      body: {
        ok: false,
        code: 'INVALID_REVIEW_TOKEN',
        message: 'Invalid review link token.',
      },
    };
  }

  const parsed = ClientReviewResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: 'Please provide your name and choose either Approve or Request Changes.',
      },
    };
  }

  const limitCheck = await rateLimiter.consumeAsync(`review_submit:${clientKey}`, nowMs);
  if (!limitCheck.allowed) {
    const waitSec = Math.max(
      1,
      limitCheck.retryAfterSeconds || Math.ceil((limitCheck.resetAtMs - nowMs) / 1000)
    );
    return {
      status: 429,
      headers: { 'Retry-After': String(waitSec) },
      body: {
        ok: false,
        code: 'RATE_LIMITED',
        message: `Too many review submissions. Wait ${waitSec}s.`,
      },
    };
  }

  try {
    const tokenHash = sha256HexSync(token.trim().toLowerCase());
    const existing = await store.getByTokenHash(tokenHash);

    if (!existing || existing.revoked || existing.status === 'revoked') {
      return {
        status: 404,
        body: {
          ok: false,
          code: 'REVIEW_LINK_NOT_FOUND',
          message: 'This client review link is unavailable or revoked.',
        },
      };
    }

    const expMs = existing.expiresAt ? new Date(existing.expiresAt).getTime() : Number.NaN;
    if (!Number.isFinite(expMs) || expMs <= nowMs) {
      return {
        status: 410,
        body: {
          ok: false,
          code: 'REVIEW_LINK_EXPIRED',
          message: 'This client review link has expired.',
        },
      };
    }

    if (existing.status !== 'awaiting_client_review' || existing.respondedAt != null) {
      return {
        status: 409,
        body: {
          ok: false,
          code: 'ALREADY_RESPONDED',
          message: 'A client decision has already been recorded for this review link.',
        },
      };
    }

    const result = await store.submitResponse({
      tokenHash,
      status: parsed.data.decision,
      clientName: parsed.data.clientName,
      clientFeedback: parsed.data.feedback?.trim() || null,
      expectedUpdateTime: existing.updateTime,
    });

    if (!result.ok) {
      const isConflict =
        result.errorCode === 400 ||
        result.errorCode === 403 ||
        result.errorCode === 409 ||
        result.errorCode === 412;
      return {
        status: isConflict ? 409 : 502,
        body: {
          ok: false,
          code: isConflict ? 'ALREADY_RESPONDED' : 'REVIEW_SUBMIT_REJECTED',
          message:
            'Unable to record approval response. The link may have expired or already been submitted.',
        },
      };
    }

    const updatedSnapshot: PublicReviewSnapshot = {
      ...existing.snapshot,
      status: parsed.data.decision,
      respondedAt: result.respondedAt ?? new Date(nowMs).toISOString(),
      clientName: parsed.data.clientName,
      clientFeedback: parsed.data.feedback?.trim() || null,
    };

    return {
      status: 200,
      body: {
        ok: true,
        review: updatedSnapshot,
      },
    };
  } catch {
    return {
      status: 500,
      body: {
        ok: false,
        code: 'REVIEW_SUBMIT_FAILED',
        message: 'Unexpected server error while recording your review decision.',
      },
    };
  }
}
