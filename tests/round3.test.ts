import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  addConversationMessage,
  analyseConversationThread,
  assessChangeImpact,
  buildApprovalSnapshot,
  buildConversationUpdatedBrief,
  buildPublicChangeRequestSnapshot,
  buildScopeAgreementDocument,
  buildScopeAgreementPdfDocument,
  buildStructuredBrief,
  buildUnifiedDecisionTimeline,
  convertThreadDecisionsToRequirements,
  generateOfficialReply,
  createChangeRequestRecord,
  createInitialScopeVersion,
  createNextScopeVersion,
  formatChangeEstimateSummary,
  formatScopeAgreementAsMarkdown,
  NON_BINDING_QUOTE_DISCLAIMER,
  DECISION_EVENT_LABELS,
  detectRequestLanguage,
  detectScopeDrift,
  evaluateProjectReadiness,
  generateReviewToken,
  getClarificationQuestionTemplate,
  getLatestScopeVersion,
  MULTILINGUAL_CAPABILITY_MATRIX,
  parseConversationInput,
  reorderConversationMessage,
  resolveScopeDriftBaseline,
  runLocalAnalysisPipeline,
  runRuleBasedAnalysis,
  sha256HexSync,
  type ConversationMessage,
  type ReviewRequestRecord,
} from '../src/engine/index.ts';
import {
  handleGetClientReview,
  handleSubmitClientReview,
  type ReviewLinkStore,
  type StoredReviewLinkDoc,
} from '../src/server/clientReviewHandler.ts';
import { TransactionalRateLimiter } from '../src/server/rateLimiter.ts';

function createMemoryReviewStore(initialDoc: StoredReviewLinkDoc): ReviewLinkStore {
  let docState: StoredReviewLinkDoc | null = { ...initialDoc };
  let locked = false;

  return {
    async getByTokenHash(tokenHash) {
      if (!docState || docState.tokenHash !== tokenHash) return null;
      return { ...docState };
    },
    async submitResponse({ tokenHash, status, clientName, clientFeedback }) {
      if (!docState || docState.tokenHash !== tokenHash) {
        return { ok: false, errorCode: 404 };
      }
      if (locked || docState.respondedAt != null || docState.status !== 'awaiting_client_review') {
        return { ok: false, errorCode: 409 };
      }
      locked = true;
      const respondedAt = new Date().toISOString();
      docState = {
        ...docState,
        status,
        clientName,
        clientFeedback,
        respondedAt,
      };
      return { ok: true, respondedAt };
    },
  };
}

describe('Round 3 Suite 1: Whole-Thread Conversation Intelligence', () => {
  it('parses email and WhatsApp exports cleanly and warns transparently on unstructured text', () => {
    const emailRaw = `From: Anita <anita@bakery.in>
Date: 2026-06-01T09:00:00Z
Need a 5 page bakery website with contact form.

From: Anita <anita@bakery.in>
Date: 2026-06-02T10:30:00Z
Actually make it 7 pages instead of 5 pages.`;

    const parsedEmail = parseConversationInput(emailRaw, 'email');
    expect(parsedEmail.messages.length).toBe(2);
    expect(parsedEmail.messages[0].sender).toContain('Anita');
    expect(parsedEmail.warnings.length).toBe(0);

    const waRaw = `12/06/2026, 09:15 am - Vikram: Build a 4 screen Flutter app.
12/06/2026, 09:20 am - Studio PM: Confirmed — what is the deadline?`;
    const parsedWa = parseConversationInput(waRaw, 'whatsapp_export');
    expect(parsedWa.messages.length).toBe(2);
    expect(parsedWa.messages[1].role).toBe('team');

    const malformed = parseConversationInput('Just some plain text without email headers', 'email');
    expect(malformed.warnings.length).toBeGreaterThan(0);
    expect(malformed.messages.length).toBe(1);
  });

  it('tracks multi-turn evolution ("5 pages" -> "make it 7 pages" -> "keep homepage separate from other 6 pages") without duplicating active deliverables', () => {
    const msgs: ConversationMessage[] = [
      {
        id: 'm1',
        sender: 'Priya',
        role: 'client',
        timestamp: '2026-06-01T09:00:00.000Z',
        text: 'Build a 5 page clinic website with online booking by 2026-10-15. Budget is $3,000.',
        sourceFormat: 'plain',
        orderIndex: 0,
      },
      {
        id: 'm2',
        sender: 'Priya',
        role: 'client',
        timestamp: '2026-06-02T11:00:00.000Z',
        text: 'Actually make it 7 pages instead of 5 pages.',
        sourceFormat: 'plain',
        orderIndex: 1,
      },
      {
        id: 'm3',
        sender: 'Priya',
        role: 'client',
        timestamp: '2026-06-03T12:00:00.000Z',
        text: 'Also keep the homepage separate from the other 6 pages.',
        sourceFormat: 'plain',
        orderIndex: 2,
      },
    ];

    const thread = analyseConversationThread({
      messages: msgs,
      projectType: 'website',
      preferredLanguage: 'en',
    });

    const brief = buildConversationUpdatedBrief(thread);
    expect(brief.superseded.length).toBeGreaterThanOrEqual(2);
    expect(
      brief.confirmed.some(
        (d) =>
          d.messageId === 'm3' &&
          /separate homepage \+ 6/i.test(d.description) &&
          d.quote.length > 0 &&
          d.start !== null &&
          d.end !== null
      )
    ).toBe(true);

    // Earlier 5 pages decision must be superseded and NOT active alongside 7 pages / separate 6 pages
    const activePageCounts = brief.confirmed.filter(
      (d) => d.category === 'deliverable' && /\b5\s*[- ]?\s*pages?\b/i.test(d.quote)
    );
    expect(activePageCounts.length).toBe(0);

    // Reordering + message projection preserves per-message attribution
    const reordered = reorderConversationMessage(msgs, 'm3', 'up');
    expect(reordered.length).toBe(3);
    const added = addConversationMessage(msgs, {
      sender: 'Priya',
      role: 'client',
      timestamp: '2026-06-04T09:00:00.000Z',
      text: 'Remove online booking from phase 1.',
      sourceFormat: 'plain',
    });
    const threadWithWithdraw = analyseConversationThread({
      messages: added,
      projectType: 'website',
      preferredLanguage: 'en',
    });
    expect(
      threadWithWithdraw.decisions.some((d) => d.evolutionStatus === 'withdrawal')
    ).toBe(true);

    const projected = convertThreadDecisionsToRequirements(thread);
    expect(projected.requirements.every((r) => Boolean(r.messageId && r.messageSender))).toBe(true);
  });

  it('preserves dual-quote cross-message contradictions and resolves earlier ambiguity on later clarification', () => {
    const msgs: ConversationMessage[] = [
      {
        id: 'm_a',
        sender: 'Rohan',
        role: 'client',
        timestamp: '2026-06-01T10:00:00.000Z',
        text: 'Launch website quickly and keep budget around $2000.',
        sourceFormat: 'plain',
        orderIndex: 0,
      },
      {
        id: 'm_b',
        sender: 'Rohan',
        role: 'client',
        timestamp: '2026-06-02T10:00:00.000Z',
        text: 'Exact launch date is 2026-11-10 and fixed budget is $4,500.',
        sourceFormat: 'plain',
        orderIndex: 1,
      },
      {
        id: 'm_c',
        sender: 'Rohan',
        role: 'client',
        timestamp: '2026-06-03T10:00:00.000Z',
        text: 'Confirmed project budget is $2,500 maximum.',
        sourceFormat: 'plain',
        orderIndex: 2,
      },
    ];

    const thread = analyseConversationThread({
      messages: msgs,
      projectType: 'website',
      preferredLanguage: 'en',
    });

    expect(thread.conflicts.length).toBeGreaterThan(0);
    const conflict = thread.conflicts[0];
    expect(conflict.quoteA.length).toBeGreaterThan(0);
    expect(conflict.quoteB.length).toBeGreaterThan(0);
    expect(conflict.messageAId).not.toBe(conflict.messageBId);

    // Earlier ambiguous budget/deadline should be marked clarified/superseded by m_b
    expect(
      thread.decisions.some((d) => d.messageId === 'm_b' && d.evolutionStatus === 'clarification')
    ).toBe(true);

    // Approved baseline protection after approval timestamp
    const postBrief = buildConversationUpdatedBrief(thread, {
      activeApprovedVersion: '1.0',
      approvedAt: '2026-06-02T00:00:00.000Z',
    });
    expect(postBrief.requiresChangeRequestCount).toBeGreaterThan(0);
    expect(postBrief.postApprovalNotice).toContain('Approved Scope v1.0 remains locked');
  });
});

describe('Round 3 Suite 2: Independent Multilingual Scope Intelligence', () => {
  it('detects Hindi Devanagari, Hinglish, Mixed, and unsupported Arabic honestly with accurate capability matrix', () => {
    expect(
      detectRequestLanguage('हमें अपने क्लिनिक के लिए एक वेबसाइट बनवाना है और बुकिंग चाहिए।').detectedLanguage
    ).toBe('hi');

    expect(
      detectRequestLanguage('Mujhe ecommerce website chahiye, Diwali se pehle aur budget baad mein decide karenge.').detectedLanguage
    ).toBe('hinglish');

    expect(
      detectRequestLanguage(
        'We need a mobile app built with React Native before 15 Nov, lekin budget baad mein decide karenge aur payment flow jaldi chahiye.'
      ).detectedLanguage
    ).toBe('mixed');

    const arabicRes = detectRequestLanguage('نريد بناء تطبيق جوال للتجارة الإلكترونية قبل نهاية الشهر.');
    expect(arabicRes.detectedLanguage).toBe('ar');
    expect(arabicRes.ruleCoverage).toBe('unsupported');
    expect(arabicRes.limitationsNotice).toContain('Arabic');

    expect(MULTILINGUAL_CAPABILITY_MATRIX.some((e) => e.code === 'hinglish')).toBe(true);
    expect(MULTILINGUAL_CAPABILITY_MATRIX.some((e) => e.code === 'other')).toBe(true);
  });

  it('extracts independent Hindi Devanagari & Hinglish requests safely classifying festival/hedged/vague phrases strictly as Unclear', () => {
    // Independently authored Hindi Devanagari request
    const hindiText =
      'हमें अपनी बेकरी के लिए एक वेबसाइट और ऑनलाइन ऑर्डरिंग सिस्टम बनवाना है। डिलीवरी दिवाली से पहले चाहिए। लगभग ₹50,000 का बजट है। कंटेंट कौन देगा और डिज़ाइन अच्छा सा होना चाहिए।';
    const hindiOut = runRuleBasedAnalysis(hindiText, 'website', 'en');
    expect(hindiOut.detectedLanguage?.detectedLanguage).toBe('hi');
    expect(
      hindiOut.requirements.some(
        (r) => r.classification === 'confirmed' && r.verification === 'verified'
      )
    ).toBe(true);
    // Relative festival deadline & hedged budget & open ownership & vague design MUST be unclear
    expect(
      hindiOut.requirements.some(
        (r) => r.category === 'deadline' && r.classification === 'unclear'
      )
    ).toBe(true);
    expect(
      hindiOut.requirements.some(
        (r) => r.category === 'budget' && r.classification === 'unclear'
      )
    ).toBe(true);
    expect(
      hindiOut.requirements.some(
        (r) =>
          (r.category === 'content_ownership' || r.category === 'responsibility') &&
          r.classification === 'unclear'
      )
    ).toBe(true);

    // Independently authored Hinglish request testing all specified ambiguous patterns
    const hinglishText =
      'Mujhe clinic website chahiye with WhatsApp ordering. Delivery Diwali se pehle chahiye. Budget baad mein decide karenge, approx budget dekh lenge. Jaldi kar dena, kuch achha sa bana dena. Client ko pasand aana chahiye aur zarurat pade toh changes kar dena.';
    const hinglishOut = runRuleBasedAnalysis(hinglishText, 'website', 'en');
    expect(hinglishOut.detectedLanguage?.detectedLanguage).toBe('hinglish');

    const expectedUnclearSubstrings = [
      'Diwali se pehle',
      'budget baad mein decide karenge',
      'jaldi kar dena',
      'kuch achha sa',
      'pasand aana chahiye',
      'zarurat pade',
    ];
    for (const sub of expectedUnclearSubstrings) {
      const matched = hinglishOut.requirements.find(
        (r) =>
          r.classification === 'unclear' &&
          (r.quote ?? '').toLowerCase().includes(sub.toLowerCase())
      );
      expect(matched).toBeDefined();
    }
    // Verify none of those ambiguous phrases were misclassified as confirmed
    const wronglyConfirmed = hinglishOut.requirements.filter(
      (r) =>
        r.classification === 'confirmed' &&
        expectedUnclearSubstrings.some((s) =>
          (r.quote ?? '').toLowerCase().includes(s.toLowerCase())
        )
    );
    expect(wronglyConfirmed.length).toBe(0);

    // Language-aware clarification question templates
    expect(getClarificationQuestionTemplate('hi', 'budget', 'लगभग ₹50,000')).toContain('बजट');
    expect(getClarificationQuestionTemplate('hinglish', 'targetDate', 'Diwali se pehle')).toContain(
      'calendar'
    );
  });

  it('handles Unicode NFC vs NFD Devanagari nukta offsets without mutating originalText', () => {
    const nfdText = 'हमें अपने फ़ोटो गैलरी पेज के लिए एक वेबसाइट बनवाना है।';
    const nfdDecomposed = nfdText.normalize('NFD');
    const out = runLocalAnalysisPipeline({
      originalText: nfdDecomposed,
      projectType: 'website',
      sourceLanguage: 'hi',
      outputLanguage: 'en',
    });

    expect(out.originalText).toBe(nfdDecomposed);
    const verifiedItems = out.requirements.filter((r) => r.verification === 'verified');
    expect(verifiedItems.length).toBeGreaterThan(0);
    for (const item of verifiedItems) {
      expect(item.start).not.toBeNull();
      expect(item.end).not.toBeNull();
      expect(
        out.originalText.slice(item.start as number, item.end as number).length
      ).toBeGreaterThan(0);
    }
  });
});

describe('Round 3 Suite 3: Versioned Scope Control, 7-Dimension Impact & Atomic Client Approval', () => {
  it('locks immutable v1.0 baseline, prioritizes ScopeVersion over edited drafts, computes 7-dimension impact with zero invented numbers, and handles atomic v1.1 vs rejected CRs', async () => {
    const baseText =
      'Build a 5-page bakery website with Stripe checkout on WordPress. Client provides copy and photos. Delivery by 2026-12-10, budget $3,500, 2 revision rounds.';
    const analysis = runLocalAnalysisPipeline({
      originalText: baseText,
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const v1 = createInitialScopeVersion({
      projectId: 'proj_r3',
      title: 'Artisan Bakery',
      analysis,
      approvedBy: 'Meera (Client)',
      approvedAt: '2026-06-01T10:00:00.000Z',
    });
    expect(v1.version).toBe('1.0');
    expect(v1.immutable).toBe(true);
    expect(v1.scopeHash.length).toBe(64);

    // Mutate local draft requirements — Drift detector MUST still prioritize immutable v1.0
    const mutatedDraftAnalysis = {
      ...analysis,
      scopeVersions: [v1],
      activeApprovedVersion: '1.0',
      requirements: [
        {
          id: 'draft_edited',
          description: 'Completely unrelated edited draft requirement',
          category: 'feature' as const,
          classification: 'confirmed' as const,
          quote: null,
          start: null,
          end: null,
          verification: 'not_applicable' as const,
          userApproved: true,
          source: 'user' as const,
        },
      ],
    };

    const baselineRes = resolveScopeDriftBaseline(mutatedDraftAnalysis);
    expect(baselineRes.isClientApprovedBaseline).toBe(true);
    expect(baselineRes.approvedVersionLabel).toBe('1.0');
    expect(baselineRes.baselineRequirements.some((r) => r.id !== 'draft_edited')).toBe(true);

    const driftMsg = 'Also add a custom loyalty mobile wallet and move launch to next week.';
    const driftItems = detectScopeDrift({
      baselineRequirements: baselineRes.baselineRequirements,
      baselineOriginalText: baseText,
      newMessage: driftMsg,
      projectType: 'website',
    });
    expect(driftItems.length).toBeGreaterThan(0);
    const addedItem = driftItems.find((d) => d.classification === 'new') ?? driftItems[0];
    expect(addedItem.impactAssessment?.dimensions.length).toBe(7);

    // Zero invented prices or calendar dates inside qualitative impact assessment
    const impact = assessChangeImpact({
      classification: 'new',
      proposedDescription: addedItem.description,
      newQuote: addedItem.newQuote,
      baselineRequirements: baselineRes.baselineRequirements,
    });
    expect(impact.dimensions.length).toBe(7);
    expect(impact.hasConcreteCostEstimate).toBe(false);
    expect(impact.hasConcreteTimelineEstimate).toBe(false);
    const budgetDim = impact.dimensions.find((d) => d.dimension === 'budget_cost');
    expect(budgetDim?.summary).toContain('Impact requires estimation and confirmation.');
    expect(budgetDim?.summary).not.toMatch(/\$\d{2,}/);

    // Create Change Request targeting v1.1
    const cr = createChangeRequestRecord({
      projectId: 'proj_r3',
      baseVersion: v1,
      title: addedItem.title,
      proposedChange: addedItem.description,
      driftClassification: addedItem.classification,
      originalQuote: addedItem.newQuote,
      impactAssessment: impact,
      supportingExplanation: 'Requested via post-approval follow-up message.',
      sourceScopeChangeId: addedItem.id,
    });
    expect(cr.baseVersion).toBe('1.0');
    expect(cr.targetProposedVersion).toBe('1.1');

    // Public review link snapshot includes CR comparison & 7-dimension impact with zero PII
    const rawToken = generateReviewToken();
    const tokenHash = sha256HexSync(rawToken);
    const reviewReq: ReviewRequestRecord = {
      id: 'rev_cr_1',
      projectId: 'proj_r3',
      snapshotId: v1.id,
      version: 2,
      tokenHash,
      shareUrl: `https://briefready.test/?review=${rawToken}`,
      recipientLabel: 'Meera',
      status: 'awaiting_client_review',
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86400_000).toISOString(),
      changeRequestId: cr.id,
    };
    const publicSnap = buildPublicChangeRequestSnapshot({
      projectTitle: 'Artisan Bakery',
      baseVersion: v1,
      changeRequest: cr,
      reviewRequest: reviewReq,
      clarityScore: analysis.clarity.score,
    });
    expect(publicSnap.reviewKind).toBe('change_request');
    expect(publicSnap.changeRequest?.impactDimensions.length).toBe(7);
    expect(JSON.stringify(publicSnap)).not.toContain('ownerUid');
    expect(JSON.stringify(publicSnap)).not.toContain('@');

    // Test server review submission + concurrent/replay 409 guard
    const store = createMemoryReviewStore({
      tokenHash,
      status: 'awaiting_client_review',
      revoked: false,
      expiresAt: reviewReq.expiresAt,
      snapshot: publicSnap,
    });
    const limiter = new TransactionalRateLimiter(60_000, 20);

    const fetched = await handleGetClientReview({ token: rawToken, store });
    expect(fetched.status).toBe(200);

    const submit1 = await handleSubmitClientReview({
      token: rawToken,
      rawBody: { decision: 'approved', clientName: 'Meera', feedback: 'Approved for v1.1' },
      clientKey: '127.0.0.1',
      rateLimiter: limiter,
      store,
    });
    expect(submit1.status).toBe(200);

    // Replay must return 409 ALREADY_RESPONDED
    const replay = await handleSubmitClientReview({
      token: rawToken,
      rawBody: { decision: 'approved', clientName: 'Meera' },
      clientKey: '127.0.0.1',
      rateLimiter: limiter,
      store,
    });
    expect(replay.status).toBe(409);

    // Create v1.1 while ensuring v1.0 snapshot remains completely untouched
    const v1SnapshotJson = JSON.stringify(v1);
    const v1_1 = createNextScopeVersion({
      parentVersion: v1,
      changeRequest: cr,
      approvedBy: 'Meera',
    });
    expect(v1_1.version).toBe('1.1');
    expect(v1_1.parentVersionId).toBe(v1.id);
    expect(v1_1.immutable).toBe(true);
    expect(JSON.stringify(v1)).toBe(v1SnapshotJson);

    // Rejected CR preserves active baseline without bumping
    const cr2 = createChangeRequestRecord({
      projectId: 'proj_r3',
      baseVersion: v1_1,
      title: 'Remove blog',
      proposedChange: 'Drop the blog section',
      driftClassification: 'removed',
      originalQuote: 'Drop the blog section',
      supportingExplanation: 'Client requested removing blog section.',
    });
    expect(cr2.targetProposedVersion).toBe('2.0'); // removal bumps major if approved
    const versionsAfterReject = [v1, v1_1];
    expect(getLatestScopeVersion(versionsAfterReject)?.version).toBe('1.1');

    // Unified timeline supports all 20 decision event types
    expect(Object.keys(DECISION_EVENT_LABELS).length).toBe(20);
    const timeline = buildUnifiedDecisionTimeline({
      projectId: 'proj_r3',
      analysis: {
        ...analysis,
        scopeVersions: versionsAfterReject,
        changeRequests: [{ ...cr, status: 'approved', decidedAt: v1_1.approvedAt, decidedBy: 'Meera', resultingVersion: '1.1', resultingVersionId: v1_1.id }],
      },
    });
    expect(timeline.some((e) => e.eventType === 'scope_version_created')).toBe(true);
    expect(timeline.some((e) => e.eventType === 'change_request_approved')).toBe(true);
  });

  it('enforces immutable scopeVersions, bounded changeRequests, and hinglish/mixed validation in firestore.rules', () => {
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
    expect(rules).toContain("'hinglish', 'mixed'");
    expect(rules).toContain('match /conversations/{threadId}');
    expect(rules).toContain('match /scopeVersions/{versionId}');
    expect(rules).toContain('match /changeRequests/{crId}');
    expect(rules).toContain("existing().status in ['draft', 'pending_client_approval']");
    // scopeVersions must forbid update forever
    const svBlock = rules.slice(rules.indexOf('match /scopeVersions/{versionId}'));
    expect(svBlock.slice(0, 1200)).toContain('allow update: if false;');
  });
});

describe('Round 3 Suite 4: Full End-to-End Integration Workflows (English & Hindi/Hinglish)', () => {
  it('completes the full English multi-turn -> brief -> v1.0 lock -> drift -> CR -> atomic v1.1 pipeline', async () => {
    const thread = analyseConversationThread({
      projectType: 'website',
      preferredLanguage: 'en',
      messages: [
        {
          id: 'e1',
          sender: 'Alex',
          role: 'client',
          timestamp: '2026-07-01T09:00:00Z',
          text: 'Build a 5 page SaaS marketing website on Webflow with Stripe billing.',
          sourceFormat: 'email',
          orderIndex: 0,
        },
        {
          id: 'e2',
          sender: 'Alex',
          role: 'client',
          timestamp: '2026-07-02T09:00:00Z',
          text: 'Make it 7 pages instead of 5 pages. Launch by 2026-11-20, budget is $5,000, client provides copy and 2 revision rounds.',
          sourceFormat: 'email',
          orderIndex: 1,
        },
      ],
    });

    const { requirements, questions } = convertThreadDecisionsToRequirements(thread);
    const rawCombined = thread.messages.map((m) => m.text).join('\n');
    const baseAnalysis = runLocalAnalysisPipeline({
      originalText: rawCombined,
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });
    const analysis = {
      ...baseAnalysis,
      requirements: [...baseAnalysis.requirements, ...requirements],
      questions,
      conversationThread: thread,
    };

    const brief = buildStructuredBrief({
      projectType: analysis.projectType,
      requirements: analysis.requirements,
      questions: analysis.questions,
    });
    expect(brief.deliverables.length).toBeGreaterThan(0);

    const v1 = createInitialScopeVersion({
      projectId: 'proj_e2e_en',
      title: 'SaaS Marketing Site',
      analysis,
      approvedBy: 'Alex',
    });
    const drift = detectScopeDrift({
      baselineRequirements: v1.requirements,
      baselineOriginalText: rawCombined,
      newMessage: 'Also add customer SSO login portal.',
      projectType: 'website',
    });
    expect(drift.length).toBeGreaterThan(0);

    const cr = createChangeRequestRecord({
      projectId: 'proj_e2e_en',
      baseVersion: v1,
      title: drift[0].title,
      proposedChange: drift[0].description,
      driftClassification: drift[0].classification,
      originalQuote: drift[0].newQuote,
      supportingExplanation: drift[0].reason,
    });
    const v1_1 = createNextScopeVersion({
      parentVersion: v1,
      changeRequest: cr,
      approvedBy: 'Alex',
    });
    expect(v1_1.version).toBe('1.1');

    const reply = generateOfficialReply({
      analysis,
      projectTitle: 'SaaS Marketing Site',
      channel: 'email',
      purpose: 'acknowledge_and_clarify',
      tone: 'professional',
      templateId: 'scope_change_notification',
      officerName: 'Alex',
      personName: 'Delivery Lead',
      includeQuotedContent: false,
      includeUnclearItems: true,
      includeOpenQuestions: true,
      includeContradictions: true,
      includeConfirmedSummary: true,
    });
    expect(reply.subject.length).toBeGreaterThan(0);
    expect(reply.body.length).toBeGreaterThan(20);
  });

  it('completes the full Hindi/Hinglish multi-turn -> clarification -> baseline -> CR -> v1.1 pipeline', () => {
    const thread = analyseConversationThread({
      projectType: 'website',
      preferredLanguage: 'en',
      messages: [
        {
          id: 'h1',
          sender: 'Kavita',
          role: 'client',
          timestamp: '2026-07-05T10:00:00Z',
          text: 'Hume clinic website chahiye with Razorpay payment gateway. Delivery Diwali se pehle chahiye.',
          sourceFormat: 'whatsapp_export',
          orderIndex: 0,
        },
        {
          id: 'h2',
          sender: 'Kavita',
          role: 'client',
          timestamp: '2026-07-06T12:00:00Z',
          text: 'Exact delivery date 2026-10-25 aur budget ₹65,000 fixed hai. कंटेंट हम खुद देंगे।',
          sourceFormat: 'whatsapp_export',
          orderIndex: 1,
        },
      ],
    });

    const combined = thread.messages.map((m) => m.text).join('\n');
    const analysis = runLocalAnalysisPipeline({
      originalText: combined,
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });
    expect(analysis.detectedLanguage?.detectedLanguage).toBe('mixed');
    expect(
      analysis.requirements.some((r) => r.classification === 'confirmed' && r.verification === 'verified')
    ).toBe(true);

    const readiness = evaluateProjectReadiness({ analysis });
    const snapshot = buildApprovalSnapshot({
      projectId: 'proj_e2e_hi',
      projectTitle: 'Kavita Clinic Portal',
      analysis,
      readiness,
      version: 1,
      confirmedByFreelancer: true,
    });
    expect(snapshot.scopeHash.length).toBe(64);

    const v1 = createInitialScopeVersion({
      projectId: 'proj_e2e_hi',
      title: 'Kavita Clinic Portal',
      analysis,
      approvedBy: 'Kavita',
    });

    const drift = detectScopeDrift({
      baselineRequirements: v1.requirements,
      baselineOriginalText: combined,
      newMessage: 'Also add Hindi and English multi-language patient portal.',
      projectType: 'website',
    });
    expect(drift.length).toBeGreaterThan(0);

    const cr = createChangeRequestRecord({
      projectId: 'proj_e2e_hi',
      baseVersion: v1,
      title: drift[0].title,
      proposedChange: drift[0].description,
      driftClassification: drift[0].classification,
      originalQuote: drift[0].newQuote,
      supportingExplanation: drift[0].reason,
    });
    const v1_1 = createNextScopeVersion({
      parentVersion: v1,
      changeRequest: cr,
      approvedBy: 'Kavita',
    });
    expect(v1_1.version).toBe('1.1');
    expect(v1_1.scopeHash).not.toBe(v1.scopeHash);
  });
});

describe('Thread change tracking', () => {
  it('T1: tracks multi-category updates in one follow-up (budget, quantity, colour) and supersedes earlier values', () => {
    const msgs: ConversationMessage[] = [
      {
        id: 't1_m1',
        sender: 'Ravi',
        role: 'client',
        timestamp: '2026-12-01T09:00:00.000Z',
        text: 'Logo in blue, 3 concepts, budget $500.',
        sourceFormat: 'plain',
        orderIndex: 0,
      },
      {
        id: 't1_m2',
        sender: 'Ravi',
        role: 'client',
        timestamp: '2026-12-01T09:10:00.000Z',
        text: 'Actually make the budget 700, no wait, only 2 concepts and make it green.',
        sourceFormat: 'plain',
        orderIndex: 1,
      },
    ];

    const thread = analyseConversationThread({
      messages: msgs,
      projectType: 'design_branding',
      preferredLanguage: 'en',
    });
    const brief = buildConversationUpdatedBrief(thread);

    // Earlier blue, 3 concepts, $500 are superseded
    expect(brief.superseded.some((d) => /blue/i.test(d.quote))).toBe(true);
    expect(brief.superseded.some((d) => /3\s+concepts/i.test(d.quote))).toBe(true);
    expect(brief.superseded.some((d) => /500/.test(d.quote))).toBe(true);

    // Active confirmed items contain 700, 2 concepts, green
    expect(brief.confirmed.some((d) => /700/.test(d.quote) && d.evolutionStatus === 'modification')).toBe(true);
    expect(brief.confirmed.some((d) => /2\s+concepts/i.test(d.quote) && d.evolutionStatus === 'modification')).toBe(true);
    expect(brief.confirmed.some((d) => /green/i.test(d.quote) && d.evolutionStatus === 'modification')).toBe(true);

    // Old active items must not stay confirmed
    expect(brief.confirmed.some((d) => /\bblue\b/i.test(d.quote))).toBe(false);
    expect(brief.confirmed.some((d) => /3\s+concepts/i.test(d.quote))).toBe(false);
    expect(brief.confirmed.some((d) => /500/.test(d.quote))).toBe(false);
  });

  it('T2: parses WhatsApp [DD/MM/YYYY, HH:MM] and Email "On Tue, Name wrote:" headers and ignores own-speaker messages for client requirements', () => {
    const waParsed = parseConversationInput(
      `[12/12/2026, 10:01] Ravi: Build a 5 page bakery website for $2,000.
[12/12/2026, 10:05] Me: I suggest adding 10 extra screens and $5,000 hosting. What is your target launch date?
[12/12/2026, 10:12] Designer: We can send mockups next week. Do you need Hindi copy?`,
      'whatsapp_export'
    );
    expect(waParsed.messages.length).toBe(3);
    expect(waParsed.messages[0].role).toBe('client');
    expect(waParsed.messages[1].role).toBe('team');
    expect(waParsed.messages[2].role).toBe('team');

    const waThread = analyseConversationThread({
      messages: waParsed.messages,
      projectType: 'website',
      preferredLanguage: 'en',
    });
    // Own-speaker suggestions ($5,000, 10 screens) must NEVER become client requirements
    expect(waThread.decisions.some((d) => /5,000|10\s+extra/i.test(d.quote))).toBe(false);
    // Custom own-speaker name passes cleanly too
    const emailParsed = parseConversationInput(
      `On Tue, Ravi wrote:
Need a WordPress site by 2026-12-20.

On Tue, Ananya wrote:
Sure, I recommend React and $9,000 budget instead. What brand colours do you prefer?`,
      'email',
      'Client',
      ['Ananya']
    );
    expect(emailParsed.messages.length).toBe(2);
    expect(emailParsed.messages[0].sender).toBe('Ravi');
    expect(emailParsed.messages[0].role).toBe('client');
    expect(emailParsed.messages[1].sender).toBe('Ananya');
    expect(emailParsed.messages[1].role).toBe('team');

    const emailThread = analyseConversationThread({
      messages: emailParsed.messages,
      projectType: 'website',
      preferredLanguage: 'en',
      ownSpeakerLabels: ['Ananya'],
    });
    expect(emailThread.decisions.some((d) => /9,000|React/i.test(d.quote))).toBe(false);
    expect(emailThread.openQuestions.some((q) => /brand colours/i.test(q.text))).toBe(true);
  });

  it('T3: preserves unchanged multi-turn page count modification ("5 pages" -> "make it 7 pages") and platform/deadline cues', () => {
    const thread = analyseConversationThread({
      projectType: 'website',
      preferredLanguage: 'en',
      messages: [
        {
          id: 't3_1',
          sender: 'Client',
          role: 'client',
          timestamp: '2026-12-01T09:00:00.000Z',
          text: 'Need 5 pages on WordPress. Launch on 2026-12-10.',
          sourceFormat: 'plain',
          orderIndex: 0,
        },
        {
          id: 't3_2',
          sender: 'Client',
          role: 'client',
          timestamp: '2026-12-01T09:30:00.000Z',
          text: 'Make it 7 pages. Switch to Shopify and push the deadline to 2026-12-28.',
          sourceFormat: 'plain',
          orderIndex: 1,
        },
      ],
    });
    const brief = buildConversationUpdatedBrief(thread);
    expect(brief.superseded.some((d) => /5\s+pages/i.test(d.quote))).toBe(true);
    expect(brief.superseded.some((d) => /WordPress/i.test(d.quote))).toBe(true);
    expect(brief.superseded.some((d) => /2026-12-10/.test(d.quote))).toBe(true);
    expect(brief.confirmed.some((d) => /7\s+pages/i.test(d.quote))).toBe(true);
    expect(brief.confirmed.some((d) => /Shopify/i.test(d.quote))).toBe(true);
    expect(brief.confirmed.some((d) => /2026-12-28/.test(d.quote))).toBe(true);
  });
});

describe('B7: Scope Agreement & Change Estimator', () => {
  it('generates Scope Agreement strictly from locked ScopeVersion and ignores later unapproved draft edits', () => {
    const analysis = runLocalAnalysisPipeline({
      originalText:
        'Build a 5 page clinic website with online booking by 2026-11-30 for ₹60,000. Hosting maybe later.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });

    const v1 = createInitialScopeVersion({
      projectId: 'proj_b7',
      title: 'Clinic Website Scope',
      analysis,
      approvedBy: 'Dr. Nair',
    });

    // Mutate live draft analysis AFTER locking v1.0 without creating an approved v1.1
    analysis.requirements.push({
      id: 'draft_unapproved_item',
      category: 'deliverable',
      classification: 'confirmed',
      description: 'UNAPPROVED DRAFT MOBILE WALLET',
      quote: 'UNAPPROVED DRAFT MOBILE WALLET',
      start: 0,
      end: 10,
      verification: 'verified',
      userApproved: false,
      source: 'rules',
    });

    const crEstimated = createChangeRequestRecord({
      projectId: 'proj_b7',
      baseVersion: v1,
      title: 'Add patient WhatsApp reminders',
      proposedChange: 'Send automated WhatsApp appointment reminders.',
      driftClassification: 'new',
      originalQuote: 'Add patient WhatsApp reminders',
      supportingExplanation: 'Client requested WhatsApp reminder workflow.',
      extraHours: 6,
      hourlyRate: 1500,
      rateCurrency: 'INR',
    });

    const crUnestimated = createChangeRequestRecord({
      projectId: 'proj_b7',
      baseVersion: v1,
      title: 'Add dark mode',
      proposedChange: 'Support dark theme toggle.',
      driftClassification: 'new',
      originalQuote: 'Add dark mode',
      supportingExplanation: 'Client asked for dark theme.',
    });

    const doc = buildScopeAgreementDocument({
      projectTitle: 'Clinic Website Scope',
      scopeVersion: v1,
      changeRequests: [crEstimated, crUnestimated],
    });

    expect(doc.version).toBe('1.0');
    expect(doc.included.length).toBeGreaterThan(0);
    expect(doc.included.every((item, idx) => item.footnote === idx + 1)).toBe(true);
    // Must NEVER leak unapproved draft edits
    expect(doc.included.some((item) => item.description.includes('UNAPPROVED DRAFT MOBILE WALLET'))).toBe(false);
    expect(doc.notIncludedUntilAgreed.length).toBeGreaterThan(0);
    expect(doc.openQuestions.length).toBeGreaterThan(0);

    const md = formatScopeAgreementAsMarkdown(doc);
    expect(md).toContain('## Included');
    expect(md).toContain('## Not included until agreed');
    expect(md).toContain('## Open questions');
    expect(md).toContain('## How changes are handled');
    expect(md).toContain('Quotes were checked by software against the original message.');
    expect(md).not.toContain('UNAPPROVED DRAFT MOBILE WALLET');
    expect(md).toContain('Your estimate: 6 × ₹1500 = ₹9000 — entered by you, not calculated by BriefReady from the project');
    expect(md).toContain('Not estimated');
    expect(md).toContain(NON_BINDING_QUOTE_DISCLAIMER);

    const pdf = buildScopeAgreementPdfDocument({
      projectTitle: 'Clinic Website Scope',
      scopeVersion: v1,
      changeRequests: [crEstimated, crUnestimated],
    });
    expect(pdf.output('arraybuffer').byteLength).toBeGreaterThan(500);
  });

  it('computes Change Estimator summary accurately and defaults missing inputs to Not estimated', () => {
    const est = formatChangeEstimateSummary(6, 1500, 'INR');
    expect(est.isEstimated).toBe(true);
    expect(est.total).toBe(9000);
    expect(est.summary).toBe(
      'Your estimate: 6 × ₹1500 = ₹9000 — entered by you, not calculated by BriefReady from the project'
    );
    expect(est.disclaimer).toBe('This is not a binding quote.');

    const estUsd = formatChangeEstimateSummary(2.5, 80, 'USD');
    expect(estUsd.isEstimated).toBe(true);
    expect(estUsd.total).toBe(200);
    expect(estUsd.summary).toContain('2.5 × $80 = $200');

    const emptyHours = formatChangeEstimateSummary(null, 1500, 'INR');
    expect(emptyHours.isEstimated).toBe(false);
    expect(emptyHours.total).toBeNull();
    expect(emptyHours.summary).toBe('Not estimated');
    expect(emptyHours.disclaimer).toBe('This is not a binding quote.');

    const zeroRate = formatChangeEstimateSummary(4, 0, 'INR');
    expect(zeroRate.isEstimated).toBe(false);
    expect(zeroRate.summary).toBe('Not estimated');
  });
});


