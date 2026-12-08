import { z } from 'zod';
import { AI_CONFIG } from '../config/ai.ts';
import type {
  AnalysisLanguage,
  Category,
  Contradiction,
  CoreDecision,
  ProjectType,
  Question,
  Requirement,
} from './types.ts';
import { verifyQuote } from './verify.ts';

export const ALLOWED_CATEGORIES: readonly Category[] = [
  'deliverable',
  'feature',
  'functional',
  'non_functional',
  'constraint',
  'deadline',
  'responsibility',
  'content_ownership',
  'budget',
  'platform',
  'integration',
  'revision',
  'acceptance',
] as const;

const CategoryEnum = z.enum([
  'deliverable',
  'feature',
  'functional',
  'non_functional',
  'constraint',
  'deadline',
  'responsibility',
  'content_ownership',
  'budget',
  'platform',
  'integration',
  'revision',
  'acceptance',
]);

const AiItemSchema = z
  .object({
    description: z.string().min(2).max(400),
    category: CategoryEnum,
    status: z.enum(['confirmed', 'unclear']),
    quote: z.string().min(1).max(600),
    reason: z.string().max(400).optional(),
  })
  .strict();

const AiSuggestedGapSchema = z
  .object({
    label: z.string().min(2).max(200),
    question: z.string().min(5).max(400),
    why: z.string().max(400).optional(),
  })
  .strict();

const AiContradictionSchema = z
  .object({
    quote_a: z.string().min(1).max(400),
    quote_b: z.string().min(1).max(400),
    note: z.string().max(400).optional(),
  })
  .strict();

/**
 * Versioned strict schema for Gemini AI structured JSON output.
 * Rejects invalid classifications, unsupported extra fields, or malformed shapes.
 */
export const AiResponseSchemaV1 = z
  .object({
    items: z.array(AiItemSchema).max(40),
    suggested_gaps: z.array(AiSuggestedGapSchema).max(12).optional(),
    contradictions: z.array(AiContradictionSchema).max(10).optional(),
  })
  .strict();

export type ValidatedAiPayload = z.infer<typeof AiResponseSchemaV1>;

function mapCategoryToCoreDecision(category: Category): CoreDecision {
  switch (category) {
    case 'deliverable':
    case 'constraint':
      return 'scope';
    case 'feature':
    case 'functional':
    case 'non_functional':
      return 'features';
    case 'responsibility':
    case 'content_ownership':
      return 'content_owner';
    case 'deadline':
      return 'deadline';
    case 'budget':
      return 'budget';
    case 'platform':
      return 'platform';
    case 'integration':
      return 'integrations';
    case 'revision':
    case 'acceptance':
      return 'acceptance';
  }
}

export interface VerifiedAiOutput {
  schemaVersion: string;
  promptVersion: string;
  requirements: Requirement[];
  questions: Question[];
  contradictions: Contradiction[];
  rejectedCount: number;
}

/**
 * Validates raw parsed JSON from Gemini against the strict versioned schema,
 * then runs deterministic `verifyQuote` on every single item before accepting it.
 *
 * Security & honesty invariants:
 * - Unverified quotes can NEVER become `confirmed`.
 * - Approximate (`needs_review`) matches become `unclear` with `verification: 'needs_review'`
 *   and require explicit user approval before counting as Confirmed.
 * - Gaps without quotes become `suggested` (never client requirements) and are capped
 *   at `AI_CONFIG.maxSuggestedExtras` (3) for unusual/general project types.
 */
export function validateAndVerifyAiResponse(
  rawData: unknown,
  originalText: string,
  projectType: ProjectType,
  sourceLanguage: AnalysisLanguage,
  outputLanguage: string
): { ok: true; data: VerifiedAiOutput } | { ok: false; error: string } {
  const parsed = AiResponseSchemaV1.safeParse(rawData);
  if (!parsed.success) {
    return {
      ok: false,
      error: `AI response failed strict schema validation (${AI_CONFIG.schemaVersion}): ${parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
        .join('; ')}`,
    };
  }

  const payload = parsed.data;
  const requirements: Requirement[] = [];
  const questions: Question[] = [];
  const contradictions: Contradiction[] = [];
  let rejectedCount = 0;

  const isTranslatedOutput = outputLanguage !== sourceLanguage;

  payload.items.forEach((item, index) => {
    const verification = verifyQuote(originalText, item.quote);
    const reqId = `ai_r_${index + 1}`;

    let finalClassification: Requirement['classification'];
    if (verification.status === 'verified') {
      finalClassification = item.status === 'confirmed' ? 'confirmed' : 'unclear';
    } else if (verification.status === 'needs_review') {
      // Approximate match NEVER counts as Confirmed until human approval
      finalClassification = 'unclear';
    } else {
      // Unverified quote can NEVER be Confirmed
      finalClassification = 'unclear';
      rejectedCount++;
    }

    const coreDecision = mapCategoryToCoreDecision(item.category);

    let questionId: string | undefined;
    if (finalClassification === 'unclear' && verification.status !== 'unverified') {
      questionId = `ai_q_item_${index + 1}`;
      questions.push({
        id: questionId,
        text: `Could you clarify "${verification.matchedText ?? item.quote}" (${item.description})?`,
        priority: 'important',
        relatedRequirementId: reqId,
        coreDecision,
        reason: item.reason ?? 'AI-flagged ambiguity requiring client confirmation.',
        expectedAnswer: 'free_text',
        status: 'open',
        source: 'ai',
      });
    }

    requirements.push({
      id: reqId,
      description: item.description.trim(),
      translatedDescription: isTranslatedOutput ? item.description.trim() : undefined,
      category: item.category,
      classification: finalClassification,
      // Keep original matched substring when verified, otherwise preserve raw quote for diff review
      quote: verification.status === 'verified' && verification.matchedText ? verification.matchedText : item.quote.trim(),
      start: verification.start,
      end: verification.end,
      verification: verification.status,
      multipleMatches: verification.multipleMatches,
      diff: verification.diff,
      matchedSourceSnippet: verification.matchedText,
      similarity: verification.similarity,
      userApproved: false,
      source: 'ai',
      coreDecision,
      reason:
        verification.status === 'unverified'
          ? 'Unverified AI extraction: quotation could not be located in the original client text.'
          : verification.status === 'needs_review'
            ? 'Approximate match found — inspect the diff and approve before treating as confirmed.'
            : item.reason,
      questionId,
      originalLanguage: sourceLanguage,
    });
  });

  // Cap suggested gaps (strictly 3 for general/unusual projects, 5 max otherwise)
  const gapCap = projectType === 'general' ? AI_CONFIG.maxSuggestedExtras : 5;
  const gaps = (payload.suggested_gaps ?? []).slice(0, gapCap);

  gaps.forEach((gap, index) => {
    const reqId = `ai_gap_${index + 1}`;
    const qId = `ai_q_gap_${index + 1}`;
    requirements.push({
      id: reqId,
      description: gap.label.trim(),
      translatedDescription: isTranslatedOutput ? gap.label.trim() : undefined,
      category: 'functional',
      classification: 'suggested',
      quote: null,
      start: null,
      end: null,
      verification: 'not_applicable',
      userApproved: false,
      source: 'ai',
      priority: 'optional',
      reason: gap.why?.trim() || 'Optional AI suggestion — review or dismiss before adding to client brief.',
      questionId: qId,
      originalLanguage: sourceLanguage,
    });

    questions.push({
      id: qId,
      text: gap.question.trim(),
      priority: 'optional',
      relatedRequirementId: reqId,
      reason: gap.why?.trim() || 'AI-suggested clarification question.',
      expectedAnswer: 'free_text',
      status: 'open',
      source: 'ai',
    });
  });

  (payload.contradictions ?? []).forEach((c, index) => {
    const vA = verifyQuote(originalText, c.quote_a);
    const vB = verifyQuote(originalText, c.quote_b);
    // Only keep contradictions where at least one quote can be traced back to the original text
    if (vA.status === 'unverified' && vB.status === 'unverified') {
      rejectedCount++;
      return;
    }
    contradictions.push({
      id: `ai_c_${index + 1}`,
      quoteA: vA.matchedText ?? c.quote_a,
      startA: vA.start,
      endA: vA.end,
      verificationA: vA.status,
      quoteB: vB.matchedText ?? c.quote_b,
      startB: vB.start,
      endB: vB.end,
      verificationB: vB.status,
      note: c.note?.trim() || 'Possible contradiction flagged by AI for your review.',
      source: 'ai',
    });
  });

  return {
    ok: true,
    data: {
      schemaVersion: AI_CONFIG.schemaVersion,
      promptVersion: AI_CONFIG.promptVersion,
      requirements,
      questions,
      contradictions,
      rejectedCount,
    },
  };
}
