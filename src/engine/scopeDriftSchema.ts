import { z } from 'zod';
import { normalise, verifyQuote } from './verify.ts';
import type {
  Requirement,
  ScopeChangeRecord,
  ScopeDriftClassification,
} from './types.ts';

const AiDriftItemSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(4).max(320),
  classification: z.enum([
    'existing',
    'new',
    'modified',
    'removed',
    'contradictory',
    'unclear_change',
    'already_included',
  ]),
  new_quote: z.string().trim().min(2).max(500),
  baseline_quote: z.string().trim().max(500).optional(),
  reason: z.string().trim().max(320).optional(),
  impact_summary: z.string().trim().max(260).optional(),
});

const ScopeDriftAiResponseSchema = z.object({
  changes: z.array(AiDriftItemSchema).max(25),
});

export interface VerifiedScopeDriftAiOutput {
  changes: ScopeChangeRecord[];
  droppedUnverifiedCount: number;
}

/**
 * Validates optional consented Gemini scope comparison output against strict Zod schema
 * and verifies every cited quote deterministically against the new client message.
 * Never auto-approves changes and marks ambiguous items `needsReview: true`.
 */
export function validateAndVerifyScopeDriftAiResponse(
  rawJson: unknown,
  newMessageText: string,
  baselineRequirements: Requirement[]
):
  | { ok: true; data: VerifiedScopeDriftAiOutput }
  | { ok: false; error: string } {
  const parsed = ScopeDriftAiResponseSchema.safeParse(rawJson);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'AI scope drift output failed strict schema validation.',
    };
  }

  const now = new Date().toISOString();
  const changes: ScopeChangeRecord[] = [];
  let droppedUnverifiedCount = 0;

  for (let i = 0; i < parsed.data.changes.length; i++) {
    const item = parsed.data.changes[i];
    const verification = verifyQuote(newMessageText, item.new_quote);
    if (verification.status === 'unverified') {
      droppedUnverifiedCount += 1;
      continue;
    }

    const matchedBaseline = item.baseline_quote
      ? baselineRequirements.find(
          (r) =>
            !r.dismissed &&
            r.quote &&
            normalise(r.quote).includes(normalise(item.baseline_quote!))
        )
      : undefined;

    const classification: ScopeDriftClassification = item.classification;
    const isUncertain =
      verification.status === 'needs_review' ||
      classification === 'unclear_change' ||
      classification === 'modified' ||
      classification === 'contradictory';

    changes.push({
      id: `drift_ai_${Date.now().toString(36)}_${i}`,
      title: item.title,
      description: item.description,
      classification,
      decision: 'pending_review',
      newQuote: verification.matchedText ?? item.new_quote,
      newStart: verification.start,
      newEnd: verification.end,
      verification: verification.status,
      similarity: verification.similarity,
      baselineRequirementId: matchedBaseline?.id ?? null,
      baselineQuote: matchedBaseline?.quote ?? item.baseline_quote ?? null,
      baselineDescription: matchedBaseline?.description ?? null,
      reason:
        item.reason ||
        'Detected by optional AI comparison and verified against the new client message.',
      impactSummary:
        item.impact_summary ||
        'Qualitative scope impact flagged for freelancer review (no automated cost/day estimates).',
      needsReview: isUncertain,
      source: 'ai',
      detectedAt: now,
      updatedAt: now,
    });
  }

  return {
    ok: true,
    data: {
      changes,
      droppedUnverifiedCount,
    },
  };
}
