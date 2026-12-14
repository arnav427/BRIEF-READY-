import crypto from 'crypto';
import { describe, expect, it } from 'vitest';
import {
  exportProjectToPortableJson,
  inspectPortableProjectJson,
  MAX_PORTABLE_PROJECT_BYTES,
  portableProjectToAnalysisState,
  runLocalAnalysisPipeline,
  type SavedProject,
} from '../src/engine/core';
import { resolveReviewLinkStateFromDoc } from '../src/firebase/projectStore';
import {
  handleAccountDeleteRequest,
  type AccountDeleteStore,
} from '../src/server/accountDeleteHandler';
import {
  validateOptionalAppCheck,
  verifyFirebaseAppCheckToken,
} from '../src/server/appCheck';
import { handleGetClientReview, handleSubmitClientReview } from '../src/server/clientReviewHandler';
import { TransactionalRateLimiter } from '../src/server/rateLimiter';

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

describe('Review link expiry verification', () => {
  it('flags awaiting review links with past Firestore Timestamp or ISO expiresAt as expired', () => {
    const pastDate = new Date(Date.now() - 60_000);
    const firestoreTimestampMock = { toDate: () => pastDate };

    const expiredState = resolveReviewLinkStateFromDoc({
      status: 'awaiting_client_review',
      revoked: false,
      expiresAt: firestoreTimestampMock,
    });
    expect(expiredState.expired).toBe(true);
    expect(expiredState.status).toBe('expired');

    const activeState = resolveReviewLinkStateFromDoc({
      status: 'awaiting_client_review',
      revoked: false,
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    expect(activeState.expired).toBe(false);
    expect(activeState.status).toBe('awaiting_client_review');

    const approvedPastState = resolveReviewLinkStateFromDoc({
      status: 'approved',
      revoked: false,
      expiresAt: pastDate.toISOString(),
      respondedAt: pastDate.toISOString(),
    });
    expect(approvedPastState.expired).toBe(false);
    expect(approvedPastState.status).toBe('approved');
  });

  it('rejects GET and POST on expired review link tokens with HTTP 410', async () => {
    const token = 'a'.repeat(48);
    const pastIso = new Date(Date.now() - 120_000).toISOString();
    const store = {
      async getByTokenHash(tokenHash: string) {
        return {
          tokenHash,
          status: 'awaiting_client_review' as const,
          revoked: false,
          expiresAt: pastIso,
          respondedAt: null,
          snapshot: {
            requestId: 'req_1',
            projectTitle: 'Clinic Site',
            projectType: 'website' as const,
            version: 1,
            status: 'awaiting_client_review' as const,
            createdAt: pastIso,
            expiresAt: pastIso,
            recipientLabel: 'Client',
            clarityScore: 80,
            readinessStatus: 'Ready for Client Review' as const,
            scopeSummary: 'Summary',
            confirmedRequirements: [],
            deliverables: [],
            scopeChangesSummary: [],
            timelineMilestones: [],
            acceptanceCriteria: [],
            openQuestionsCount: 0,
            disclaimer: 'Note',
          },
        };
      },
      async submitResponse() {
        return { ok: true };
      },
    };

    const getRes = await handleGetClientReview({ token, store });
    expect(getRes.status).toBe(410);
    expect(getRes.body.code).toBe('REVIEW_LINK_EXPIRED');

    const postRes = await handleSubmitClientReview({
      token,
      rawBody: { decision: 'approved', clientName: 'Client Name' },
      clientKey: 'ip:127.0.0.1',
      rateLimiter: new TransactionalRateLimiter(60_000, 10, 50),
      store,
    });
    expect(postRes.status).toBe(410);
    expect(postRes.body.code).toBe('REVIEW_LINK_EXPIRED');
  });
});

describe('Server-side recursive account deletion (/api/account/delete)', () => {
  it('rejects unauthenticated requests with 401', async () => {
    const store: AccountDeleteStore = {
      listUserProjectDocs: async () => [],
      deleteReviewLinks: async () => 0,
      deleteProjectAndSubcollections: async () => 0,
      deleteUserProfileDoc: async () => false,
      deleteAuthAccount: async () => ({ ok: true }),
    };

    const res = await handleAccountDeleteRequest({
      authHeader: undefined,
      clientIp: '127.0.0.1',
      store,
    });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('SIGN_IN_REQUIRED');
  });

  it('cascades deletion across projects, subcollections, reviewLinks, user profile, and Firebase Auth', async () => {
    const deleted: string[] = [];
    const store: AccountDeleteStore = {
      listUserProjectDocs: async () =>
        deleted.includes('project:p1')
          ? []
          : [{ id: 'p1', reviewTokenHashes: ['b'.repeat(64)] }],
      deleteReviewLinks: async ({ tokenHashes }) => {
        deleted.push(...tokenHashes.map((h) => `reviewLink:${h}`));
        return tokenHashes.length;
      },
      deleteProjectAndSubcollections: async ({ projectId }) => {
        deleted.push(`project:${projectId}`);
        return 4;
      },
      deleteUserProfileDoc: async ({ uid }) => {
        deleted.push(`user:${uid}`);
        return true;
      },
      deleteAuthAccount: async () => {
        deleted.push('auth:u_123');
        return { ok: true };
      },
    };

    const res = await handleAccountDeleteRequest({
      authHeader: 'Bearer valid_token',
      clientIp: '127.0.0.1',
      store,
      verifyToken: async () => ({ uid: 'u_123', emailVerified: true }),
    });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.cascade).toEqual({
      projectsDeleted: 1,
      subdocsDeleted: 4,
      reviewLinksDeleted: 1,
      profileDeleted: true,
      authUserDeleted: true,
    });
    expect(deleted).toContain(`reviewLink:${'b'.repeat(64)}`);
    expect(deleted).toContain('project:p1');
    expect(deleted).toContain('user:u_123');
    expect(deleted).toContain('auth:u_123');
  });

  it('propagates REQUIRES_RECENT_LOGIN cleanly when Auth deletion requires fresh sign-in', async () => {
    const store: AccountDeleteStore = {
      listUserProjectDocs: async () => [],
      deleteReviewLinks: async () => 0,
      deleteProjectAndSubcollections: async () => 0,
      deleteUserProfileDoc: async () => true,
      deleteAuthAccount: async () => ({
        ok: false,
        code: 'REQUIRES_RECENT_LOGIN',
        message: 'Re-authenticate required (auth/requires-recent-login).',
      }),
    };

    const res = await handleAccountDeleteRequest({
      authHeader: 'Bearer stale_token',
      clientIp: '127.0.0.1',
      store,
      verifyToken: async () => ({ uid: 'u_123', emailVerified: true }),
    });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('REQUIRES_RECENT_LOGIN');
  });
});

describe('Portable project export & preview-before-import validation', () => {
  it('strips sensitive IDs and tokens on export and converts back safely on validated import', () => {
    const analysis = runLocalAnalysisPipeline({
      originalText: 'Build a 5 page clinic website for $2000 by 2026-12-01.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const savedProject: SavedProject = {
      id: 'proj_secret_123',
      ownerUid: 'uid_secret_456',
      title: 'Clinic Website',
      projectType: 'website',
      status: 'ready_for_review',
      sourceLanguage: 'en',
      outputLanguage: 'en',
      originalText: analysis.originalText,
      requirements: analysis.requirements,
      questions: analysis.questions,
      contradictions: analysis.contradictions,
      naDecisions: [],
      clarityScore: analysis.clarity.score,
      clarityHistory: analysis.clarityHistory,
      reviewRequests: [
        {
          id: 'rev_1',
          projectId: 'proj_secret_123',
          snapshotId: 'snap_1',
          version: 1,
          tokenHash: 'c'.repeat(64),
          shareUrl: 'https://briefready.example/?review=secret_token',
          recipientLabel: 'Client',
          status: 'awaiting_client_review',
          createdAt: '2026-01-01T00:00:00.000Z',
          expiresAt: '2026-01-15T00:00:00.000Z',
        },
      ],
      approvalSnapshots: [],
      manualBriefOverrides: {},
      deliverableChecks: {},
      aiUsed: false,
      version: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    };

    const exported = exportProjectToPortableJson(savedProject);
    const jsonText = JSON.stringify(exported);

    expect(jsonText).not.toContain('uid_secret_456');
    expect(jsonText).not.toContain('proj_secret_123');
    expect(jsonText).not.toContain('secret_token');
    expect(jsonText).not.toContain('reviewRequests');
    expect(jsonText).not.toContain('approvalSnapshots');

    const inspected = inspectPortableProjectJson(jsonText);
    expect(inspected.ok).toBe(true);
    if (inspected.ok) {
      expect(inspected.preview.title).toBe('Clinic Website');
      expect(inspected.preview.requirementsCount).toBe(analysis.requirements.length);
      const restored = portableProjectToAnalysisState(inspected.sanitized);
      expect(restored.originalText).toBe(analysis.originalText);
      expect(restored.reviewRequests).toEqual([]);
    }
  });

  it('rejects files over 2 MB before JSON parsing and rejects invalid schemas', () => {
    const oversized = '{' + ' '.repeat(MAX_PORTABLE_PROJECT_BYTES + 100) + '}';
    const sizeRes = inspectPortableProjectJson(oversized);
    expect(sizeRes.ok).toBe(false);
    if (!sizeRes.ok) {
      expect(sizeRes.code).toBe('FILE_TOO_LARGE');
    }

    const badJsonRes = inspectPortableProjectJson('{bad json');
    expect(badJsonRes.ok).toBe(false);
    if (!badJsonRes.ok) {
      expect(badJsonRes.code).toBe('INVALID_JSON');
    }

    const badSchemaRes = inspectPortableProjectJson(
      JSON.stringify({ format: 'wrong-format', project: {} })
    );
    expect(badSchemaRes.ok).toBe(false);
    if (!badSchemaRes.ok) {
      expect(badSchemaRes.code).toBe('INVALID_SCHEMA');
    }
  });
});

describe('Optional Firebase App Check verification', () => {
  it('acts as a transparent no-op when APP_CHECK_ENFORCED is false', async () => {
    const res = await validateOptionalAppCheck({
      appCheckHeader: undefined,
      enforced: false,
    });
    expect(res).toEqual({ ok: true, enforced: false, appId: null });
  });

  it('requires and verifies a valid RS256 App Check JWT when enforced', async () => {
    const missing = await validateOptionalAppCheck({
      appCheckHeader: undefined,
      enforced: true,
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.code).toBe('APP_CHECK_REQUIRED');
    }

    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
    });
    const publicJwk = publicKey.export({ format: 'jwk' }) as crypto.JsonWebKey;
    const privatePem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();

    const nowMs = Date.UTC(2026, 5, 1, 12, 0, 0);
    const nowSec = Math.floor(nowMs / 1000);
    const jwt = signRs256Jwt({
      header: { alg: 'RS256', kid: 'test-kid-1', typ: 'JWT' },
      payload: {
        iss: 'https://firebaseappcheck.googleapis.com/1234567890',
        aud: ['projects/1234567890', 'projects/briefready-test'],
        sub: '1:1234567890:web:abcdef',
        iat: nowSec - 10,
        exp: nowSec + 3600,
      },
      privateKeyPem: privatePem,
    });

    const verified = await verifyFirebaseAppCheckToken(jwt, {
      projectNumber: '1234567890',
      projectId: 'briefready-test',
      nowMs,
      keysByKid: { 'test-kid-1': publicJwk },
    });
    expect(verified).toEqual({
      appId: '1:1234567890:web:abcdef',
      issuer: 'https://firebaseappcheck.googleapis.com/1234567890',
    });

    const enforcedValid = await validateOptionalAppCheck({
      appCheckHeader: jwt,
      enforced: true,
      verifyAppCheck: async (tok) =>
        verifyFirebaseAppCheckToken(tok, {
          projectNumber: '1234567890',
          projectId: 'briefready-test',
          nowMs,
          keysByKid: { 'test-kid-1': publicJwk },
        }),
    });
    expect(enforcedValid).toEqual({
      ok: true,
      enforced: true,
      appId: '1:1234567890:web:abcdef',
    });
  });
});
