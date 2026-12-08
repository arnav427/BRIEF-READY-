import type { DiffToken, VerificationResult } from './types.ts';

export interface NormalisedTextMap {
  normalised: string;
  /** For each UTF-16 index in `normalised`, the [origStart, origEnd] UTF-16 span in the original string */
  spans: Array<[number, number]>;
}

const ZERO_WIDTH_REGEX = /[\u200B\u200C\u200D\uFEFF]/g;

/**
 * Normalises a string for deterministic quotation matching while preserving an exact
 * index map back to the immutable original string's UTF-16 offsets.
 *
 * Rules:
 * - Unicode canonical equivalence (NFC followed by per-cluster NFD comparison so
 *   precomposed Indic nukta characters like फ़ U+095E match decomposed फ + ़ U+092B U+093C).
 * - Collapses runs of whitespace into a single ASCII space.
 * - Locale-neutral lowercasing.
 * - Maps curly single/double quotes to straight quotes and en/em dashes to hyphen.
 * - Removes zero-width joiner / non-joiner ONLY during comparison (never in stored text).
 */
export function normaliseWithMap(original: string): NormalisedTextMap {
  const spans: Array<[number, number]> = [];
  let normalised = '';
  let inWhitespace = false;

  // Use Intl.Segmenter when available to iterate by grapheme clusters so combining marks
  // remain tied to their exact original UTF-16 span.
  const segments = segmentGraphemesWithOffsets(original);

  for (const seg of segments) {
    // Strip zero-width characters for comparison only
    const stripped = seg.segment.replace(ZERO_WIDTH_REGEX, '');
    if (stripped.length === 0) {
      continue;
    }

    // Check whitespace
    if (/^\s+$/.test(stripped)) {
      if (normalised.length > 0 && !inWhitespace) {
        normalised += ' ';
        spans.push([seg.index, seg.index + seg.segment.length]);
        inWhitespace = true;
      }
      continue;
    }

    inWhitespace = false;

    // Map curly quotes and en/em/non-breaking dashes
    let mapped = stripped
      .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
      .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
      .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015]/g, '-');

    // Canonical equivalence: NFC first, then NFD for comparison so precomposed nukta
    // characters (e.g. U+095E फ़) and base+nukta (U+092B U+093C फ+़) compare identically.
    mapped = mapped.normalize('NFC').normalize('NFD').toLowerCase();

    for (let i = 0; i < mapped.length; i++) {
      normalised += mapped[i];
      spans.push([seg.index, seg.index + seg.segment.length]);
    }
  }

  // Trim trailing space if present
  if (normalised.endsWith(' ')) {
    normalised = normalised.slice(0, -1);
    spans.pop();
  }

  return { normalised, spans };
}

/**
 * Convenience wrapper returning only the normalised string.
 */
export function normalise(input: string): string {
  return normaliseWithMap(input).normalised;
}

export interface GraphemeSegment {
  segment: string;
  index: number;
}

/**
 * Grapheme-safe segmentation using Intl.Segmenter so combining marks in Indic
 * (Devanagari, Bengali, Tamil, Telugu, etc.) and Arabic scripts are never split.
 */
export function segmentGraphemesWithOffsets(text: string): GraphemeSegment[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    const out: GraphemeSegment[] = [];
    for (const item of segmenter.segment(text)) {
      out.push({ segment: item.segment, index: item.index });
    }
    return out;
  }

  // Fallback by Unicode code point
  const out: GraphemeSegment[] = [];
  let index = 0;
  for (const ch of text) {
    out.push({ segment: ch, index });
    index += ch.length;
  }
  return out;
}

export interface HighlightRange {
  id: string;
  start: number;
  end: number;
  classification: 'confirmed' | 'unclear' | 'needs_review';
  active?: boolean;
}

export interface HighlightPiece {
  text: string;
  start: number;
  end: number;
  highlightIds: string[];
  primaryClassification: 'confirmed' | 'unclear' | 'needs_review' | null;
  active: boolean;
}

/**
 * Splits text into grapheme-safe highlight pieces so rendering <mark> tags
 * never bisects combining marks or surrogate pairs.
 */
export function buildHighlightPieces(
  originalText: string,
  ranges: HighlightRange[]
): HighlightPiece[] {
  if (!originalText) return [];
  const validRanges = ranges.filter(
    (r) =>
      typeof r.start === 'number' &&
      typeof r.end === 'number' &&
      r.start >= 0 &&
      r.end > r.start &&
      r.end <= originalText.length
  );

  if (validRanges.length === 0) {
    return [
      {
        text: originalText,
        start: 0,
        end: originalText.length,
        highlightIds: [],
        primaryClassification: null,
        active: false,
      },
    ];
  }

  const graphemes = segmentGraphemesWithOffsets(originalText);
  const pieces: HighlightPiece[] = [];

  for (const g of graphemes) {
    const gStart = g.index;
    const gEnd = g.index + g.segment.length;
    const matching = validRanges.filter((r) => gStart < r.end && gEnd > r.start);
    const ids = matching.map((m) => m.id);
    const active = matching.some((m) => m.active);
    let primary: HighlightPiece['primaryClassification'] = null;
    if (matching.length > 0) {
      const activeMatch = matching.find((m) => m.active);
      if (activeMatch) {
        primary = activeMatch.classification;
      } else if (matching.some((m) => m.classification === 'needs_review')) {
        primary = 'needs_review';
      } else if (matching.some((m) => m.classification === 'unclear')) {
        primary = 'unclear';
      } else {
        primary = 'confirmed';
      }
    }

    const prev = pieces[pieces.length - 1];
    if (
      prev &&
      prev.active === active &&
      prev.primaryClassification === primary &&
      prev.highlightIds.length === ids.length &&
      prev.highlightIds.every((id, idx) => id === ids[idx])
    ) {
      prev.text += g.segment;
      prev.end = gEnd;
    } else {
      pieces.push({
        text: g.segment,
        start: gStart,
        end: gEnd,
        highlightIds: ids,
        primaryClassification: primary,
        active,
      });
    }
  }

  return pieces;
}

interface TokenWithSpan {
  norm: string;
  raw: string;
  start: number;
  end: number;
}

function tokenizeOriginal(original: string): TokenWithSpan[] {
  const tokens: TokenWithSpan[] = [];
  const regex = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(original)) !== null) {
    const raw = match[0];
    const start = match.index;
    const end = start + raw.length;
    const norm = normalise(raw).replace(/^[.,!?;:()"'[\]{}]+|[.,!?;:()"'[\]{}]+$/g, '');
    if (norm.length > 0) {
      tokens.push({ norm, raw, start, end });
    }
  }
  return tokens;
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function computeTokenSimilarity(quoteTokens: string[], windowTokens: string[]): number {
  if (quoteTokens.length === 0 || windowTokens.length === 0) return 0;

  // Token-level LCS / edit similarity combined with character similarity
  const m = quoteTokens.length;
  const n = windowTokens.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (quoteTokens[i - 1] === windowTokens[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }
  const lcs = dp[m][n];
  const tokenDice = (2 * lcs) / (m + n);

  const qStr = quoteTokens.join(' ');
  const wStr = windowTokens.join(' ');
  const maxLen = Math.max(qStr.length, wStr.length);
  const charSim = maxLen === 0 ? 0 : 1 - levenshteinDistance(qStr, wStr) / maxLen;

  return Math.max(tokenDice, charSim * 0.95 + tokenDice * 0.05);
}

/**
 * Word-level diff between the matched original snippet and the extracted quote.
 */
export function computeWordDiff(originalSnippet: string, extractedQuote: string): DiffToken[] {
  const a = originalSnippet.trim().split(/\s+/).filter(Boolean);
  const b = extractedQuote.trim().split(/\s+/).filter(Boolean);

  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (normalise(a[i]) === normalise(b[j])) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const tokens: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (normalise(a[i]) === normalise(b[j])) {
      tokens.push({ value: a[i], type: 'same' });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      tokens.push({ value: a[i], type: 'removed' });
      i++;
    } else {
      tokens.push({ value: b[j], type: 'added' });
      j++;
    }
  }
  while (i < m) {
    tokens.push({ value: a[i], type: 'removed' });
    i++;
  }
  while (j < n) {
    tokens.push({ value: b[j], type: 'added' });
    j++;
  }
  return tokens;
}

/**
 * Deterministic evidence verification engine.
 * Independent of any AI model and shared identically between browser and server.
 *
 * - Rule 1 (Exact Match): Normalised quote matches normalised original -> 'verified'
 *   with exact original UTF-16 [start, end] offsets and `multipleMatches` flag.
 * - Rule 2 (Approximate Match): Best matching window has similarity >= 0.78 (including
 *   scores >= 0.90 — a high similarity score is NEVER proof of an exact quotation) ->
 *   'needs_review' with matched snippet and word-level diff.
 * - Rule 3 (No Match): -> 'unverified'. Can never be presented as Confirmed.
 */
export function verifyQuote(original: string, quote: string | null | undefined): VerificationResult {
  if (!original || !quote || !quote.trim()) {
    return { status: 'unverified', start: null, end: null };
  }

  const origMap = normaliseWithMap(original);
  const normQuote = normalise(quote);

  if (!normQuote || !origMap.normalised) {
    return { status: 'unverified', start: null, end: null };
  }

  // Rule 1: Exact normalised match
  const firstIdx = origMap.normalised.indexOf(normQuote);
  if (firstIdx !== -1) {
    const endNormIdx = firstIdx + normQuote.length - 1;
    const origStart = origMap.spans[firstIdx][0];
    const origEnd = origMap.spans[endNormIdx][1];
    const secondIdx = origMap.normalised.indexOf(normQuote, firstIdx + 1);

    return {
      status: 'verified',
      start: origStart,
      end: origEnd,
      matchedText: original.slice(origStart, origEnd),
      similarity: 1,
      multipleMatches: secondIdx !== -1,
    };
  }

  // Rule 2: Approximate match via sliding token window
  const origTokens = tokenizeOriginal(original);
  const quoteTokens = tokenizeOriginal(quote).map((t) => t.norm);

  if (origTokens.length === 0 || quoteTokens.length === 0) {
    return { status: 'unverified', start: null, end: null };
  }

  let bestSim = 0;
  let bestStartToken = 0;
  let bestEndToken = 0;

  const minWindow = Math.max(1, quoteTokens.length - 2);
  const maxWindow = Math.min(origTokens.length, quoteTokens.length + 3);

  for (let w = minWindow; w <= maxWindow; w++) {
    for (let i = 0; i + w <= origTokens.length; i++) {
      const slice = origTokens.slice(i, i + w).map((t) => t.norm);
      const sim = computeTokenSimilarity(quoteTokens, slice);
      if (sim > bestSim) {
        bestSim = sim;
        bestStartToken = i;
        bestEndToken = i + w - 1;
      }
    }
  }

  // Also check single-token near matches (e.g. slight spelling/morphological variation)
  const threshold = quoteTokens.length <= 2 ? 0.85 : 0.78;
  if (bestSim >= threshold) {
    const start = origTokens[bestStartToken].start;
    const end = origTokens[bestEndToken].end;
    const matchedText = original.slice(start, end);
    return {
      status: 'needs_review',
      start,
      end,
      matchedText,
      similarity: Number(bestSim.toFixed(3)),
      diff: computeWordDiff(matchedText, quote),
    };
  }

  // Rule 3: No match
  return {
    status: 'unverified',
    start: null,
    end: null,
    similarity: Number(bestSim.toFixed(3)),
  };
}
