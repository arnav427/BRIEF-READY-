import http from 'http';
import type { AddressInfo } from 'net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server.ts';
import {
  analyseConversationThread,
  assessInputQuality,
  buildScopeAgreementDocument,
  buildStructuredBrief,
  createChangeRequestRecord,
  createInitialScopeVersion,
  createNextScopeVersion,
  detectScopeDrift,
  exportProjectToPortableJson,
  generateReviewToken,
  inspectPortableProjectJson,
  parseConversationInput,
  portableProjectToAnalysisState,
  resolveScopeDriftBaseline,
  runLocalAnalysisPipeline,
  sha256HexSync,
  type AnalysisState,
  type Requirement,
} from '../src/engine/index.ts';
import { buildProjectSyncFingerprint, resolveCloudSyncInfo } from '../src/engine/syncStatus.ts';
import {
  assertApproveChangeRequestPreconditions,
  assertImmutableVersionPreconditions,
  assertRejectChangeRequestPreconditions,
  assertUpdateSavedProjectVersionPreconditions,
  resolveReviewLinkStateFromDoc,
} from '../src/firebase/projectStore.ts';
import enDict from '../src/i18n/en.json';
import hiDict from '../src/i18n/hi.json';
import arDict from '../src/i18n/ar.json';
import {
  handleGetClientReview,
  handleSubmitClientReview,
  type ReviewLinkStore,
  type StoredReviewLinkDoc,
} from '../src/server/clientReviewHandler.ts';
import {
  createOptionalRedisRateLimitBackend,
  TransactionalRateLimiter,
} from '../src/server/rateLimiter.ts';
import { extractPublicReviewRequest } from '../src/utils/analysisStateHelpers.ts';

function createStatefulReviewStore(seedDocs: StoredReviewLinkDoc[]): ReviewLinkStore {
  const docs = new Map<string, StoredReviewLinkDoc>(
    seedDocs.map((d) => [d.tokenHash, structuredClone(d)])
  );
  const locked = new Set<string>();

  return {
    async getByTokenHash(tokenHash) {
      const found = docs.get(tokenHash);
      return found ? structuredClone(found) : null;
    },
    async submitResponse({ tokenHash, status, clientName, clientFeedback }) {
      const found = docs.get(tokenHash);
      if (!found) return { ok: false, errorCode: 404 };
      if (
        locked.has(tokenHash) ||
        found.respondedAt != null ||
        found.status !== 'awaiting_client_review'
      ) {
        return { ok: false, errorCode: 409 };
      }
      locked.add(tokenHash);
      const respondedAt = new Date().toISOString();
      docs.set(tokenHash, {
        ...found,
        status,
        clientName,
        clientFeedback,
        respondedAt,
      });
      return { ok: true, respondedAt };
    },
  };
}

function makeReviewDoc(params: {
  rawToken: string;
  expiresAt: string;
  revoked?: boolean;
  status?: StoredReviewLinkDoc['status'];
}): StoredReviewLinkDoc {
  const tokenHash = sha256HexSync(params.rawToken.toLowerCase());
  return {
    tokenHash,
    status: params.status ?? 'awaiting_client_review',
    revoked: Boolean(params.revoked),
    expiresAt: params.expiresAt,
    respondedAt: null,
    clientName: null,
    clientFeedback: null,
    snapshot: {
      requestId: 'req_1',
      version: 1,
      projectTitle: 'Dental Clinic Website',
      projectType: 'website',
      recipientLabel: 'Clinic Owner',
      readinessStatus: 'Ready for Client Review',
      createdAt: new Date().toISOString(),
      scopeSummary: '5-page clinic site with appointment booking.',
      deliverables: [{ id: 'd1', text: '5-page responsive site' }],
      scopeChangesSummary: [],
      timelineMilestones: [
        { label: 'Target launch', dateLabel: '2026-06-15', category: 'deadline' },
      ],
      acceptanceCriteria: [{ id: 'ac1', text: 'Mobile-friendly appointment form' }],
      confirmedRequirements: [
        {
          id: 'r1',
          description: '5-page responsive site',
          category: 'deliverable',
          quote: 'Need a 5 page website',
          start: 0,
          end: 21,
          verification: 'verified',
          userApproved: false,
        },
      ],
      openQuestionsCount: 0,
      clarityScore: 88,
      disclaimer: 'Snapshot for client review.',
      status: params.status ?? 'awaiting_client_review',
      expiresAt: params.expiresAt,
      respondedAt: null,
      clientName: null,
      clientFeedback: null,
    },
  };
}

describe('Round 3 Reliability Suite (Scenarios 1-12)', () => {
  const validToken = generateReviewToken();
  const expiredToken = generateReviewToken();
  const malformedExpiryToken = generateReviewToken();
  const revokedToken = generateReviewToken();
  const unknownToken = generateReviewToken();

  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    const store = createStatefulReviewStore([
      makeReviewDoc({
        rawToken: validToken,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      }),
      makeReviewDoc({
        rawToken: expiredToken,
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      }),
      makeReviewDoc({
        rawToken: malformedExpiryToken,
        expiresAt: 'not-a-valid-date',
      }),
      makeReviewDoc({
        rawToken: revokedToken,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        revoked: true,
        status: 'revoked',
      }),
    ]);

    const app = createApp({
      reviewLinkStore: store,
      verifyToken: async (token) =>
        token === 'valid-test-id-token'
          ? {
              uid: 'user-test-1',
              email: 'tester@example.com',
              emailVerified: true,
            }
          : null,
      provider: {
        async generateStructuredAnalysis() {
          return JSON.stringify({
            requirements: [
              {
                description: 'Build a 5-page clinic site',
                category: 'deliverable',
                classification: 'confirmed',
                quote: 'Build a 5-page clinic site',
                reason: 'Explicitly requested',
              },
            ],
            questions: [],
          });
        },
      },
      scopeDriftProvider: {
        async compareScope() {
          return JSON.stringify({ changes: [] });
        },
      },
    });

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('Scenario 1: Rejects empty/whitespace submissions cleanly with localized i18n errors across all UI locales', () => {
    for (const dict of [enDict, hiDict, arDict]) {
      expect(dict.input.emptyError.trim().length).toBeGreaterThan(10);
      expect(dict.input.tooLongError.trim().length).toBeGreaterThan(10);
      expect(dict.input.unanalysableError.trim().length).toBeGreaterThan(10);
    }

    const quality = assessInputQuality('   \n\t   ');
    expect(quality.isAnalysable).toBe(false);
    expect(quality.code).toBe('empty');

    const parsedThread = parseConversationInput('   \n  ', 'plain');
    expect(parsedThread.messages).toHaveLength(0);

    const drift = detectScopeDrift({
      baselineRequirements: [],
      baselineOriginalText: '',
      newMessage: '   ',
      projectType: 'website',
    });
    expect(drift).toHaveLength(0);
  });

  it('Scenario 2: Supports max-length multi-byte UTF-8 payloads (8,000 chars) and returns clean 413 PAYLOAD_TOO_LARGE above 160 KB', async () => {
    const hindiUnit = 'हमें अपनी दुकान के लिए 5 पेज की वेबसाइट चाहिए और बजट ₹45000 है। ';
    const hindi8k = hindiUnit.repeat(Math.ceil(8000 / hindiUnit.length)).slice(0, 8000);
    expect(hindi8k.length).toBe(8000);

    const localResult = runLocalAnalysisPipeline({
      originalText: hindi8k,
      projectType: 'website',
      sourceLanguage: 'hi',
      outputLanguage: 'hi',
    });
    expect(localResult.isUnanalysable).toBe(false);
    expect(localResult.requirements.length).toBeGreaterThan(0);

    // 8,000 Hindi UTF-8 chars (~21 KB JSON) must NOT trigger Express 413
    const validRes = await fetch(`${baseUrl}/api/ai-assist`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-test-id-token',
      },
      body: JSON.stringify({
        text: hindi8k,
        projectType: 'website',
        sourceLanguage: 'hi',
        outputLanguage: 'hi',
        consentConfirmed: true,
      }),
    });
    expect(validRes.status).not.toBe(413);

    // Oversized >160 KB payload must return clean 413 JSON without stack trace
    const hugeBody = JSON.stringify({
      text: 'x'.repeat(180_000),
      projectType: 'website',
      consentConfirmed: true,
    });
    const overRes = await fetch(`${baseUrl}/api/ai-assist`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-test-id-token',
      },
      body: hugeBody,
    });
    expect(overRes.status).toBe(413);
    const overJson = (await overRes.json()) as { ok: boolean; code: string; message: string };
    expect(overJson.ok).toBe(false);
    expect(overJson.code).toBe('PAYLOAD_TOO_LARGE');
    expect(overJson.message).toContain('160 KB');
  });

  it('Scenario 3: Flags random/symbols-only/gibberish input as unanalysable with null clarity and zero fabricated gaps while preserving real multilingual briefs', () => {
    const garbageSamples = [
      '!@#$%^&*()_+=-[]{};:\'",.<>/?\\|`~',
      '1234567890 0987654321',
      '🚀✨🔥🚀✨🔥🚀✨🔥',
      'aaaaaaaaaaaaaaaaaaaa',
      'asdfghjkl qwertzuiop zxcvbnm lkjh',
    ];

    for (const sample of garbageSamples) {
      const pipeline = runLocalAnalysisPipeline({
        originalText: sample,
        projectType: 'website',
        sourceLanguage: 'en',
        outputLanguage: 'en',
      });
      expect(pipeline.isUnanalysable).toBe(true);
      expect(pipeline.inputQualityWarning).toBeTruthy();
      expect(pipeline.clarity.score).toBeNull();
      expect(pipeline.requirements).toHaveLength(0);
      expect(pipeline.questions).toHaveLength(0);
      expect(pipeline.risks).toHaveLength(0);
    }

    // Valid English, Hindi, Hinglish, and Arabic briefs must remain analysable
    const realSamples: Array<{ text: string; lang: 'en' | 'hi' | 'hinglish' | 'ar' }> = [
      { text: 'Build a 5 page website with payment gateway by 30 May, budget $2500.', lang: 'en' },
      { text: 'मुझे अपनी बेकरी के लिए वेबसाइट चाहिए, बजट ₹50000 और ऑनलाइन पेमेंट भी।', lang: 'hi' },
      { text: 'Hume bakery website chahiye 5 pages aur Razorpay payment ke saath.', lang: 'hinglish' },
      { text: 'أحتاج موقع إلكتروني من 5 صفحات مع الدفع الإلكتروني.', lang: 'ar' },
    ];
    for (const real of realSamples) {
      const pipeline = runLocalAnalysisPipeline({
        originalText: real.text,
        projectType: 'website',
        sourceLanguage: real.lang,
        outputLanguage: 'en',
      });
      expect(pipeline.isUnanalysable).toBe(false);
    }
  });

  it('Scenario 4 & 9: Blocks duplicate/concurrent approvals atomically at both API and transaction precondition layers', async () => {
    // 1) Public API concurrency race on Express review endpoint
    const [resA, resB] = await Promise.all([
      fetch(`${baseUrl}/api/client-review/${validToken}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'approved', clientName: 'Client A' }),
      }),
      fetch(`${baseUrl}/api/client-review/${validToken}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'changes_requested', clientName: 'Client B' }),
      }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    // 2) Immutable ScopeVersion and ChangeRequest Firestore transaction preconditions
    const baseState = runLocalAnalysisPipeline({
      originalText: 'Build a 5-page website by 2026-06-15 for ₹50,000.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });
    const v1 = createInitialScopeVersion({
      projectId: 'proj_1',
      title: 'Clinic Site',
      analysis: baseState,
      approvedBy: 'Priya',
    });
    const cr = createChangeRequestRecord({
      projectId: 'proj_1',
      baseVersion: v1,
      title: 'Add Booking Calendar',
      proposedChange: 'Also add appointment calendar.',
      driftClassification: 'new',
      originalQuote: 'Also add appointment calendar.',
      supportingExplanation: 'Requested via follow-up email.',
    });
    const v1_1 = createNextScopeVersion({
      parentVersion: v1,
      changeRequest: cr,
      approvedBy: 'Priya',
    });

    // Reject duplicate lock of v1.0
    expect(() =>
      assertImmutableVersionPreconditions({
        projExists: true,
        projOwnerUid: 'owner_1',
        ownerUid: 'owner_1',
        verExists: false,
        existingVersions: [v1],
        activeApprovedVersion: '1.0',
        scopeVersion: v1,
      })
    ).toThrow(/CONFLICT:/);

    // Reject already-decided CR
    expect(() =>
      assertApproveChangeRequestPreconditions({
        projExists: true,
        projOwnerUid: 'owner_1',
        ownerUid: 'owner_1',
        verExists: true,
        crDocStatus: 'approved',
        existingVersions: [v1, v1_1],
        existingCrs: [{ ...cr, status: 'approved' }],
        activeApprovedVersion: '1.1',
        changeRequest: cr,
        nextScopeVersion: v1_1,
      })
    ).toThrow(/CONFLICT:/);
  });

  it('Scenario 5: Enforces optimistic concurrency version checks and deterministic sync fingerprints across refreshes', () => {
    expect(() =>
      assertUpdateSavedProjectVersionPreconditions({
        exists: true,
        docOwnerUid: 'user-1',
        ownerUid: 'user-1',
        currentVersion: 4,
        expectedCurrentVersion: 3,
      })
    ).toThrow(/VERSION_CONFLICT:/);

    expect(() =>
      assertUpdateSavedProjectVersionPreconditions({
        exists: true,
        docOwnerUid: 'user-1',
        ownerUid: 'user-2',
        currentVersion: 4,
        expectedCurrentVersion: 4,
      })
    ).toThrow(/PERMISSION_DENIED:/);

    const analysis = runLocalAnalysisPipeline({
      originalText: 'Build a React dashboard with Stripe billing by 2026-08-01.',
      projectType: 'software',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const fp1 = buildProjectSyncFingerprint({
      rawText: analysis.originalText,
      projectType: 'software',
      sourceLanguage: 'en',
      outputLanguage: 'en',
      analysis,
    });
    const syncSaved = resolveCloudSyncInfo({
      activeProjectId: 'proj_123',
      activeProjectVersion: 2,
      rawText: analysis.originalText,
      analysis,
      currentFingerprint: fp1,
      lastSyncedFingerprint: fp1,
      savingProject: false,
      saveError: null,
    });
    expect(syncSaved.status).toBe('saved');

    const fpEdited = buildProjectSyncFingerprint({
      rawText: analysis.originalText + ' Extra edit',
      projectType: 'software',
      sourceLanguage: 'en',
      outputLanguage: 'en',
      analysis,
    });
    const syncUnsaved = resolveCloudSyncInfo({
      activeProjectId: 'proj_123',
      activeProjectVersion: 2,
      rawText: analysis.originalText + ' Extra edit',
      analysis,
      currentFingerprint: fpEdited,
      lastSyncedFingerprint: fp1,
      savingProject: false,
      saveError: null,
    });
    expect(syncUnsaved.status).toBe('unsaved');
  });

  it('Scenario 6: Enforces cross-account ownership isolation and clears owner identity on portable export', () => {
    expect(() =>
      assertImmutableVersionPreconditions({
        projExists: true,
        projOwnerUid: 'user-A',
        ownerUid: 'user-B',
        verExists: false,
        existingVersions: [],
        scopeVersion: createInitialScopeVersion({
          projectId: 'p1',
          title: 'Private',
          analysis: runLocalAnalysisPipeline({
            originalText: 'Need landing page by 2026-07-01.',
            projectType: 'website',
            sourceLanguage: 'en',
            outputLanguage: 'en',
          }),
          approvedBy: 'Client',
        }),
      })
    ).toThrow(/PERMISSION_DENIED:/);

    const analysis = runLocalAnalysisPipeline({
      originalText: 'Need landing page by 2026-07-01.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });
    const exported = exportProjectToPortableJson({
      id: 'proj_secret',
      ownerUid: 'uid_user_a',
      title: 'Private Project',
      status: 'draft',
      analysis,
    } as unknown as Parameters<typeof exportProjectToPortableJson>[0]);
    const serialized = JSON.stringify(exported);
    expect(serialized).not.toContain('uid_user_a');
    expect(serialized).not.toContain('proj_secret');
  });

  it('Scenario 7: Routes invalid/malformed/revoked/unknown review links to error UI with zero leaked PII', async () => {
    for (const urlCase of [
      { search: '?review=', pathname: '/' },
      { search: '?review=bad!', pathname: '/' },
      { search: '', pathname: '/review/' },
      { search: '', pathname: '/review/not-a-hex-token' },
    ]) {
      const match = extractPublicReviewRequest(urlCase.search, urlCase.pathname);
      expect(match?.present).toBe(true);
    }

    const malformedRes = await fetch(`${baseUrl}/api/client-review/badtoken`);
    expect(malformedRes.status).toBe(400);
    const malformedJson = (await malformedRes.json()) as Record<string, unknown>;
    expect(malformedJson.ok).toBe(false);
    expect(malformedJson.code).toBe('INVALID_REVIEW_TOKEN');
    expect(JSON.stringify(malformedJson)).not.toMatch(/ownerUid|projectId|email|stack/i);

    const revokedRes = await fetch(`${baseUrl}/api/client-review/${revokedToken}`);
    expect(revokedRes.status).toBe(404);

    const unknownRes = await fetch(`${baseUrl}/api/client-review/${unknownToken}`);
    expect(unknownRes.status).toBe(404);
  });

  it('Scenario 8: Fails closed on past or malformed expiresAt on GET, POST, and review link status resolution', async () => {
    // Past expiresAt on GET & POST
    const expGetRes = await fetch(`${baseUrl}/api/client-review/${expiredToken}`);
    expect(expGetRes.status).toBe(410);
    expect((await expGetRes.json()).code).toBe('REVIEW_LINK_EXPIRED');

    const expPostRes = await fetch(`${baseUrl}/api/client-review/${expiredToken}/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approved', clientName: 'Late Client' }),
    });
    expect(expPostRes.status).toBe(410);

    // Malformed expiresAt fails closed
    const badGetRes = await fetch(`${baseUrl}/api/client-review/${malformedExpiryToken}`);
    expect(badGetRes.status).toBe(410);

    // Handler direct unit check with rate limiter
    const store = createStatefulReviewStore([
      makeReviewDoc({ rawToken: validToken, expiresAt: '' }),
    ]);
    const directRes = await handleSubmitClientReview({
      token: validToken,
      rawBody: { decision: 'approved', clientName: 'Client' },
      clientKey: 'ip:127.0.0.1',
      rateLimiter: new TransactionalRateLimiter(60_000, 10),
      store,
    });
    expect(directRes.status).toBe(410);

    // Firestore status resolver fails closed when expiresAt missing or invalid
    expect(
      resolveReviewLinkStateFromDoc({
        status: 'awaiting_client_review',
        revoked: false,
        expiresAt: null,
      }).expired
    ).toBe(true);
    expect(
      resolveReviewLinkStateFromDoc({
        status: 'awaiting_client_review',
        revoked: false,
        expiresAt: 'invalid-ts',
      }).expired
    ).toBe(true);
  });

  it('Scenario 10: Accurately handles Hindi & Hinglish conversations (Devanagari speakers, modifications, withdrawals, reversals, verbatim offsets)', () => {
    const rawChat = `01/05/2026, 10:00 am - राहुल: हमें बेकरी के लिए 5 पेज की वेबसाइट चाहिए। बजट ₹50000 है और ब्लॉग भी जोड़ना है।
01/05/2026, 11:00 am - राहुल: 5 पेज के बदले 7 पेज कर दो और बजट बढ़ाकर ₹75000 कर दो।
01/05/2026, 12:30 pm - टीम: समझ गए, 7 पेज और ₹75000 नोट कर लिया। क्या ब्लॉग अभी भी चाहिए?
01/05/2026, 02:00 pm - राहुल: नहीं, ब्लॉग नहीं चाहिए। डिलीवरी डेट अभी तय नहीं है।`;

    const parsed = parseConversationInput(rawChat, 'whatsapp_export', 'राहुल', ['टीम']);
    expect(parsed.messages).toHaveLength(4);
    expect(parsed.messages[0].sender).toBe('राहुल');
    expect(parsed.messages[2].role).toBe('team');

    const thread = analyseConversationThread({
      title: 'Hindi Bakery Chat',
      messages: parsed.messages,
      projectType: 'website',
      preferredLanguage: 'hi',
      ownSpeakerLabels: ['टीम'],
    });

    // Verbatim UTF-16 offset verification on every message-backed decision
    for (const d of thread.decisions) {
      if (d.start != null && d.end != null && d.quote) {
        const msg = thread.messages.find((m) => m.id === d.messageId);
        expect(msg?.text.slice(d.start, d.end)).toBe(d.quote);
      }
    }

    // Earlier 5-page or ₹50000 turn superseded, latest active page/budget reflects 7 पेज / ₹75000
    expect(thread.decisions.some((d) => d.briefStatus === 'superseded')).toBe(true);
    expect(
      thread.decisions.some(
        (d) => d.briefStatus === 'confirmed' && (d.quote?.includes('7 पेज') || d.quote?.includes('75000'))
      )
    ).toBe(true);

    // Withdrawal ("ब्लॉग नहीं चाहिए") recorded cleanly
    expect(
      thread.decisions.some((d) => d.evolutionStatus === 'withdrawal' || d.polarity === 'exclude')
    ).toBe(true);

    // Unresolved uncertainty ("अभी तय नहीं") classified as unclear, never confirmed
    expect(
      thread.decisions.some(
        (d) =>
          d.briefStatus === 'unclear' &&
          (d.quote?.includes('तय नहीं') || d.description.toLowerCase().includes('unclear'))
      )
    ).toBe(true);
  });

  it('Scenario 11: Rejecting a Change Request keeps the locked ScopeVersion baseline untouched while preserving rejection history', () => {
    const initialState: AnalysisState = runLocalAnalysisPipeline({
      originalText: 'Build a 5-page bakery site with online menu by 2026-06-20. Budget ₹40,000.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const v1 = createInitialScopeVersion({
      projectId: 'proj_r11',
      title: 'Bakery Site',
      analysis: initialState,
      approvedBy: 'Meera',
    });
    const cr = createChangeRequestRecord({
      projectId: 'proj_r11',
      baseVersion: v1,
      title: 'Add loyalty points wallet',
      proposedChange: 'Also add customer loyalty wallet points.',
      driftClassification: 'new',
      originalQuote: 'Also add customer loyalty wallet points.',
      supportingExplanation: 'Out of v1.0 launch scope.',
    });

    // Reject CR precondition succeeds cleanly
    expect(() =>
      assertRejectChangeRequestPreconditions({
        projExists: true,
        projOwnerUid: 'owner_1',
        ownerUid: 'owner_1',
        crDocStatus: cr.status,
        existingCrs: [cr],
        changeRequestId: cr.id,
      })
    ).not.toThrow();

    const rejectedCr = {
      ...cr,
      status: 'rejected' as const,
      decidedAt: new Date().toISOString(),
      decidedBy: 'Meera',
      clientFeedback: 'Defer loyalty wallet to phase 2.',
    };

    // Baseline v1.0 remains the active reference for Scope Drift and Scope Agreement
    const stateWithRejectedCr: AnalysisState = {
      ...initialState,
      scopeVersions: [v1],
      changeRequests: [rejectedCr],
      activeApprovedVersion: '1.0',
    };
    const resolved = resolveScopeDriftBaseline(stateWithRejectedCr);
    expect(resolved.isClientApprovedBaseline).toBe(true);
    expect(resolved.approvedVersionLabel).toBe('1.0');
    expect(resolved.baselineRequirements.map((r: Requirement) => r.description)).toEqual(
      v1.requirements.map((r) => r.description)
    );

    const agreement = buildScopeAgreementDocument({
      projectTitle: 'Bakery Site',
      scopeVersion: v1,
      changeRequests: [rejectedCr],
    });
    expect(agreement.version).toBe('1.0');
    expect(agreement.changesHandling).toHaveLength(1);
    expect(agreement.changesHandling[0].status).toBe('rejected');
  });

  it('Scenario 12: Portable export/import preserves scopeVersions, changeRequests, and conversationThread while blocking prototype pollution & stripping PII/secrets', () => {
    const base = runLocalAnalysisPipeline({
      originalText: 'Need 5-page portfolio website by 2026-07-10. Budget $1,800.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });
    const v1 = createInitialScopeVersion({
      projectId: 'proj_live_99',
      title: 'Portfolio Site',
      analysis: base,
      approvedBy: 'Jordan',
    });
    const cr = createChangeRequestRecord({
      projectId: 'proj_live_99',
      baseVersion: v1,
      title: 'Add newsletter form',
      proposedChange: 'Add Mailchimp newsletter signup.',
      driftClassification: 'new',
      originalQuote: 'Add Mailchimp newsletter signup.',
      supportingExplanation: 'Lead capture request',
    });
    const thread = analyseConversationThread({
      title: 'Portfolio Chat',
      messages: [
        {
          id: 'm1',
          sender: 'Jordan',
          role: 'client',
          timestamp: '2026-05-01T10:00:00Z',
          text: 'Need 5-page portfolio website by 2026-07-10.',
          sourceFormat: 'plain',
          orderIndex: 0,
        },
      ],
      projectType: 'website',
      preferredLanguage: 'en',
    });

    const fullAnalysis: AnalysisState = {
      ...base,
      scopeVersions: [v1],
      changeRequests: [
        {
          ...cr,
          reviewTokenHash: 'a'.repeat(64),
          shareUrl: 'https://example.com/?review=' + 'b'.repeat(48),
          recipientLabel: 'jordan@secret-client.com',
        },
      ],
      activeApprovedVersion: '1.0',
      conversationThread: { ...thread, projectId: 'proj_live_99' },
      changeLog: [
        {
          id: 'log_1',
          timestamp: '2026-05-01T10:05:00Z',
          action: 'Locked v1.0',
          field: 'scopeVersions',
          previousValue: 'Draft',
          newValue: '1.0',
        },
      ],
    };

    const exported = exportProjectToPortableJson({
      id: 'proj_live_99',
      ownerUid: 'owner_uid_secret',
      title: 'Portfolio Site',
      status: 'scope_confirmed',
      analysis: fullAnalysis,
    } as unknown as Parameters<typeof exportProjectToPortableJson>[0]);

    const jsonStr = JSON.stringify(exported);
    expect(jsonStr).not.toContain('owner_uid_secret');
    expect(jsonStr).not.toContain('jordan@secret-client.com');
    expect(jsonStr).not.toContain('a'.repeat(64));

    const inspected = inspectPortableProjectJson(jsonStr);
    expect(inspected.ok).toBe(true);
    if (inspected.ok) {
      expect(inspected.preview.scopeVersionsCount).toBe(1);
      expect(inspected.preview.changeRequestsCount).toBe(1);
      expect(inspected.preview.conversationMessagesCount).toBe(1);

      const restored = portableProjectToAnalysisState(inspected.sanitized);
      expect(restored.scopeVersions).toHaveLength(1);
      expect(restored.scopeVersions?.[0].projectId).toBe('local');
      expect(restored.changeRequests).toHaveLength(1);
      expect(restored.changeRequests?.[0].reviewTokenHash).toBeNull();
      expect(restored.changeRequests?.[0].shareUrl).toBeNull();
      expect(restored.activeApprovedVersion).toBe('1.0');
      expect(restored.conversationThread?.messages).toHaveLength(1);
      expect(restored.conversationThread?.projectId).toBeNull();
      expect(restored.changeLog).toHaveLength(1);
    }

    // Prototype pollution JSON must be rejected cleanly
    const pollutedJson = '{"format":"briefready-project-v1","__proto__":{"polluted":true}}';
    const pollutedRes = inspectPortableProjectJson(pollutedJson);
    expect(pollutedRes.ok).toBe(false);

    // Ensure structured brief helper works on restored analysis state
    if (inspected.ok) {
      const restored = portableProjectToAnalysisState(inspected.sanitized);
      const brief = buildStructuredBrief({
        projectType: restored.projectType,
        requirements: restored.requirements,
        questions: restored.questions,
        manualOverrides: restored.manualBriefOverrides,
      });
      expect(brief.overview.length).toBeGreaterThan(0);
    }
  });

  it('Scenario 13: Distributed Redis rate limiter enforces limits and falls back to in-process limiter on HTTP/command/network failures', async () => {
    const prevUrl = process.env.RATE_LIMIT_REDIS_REST_URL;
    const prevTok = process.env.RATE_LIMIT_REDIS_REST_TOKEN;
    const prevFetch = globalThis.fetch;

    try {
      delete process.env.RATE_LIMIT_REDIS_REST_URL;
      delete process.env.RATE_LIMIT_REDIS_REST_TOKEN;
      expect(createOptionalRedisRateLimitBackend()).toBeUndefined();

      process.env.RATE_LIMIT_REDIS_REST_URL = 'not-a-valid-url';
      process.env.RATE_LIMIT_REDIS_REST_TOKEN = 'secret-token';
      expect(createOptionalRedisRateLimitBackend()).toBeUndefined();

      process.env.RATE_LIMIT_REDIS_REST_URL = 'https://redis.example.test';
      let mode: 'ok' | 'http_error' | 'cmd_error' | 'network_throw' = 'ok';
      const counters = new Map<string, number>();

      globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
        if (mode === 'network_throw') {
          throw new Error('ECONNREFUSED');
        }
        if (mode === 'http_error') {
          return new Response('Internal Server Error', { status: 500 });
        }
        const commands = JSON.parse(String(init?.body ?? '[]')) as unknown[][];
        if (mode === 'cmd_error') {
          return new Response(
            JSON.stringify(commands.map(() => ({ error: 'ERR NOPERM' }))),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        const results = commands.map((cmd) => {
          if (cmd[0] === 'INCR') {
            const k = String(cmd[1]);
            const next = (counters.get(k) ?? 0) + 1;
            counters.set(k, next);
            return { result: next };
          }
          return { result: 1 };
        });
        return new Response(JSON.stringify(results), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      const backend = createOptionalRedisRateLimitBackend();
      expect(backend).toBeDefined();

      const limiter = new TransactionalRateLimiter(60_000, 2, 10, backend);
      const r1 = await limiter.consumeAsync('uid:alice', 1_000_000);
      const r2 = await limiter.consumeAsync('uid:alice', 1_000_000);
      const r3 = await limiter.consumeAsync('uid:alice', 1_000_000);
      expect(r1.allowed).toBe(true);
      expect(r1.remaining).toBe(1);
      expect(r2.allowed).toBe(true);
      expect(r2.remaining).toBe(0);
      expect(r3.allowed).toBe(false);
      expect(r3.limitReason).toBe('minute_window');
      expect(r3.retryAfterSeconds).toBeGreaterThanOrEqual(1);

      // Failure modes (HTTP 500, Upstash command error inside HTTP 200, network throw) must fall back to in-process limiter cleanly
      mode = 'cmd_error';
      const fallback1 = await limiter.consumeAsync('uid:bob', 1_000_000);
      expect(fallback1.allowed).toBe(true);
      mode = 'http_error';
      const fallback2 = await limiter.consumeAsync('uid:bob', 1_000_000);
      expect(fallback2.allowed).toBe(true);
      mode = 'network_throw';
      const fallback3 = await limiter.consumeAsync('uid:bob', 1_000_000);
      expect(fallback3.allowed).toBe(false);
    } finally {
      globalThis.fetch = prevFetch;
      if (prevUrl === undefined) delete process.env.RATE_LIMIT_REDIS_REST_URL;
      else process.env.RATE_LIMIT_REDIS_REST_URL = prevUrl;
      if (prevTok === undefined) delete process.env.RATE_LIMIT_REDIS_REST_TOKEN;
      else process.env.RATE_LIMIT_REDIS_REST_TOKEN = prevTok;
    }
  });

  it('Scenario 14: Aligns input quality, social greetings, and extraction across main pipeline, scope drift, and conversation intelligence', () => {
    const base = runLocalAnalysisPipeline({
      originalText: 'Build a 5-page clinic website with online booking by 2026-07-01. Budget $2,000.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    // 1. Noise / gibberish produces 0 drift items and 0 thread items (consistent with isUnanalysable)
    for (const noise of ['!@#$%^&*()', 'asdfghjkl qwertzuiop']) {
      expect(
        detectScopeDrift({
          baselineRequirements: base.requirements,
          baselineOriginalText: base.originalText,
          newMessage: noise,
          projectType: 'website',
        })
      ).toHaveLength(0);

      const noiseThread = analyseConversationThread({
        title: 'Noise Check',
        messages: [
          {
            id: 'm_noise',
            sender: 'Client',
            role: 'client',
            timestamp: '2026-05-01T10:00:00Z',
            text: noise,
            sourceFormat: 'plain',
            orderIndex: 0,
          },
        ],
        projectType: 'website',
      });
      expect(noiseThread.decisions).toHaveLength(0);
      expect(noiseThread.openQuestions).toHaveLength(0);
    }

    // 2. Social courtesy greetings/closings do not produce fake vague terms or fake new scope additions
    const greetingOnly = 'Good morning! Sounds good, talk soon. Nice talking to you.';
    const greetingAnalysis = runLocalAnalysisPipeline({
      originalText: greetingOnly,
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });
    expect(greetingAnalysis.requirements.filter((r) => r.classification === 'unclear')).toHaveLength(0);
    expect(
      detectScopeDrift({
        baselineRequirements: base.requirements,
        baselineOriginalText: base.originalText,
        newMessage: greetingOnly,
        projectType: 'website',
      })
    ).toHaveLength(0);

    // 3. Mixed greeting + real addition still extracts the real change cleanly
    const mixedFollowup = detectScopeDrift({
      baselineRequirements: base.requirements,
      baselineOriginalText: base.originalText,
      newMessage: 'Good morning! Also add Razorpay payments and make the checkout modern.',
      projectType: 'website',
    });
    expect(mixedFollowup.some((c) => /razorpay/i.test(c.newQuote ?? c.title))).toBe(true);
    expect(mixedFollowup.some((c) => /modern/i.test(c.newQuote ?? ''))).toBe(true);

    // 4. Standalone currency follow-up in a thread still resolves budget cleanly
    const currencyReplyThread = analyseConversationThread({
      title: 'Budget Followup',
      messages: [
        {
          id: 'm1',
          sender: 'Team',
          role: 'team',
          timestamp: '2026-05-01T10:00:00Z',
          text: 'What budget range did you have in mind?',
          sourceFormat: 'plain',
          orderIndex: 0,
        },
        {
          id: 'm2',
          sender: 'Client',
          role: 'client',
          timestamp: '2026-05-01T10:05:00Z',
          text: '₹50000',
          sourceFormat: 'plain',
          orderIndex: 1,
        },
      ],
      projectType: 'website',
    });
    expect(currencyReplyThread.decisions.some((d) => d.category === 'budget')).toBe(true);
  });
});
