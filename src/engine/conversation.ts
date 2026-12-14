import { assessInputQuality } from './inputQuality';
import { detectRequestLanguage, getClarificationQuestionTemplate } from './language';
import { runScopeGapRadar, sortQuestionsByPriority } from './radar';
import { runRuleBasedAnalysis } from './rules';
import type {
  AnalysisLanguage,
  Category,
  ConversationBriefStatus,
  ConversationConflict,
  ConversationDecisionItem,
  ConversationEvolutionStatus,
  ConversationMessage,
  ConversationParticipantRole,
  ConversationSourceFormat,
  ConversationThread,
  CoreDecision,
  ProjectType,
  Question,
  Requirement,
} from './types';
import { normalise, verifyQuote } from './verify';

export interface ConversationParseResult {
  messages: ConversationMessage[];
  detectedFormat: ConversationSourceFormat;
  warnings: string[];
}

export interface ConversationWorkingBrief {
  confirmed: ConversationDecisionItem[];
  unclear: ConversationDecisionItem[];
  missing: Question[];
  superseded: ConversationDecisionItem[];
  conflicting: ConversationConflict[];
  pendingClarification: ConversationDecisionItem[];
  requiresChangeRequestCount: number;
  postApprovalNotice: string | null;
}

export const DEFAULT_OWN_SPEAKER_LABELS = [
  'Me',
  'You',
  'Freelancer',
  'Designer',
  'Developer',
] as const;

function normalizeOwnSpeakerSet(ownSpeakerLabels?: string[]): Set<string> {
  const combined =
    Array.isArray(ownSpeakerLabels) && ownSpeakerLabels.length > 0
      ? [...DEFAULT_OWN_SPEAKER_LABELS, ...ownSpeakerLabels]
      : [...DEFAULT_OWN_SPEAKER_LABELS];
  return new Set(combined.map((s) => s.trim().toLowerCase()).filter(Boolean));
}

function isOwnSpeakerName(sender: string, ownSpeakerLabels?: string[]): boolean {
  const trimmed = sender.trim().toLowerCase();
  if (!trimmed) return false;
  const ownSet = normalizeOwnSpeakerSet(ownSpeakerLabels);
  if (ownSet.has(trimmed)) return true;
  for (const label of ownSet) {
    if (trimmed === label || trimmed.startsWith(`${label} `) || trimmed.endsWith(` ${label}`)) {
      return true;
    }
  }
  return /\b(team|freelancer|agency|studio|designer|developer|me|you|pm|manager|support|briefready)\b/.test(
    trimmed
  );
}

function inferRoleFromSender(
  sender: string,
  ownSpeakerLabels?: string[]
): ConversationParticipantRole {
  return isOwnSpeakerName(sender, ownSpeakerLabels) ? 'team' : 'client';
}

function parseTimestampSafe(raw: string | undefined, fallbackOffsetMs: number): string {
  if (raw && raw.trim()) {
    const cleaned = raw.trim().replace(/,/g, ' ');
    // Support DD/MM/YY or DD/MM/YYYY
    const dmy = cleaned.match(
      /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?$/i
    );
    if (dmy) {
      const day = Number(dmy[1]);
      const month = Number(dmy[2]) - 1;
      let year = Number(dmy[3]);
      if (year < 100) year += 2000;
      let hour = dmy[4] ? Number(dmy[4]) : 9;
      const min = dmy[5] ? Number(dmy[5]) : 0;
      const sec = dmy[6] ? Number(dmy[6]) : 0;
      const ampm = dmy[7]?.toLowerCase();
      if (ampm === 'pm' && hour < 12) hour += 12;
      if (ampm === 'am' && hour === 12) hour = 0;
      const dt = new Date(Date.UTC(year, month, day, hour, min, sec));
      if (!Number.isNaN(dt.getTime())) {
        return dt.toISOString();
      }
    }
    const parsed = Date.parse(raw.trim());
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  return new Date(Date.now() + fallbackOffsetMs).toISOString();
}

/**
 * Parses raw conversation text from plain text, email threads, or WhatsApp exports.
 * Never fabricates messages and reports format warnings honestly if structure is unclear.
 */
export function parseConversationInput(
  rawText: string,
  format: ConversationSourceFormat = 'plain',
  defaultClientName = 'Client',
  ownSpeakerLabels?: string[]
): ConversationParseResult {
  const safeRawText = typeof rawText === 'string' ? rawText : '';
  const safeFormat: ConversationSourceFormat =
    format === 'whatsapp_export' || format === 'email' || format === 'plain' ? format : 'plain';
  const trimmed = (safeRawText ?? '').trim();
  if (!trimmed) {
    return {
      messages: [],
      detectedFormat: safeFormat,
      warnings: ['No conversation text provided.'],
    };
  }

  const lines = trimmed.split(/\r?\n/);
  const warnings: string[] = [];

  // 1. WhatsApp Export Format
  // Matches: "12/05/2026, 10:30 am - Priya: Need 5 pages" or "[12/05/26, 10:30:12] Client: msg"
  if (format === 'whatsapp_export') {
    const waRegex =
      /^(?:\[?(\d{1,2}[/-]\d{1,2}[/-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?)\]?\s*(?:-|\s)\s*)([^:\n]{1,60}):\s*(.*)$/i;
    const messages: ConversationMessage[] = [];
    let current: ConversationMessage | null = null;
    let idx = 0;

    for (const line of lines) {
      const m = line.match(waRegex);
      if (m) {
        if (current && current.text.trim()) {
          messages.push(current);
        }
        const sender = m[2].trim();
        current = {
          id: `msg_wa_${Date.now()}_${idx}`,
          sender,
          role: inferRoleFromSender(sender, ownSpeakerLabels),
          timestamp: parseTimestampSafe(m[1], idx * 60_000),
          text: m[3].trim(),
          sourceFormat: 'whatsapp_export',
          orderIndex: idx,
        };
        idx++;
      } else if (current) {
        // Ignore WhatsApp end-to-end encryption banners if first/empty
        if (/messages and calls are end-to-end encrypted/i.test(line)) continue;
        current.text = current.text ? `${current.text}\n${line}` : line;
      }
    }
    if (current && current.text.trim()) {
      messages.push(current);
    }

    if (messages.length === 0) {
      warnings.push(
        'No standard WhatsApp timestamp lines ("DD/MM/YY, HH:MM - Sender: message") were detected. Imported verbatim as a single client message.'
      );
      return {
        messages: [
          {
            id: `msg_wa_fallback_${Date.now()}`,
            sender: defaultClientName,
            role: 'client',
            timestamp: new Date().toISOString(),
            text: trimmed,
            sourceFormat: 'whatsapp_export',
            orderIndex: 0,
          },
        ],
        detectedFormat: 'whatsapp_export',
        warnings,
      };
    }

    return {
      messages: sortConversationMessages(messages),
      detectedFormat: 'whatsapp_export',
      warnings,
    };
  }

  // 2. Email Thread Format
  if (format === 'email') {
    const messages: ConversationMessage[] = [];
    // Split on common email header separators or "On <date>, <sender> wrote:"
    const blocks = trimmed.split(
      /(?=^(?:From:\s*|On\s+[^\n]{4,90}\s+wrote:(?:\s*$|\s+)|---+\s*Original Message\s*---+))/gim
    );

    let idx = 0;
    for (const block of blocks) {
      const b = block.trim();
      if (!b) continue;
      const fromMatch = b.match(/^From:\s*(.+)$/im);
      const dateMatch = b.match(/^(?:Date|Sent):\s*(.+)$/im);
      const wroteMatch = b.match(
        /^On\s+(.+?),\s*([^<,\n]+?)(?:\s*<[^>]+>)?\s+wrote:/im
      );

      let sender = defaultClientName;
      let tsRaw: string | undefined;
      let body = b;

      if (fromMatch) {
        sender = fromMatch[1].replace(/<[^>]+>/g, '').trim() || defaultClientName;
        tsRaw = dateMatch?.[1]?.trim();
        body = b
          .replace(/^(?:From|To|Cc|Subject|Date|Sent):.*$/gim, '')
          .replace(/^\s*---+\s*Original Message\s*---+\s*/gim, '')
          .trim();
      } else if (wroteMatch) {
        tsRaw = wroteMatch[1].trim();
        sender = wroteMatch[2].trim() || defaultClientName;
        body = b
          .replace(/^On\s+.+?,\s*[^<,\n]+?(?:\s*<[^>]+>)?\s+wrote:\s*/im, '')
          .replace(/^>\s?/gm, '')
          .trim();
      }

      if (body) {
        messages.push({
          id: `msg_email_${Date.now()}_${idx}`,
          sender,
          role: inferRoleFromSender(sender, ownSpeakerLabels),
          timestamp: parseTimestampSafe(tsRaw, idx * 60_000),
          text: body,
          sourceFormat: 'email',
          orderIndex: idx,
        });
        idx++;
      }
    }

    if (messages.length <= 1 && !/^(?:From:|Date:|On\s+.+wrote:)/im.test(trimmed)) {
      warnings.push(
        'Email headers ("From:", "Date:", or "On ... wrote:") were not found; imported as a single message without altering text.'
      );
    }

    return {
      messages: sortConversationMessages(messages),
      detectedFormat: 'email',
      warnings,
    };
  }

  // 3. Plain text chat / notes ("Client: ...", "राहुल: ...", "[Team | 2026-05-01]: ...", or paragraph blocks)
  const senderPrefixRegex = /^(?:\[([^\]]+)\]\s*)?([\p{L}][\p{L}\p{N} ._()-]{0,35}):\s+(.+)$/u;
  const parsedSenderMessages: ConversationMessage[] = [];
  let activeMsg: ConversationMessage | null = null;
  let sawPrefix = false;

  lines.forEach((line, idx) => {
    const m = line.match(senderPrefixRegex);
    // Avoid misparsing "Budget: $2000" or "बजट: ₹50000" as speaker names
    const nonSpeakerLabels = /^(budget|deadline|timeline|note|features|pages|platform|payment|scope|revisions|delivery|status|subject|to|cc|बजट|डेडलाइन|समयसीमा|नोट|फीचर्स|पेज|प्लेटफॉर्म|भुगतान)$/i;
    if (m && !nonSpeakerLabels.test(m[2].trim())) {
      sawPrefix = true;
      if (activeMsg) parsedSenderMessages.push(activeMsg);
      const sender = m[2].trim();
      const tsCandidate = m[1]?.trim();
      activeMsg = {
        id: `msg_plain_${Date.now()}_${idx}`,
        sender,
        role: inferRoleFromSender(sender, ownSpeakerLabels),
        timestamp: parseTimestampSafe(tsCandidate, idx * 60_000),
        text: m[3].trim(),
        sourceFormat: 'plain',
        orderIndex: parsedSenderMessages.length,
      };
    } else if (activeMsg) {
      if (line.trim()) {
        activeMsg.text = `${activeMsg.text}\n${line.trim()}`;
      }
    }
  });
  if (activeMsg) parsedSenderMessages.push(activeMsg);

  if (sawPrefix && parsedSenderMessages.length > 0) {
    return {
      messages: sortConversationMessages(parsedSenderMessages),
      detectedFormat: 'plain',
      warnings,
    };
  }

  // Fallback: split on double-newlines if multiple paragraphs look like sequential messages
  const paragraphs = trimmed
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const messages: ConversationMessage[] = paragraphs.map((p, idx) => ({
    id: `msg_plain_${Date.now()}_${idx}`,
    sender: defaultClientName,
    role: 'client',
    timestamp: new Date(Date.now() + idx * 60_000).toISOString(),
    text: p,
    sourceFormat: 'plain',
    orderIndex: idx,
  }));

  return {
    messages: sortConversationMessages(messages),
    detectedFormat: 'plain',
    warnings,
  };
}

export function sortConversationMessages(messages: ConversationMessage[]): ConversationMessage[] {
  return [...messages]
    .sort((a, b) => {
      const ta = Date.parse(a.timestamp);
      const tb = Date.parse(b.timestamp);
      if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) {
        return ta - tb;
      }
      return a.orderIndex - b.orderIndex;
    })
    .map((m, idx) => ({ ...m, orderIndex: idx }));
}

export function addConversationMessage(
  messages: ConversationMessage[],
  input: Omit<ConversationMessage, 'id' | 'orderIndex'>
): ConversationMessage[] {
  const next: ConversationMessage = {
    ...input,
    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    orderIndex: messages.length,
  };
  return sortConversationMessages([...messages, next]);
}

export function editConversationMessage(
  messages: ConversationMessage[],
  messageId: string,
  patch: Partial<Pick<ConversationMessage, 'sender' | 'role' | 'timestamp' | 'text'>>
): ConversationMessage[] {
  const updated = messages.map((m) => (m.id === messageId ? { ...m, ...patch } : m));
  return sortConversationMessages(updated);
}

export function deleteConversationMessage(
  messages: ConversationMessage[],
  messageId: string
): ConversationMessage[] {
  return messages
    .filter((m) => m.id !== messageId)
    .map((m, idx) => ({ ...m, orderIndex: idx }));
}

export function reorderConversationMessage(
  messages: ConversationMessage[],
  messageId: string,
  direction: 'up' | 'down'
): ConversationMessage[] {
  const list = [...messages];
  const idx = list.findIndex((m) => m.id === messageId);
  if (idx === -1) return list;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= list.length) return list;
  const temp = list[idx];
  list[idx] = list[targetIdx];
  list[targetIdx] = temp;
  return list.map((m, i) => ({ ...m, orderIndex: i }));
}

function extractQuantitySpec(text: string): { count: number; unit: string; separateHomepage: boolean } | null {
  const m = text.match(
    /(\d+)\s*[- ]?\s*(pages?|screens?|sections?|concepts?|variations?|drafts?|posts?|options?|logos?|videos?|banners?|revisions?|changes?|edits?|पेज|पृष्ठ|स्क्रीन|स्क्रीन्स)/iu
  );
  const separateHomepage =
    /\b(?:keep|have|separate)\s+(?:the\s+)?home\s*page\s+separate|\bhome\s*page\s+separate\s+from\b|होम\s*पेज\s+अलग/iu.test(
      text
    );
  if (m) {
    const rawUnit = m[2].toLowerCase().replace(/s$/, '');
    const normalizedUnit =
      rawUnit === 'पेज' || rawUnit === 'पृष्ठ'
        ? 'page'
        : rawUnit === 'स्क्रीन' || rawUnit === 'स्क्रीन्स'
          ? 'screen'
          : rawUnit;
    return {
      count: Number(m[1]),
      unit: normalizedUnit,
      separateHomepage,
    };
  }
  return null;
}

const MULTILINGUAL_COLOUR_MAP: Record<string, string> = {
  gray: 'grey',
  neela: 'blue',
  नीला: 'blue',
  हरा: 'green',
  hara: 'green',
  laal: 'red',
  lal: 'red',
  लाल: 'red',
  kala: 'black',
  काला: 'black',
  safed: 'white',
  सफेद: 'white',
  सफ़ेद: 'white',
  peela: 'yellow',
  pila: 'yellow',
  पीला: 'yellow',
  narangi: 'orange',
  नारंगी: 'orange',
  baingani: 'purple',
  बैंगनी: 'purple',
  gulabi: 'pink',
  गुलाबी: 'pink',
  bhoora: 'brown',
  भूरा: 'brown',
};

function extractColourValue(text: string): string | null {
  const enMatch = text.match(
    /\b(blue|green|red|black|white|yellow|orange|purple|pink|brown|grey|gray|navy|teal|gold|silver|neela|hara|laal|lal|kala|safed|peela|pila|narangi|baingani|gulabi|bhoora)\b/i
  );
  if (enMatch) {
    const c = enMatch[1].toLowerCase();
    return MULTILINGUAL_COLOUR_MAP[c] ?? c;
  }
  const hiMatch = text.match(/(नीला|हरा|लाल|काला|सफ़ेद|सफेद|पीला|नारंगी|बैंगनी|गुलाबी|भूरा)/u);
  if (hiMatch) {
    return MULTILINGUAL_COLOUR_MAP[hiMatch[1]] ?? hiMatch[1];
  }
  return null;
}

function isModificationPhrase(text: string): boolean {
  return /\b(?:actually|instead|rather|no,?\s*wait|on\s+second\s+thoughts?|make\s+it|make\s+the\s+(?:budget|deadline|date|timeline|scope|colour|color|theme|platform)|change\s+(?:the\s+|our\s+|my\s+)?(?:[a-z0-9 ]{1,25}\s+)?to|update\s+(?:the\s+|our\s+|my\s+)?(?:[a-z0-9 ]{1,25}\s+)?to|switch\s+to|now\s+we\s+(?:want|need)|revised|new\s+(?:deadline|budget|date|timeline)|push\s+(?:it|the\s+deadline|launch|delivery)\s+to|move\s+(?:it|the\s+deadline|launch|delivery)\s+to|keep\s+.+separate|increase|reduce|badha|badal|ke\s+badle|kar\s+do|kar\s+dijiye|badha\s*kar|badal\s*kar|abhi\s+fix\s+nahi)\b|बदल|बदलकर|बढ़ाकर|के\s+बदले|कर\s+दो|कर\s+दीजिए|अतिरिक्त|तय\s+नहीं/iu.test(
    text
  );
}

function detectWithdrawalTargets(text: string): string[] {
  const targets: string[] = [];
  const regexes = [
    /\b(?:drop|remove|skip|cancel|cut|no\s+longer\s+need|don'?t\s+need|do\s+not\s+need)\s+(?:the\s+|a\s+)?([a-z0-9 &/-]{3,40})/gi,
    /([\p{L}\p{N} &/-]{2,35})\s+(?:nahin?\s+chahiye|nhi\s+chahiye|chaiye\s+nahin?|hata\s+do|hata\s+dein|hatao|band\s+karo|cancel\s+karo|नहीं\s*चाहिए|हटा\s*दो|हटा\s*दें|हटाओ|रद्द\s*करो|बंद\s*करो|कैंसल\s*करो)/giu,
  ];
  for (const r of regexes) {
    let m: RegExpExecArray | null;
    while ((m = r.exec(text)) !== null) {
      const cleaned = m[1].replace(/^(?:ab|aur|ya|the|a|an|to|अब|और|या)\s+/iu, '').trim();
      const t = normalise(cleaned);
      if (t.length >= 2) targets.push(t);
    }
  }
  return targets;
}

function tokenOverlapScore(a: string, b: string): number {
  const stop = new Set([
    'the',
    'and',
    'for',
    'with',
    'need',
    'want',
    'make',
    'keep',
    'will',
    'that',
    'this',
    'hai',
    'hain',
    'aur',
    'ke',
    'liye',
    'chahiye',
    'chaiye',
    'mein',
    'me',
    'par',
    'pe',
    'ko',
    'ka',
    'ki',
    'se',
    'kar',
    'do',
    'ab',
    'nahi',
    'nhi',
    'है',
    'हैं',
    'और',
    'के',
    'लिए',
    'चाहिए',
    'में',
    'पर',
    'को',
    'का',
    'की',
    'से',
    'कर',
    'दो',
  ]);
  const tokA = normalise(a)
    .split(/\s+/)
    .filter((w) => w.length > 2 && !stop.has(w));
  const tokB = new Set(
    normalise(b)
      .split(/\s+/)
      .filter((w) => w.length > 2 && !stop.has(w))
  );
  if (tokA.length === 0 || tokB.size === 0) return 0;
  let shared = 0;
  for (const w of tokA) {
    if (tokB.has(w)) shared++;
  }
  return shared / Math.min(tokA.length, tokB.size);
}

function isMonetaryQuote(q: string): boolean {
  return /(\$|₹|€|£|\b(?:usd|inr|eur|gbp|lakh|lakhs|crore|crores|hazar|thousand|million|dollars?|rupees?|rupaye|rs\.?)\b|\d+\s*[kKmM]\b|(?:budget|cost|price|fee|rate|pay|spend|बजट)\D{0,15}\d)/i.test(
    q
  );
}

function extractNumericMoney(q: string): number | null {
  const m = q.match(/(\d+(?:,\d{2,3})*(?:\.\d+)?)/);
  if (!m) return null;
  let num = Number(m[1].replace(/,/g, ''));
  if (/crore|करोड़/i.test(q)) num *= 10_000_000;
  else if (/lakh|लाख/i.test(q)) num *= 100_000;
  else if (/million|\d+\s*[mM]\b/i.test(q)) num *= 1_000_000;
  else if (/hazar|thousand|हज़ार|\d+\s*[kK]\b/i.test(q)) num *= 1_000;
  return Number.isNaN(num) ? null : num;
}

function getFocusedSlice(
  quote: string,
  start: number | null | undefined,
  focusStart: number | null | undefined,
  focusEnd: number | null | undefined
): string {
  if (
    quote &&
    start != null &&
    focusStart != null &&
    focusEnd != null &&
    focusEnd > focusStart
  ) {
    const relStart = Math.max(0, focusStart - start);
    const relEnd = Math.min(quote.length, focusEnd - start);
    if (relEnd > relStart) {
      return quote.slice(relStart, relEnd);
    }
  }
  return quote;
}

/**
 * Analyses a chronological sequence of conversation messages, tracing:
 * - New requirements
 * - Clarifications resolving earlier ambiguities
 * - Modifications & superseding decisions (e.g. 5 pages -> 7 pages -> separate homepage + 6 pages)
 * - Withdrawals
 * - Cross-message contradictions preserved with both quotes for manual review
 */
export function analyseConversationThread(params: {
  threadId?: string;
  projectId?: string | null;
  title?: string;
  messages: ConversationMessage[];
  projectType: ProjectType;
  preferredLanguage?: AnalysisLanguage;
  existingConflicts?: ConversationConflict[];
  ownSpeakerLabels?: string[];
}): ConversationThread {
  const sortedMessages = sortConversationMessages(params.messages);
  const decisions: ConversationDecisionItem[] = [];
  const conflicts: ConversationConflict[] = [];
  const openQuestions: Question[] = [];
  let decCounter = 1;
  let conflictCounter = 1;
  let hasAnyAnalysableMessage = false;

  for (const msg of sortedMessages) {
    const isOwnSpeaker =
      msg.role === 'team' || isOwnSpeakerName(msg.sender, params.ownSpeakerLabels);

    // Messages from an own speaker never create client requirements; questions from them
    // may link as an open clarification question if helpful.
    if (isOwnSpeaker) {
      const trimmedMsg = msg.text.trim();
      if (/\?/.test(trimmedMsg)) {
        const questionSentence = trimmedMsg
          .split(/(?<=[?\n])/)
          .map((s) => s.trim())
          .find((s) => s.endsWith('?') && s.length >= 8);
        if (
          questionSentence &&
          !openQuestions.some((q) => normalise(q.text) === normalise(questionSentence))
        ) {
          openQuestions.push({
            id: `cq_${openQuestions.length + 1}`,
            text: questionSentence,
            priority: 'important',
            relatedRequirementId: null,
            reason: `Clarification question asked by ${msg.sender}.`,
            expectedAnswer: 'free_text',
            status: 'open',
            source: 'rules',
            language: params.preferredLanguage ?? 'en',
          });
        }
      }
      continue;
    }

    const msgQuality = assessInputQuality(msg.text);
    const hasCurrencyReply = /(?:\$|₹|€|£)\s*\d/.test(msg.text);
    if (!msgQuality.isAnalysable && !hasCurrencyReply) {
      continue;
    }
    hasAnyAnalysableMessage = true;

    const detection = detectRequestLanguage(msg.text);
    const effectiveLang: AnalysisLanguage =
      detection.detectedLanguage === 'hi' ||
      detection.detectedLanguage === 'hinglish' ||
      detection.detectedLanguage === 'mixed'
        ? detection.detectedLanguage
        : params.preferredLanguage ?? 'en';

    const ruleResult = runRuleBasedAnalysis(msg.text, params.projectType, effectiveLang);
    const msgIsMod = isModificationPhrase(msg.text);
    const withdrawalTargets = detectWithdrawalTargets(msg.text);

    // 1. Apply withdrawals against active earlier decisions
    const supersededByWithdrawalInMsg = new Set<string>();
    for (const wTarget of withdrawalTargets) {
      for (let i = decisions.length - 1; i >= 0; i--) {
        const earlier = decisions[i];
        if (earlier.briefStatus === 'superseded') continue;
        const earlierFocus = getFocusedSlice(
          earlier.quote,
          earlier.start,
          earlier.focusStart,
          earlier.focusEnd
        );
        const normEarlierFocus = normalise(earlierFocus);
        if (
          tokenOverlapScore(wTarget, `${earlier.description} ${earlierFocus}`) >= 0.4 ||
          normEarlierFocus.includes(wTarget) ||
          (normEarlierFocus.length >= 5 && wTarget.includes(normEarlierFocus))
        ) {
          const wQuote = msg.text.trim();
          const v = verifyQuote(msg.text, wQuote);
          const withdrawId = `cdec_${decCounter++}`;
          decisions.push({
            id: withdrawId,
            messageId: msg.id,
            sender: msg.sender,
            timestamp: msg.timestamp,
            description: `Withdrawn: ${earlier.description}`,
            category: earlier.category,
            coreDecision: earlier.coreDecision,
            polarity: 'exclude',
            quote: v.matchedText ?? wQuote,
            start: v.start,
            end: v.end,
            verification: v.status,
            evolutionStatus: 'withdrawal',
            briefStatus: 'superseded',
            relatedEarlierDecisionId: earlier.id,
            reason: `Client withdrew "${earlierFocus}" in a later message.`,
            detectedLanguage: detection.detectedLanguage,
          });
          earlier.supersededByDecisionId = withdrawId;
          earlier.briefStatus = 'superseded';
          supersededByWithdrawalInMsg.add(earlier.id);
          break;
        }
      }
    }

    // 2. Process rule-extracted items from this message
    for (const req of ruleResult.requirements) {
      const quote = req.quote ?? msg.text;
      const verified = verifyQuote(msg.text, quote);
      const reqFocus = getFocusedSlice(quote, req.start, req.focusStart, req.focusEnd);
      const isUnclear = req.classification === 'unclear';
      const newQtySpec =
        req.category === 'deliverable' ? extractQuantitySpec(reqFocus) : null;
      const newColour = extractColourValue(reqFocus);

      let evolutionStatus: ConversationEvolutionStatus = isUnclear
        ? 'unresolved_ambiguity'
        : 'new_requirement';
      let briefStatus: ConversationBriefStatus = isUnclear ? 'unclear' : 'confirmed';
      let relatedEarlierDecisionId: string | null = null;

      // Check relationship against active earlier decisions
      for (let i = decisions.length - 1; i >= 0; i--) {
        const prev = decisions[i];
        if (prev.briefStatus === 'superseded') continue;
        if (prev.messageId === msg.id) continue;
        const prevFocus = getFocusedSlice(
          prev.quote,
          prev.start,
          prev.focusStart,
          prev.focusEnd
        );

        // Same quote & polarity already confirmed -> already_agreed (unless updating)
        if (
          prev.category === req.category &&
          (prev.polarity ?? 'include') === (req.polarity ?? 'include') &&
          normalise(prevFocus) === normalise(reqFocus) &&
          !isUnclear
        ) {
          evolutionStatus = 'already_agreed';
          briefStatus = 'confirmed';
          relatedEarlierDecisionId = prev.id;
          break;
        }

        // Cross-turn polarity reversal (include <-> exclude) on overlapping deliverable/feature/topic
        if (
          (prev.polarity ?? 'include') !== (req.polarity ?? 'include') &&
          !supersededByWithdrawalInMsg.has(prev.id) &&
          (prev.category === req.category ||
            (prev.coreDecision && prev.coreDecision === req.coreDecision))
        ) {
          const overlap = Math.max(
            tokenOverlapScore(reqFocus, prevFocus),
            tokenOverlapScore(`${req.description} ${reqFocus}`, `${prev.description} ${prevFocus}`)
          );
          const directFocusMatch =
            normalise(reqFocus).length >= 3 &&
            normalise(prevFocus).length >= 3 &&
            (normalise(prevFocus).includes(normalise(reqFocus)) ||
              normalise(reqFocus).includes(normalise(prevFocus)));

          if (overlap >= 0.35 || directFocusMatch) {
            evolutionStatus = req.polarity === 'exclude' ? 'withdrawal' : 'modification';
            briefStatus = isUnclear ? 'unclear' : 'confirmed';
            relatedEarlierDecisionId = prev.id;
            prev.supersededByDecisionId = `cdec_${decCounter}`;
            prev.briefStatus = 'superseded';
            break;
          }
        }

        // Colour modification across messages (e.g. "in blue" -> "make it green")
        const prevColour = extractColourValue(prevFocus);
        if (newColour && prevColour && newColour !== prevColour && msgIsMod) {
          evolutionStatus = 'modification';
          briefStatus = 'confirmed';
          relatedEarlierDecisionId = prev.id;
          prev.supersededByDecisionId = `cdec_${decCounter}`;
          prev.briefStatus = 'superseded';
          break;
        }

        // Quantity evolution across messages (e.g. "5 pages" -> "make it 7 pages", "3 concepts" -> "only 2 concepts")
        const prevQtySpec =
          prev.category === 'deliverable' ? extractQuantitySpec(prevFocus) : null;
        if (
          req.polarity !== 'exclude' &&
          newQtySpec &&
          prevQtySpec &&
          newQtySpec.unit === prevQtySpec.unit &&
          (newQtySpec.count !== prevQtySpec.count || msgIsMod)
        ) {
          evolutionStatus = 'modification';
          briefStatus = isUnclear ? 'unclear' : 'confirmed';
          relatedEarlierDecisionId = prev.id;
          const modId = `cdec_${decCounter}`;
          prev.supersededByDecisionId = modId;
          prev.briefStatus = 'superseded';
          break;
        }

        // Also match if msg talks about separating homepage relative to an earlier page spec
        if (
          req.category === 'deliverable' &&
          req.polarity !== 'exclude' &&
          msgIsMod &&
          prev.category === 'deliverable' &&
          prevQtySpec &&
          (prevQtySpec.unit === 'page' || prevQtySpec.unit === 'screen')
        ) {
          evolutionStatus = 'modification';
          briefStatus = isUnclear ? 'unclear' : 'confirmed';
          relatedEarlierDecisionId = prev.id;
          const modId = `cdec_${decCounter}`;
          prev.supersededByDecisionId = modId;
          prev.briefStatus = 'superseded';
          break;
        }

        // Platform change with modification cue ("WordPress" -> "switch to Shopify")
        if (
          req.category === 'platform' &&
          prev.category === 'platform' &&
          msgIsMod &&
          normalise(prev.quote) !== normalise(quote)
        ) {
          evolutionStatus = 'modification';
          briefStatus = isUnclear ? 'unclear' : 'confirmed';
          relatedEarlierDecisionId = prev.id;
          prev.supersededByDecisionId = `cdec_${decCounter}`;
          prev.briefStatus = 'superseded';
          break;
        }

        // Explicit budget modification even if earlier/newer quote differs
        if (
          req.category === 'budget' &&
          prev.category === 'budget' &&
          msgIsMod &&
          normalise(prev.quote) !== normalise(quote)
        ) {
          evolutionStatus = 'modification';
          briefStatus = isUnclear ? 'unclear' : 'confirmed';
          relatedEarlierDecisionId = prev.id;
          prev.supersededByDecisionId = `cdec_${decCounter}`;
          prev.briefStatus = 'superseded';
          break;
        }

        // Explicit deadline modification with change cue (even if retracted to relative/unclear date)
        if (
          req.category === 'deadline' &&
          prev.category === 'deadline' &&
          msgIsMod &&
          normalise(prev.quote) !== normalise(quote)
        ) {
          evolutionStatus = 'modification';
          briefStatus = isUnclear ? 'unclear' : 'confirmed';
          relatedEarlierDecisionId = prev.id;
          prev.supersededByDecisionId = `cdec_${decCounter}`;
          prev.briefStatus = 'superseded';
          break;
        }

        // Client steps back from an earlier confirmed item into an uncertain/hesitant reversal
        // (e.g., "abhi fix nahi hai", "dekh ke batayenge", "maybe later", "तय नहीं है")
        if (
          isUnclear &&
          prev.briefStatus === 'confirmed' &&
          (prev.category === req.category ||
            (prev.coreDecision && prev.coreDecision === req.coreDecision)) &&
          (msgIsMod ||
            /\b(?:abhi\s+fix\s+nahi|fix\s+nahi|taya?\s+nahi|final\s+nahi|dekh\s+ke|baad\s+mein|bad\s+mein|not\s+sure|uncertain|maybe|hold|postpone|flexible)\b|तय\s+नहीं|पक्का\s+नहीं|बाद\s+में|सोचकर/iu.test(
              msg.text
            ))
        ) {
          evolutionStatus = 'modification';
          briefStatus = 'unclear';
          relatedEarlierDecisionId = prev.id;
          prev.supersededByDecisionId = `cdec_${decCounter}`;
          prev.briefStatus = 'superseded';
          break;
        }

        // Clarification resolving an earlier unclear/pending item in the same category/coreDecision
        if (
          !isUnclear &&
          (prev.briefStatus === 'unclear' || prev.briefStatus === 'pending_clarification') &&
          (prev.category === req.category ||
            (prev.coreDecision && prev.coreDecision === req.coreDecision))
        ) {
          evolutionStatus = 'clarification';
          briefStatus = 'confirmed';
          relatedEarlierDecisionId = prev.id;
          const clarId = `cdec_${decCounter}`;
          prev.supersededByDecisionId = clarId;
          prev.briefStatus = 'superseded';
          break;
        }

        // Cross-message budget conflict (two different concrete values without modification cue)
        if (
          req.category === 'budget' &&
          prev.category === 'budget' &&
          isMonetaryQuote(reqFocus) &&
          isMonetaryQuote(prevFocus)
        ) {
          const prevVal = extractNumericMoney(prevFocus);
          const nextVal = extractNumericMoney(reqFocus);
          if (prevVal !== null && nextVal !== null && prevVal !== nextVal) {
            evolutionStatus = 'contradiction';
            briefStatus = 'conflicting';
            prev.briefStatus = 'conflicting';
            const existingResolution = params.existingConflicts?.find(
              (c) =>
                normalise(c.quoteA) === normalise(prev.quote) &&
                normalise(c.quoteB) === normalise(quote)
            );
            conflicts.push({
              id: `cconf_${conflictCounter++}`,
              topic: 'Conflicting Budget Figures',
              category: 'budget',
              messageAId: prev.messageId,
              senderA: prev.sender,
              timestampA: prev.timestamp,
              quoteA: prev.quote,
              startA: prev.start,
              endA: prev.end,
              messageBId: msg.id,
              senderB: msg.sender,
              timestampB: msg.timestamp,
              quoteB: verified.matchedText ?? quote,
              startB: verified.start,
              endB: verified.end,
              note: `Message from ${prev.sender} stated "${prev.quote}" while ${msg.sender} later stated "${verified.matchedText ?? quote}" without explicitly superseding the earlier amount.`,
              resolution: existingResolution?.resolution ?? 'pending_review',
              dismissed: existingResolution?.dismissed ?? false,
            });
            break;
          }
        }

        // Cross-message deadline conflict when two different concrete dates appear without modification marker
        if (
          req.category === 'deadline' &&
          prev.category === 'deadline' &&
          !isUnclear &&
          prev.briefStatus === 'confirmed' &&
          normalise(prevFocus) !== normalise(reqFocus)
        ) {
          evolutionStatus = 'contradiction';
          briefStatus = 'conflicting';
          prev.briefStatus = 'conflicting';
          const existingResolution = params.existingConflicts?.find(
            (c) =>
              normalise(c.quoteA) === normalise(prev.quote) &&
              normalise(c.quoteB) === normalise(quote)
          );
          conflicts.push({
            id: `cconf_${conflictCounter++}`,
            topic: 'Conflicting Target Deadlines',
            category: 'deadline',
            messageAId: prev.messageId,
            senderA: prev.sender,
            timestampA: prev.timestamp,
            quoteA: prev.quote,
            startA: prev.start,
            endA: prev.end,
            messageBId: msg.id,
            senderB: msg.sender,
            timestampB: msg.timestamp,
            quoteB: verified.matchedText ?? quote,
            startB: verified.start,
            endB: verified.end,
            note: `Two different dates appeared across the thread: "${prev.quote}" and "${verified.matchedText ?? quote}". Confirm the final deadline.`,
            resolution: existingResolution?.resolution ?? 'pending_review',
            dismissed: existingResolution?.dismissed ?? false,
          });
          break;
        }
      }

      // Skip emitting duplicate "already_agreed" entries when identical earlier confirmed item exists
      const decisionId = `cdec_${decCounter++}`;
      const matchedQuestion = ruleResult.questions.find((q) => q.relatedRequirementId === req.id);
      const mappedFocusStart =
        req.focusStart != null && req.focusEnd != null && req.start != null && verified.start !== null
          ? verified.start + Math.max(0, req.focusStart - req.start)
          : null;
      const mappedFocusEnd =
        mappedFocusStart != null && req.focusStart != null && req.focusEnd != null
          ? mappedFocusStart + Math.max(0, req.focusEnd - req.focusStart)
          : null;

      const item: ConversationDecisionItem = {
        id: decisionId,
        messageId: msg.id,
        sender: msg.sender,
        timestamp: msg.timestamp,
        description: req.description,
        category: req.category,
        coreDecision: req.coreDecision,
        polarity: req.polarity ?? 'include',
        quote: verified.matchedText ?? quote,
        start: verified.start,
        end: verified.end,
        focusStart: mappedFocusStart,
        focusEnd: mappedFocusEnd,
        cue: req.cue,
        verification: verified.status,
        evolutionStatus,
        briefStatus,
        relatedEarlierDecisionId,
        supersededByDecisionId: null,
        reason: req.reason,
        detectedLanguage: detection.detectedLanguage,
      };
      decisions.push(item);

      if (briefStatus === 'unclear') {
        if (matchedQuestion) {
          openQuestions.push({
            ...matchedQuestion,
            id: `cq_${openQuestions.length + 1}`,
            relatedRequirementId: decisionId,
            language: effectiveLang,
          });
        } else {
          openQuestions.push({
            id: `cq_${openQuestions.length + 1}`,
            text: getClarificationQuestionTemplate(effectiveLang, 'genericClarify', item.quote),
            priority: 'important',
            relatedRequirementId: decisionId,
            coreDecision: item.coreDecision,
            reason: item.reason ?? 'Ambiguous item from conversation thread.',
            expectedAnswer: 'free_text',
            status: 'open',
            source: req.source === 'client_question' ? 'client_question' : 'rules',
            language: effectiveLang,
          });
        }
      }
    }

    // Surface standalone client questions from this message if not already attached
    for (const q of ruleResult.questions) {
      if (
        q.source === 'client_question' &&
        !openQuestions.some((existing) => normalise(existing.text) === normalise(q.text))
      ) {
        openQuestions.push({
          ...q,
          id: `cq_${openQuestions.length + 1}`,
          language: effectiveLang,
        });
      }
    }

    // Handle explicit "homepage separate from other 6 pages" follow-up if rule extractor emitted count or deliverable
    const separateHomeMatch = msg.text.match(
      /(?:keep|have|make)\s+(?:the\s+)?home\s*page\s+separate\s+from\s+(?:the\s+)?(?:other\s+)?(\d+)\s+(pages?|screens?)/i
    );
    if (separateHomeMatch) {
      const alreadyHasSeparate = decisions.some(
        (d) => d.messageId === msg.id && /separate/i.test(d.description)
      );
      if (!alreadyHasSeparate) {
        const subQuote = separateHomeMatch[0].trim();
        const v = verifyQuote(msg.text, subQuote);
        const modId = `cdec_${decCounter++}`;
        // Supersede any earlier active page-count deliverable (preferring earlier message first)
        let linkedPrevId: string | null = null;
        for (let i = decisions.length - 1; i >= 0; i--) {
          const prev = decisions[i];
          const prevFocus = getFocusedSlice(prev.quote, prev.start, prev.focusStart, prev.focusEnd);
          if (
            prev.messageId !== msg.id &&
            prev.briefStatus !== 'superseded' &&
            prev.category === 'deliverable' &&
            prev.polarity !== 'exclude' &&
            /\b\d+\s*[- ]?\s*(?:pages?|screens?)\b/i.test(prevFocus)
          ) {
            prev.supersededByDecisionId = modId;
            prev.briefStatus = 'superseded';
            linkedPrevId = prev.id;
            break;
          }
        }
        // Also collapse any raw page-count quantity extracted on this same message so it isn't duplicated
        for (let i = decisions.length - 1; i >= 0; i--) {
          const sameMsgDec = decisions[i];
          if (
            sameMsgDec.messageId === msg.id &&
            sameMsgDec.category === 'deliverable' &&
            /\bQuantity:\s*\d+\s*(?:pages?|screens?)\b/i.test(sameMsgDec.description)
          ) {
            decisions.splice(i, 1);
          }
        }
        decisions.push({
          id: modId,
          messageId: msg.id,
          sender: msg.sender,
          timestamp: msg.timestamp,
          description: `Modified deliverable structure: separate homepage + ${separateHomeMatch[1]} ${separateHomeMatch[2]}`,
          category: 'deliverable',
          coreDecision: 'scope',
          polarity: 'include',
          quote: v.matchedText ?? subQuote,
          start: v.start,
          end: v.end,
          verification: v.status,
          evolutionStatus: 'modification',
          briefStatus: 'confirmed',
          relatedEarlierDecisionId: linkedPrevId,
          supersededByDecisionId: null,
          reason: 'Refines page structure across thread while preserving original history.',
          detectedLanguage: detection.detectedLanguage,
        });
      }
    }

    // Also include single-message rule contradictions into thread conflicts
    for (const c of ruleResult.contradictions) {
      conflicts.push({
        id: `cconf_${conflictCounter++}`,
        topic: c.note.slice(0, 48),
        category: 'constraint',
        messageAId: msg.id,
        senderA: msg.sender,
        timestampA: msg.timestamp,
        quoteA: c.quoteA,
        startA: c.startA,
        endA: c.endA,
        messageBId: msg.id,
        senderB: msg.sender,
        timestampB: msg.timestamp,
        quoteB: c.quoteB,
        startB: c.startB,
        endB: c.endB,
        note: c.note,
        resolution: 'pending_review',
        dismissed: false,
      });
    }
  }

  // Mark earlier decision items whose ambiguity was resolved by a later clarification
  for (const d of decisions) {
    if (d.supersededByDecisionId) {
      const target = decisions.find((x) => x.id === d.supersededByDecisionId);
      if (target && target.evolutionStatus === 'clarification') {
        // Remove open question that pointed to this resolved earlier decision
        for (let qi = openQuestions.length - 1; qi >= 0; qi--) {
          if (openQuestions[qi].relatedRequirementId === d.id) {
            openQuestions.splice(qi, 1);
          }
        }
      }
    }
  }

  // Compute missing radar gaps against all active confirmed/unclear decisions
  const pseudoReqs: Requirement[] = decisions
    .filter((d) => d.briefStatus !== 'superseded')
    .map((d) => ({
      id: d.id,
      description: d.description,
      category: d.category,
      classification: d.briefStatus === 'confirmed' ? 'confirmed' : 'unclear',
      polarity: d.polarity ?? 'include',
      quote: d.quote,
      start: d.start,
      end: d.end,
      focusStart: d.focusStart ?? null,
      focusEnd: d.focusEnd ?? null,
      cue: d.cue,
      verification: d.verification,
      userApproved: false,
      source: 'rules',
      coreDecision: d.coreDecision,
      messageId: d.messageId,
      messageSender: d.sender,
      messageTimestamp: d.timestamp,
    }));

  const combinedText = sortedMessages.map((m) => m.text).join('\n');
  const allQuestions =
    decisions.length === 0 && !hasAnyAnalysableMessage
      ? []
      : sortQuestionsByPriority([
          ...openQuestions,
          ...runScopeGapRadar(params.projectType, pseudoReqs, openQuestions, combinedText).questions,
        ]);
  const now = new Date().toISOString();

  return {
    id: params.threadId ?? `thread_${Date.now()}`,
    projectId: params.projectId ?? null,
    title: params.title ?? 'Client Conversation Thread',
    messages: sortedMessages,
    decisions,
    conflicts,
    openQuestions: allQuestions,
    updatedAt: now,
    analysedAt: now,
  };
}

/**
 * Generates the continuously updated brief state from the analysed thread.
 * If an approved immutable scope baseline exists, changes after baseline approval are
 * surfaced as pending Change Requests rather than silently overwriting approved scope.
 */
export function buildConversationUpdatedBrief(
  thread: ConversationThread,
  options?: { activeApprovedVersion?: string | null; approvedAt?: string | null }
): ConversationWorkingBrief {
  const confirmed: ConversationDecisionItem[] = [];
  const unclear: ConversationDecisionItem[] = [];
  const superseded: ConversationDecisionItem[] = [];
  const pendingClarification: ConversationDecisionItem[] = [];

  for (const d of thread.decisions) {
    if (d.briefStatus === 'superseded' || d.supersededByDecisionId) {
      superseded.push(d);
    } else if (d.briefStatus === 'confirmed') {
      confirmed.push(d);
    } else if (d.briefStatus === 'pending_clarification') {
      pendingClarification.push(d);
    } else if (d.briefStatus === 'unclear') {
      unclear.push(d);
    }
  }

  const activeConflicts = thread.conflicts.filter((c) => !c.dismissed);
  const missing = thread.openQuestions.filter((q) => q.status === 'open');

  let requiresChangeRequestCount = 0;
  let postApprovalNotice: string | null = null;

  if (options?.activeApprovedVersion && options?.approvedAt) {
    const approvedMs = Date.parse(options.approvedAt);
    const postMessages = thread.messages.filter((m) => Date.parse(m.timestamp) > approvedMs);
    const postMsgIds = new Set(postMessages.map((m) => m.id));
    requiresChangeRequestCount = thread.decisions.filter(
      (d) => postMsgIds.has(d.messageId) && d.briefStatus !== 'superseded'
    ).length;
    if (requiresChangeRequestCount > 0) {
      postApprovalNotice = `Approved Scope v${options.activeApprovedVersion} remains locked. ${requiresChangeRequestCount} thread update(s) after approval require Change Request review before changing the baseline.`;
    }
  }

  return {
    confirmed,
    unclear,
    missing,
    superseded,
    conflicting: activeConflicts,
    pendingClarification,
    requiresChangeRequestCount,
    postApprovalNotice,
  };
}

/**
 * Projects active non-superseded thread decisions into BriefReady Requirements
 * with full message traceability (`messageId`, `messageSender`, `messageTimestamp`).
 */
export function convertThreadDecisionsToRequirements(
  thread: ConversationThread
): { requirements: Requirement[]; questions: Question[] } {
  const requirements: Requirement[] = thread.decisions
    .filter((d) => d.briefStatus !== 'superseded' && !d.supersededByDecisionId)
    .map((d) => ({
      id: d.id,
      description: d.description,
      category: d.category,
      classification: d.briefStatus === 'confirmed' ? 'confirmed' : 'unclear',
      polarity: d.polarity ?? 'include',
      quote: d.quote,
      start: d.start,
      end: d.end,
      focusStart: d.focusStart ?? null,
      focusEnd: d.focusEnd ?? null,
      cue: d.cue,
      verification: d.verification,
      userApproved: false,
      source: 'rules',
      coreDecision: d.coreDecision,
      reason: d.reason,
      originalLanguage: d.detectedLanguage as AnalysisLanguage | undefined,
      messageId: d.messageId,
      messageSender: d.sender,
      messageTimestamp: d.timestamp,
    }));

  return {
    requirements,
    questions: thread.openQuestions,
  };
}
