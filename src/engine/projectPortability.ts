import { z } from 'zod';
import { calculateClarityScore } from './clarity';
import { buildActiveRisks } from './radar';
import type {
  AnalysisLanguage,
  AnalysisState,
  BriefSections,
  Category,
  ChangeLogEntry,
  ChangeRequestRecord,
  Classification,
  ConversationThread,
  CoreDecision,
  ExpectedAnswerType,
  Priority,
  ProjectStatus,
  ProjectType,
  Question,
  Requirement,
  SavedProject,
  ScopeVersion,
  SupportedUiLanguage,
  Verification,
} from './types';

export const MAX_PORTABLE_PROJECT_BYTES = 2 * 1024 * 1024; // 2 MB strict pre-parse cap
export const PORTABLE_FORMAT_ID = 'briefready-project-v1' as const;

export const SENSITIVE_PORTABLE_FIELDS = [
  'id',
  'ownerUid',
  'userId',
  'reviewRequests',
  'reviewTokenHash',
  'shareUrl',
  'approvalSnapshots',
  'recipientLabel',
  'email',
  'clientEmail',
  'clientName',
  'idToken',
  'apiKey',
  'authorization',
  'accessToken',
  'secret',
] as const;

const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function hasPrototypePollutionKey(value: unknown, depth = 0): boolean {
  if (depth > 25 || !value || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasPrototypePollutionKey(item, depth + 1));
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (FORBIDDEN_PROTO_KEYS.has(key)) return true;
    if (hasPrototypePollutionKey(obj[key], depth + 1)) return true;
  }
  return false;
}

const PortableRequirementSchema = z
  .object({
    id: z.string().min(1).max(128),
    description: z.string().min(1).max(600),
    translatedDescription: z.string().max(600).optional(),
    category: z.string().min(1).max(40),
    classification: z.enum(['confirmed', 'unclear', 'missing', 'suggested']),
    quote: z.string().max(1200).nullable(),
    start: z.number().int().min(0).nullable(),
    end: z.number().int().min(0).nullable(),
    verification: z.enum(['verified', 'needs_review', 'unverified', 'not_applicable']),
    userApproved: z.boolean(),
    source: z.enum(['rules', 'ai', 'checklist', 'user', 'client_question']),
    reason: z.string().max(600).optional(),
    dismissed: z.boolean().optional(),
    coreDecision: z.string().max(40).optional(),
    checklistItemId: z.string().max(128).optional(),
    priority: z.enum(['blocker', 'important', 'optional']).optional(),
    polarity: z.enum(['include', 'exclude']).optional(),
    focusStart: z.number().int().min(0).nullable().optional(),
    focusEnd: z.number().int().min(0).nullable().optional(),
  })
  .passthrough();

const PortableQuestionSchema = z
  .object({
    id: z.string().min(1).max(128),
    text: z.string().min(1).max(600),
    priority: z.enum(['blocker', 'important', 'optional']),
    reason: z.string().max(600),
    expectedAnswer: z
      .enum(['date', 'number', 'choice', 'free_text', 'file_or_link'])
      .optional(),
    status: z.enum(['open', 'answered', 'dismissed']),
    answer: z.string().max(1500).nullable().optional(),
    dismissReason: z.string().max(400).nullable().optional(),
    relatedRequirementId: z.string().max(128).nullable().optional(),
    checklistItemId: z.string().max(128).optional(),
    coreDecision: z.string().max(40).optional(),
    source: z
      .enum(['rules', 'checklist', 'ai', 'user', 'client_question'])
      .optional(),
  })
  .passthrough();

const PortableScopeVersionSchema = z
  .object({
    id: z.string().min(1).max(128),
    version: z.string().min(1).max(32),
    semanticMajor: z.number().int().min(0).max(999),
    semanticMinor: z.number().int().min(0).max(999),
    parentVersionId: z.string().max(128).nullable(),
    title: z.string().min(1).max(200),
    projectType: z.enum([
      'website',
      'mobile_app',
      'software',
      'design_branding',
      'video_content',
      'digital_marketing',
      'general',
    ]),
    scopeSummary: z.string().max(4000),
    deliverables: z.array(z.record(z.string(), z.unknown())).max(120).default([]),
    requirements: z.array(PortableRequirementSchema).max(120).default([]),
    notIncludedItems: z.array(PortableRequirementSchema).max(120).optional(),
    explicitlyNotRequiredItems: z.array(PortableRequirementSchema).max(120).optional(),
    openQuestions: z.array(PortableQuestionSchema).max(120).optional(),
    approvedAt: z.string().max(64),
    approvedBy: z.string().max(120).default('Client'),
    approvalSource: z.string().max(64).default('local_user'),
    changeRequestId: z.string().max(128).nullable().optional(),
    scopeHash: z.string().max(160),
    immutable: z.literal(true).default(true),
  })
  .passthrough();

const PortableChangeRequestSchema = z
  .object({
    id: z.string().min(1).max(128),
    baseVersion: z.string().min(1).max(32),
    targetProposedVersion: z.string().min(1).max(32),
    title: z.string().min(1).max(200),
    driftType: z.string().max(40),
    originalQuote: z.string().max(1200).nullable(),
    proposedChange: z.string().min(1).max(2500),
    supportingExplanation: z.string().max(2500).default(''),
    status: z.enum(['draft', 'pending_client_approval', 'approved', 'rejected']),
    createdAt: z.string().max(64),
    updatedAt: z.string().max(64),
    respondedAt: z.string().max(64).nullable().optional(),
    respondedBy: z.string().max(120).nullable().optional(),
    decisionFeedback: z.string().max(2000).nullable().optional(),
    resultingVersion: z.string().max(32).nullable().optional(),
  })
  .passthrough();

const PortableConversationThreadSchema = z
  .object({
    id: z.string().min(1).max(128),
    title: z.string().max(200).default('Conversation Thread'),
    messages: z
      .array(
        z
          .object({
            id: z.string().min(1).max(128),
            sender: z.string().min(1).max(120),
            role: z.enum(['client', 'team']),
            timestamp: z.string().max(64),
            text: z.string().max(12000),
            sourceFormat: z.enum(['plain', 'email', 'whatsapp_export']).default('plain'),
            orderIndex: z.number().int().min(0),
          })
          .passthrough()
      )
      .max(200),
    decisions: z.array(z.record(z.string(), z.unknown())).max(300).default([]),
    conflicts: z.array(z.record(z.string(), z.unknown())).max(100).default([]),
    openQuestions: z.array(PortableQuestionSchema).max(120).default([]),
    updatedAt: z.string().max(64),
    analysedAt: z.string().max(64),
  })
  .passthrough();

const PortableChangeLogEntrySchema = z.object({
  id: z.string().min(1).max(128),
  timestamp: z.string().max(64),
  action: z.string().max(120),
  field: z.string().max(120),
  previousValue: z.string().max(600),
  newValue: z.string().max(600),
});

const PortableProjectPayloadSchema = z.object({
  title: z.string().trim().min(1).max(160),
  projectType: z.enum([
    'website',
    'mobile_app',
    'software',
    'design_branding',
    'video_content',
    'digital_marketing',
    'general',
  ]),
  status: z
    .enum([
      'draft',
      'awaiting_clarification',
      'ready_for_review',
      'scope_confirmed',
      'archived',
    ])
    .default('draft'),
  sourceLanguage: z
    .enum(['en', 'hi', 'hinglish', 'mixed', 'ar', 'es', 'fr', 'de', 'bn', 'ta', 'te', 'other'])
    .default('en'),
  outputLanguage: z.enum(['en', 'hi', 'ar']).default('en'),
  originalText: z.string().min(1).max(8000),
  requirements: z.array(PortableRequirementSchema).max(150),
  questions: z.array(PortableQuestionSchema).max(120),
  contradictions: z.array(z.record(z.string(), z.unknown())).max(30).default([]),
  naDecisions: z
    .array(
      z.enum([
        'scope',
        'features',
        'content_owner',
        'deadline',
        'budget',
        'platform',
        'integrations',
        'acceptance',
      ])
    )
    .max(8)
    .default([]),
  clarityScore: z.number().min(0).max(100).nullable().default(null),
  clarityHistory: z.array(z.record(z.string(), z.unknown())).max(30).default([]),
  scopeChanges: z.array(z.record(z.string(), z.unknown())).max(80).optional(),
  scopeVersions: z.array(PortableScopeVersionSchema).max(25).optional(),
  changeRequests: z.array(PortableChangeRequestSchema).max(40).optional(),
  activeApprovedVersion: z.string().max(32).nullable().optional(),
  conversationThread: PortableConversationThreadSchema.nullable().optional(),
  changeLog: z.array(PortableChangeLogEntrySchema).max(100).optional(),
  manualBriefOverrides: z.record(z.string(), z.unknown()).default({}),
  deliverableChecks: z.record(z.string(), z.boolean()).default({}),
  aiUsed: z.boolean().default(false),
  lastAnalysisDurationMs: z.number().min(0).max(600000).nullable().optional(),
  manualEstimateMinutes: z.number().min(0).max(100000).nullable().optional(),
});

const PortableProjectEnvelopeSchema = z.object({
  format: z.literal(PORTABLE_FORMAT_ID),
  exportedAt: z.string().min(1).max(64),
  project: PortableProjectPayloadSchema,
});

export type PortableProjectData = z.infer<typeof PortableProjectPayloadSchema>;
export type PortableProjectFile = z.infer<typeof PortableProjectEnvelopeSchema>;

export interface PortableImportPreview {
  title: string;
  projectType: ProjectType;
  status: ProjectStatus;
  sourceLanguage: AnalysisLanguage;
  outputLanguage: SupportedUiLanguage;
  requirementsCount: number;
  questionsCount: number;
  scopeVersionsCount: number;
  changeRequestsCount: number;
  conversationMessagesCount: number;
  clarityScore: number | null;
  originalTextPreview: string;
  exportedAt: string;
}

export type PortableImportInspectionResult =
  | {
      ok: true;
      preview: PortableImportPreview;
      sanitized: PortableProjectData;
    }
  | {
      ok: false;
      code: 'FILE_TOO_LARGE' | 'INVALID_JSON' | 'INVALID_SCHEMA';
      error: string;
    };

const DEEP_STRIPPED_FIELDS = new Set<string>([
  'ownerUid',
  'userId',
  'reviewRequests',
  'reviewTokenHash',
  'shareUrl',
  'approvalSnapshots',
  'recipientLabel',
  'email',
  'clientEmail',
  'clientName',
  'idToken',
  'apiKey',
  'authorization',
  'accessToken',
  'secret',
]);

function stripSensitiveDeep(value: unknown, depth = 0): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripSensitiveDeep(item, depth + 1));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_PROTO_KEYS.has(key)) {
        continue;
      }
      if (depth === 0 && key === 'id') {
        continue;
      }
      if (DEEP_STRIPPED_FIELDS.has(key)) {
        continue;
      }
      out[key] = stripSensitiveDeep(val, depth + 1);
    }
    return out;
  }
  return value;
}

export function exportProjectToPortableJson(
  source:
    | SavedProject
    | {
        title: string;
        status?: ProjectStatus;
        analysis: AnalysisState;
      }
): PortableProjectFile {
  const isSaved = 'originalText' in source;
  const title = (source.title || 'Untitled BriefReady Project').trim().slice(0, 160);
  const status: ProjectStatus = source.status ?? 'draft';
  const analysis = isSaved ? null : source.analysis;

  const projectPayload = isSaved
    ? {
        title,
        projectType: source.projectType,
        status,
        sourceLanguage: source.sourceLanguage,
        outputLanguage: source.outputLanguage,
        originalText: source.originalText,
        requirements: source.requirements,
        questions: source.questions,
        contradictions: source.contradictions,
        naDecisions: source.naDecisions,
        clarityScore: source.clarityScore,
        clarityHistory: source.clarityHistory,
        scopeChanges: source.scopeChanges ?? [],
        scopeVersions: (source.scopeVersions ?? []).map((sv) =>
          stripSensitiveDeep(sv, 1) as Record<string, unknown>
        ),
        changeRequests: (source.changeRequests ?? []).map((cr) =>
          stripSensitiveDeep(cr, 1) as Record<string, unknown>
        ),
        activeApprovedVersion: source.activeApprovedVersion ?? null,
        conversationThread: source.conversationThread
          ? (stripSensitiveDeep(source.conversationThread, 1) as Record<string, unknown>)
          : null,
        changeLog: [],
        manualBriefOverrides: source.manualBriefOverrides ?? {},
        deliverableChecks: source.deliverableChecks ?? {},
        aiUsed: source.aiUsed,
        lastAnalysisDurationMs: source.lastAnalysisDurationMs ?? null,
        manualEstimateMinutes: source.manualEstimateMinutes ?? null,
      }
    : {
        title,
        projectType: analysis!.projectType,
        status,
        sourceLanguage: analysis!.sourceLanguage,
        outputLanguage: analysis!.outputLanguage,
        originalText: analysis!.originalText,
        requirements: analysis!.requirements,
        questions: analysis!.questions,
        contradictions: analysis!.contradictions,
        naDecisions: analysis!.naDecisions,
        clarityScore: analysis!.clarity.score,
        clarityHistory: analysis!.clarityHistory,
        scopeChanges: analysis!.scopeChanges ?? [],
        scopeVersions: (analysis!.scopeVersions ?? []).map((sv) =>
          stripSensitiveDeep(sv, 1) as Record<string, unknown>
        ),
        changeRequests: (analysis!.changeRequests ?? []).map((cr) =>
          stripSensitiveDeep(cr, 1) as Record<string, unknown>
        ),
        activeApprovedVersion: analysis!.activeApprovedVersion ?? null,
        conversationThread: analysis!.conversationThread
          ? (stripSensitiveDeep(analysis!.conversationThread, 1) as Record<string, unknown>)
          : null,
        changeLog: (analysis!.changeLog ?? []).slice(-100),
        manualBriefOverrides: analysis!.manualBriefOverrides ?? {},
        deliverableChecks: analysis!.deliverableChecks ?? {},
        aiUsed: analysis!.aiUsed,
        lastAnalysisDurationMs: analysis!.analysisDurationMs ?? null,
        manualEstimateMinutes: analysis!.manualEstimateMinutes ?? null,
      };

  const sanitizedProject = stripSensitiveDeep(projectPayload) as PortableProjectData;
  return {
    format: PORTABLE_FORMAT_ID,
    exportedAt: new Date().toISOString(),
    project: sanitizedProject,
  };
}

export function inspectPortableProjectJson(rawJsonText: string): PortableImportInspectionResult {
  if (typeof rawJsonText !== 'string' || !rawJsonText.trim()) {
    return {
      ok: false,
      code: 'INVALID_JSON',
      error: 'The selected file is empty.',
    };
  }

  const byteLength = new TextEncoder().encode(rawJsonText).length;
  if (byteLength > MAX_PORTABLE_PROJECT_BYTES) {
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      error: `Project file exceeds the 2 MB import limit (${(byteLength / (1024 * 1024)).toFixed(2)} MB).`,
    };
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(rawJsonText);
  } catch {
    return {
      ok: false,
      code: 'INVALID_JSON',
      error: 'The selected file is not valid JSON.',
    };
  }

  if (hasPrototypePollutionKey(parsedRaw)) {
    return {
      ok: false,
      code: 'INVALID_SCHEMA',
      error: 'This project file contains unsafe object keys and cannot be imported.',
    };
  }

  const parsed = PortableProjectEnvelopeSchema.safeParse(parsedRaw);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_SCHEMA',
      error:
        'This file does not match the BriefReady project export format (briefready-project-v1).',
    };
  }

  // Strip any sensitive token/account fields even if injected inside nested arrays/objects
  const cleanedProject = stripSensitiveDeep(parsed.data.project) as PortableProjectData;

  return {
    ok: true,
    sanitized: cleanedProject,
    preview: {
      title: cleanedProject.title,
      projectType: cleanedProject.projectType,
      status: cleanedProject.status,
      sourceLanguage: cleanedProject.sourceLanguage,
      outputLanguage: cleanedProject.outputLanguage,
      requirementsCount: cleanedProject.requirements.length,
      questionsCount: cleanedProject.questions.length,
      scopeVersionsCount: cleanedProject.scopeVersions?.length ?? 0,
      changeRequestsCount: cleanedProject.changeRequests?.length ?? 0,
      conversationMessagesCount: cleanedProject.conversationThread?.messages.length ?? 0,
      clarityScore: cleanedProject.clarityScore,
      originalTextPreview: cleanedProject.originalText.slice(0, 180),
      exportedAt: parsed.data.exportedAt,
    },
  };
}

export function portableProjectToAnalysisState(data: PortableProjectData): AnalysisState {
  const requirements: Requirement[] = data.requirements.map((r) => ({
    ...r,
    category: r.category as Category,
    classification: r.classification as Classification,
    verification: r.verification as Verification,
    coreDecision: r.coreDecision as CoreDecision | undefined,
  }));
  const questions: Question[] = data.questions.map((q) => ({
    id: q.id,
    text: q.text,
    priority: q.priority as Priority,
    reason: q.reason,
    expectedAnswer: (q.expectedAnswer ?? 'free_text') as ExpectedAnswerType,
    status: q.status,
    answer: typeof q.answer === 'string' ? q.answer : undefined,
    relatedRequirementId: q.relatedRequirementId ?? null,
    checklistItemId: q.checklistItemId,
    coreDecision: q.coreDecision as CoreDecision | undefined,
    source: (q.source ?? 'rules') as Question['source'],
  }));
  const contradictions = data.contradictions as unknown as AnalysisState['contradictions'];
  const clarity = calculateClarityScore({
    projectType: data.projectType,
    requirements,
    questions,
    naDecisions: data.naDecisions,
  });
  const risks = buildActiveRisks(requirements, questions);

  const restoredScopeVersions: ScopeVersion[] = (data.scopeVersions ?? []).map((sv) => ({
    ...(sv as unknown as ScopeVersion),
    projectId: 'local',
  }));
  const restoredChangeRequests: ChangeRequestRecord[] = (data.changeRequests ?? []).map((cr) => ({
    ...(cr as unknown as ChangeRequestRecord),
    projectId: 'local',
    reviewTokenHash: null,
    shareUrl: null,
  }));
  const restoredThread: ConversationThread | null = data.conversationThread
    ? {
        ...(data.conversationThread as unknown as ConversationThread),
        projectId: null,
      }
    : null;
  const restoredChangeLog: ChangeLogEntry[] = (data.changeLog ?? []) as ChangeLogEntry[];
  const activeApprovedVersion =
    data.activeApprovedVersion ??
    (restoredScopeVersions.length > 0
      ? restoredScopeVersions[restoredScopeVersions.length - 1].version
      : null);

  return {
    originalText: data.originalText,
    projectType: data.projectType,
    sourceLanguage: data.sourceLanguage,
    outputLanguage: data.outputLanguage,
    requirements,
    questions,
    contradictions,
    risks,
    naDecisions: data.naDecisions,
    clarity,
    clarityHistory: data.clarityHistory as unknown as AnalysisState['clarityHistory'],
    changeLog: restoredChangeLog,
    decisionEvents: [],
    scopeChanges: (data.scopeChanges ?? []) as unknown as AnalysisState['scopeChanges'],
    approvalSnapshots: [],
    reviewRequests: [],
    scopeVersions: restoredScopeVersions,
    changeRequests: restoredChangeRequests,
    activeApprovedVersion,
    conversationThread: restoredThread,
    manualBriefOverrides: (data.manualBriefOverrides ??
      {}) as Partial<Record<keyof BriefSections, never>>,
    deliverableChecks: data.deliverableChecks ?? {},
    aiUsed: data.aiUsed,
    aiNotice: null,
    analysedAt: new Date().toISOString(),
    analysisDurationMs: data.lastAnalysisDurationMs ?? null,
    manualEstimateMinutes: data.manualEstimateMinutes ?? null,
  };
}
