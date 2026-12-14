export const AI_CONFIG = {
  /** Single source of truth for the Gemini model used on the server */
  model: 'gemini-4-hydrogen',
  promptVersion: 'v1',
  schemaVersion: '1.0.0',
  maxInputChars: 8000,
  requestTimeoutMs: 12000,
  overallTimeoutMs: 28000,
  maxRetries: 2,
  retryBaseDelayMs: 250,
  retryMaxDelayMs: 2000,
  maxOutputTokens: 2048,
  rateLimitWindowMs: 60_000,
  rateLimitMaxRequests: 10,
  rateLimitDailyMaxRequests: 120,
  globalDailyMaxRequests: 400,
  requireSignInForAi:
    typeof process !== 'undefined' && process.env?.AI_REQUIRE_SIGN_IN === 'false' ? false : true,
  scopeDriftMaxBaselineChars: 16000,
  maxSuggestedExtras: 3,
  retentionNotice:
    'Depending on the API plan in use, Google may use submitted text to improve its products and human reviewers may read it. Do not send confidential client information unless the plan in use excludes this.',
  systemInstruction:
    'You analyse one pasted client request for a freelancer. Return only JSON matching the schema. For every item, `quote` must be copied verbatim, character for character from the request: never paraphrase, translate or merge sentences. Use `status: "confirmed"` only when the request explicitly states the point with a concrete, unconditional value. Use `"unclear"` when the point is approximate, hedged, conditional, vague, partial or relative (including "around", "approximately", "maybe", "lagbhag", "kareeb", "shayad", "if approved"). If you are unsure, use `"unclear"`. Do not invent requirements the client did not state. If the input is random nonsense, gibberish, or unrelated social chatter with zero project work or deliverables, return empty arrays for `items`, `suggested_gaps`, and `contradictions`. Put missing decisions only in `suggested_gaps` as polite questions when the text actually describes a project. Report contradictions only when two quoted statements truly conflict. Keep the original language of the request in quotes; write descriptions in the language requested.',
} as const;

const SAFE_GEMINI_MODEL_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/;

/**
 * Resolves the Gemini model name on the server.
 * Preserves `gemini-4-hydrogen` as the default while allowing server-side
 * override through the `GEMINI_MODEL` environment variable.
 */
export function getServerGeminiModel(override?: string): string {
  const candidate = (
    override ?? (typeof process !== 'undefined' ? process.env?.GEMINI_MODEL : undefined)
  )?.trim();
  if (candidate && SAFE_GEMINI_MODEL_REGEX.test(candidate)) {
    return candidate;
  }
  return AI_CONFIG.model;
}
