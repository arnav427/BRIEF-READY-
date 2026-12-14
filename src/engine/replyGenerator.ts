import { sortQuestionsByPriority } from './radar';
import { normalise } from './verify';
import type {
  AnalysisState,
  Contradiction,
  Question,
  Requirement,
  ScopeChangeRecord,
} from './types';

export type ReplyChannel = 'email' | 'message' | 'whatsapp';
export type ReplyPurpose = 'request_clarification' | 'submit_response' | 'acknowledge_and_clarify';
export type ReplyTone =
  | 'formal_official'
  | 'polite_professional'
  | 'professional'
  | 'friendly'
  | 'formal'
  | 'concise'
  | 'firm_but_polite';

export type CommunicationTemplateId =
  | 'initial_clarification'
  | 'project_scope_confirmation'
  | 'missing_information_request'
  | 'scope_change_notification'
  | 'additional_work_approval_request'
  | 'deadline_clarification'
  | 'budget_clarification'
  | 'final_project_approval'
  | 'acknowledgement_of_client_feedback';

export const COMMUNICATION_TEMPLATES: Array<{
  id: CommunicationTemplateId;
  label: string;
  description: string;
  defaultPurpose: ReplyPurpose;
}> = [
  {
    id: 'initial_clarification',
    label: 'Initial Clarification Message',
    description: 'Clarify vague terms and open questions before locking project scope.',
    defaultPurpose: 'request_clarification',
  },
  {
    id: 'project_scope_confirmation',
    label: 'Project Scope Confirmation',
    description: 'Confirm verified deliverables and commitments before work begins.',
    defaultPurpose: 'acknowledge_and_clarify',
  },
  {
    id: 'missing_information_request',
    label: 'Missing Information Request',
    description: 'Request missing checklist decisions (blockers, hosting, content, acceptance).',
    defaultPurpose: 'request_clarification',
  },
  {
    id: 'scope_change_notification',
    label: 'Scope Change Notification',
    description: 'Highlight new, modified, or conflicting items compared to the original scope.',
    defaultPurpose: 'acknowledge_and_clarify',
  },
  {
    id: 'additional_work_approval_request',
    label: 'Additional Work Approval Request',
    description: 'Request written approval before proceeding with out-of-scope additions.',
    defaultPurpose: 'request_clarification',
  },
  {
    id: 'deadline_clarification',
    label: 'Deadline Clarification',
    description: 'Confirm target launch dates and revision review turnarounds.',
    defaultPurpose: 'request_clarification',
  },
  {
    id: 'budget_clarification',
    label: 'Budget Clarification',
    description: 'Clarify budget parameters and alignment with requested features.',
    defaultPurpose: 'request_clarification',
  },
  {
    id: 'final_project_approval',
    label: 'Final Project Approval Message',
    description: 'Share finalized scope summary and invite formal client approval.',
    defaultPurpose: 'submit_response',
  },
  {
    id: 'acknowledgement_of_client_feedback',
    label: 'Acknowledgement of Client Feedback',
    description: 'Confirm receipt of client feedback/answers and summarize updated alignment.',
    defaultPurpose: 'submit_response',
  },
];

export const COMMUNICATION_TONES: Array<{
  id: ReplyTone;
  label: string;
}> = [
  { id: 'professional', label: 'Professional' },
  { id: 'friendly', label: 'Friendly' },
  { id: 'formal', label: 'Formal' },
  { id: 'concise', label: 'Concise' },
  { id: 'firm_but_polite', label: 'Firm but Polite' },
];

export interface ReplyableItem {
  id: string;
  kind: 'unclear' | 'question' | 'contradiction' | 'missing' | 'scope_change';
  title: string;
  quote: string | null;
  detail: string;
  priority?: 'blocker' | 'important' | 'optional';
}

export interface OfficialReplyInput {
  analysis: AnalysisState;
  projectTitle?: string;
  channel: ReplyChannel;
  purpose: ReplyPurpose;
  tone: ReplyTone;
  templateId?: CommunicationTemplateId;
  officerName: string;
  officerRole?: string;
  personName: string;
  referenceCode?: string;
  repliedToContent?: string;
  includeQuotedContent: boolean;
  includeUnclearItems: boolean;
  includeOpenQuestions: boolean;
  includeContradictions: boolean;
  includeConfirmedSummary: boolean;
  includeScopeChanges?: boolean;
  selectedItemIds?: string[];
  selectedConfirmedIds?: string[];
  selectedScopeChangeIds?: string[];
  itemResponses?: Record<string, string>;
  closingNote?: string;
  additionalNotes?: string;
}

export interface OfficialReplyOutput {
  channel: ReplyChannel;
  subject: string;
  body: string;
  characterCount: number;
  addressedUnclearCount: number;
  addressedQuestionCount: number;
  addressedContradictionCount: number;
  addressedScopeChangeCount: number;
}

function isFormalTone(tone: ReplyTone): boolean {
  return tone === 'formal_official' || tone === 'formal';
}

function isFriendlyTone(tone: ReplyTone): boolean {
  return tone === 'friendly';
}

function isConciseTone(tone: ReplyTone): boolean {
  return tone === 'concise';
}

function isFirmTone(tone: ReplyTone): boolean {
  return tone === 'firm_but_polite';
}

/**
 * Collects all active unclear/vague items, open questions, contradictions,
 * missing checklist gaps, and scope changes that can be addressed in client/officer replies.
 */
export function collectReplyableItems(analysis: AnalysisState): ReplyableItem[] {
  const items: ReplyableItem[] = [];
  const seenKeys = new Set<string>();

  const unclearReqs = analysis.requirements.filter(
    (r) => !r.dismissed && r.verification !== 'unverified' && r.classification === 'unclear'
  );
  for (const r of unclearReqs) {
    items.push({
      id: r.id,
      kind: 'unclear',
      title: r.description,
      quote: r.quote,
      detail: r.reason || 'Vague or subjective wording requires concrete criteria.',
      priority: r.priority,
    });
    if (r.quote) seenKeys.add(normalise(r.quote));
  }

  const openQuestions = sortQuestionsByPriority(
    analysis.questions.filter((q) => q.status === 'open')
  );
  for (const q of openQuestions) {
    const linkedReq = q.relatedRequirementId
      ? analysis.requirements.find((r) => r.id === q.relatedRequirementId)
      : undefined;
    items.push({
      id: q.id,
      kind: 'question',
      title: q.text,
      quote: linkedReq?.quote ?? null,
      detail: q.reason,
      priority: q.priority,
    });
  }

  for (const c of analysis.contradictions.filter((item) => !item.dismissed)) {
    items.push({
      id: c.id,
      kind: 'contradiction',
      title: `Conflict: “${c.quoteA}” vs. “${c.quoteB}”`,
      quote: `${c.quoteA} / ${c.quoteB}`,
      detail: c.note,
      priority: 'blocker',
    });
  }

  const missingReqs = analysis.requirements.filter(
    (r) =>
      !r.dismissed &&
      r.classification === 'missing' &&
      !openQuestions.some((q) => q.relatedRequirementId === r.id)
  );
  for (const m of missingReqs) {
    items.push({
      id: m.id,
      kind: 'missing',
      title: m.description.replace(/^Missing:\s*not stated by the client\s*—\s*/i, ''),
      quote: null,
      detail: m.reason || 'Required project decision not yet stated.',
      priority: m.priority,
    });
  }

  for (const sc of (analysis.scopeChanges ?? []).filter((c) => c.decision !== 'dismissed')) {
    items.push({
      id: sc.id,
      kind: 'scope_change',
      title: sc.title,
      quote: sc.newQuote,
      detail: sc.reason,
      priority:
        sc.classification === 'contradictory' || sc.classification === 'removed'
          ? 'blocker'
          : 'important',
    });
  }

  return items;
}

function formatQuotedBlock(text: string, channel: ReplyChannel): string {
  const cleaned = text.trim();
  if (!cleaned) return '';
  if (channel === 'whatsapp') {
    return cleaned
      .split(/\r?\n/)
      .map((line) => `> ${line.trim()}`)
      .filter((line) => line !== '>')
      .join('\n');
  }
  return `“${cleaned}”`;
}

function buildTemplateSubjectPrefix(
  templateId: CommunicationTemplateId | undefined,
  purpose: ReplyPurpose
): string {
  switch (templateId) {
    case 'project_scope_confirmation':
      return 'Project Scope Confirmation';
    case 'missing_information_request':
      return 'Missing Project Information Request';
    case 'scope_change_notification':
      return 'Scope Change Notification';
    case 'additional_work_approval_request':
      return 'Additional Work Approval Request';
    case 'deadline_clarification':
      return 'Timeline & Deadline Clarification';
    case 'budget_clarification':
      return 'Budget & Constraint Clarification';
    case 'final_project_approval':
      return 'Final Project Scope Approval Request';
    case 'acknowledgement_of_client_feedback':
      return 'Acknowledgement of Your Feedback';
    case 'initial_clarification':
    default:
      return purpose === 'submit_response'
        ? 'Official Response'
        : purpose === 'acknowledge_and_clarify'
          ? 'Acknowledgement & Clarification Request'
          : 'Request for Clarification';
  }
}

function buildOpeningLine(params: {
  purpose: ReplyPurpose;
  tone: ReplyTone;
  templateId?: CommunicationTemplateId;
  referenceLabel: string;
}): string {
  const { purpose, tone, templateId, referenceLabel } = params;
  const refClause = referenceLabel ? ` regarding ${referenceLabel}` : '';

  if (templateId === 'project_scope_confirmation') {
    if (isConciseTone(tone)) {
      return `Please confirm the verified scope summary${refClause} below before work begins.`;
    }
    if (isFriendlyTone(tone)) {
      return `Thanks for sharing your details${refClause}! Here is a clear summary of what is confirmed so far so we stay completely aligned before starting.`;
    }
    return `Please find below the verified scope summary${refClause} for your confirmation prior to commencing work.`;
  }

  if (templateId === 'missing_information_request') {
    if (isConciseTone(tone)) {
      return `To finalize scope${refClause}, please provide the missing project details below.`;
    }
    return isFirmTone(tone)
      ? `Before we can commit to delivery dates or scope boundaries${refClause}, we require confirmation on the missing items listed below.`
      : `To complete the project brief${refClause} accurately, kindly provide details on the missing decisions listed below.`;
  }

  if (templateId === 'scope_change_notification') {
    if (isConciseTone(tone)) {
      return `Your recent message${refClause} introduces items that differ from our baseline scope—please review below.`;
    }
    return isFirmTone(tone)
      ? `Following a comparison against our approved baseline scope${refClause}, the items below represent additions or changes outside the original agreement and require explicit confirmation.`
      : `Thank you for your follow-up message${refClause}. We reviewed it against the existing baseline scope and flagged the changes below for alignment.`;
  }

  if (templateId === 'additional_work_approval_request') {
    return isFirmTone(tone)
      ? `Work on the additional items noted${refClause} will begin only after we receive your written approval on the scope updates listed below.`
      : `Before proceeding with the additional work requested${refClause}, please review and confirm the scope additions below.`;
  }

  if (templateId === 'deadline_clarification') {
    return isConciseTone(tone)
      ? `Please confirm the exact target dates and review turnarounds${refClause} below.`
      : `To ensure our delivery schedule${refClause} is realistic and agreed, please confirm the timeline and deadline details below.`;
  }

  if (templateId === 'budget_clarification') {
    return isConciseTone(tone)
      ? `Please confirm your target budget parameters${refClause} so we can align deliverables accordingly.`
      : `Before finalizing the technical scope${refClause}, kindly clarify the budget expectations and constraints noted below.`;
  }

  if (templateId === 'final_project_approval') {
    return isFriendlyTone(tone)
      ? `Everything is organized and ready for sign-off${refClause}! Please review the confirmed scope below and let us know if you approve starting work.`
      : `The project brief${refClause} is now ready for final review. Please confirm your approval of the verified scope items detailed below.`;
  }

  if (templateId === 'acknowledgement_of_client_feedback') {
    return isFormalTone(tone)
      ? `I acknowledge receipt of your feedback${refClause} and have recorded the updates summarized below.`
      : `Thank you for your feedback${refClause}. Below is a summary of how your responses have been reflected in the project scope.`;
  }

  if (isFormalTone(tone)) {
    if (purpose === 'submit_response') {
      return `Please find below my official response and clarifications${refClause} addressing the points and questions raised.`;
    }
    if (purpose === 'acknowledge_and_clarify') {
      return `I acknowledge receipt of the communication${refClause}. To ensure complete alignment before proceeding, please confirm the confirmed points and clarify the items detailed below.`;
    }
    return `With reference to the communication${refClause}, kindly clarify the following unclear terms and open questions before finalisation.`;
  }

  if (isConciseTone(tone)) {
    return purpose === 'submit_response'
      ? `Here is my concise response${refClause} to the questions raised:`
      : `Before proceeding${refClause}, please clarify the items below:`;
  }

  if (isFirmTone(tone)) {
    return `To avoid ambiguity or scope drift${refClause}, please confirm and clarify each point below before we lock the brief.`;
  }

  if (isFriendlyTone(tone)) {
    return purpose === 'submit_response'
      ? `Thanks for your message${refClause}! Here are my replies to the points noted:`
      : `Thanks for sharing your request${refClause}! Before we get started, could you quickly clarify a few items below?`;
  }

  if (purpose === 'submit_response') {
    return `Thank you for your message${refClause}. Below is my reply addressing the questions and unclear points noted.`;
  }
  if (purpose === 'acknowledge_and_clarify') {
    return `Thanks for sharing the details${refClause}. I have noted the confirmed points and would appreciate clarification on a few items below.`;
  }
  return `Thanks for sharing the request${refClause}. Before moving forward, could you please clarify the following unclear details and questions?`;
}

function buildClosingSignOff(tone: ReplyTone, personName: string): string[] {
  const sender = personName.trim() || 'Authorized Representative';
  if (isFormalTone(tone)) {
    return ['Respectfully,', sender];
  }
  if (isFriendlyTone(tone)) {
    return ['Warm regards,', sender];
  }
  if (isConciseTone(tone)) {
    return ['Thanks,', sender];
  }
  return ['Best regards,', sender];
}

function formatUnclearPoint(
  req: Requirement,
  index: number,
  responseText: string | undefined,
  channel: ReplyChannel,
  purpose: ReplyPurpose
): string {
  const quoteLabel = req.quote ? `“${req.quote}”` : req.description;
  const note = req.reason ? req.reason.replace(/\.$/, '') : 'needs specific measurable criteria';
  const reply = responseText?.trim();

  if (channel === 'whatsapp') {
    if (reply) {
      return `${index}. *Regarding ${quoteLabel}:* ${reply}`;
    }
    if (purpose === 'submit_response') {
      return `${index}. *Regarding ${quoteLabel}:* ${req.description} — pending final confirmation.`;
    }
    return `${index}. *Unclear phrase ${quoteLabel}:* ${note}. Please specify the exact requirement.`;
  }

  if (channel === 'message') {
    if (reply) {
      return `${index}. Re ${quoteLabel}: ${reply}`;
    }
    if (purpose === 'submit_response') {
      return `${index}. Re ${quoteLabel}: ${req.description} — pending final confirmation.`;
    }
    return `${index}. Re ${quoteLabel} — ${note}. Please confirm the exact requirement.`;
  }

  if (reply) {
    return `${index}. Regarding ${quoteLabel} (${req.description}):\n   Response: ${reply}`;
  }
  return `${index}. Quoted wording: ${quoteLabel}\n   Clarification needed: ${req.description} (${note}). Kindly confirm the exact specification.`;
}

function formatQuestionPoint(
  q: Question,
  index: number,
  responseText: string | undefined,
  channel: ReplyChannel
): string {
  const reply = responseText?.trim() || (q.status === 'answered' ? q.answer?.trim() : '');
  const priorityTag =
    q.priority === 'blocker' ? 'Critical' : q.priority === 'important' ? 'Important' : 'Optional';

  if (channel === 'whatsapp') {
    if (reply) {
      return `${index}. *${q.text}*\n   Reply: ${reply}`;
    }
    return `${index}. *(${priorityTag})* ${q.text}`;
  }

  if (channel === 'message') {
    if (reply) {
      return `${index}. ${q.text} — Reply: ${reply}`;
    }
    return `${index}. [${priorityTag}] ${q.text}`;
  }

  if (reply) {
    return `${index}. [${priorityTag}] ${q.text}\n   Response: ${reply}`;
  }
  return `${index}. [${priorityTag}] ${q.text}\n   Context: ${q.reason}`;
}

function formatContradictionPoint(
  c: Contradiction,
  index: number,
  responseText: string | undefined,
  channel: ReplyChannel
): string {
  const reply = responseText?.trim();
  const base = `Conflicting details noted between “${c.quoteA}” and “${c.quoteB}” (${c.note}).`;
  if (channel === 'whatsapp') {
    return reply
      ? `${index}. *Conflict (“${c.quoteA}” vs. “${c.quoteB}”):* ${reply}`
      : `${index}. *Conflict to resolve:* ${base} Please confirm which applies.`;
  }
  if (channel === 'message') {
    return reply
      ? `${index}. Conflict (“${c.quoteA}” vs “${c.quoteB}”): ${reply}`
      : `${index}. ${base} Please confirm which applies.`;
  }
  return reply
    ? `${index}. Conflicting terms (“${c.quoteA}” vs. “${c.quoteB}”):\n   Response: ${reply}`
    : `${index}. ${base}\n   Kindly confirm which requirement takes precedence.`;
}

function formatScopeChangePoint(
  sc: ScopeChangeRecord,
  index: number,
  responseText: string | undefined,
  channel: ReplyChannel
): string {
  const reply = responseText?.trim();
  const quotePart = sc.newQuote ? ` (“${sc.newQuote}”)` : '';
  const tag = sc.classification.replace('_', ' ');
  if (channel === 'whatsapp') {
    return reply
      ? `${index}. *Scope Change [${tag}]:* ${sc.title}${quotePart}\n   Note: ${reply}`
      : `${index}. *Scope Change [${tag}]:* ${sc.title}${quotePart} — ${sc.impactSummary}`;
  }
  if (channel === 'message') {
    return reply
      ? `${index}. [${tag}] ${sc.title}${quotePart} — ${reply}`
      : `${index}. [${tag}] ${sc.title}${quotePart} — ${sc.reason}`;
  }
  return reply
    ? `${index}. [${tag.toUpperCase()}] ${sc.title}${quotePart}\n   Response / Action: ${reply}`
    : `${index}. [${tag.toUpperCase()}] ${sc.title}${quotePart}\n   Impact: ${sc.impactSummary} Please confirm how you would like to proceed.`;
}

/**
 * Deterministically generates official client/officer communications tailored to
 * Email, Messages (SMS/Teams/Slack), or WhatsApp across 9 structured templates and 5 tones.
 * Never fabricates names, costs, hours, or deadlines absent from the project state.
 */
export function generateOfficialReply(input: OfficialReplyInput): OfficialReplyOutput {
  const {
    analysis,
    projectTitle,
    channel,
    purpose,
    tone,
    templateId,
    officerName,
    officerRole,
    personName,
    referenceCode,
    repliedToContent,
    includeQuotedContent,
    includeUnclearItems,
    includeOpenQuestions,
    includeContradictions,
    includeConfirmedSummary,
    includeScopeChanges = true,
    selectedItemIds,
    selectedConfirmedIds,
    selectedScopeChangeIds,
    itemResponses = {},
    closingNote,
    additionalNotes,
  } = input;

  const selectedSet = selectedItemIds ? new Set(selectedItemIds) : null;
  const isSelected = (id: string) => (selectedSet ? selectedSet.has(id) : true);

  const unclearItems = includeUnclearItems
    ? analysis.requirements.filter(
        (r) =>
          !r.dismissed &&
          r.verification !== 'unverified' &&
          r.classification === 'unclear' &&
          isSelected(r.id)
      )
    : [];

  const openQuestions = includeOpenQuestions
    ? sortQuestionsByPriority(
        analysis.questions.filter((q) => {
          if (q.status !== 'open' || !isSelected(q.id)) return false;
          if (templateId === 'deadline_clarification') {
            return q.coreDecision === 'deadline' || q.expectedAnswer === 'date' || selectedSet !== null;
          }
          if (templateId === 'budget_clarification') {
            return q.coreDecision === 'budget' || q.expectedAnswer === 'number' || selectedSet !== null;
          }
          return true;
        })
      )
    : [];

  const contradictions = includeContradictions
    ? analysis.contradictions.filter((c) => !c.dismissed && isSelected(c.id))
    : [];

  const scopeChanges = includeScopeChanges
    ? (analysis.scopeChanges ?? []).filter((sc) => {
        if (sc.decision === 'dismissed') return false;
        if (selectedScopeChangeIds) return selectedScopeChangeIds.includes(sc.id);
        return selectedSet ? selectedSet.has(sc.id) : sc.classification !== 'existing';
      })
    : [];

  const missingChecklistItems =
    templateId === 'missing_information_request'
      ? analysis.requirements.filter(
          (r) =>
            !r.dismissed &&
            r.classification === 'missing' &&
            !openQuestions.some((q) => q.relatedRequirementId === r.id) &&
            isSelected(r.id)
        )
      : [];

  const confirmedSelectionSet = selectedConfirmedIds ? new Set(selectedConfirmedIds) : null;
  const shouldIncludeConfirmed =
    includeConfirmedSummary ||
    templateId === 'project_scope_confirmation' ||
    templateId === 'final_project_approval';

  const confirmedItems = shouldIncludeConfirmed
    ? analysis.requirements.filter(
        (r) =>
          !r.dismissed &&
          r.polarity !== 'exclude' &&
          r.classification === 'confirmed' &&
          (r.verification === 'verified' || r.userApproved) &&
          (confirmedSelectionSet ? confirmedSelectionSet.has(r.id) : true)
      )
    : [];

  const refParts = [projectTitle?.trim(), referenceCode?.trim()].filter(Boolean);
  const referenceLabel = refParts.join(' · ');

  const recipientDisplay = [officerName.trim() || 'Client / Officer', officerRole?.trim()]
    .filter(Boolean)
    .join(' — ');

  const subjectPrefix = buildTemplateSubjectPrefix(templateId, purpose);
  const subject = referenceLabel
    ? `${subjectPrefix}: ${referenceLabel}`
    : `${subjectPrefix} — Scope & Clarification Summary`;

  const lines: string[] = [];

  // Greeting / Header
  if (channel === 'email') {
    lines.push(`Subject: ${subject}`);
    if (referenceCode?.trim()) {
      lines.push(`Reference: ${referenceCode.trim()}`);
    }
    lines.push('');
    lines.push(
      isFormalTone(tone)
        ? `Dear ${recipientDisplay},`
        : isFriendlyTone(tone)
          ? `Hi ${officerName.trim() || 'there'},`
          : `Hello ${officerName.trim() || 'Client / Officer'},`
    );
    lines.push('');
  } else if (channel === 'whatsapp') {
    lines.push(`*${subject}*`);
    lines.push('');
    lines.push(
      isFormalTone(tone)
        ? `Dear ${recipientDisplay},`
        : `Hello ${officerName.trim() || 'there'},`
    );
    lines.push('');
  } else {
    lines.push(
      isFormalTone(tone)
        ? `Dear ${recipientDisplay},`
        : `Hi ${officerName.trim() || 'there'},`
    );
    if (referenceLabel) {
      lines.push(`Ref: ${referenceLabel}`);
    }
    lines.push('');
  }

  // Opening
  lines.push(buildOpeningLine({ purpose, tone, templateId, referenceLabel }));
  lines.push('');

  // Replied-to content quote block
  const effectiveQuote = repliedToContent?.trim();
  if (includeQuotedContent && effectiveQuote) {
    if (channel === 'whatsapp') {
      lines.push('*In reply to content:*');
      lines.push(formatQuotedBlock(effectiveQuote, 'whatsapp'));
    } else if (channel === 'email') {
      lines.push('In reply to the following content:');
      lines.push(formatQuotedBlock(effectiveQuote, 'email'));
    } else {
      lines.push(`Re: ${formatQuotedBlock(effectiveQuote, 'message')}`);
    }
    lines.push('');
  }

  let runningIndex = 1;

  // Scope changes block (when relevant)
  if (scopeChanges.length > 0) {
    if (channel === 'whatsapp') {
      lines.push('*Scope Changes Requiring Alignment*');
    } else if (channel === 'email') {
      lines.push('Scope Changes / Additions Requiring Confirmation:');
    } else {
      lines.push('Scope changes to confirm:');
    }
    scopeChanges.forEach((sc) => {
      lines.push(formatScopeChangePoint(sc, runningIndex++, itemResponses[sc.id], channel));
    });
    lines.push('');
  }

  // Unclear / Vague clauses
  if (unclearItems.length > 0) {
    if (channel === 'whatsapp') {
      lines.push('*Clarifications on Unclear / Vague Terms*');
    } else if (channel === 'email') {
      lines.push('Clarifications on Unclear / Vague Items:');
    } else {
      lines.push('Unclear items to clarify:');
    }

    unclearItems.forEach((req) => {
      lines.push(formatUnclearPoint(req, runningIndex++, itemResponses[req.id], channel, purpose));
    });
    lines.push('');
  }

  // Open questions
  if (openQuestions.length > 0) {
    if (channel === 'whatsapp') {
      lines.push('*Questions & Responses*');
    } else if (channel === 'email') {
      lines.push('Questions Requiring Confirmation:');
    } else {
      lines.push('Questions:');
    }

    openQuestions.forEach((q) => {
      lines.push(formatQuestionPoint(q, runningIndex++, itemResponses[q.id], channel));
    });
    lines.push('');
  }

  // Contradictions
  if (contradictions.length > 0) {
    if (channel === 'whatsapp') {
      lines.push('*Conflicting Details to Resolve*');
    } else if (channel === 'email') {
      lines.push('Conflicting Statements to Resolve:');
    } else {
      lines.push('Conflicts to resolve:');
    }

    contradictions.forEach((c) => {
      lines.push(formatContradictionPoint(c, runningIndex++, itemResponses[c.id], channel));
    });
    lines.push('');
  }

  // Confirmed summary (strictly verified / user-approved)
  if (confirmedItems.length > 0) {
    if (channel === 'whatsapp') {
      lines.push('*Confirmed Scope Details*');
    } else if (channel === 'email') {
      lines.push('Confirmed Scope Details Already Noted:');
    } else {
      lines.push('Confirmed so far:');
    }
    confirmedItems.slice(0, 12).forEach((item) => {
      const snippet = item.quote ? `${item.description} (“${item.quote}”)` : item.description;
      lines.push(`- ${snippet}`);
    });
    lines.push('');
  }

  // Missing checklist decisions (when using Missing Information Request template and gaps lack open questions)
  if (missingChecklistItems.length > 0) {
    if (channel === 'whatsapp') {
      lines.push('*Missing Project Information Needed*');
    } else if (channel === 'email') {
      lines.push('Missing Project Information Required:');
    } else {
      lines.push('Missing details needed:');
    }
    missingChecklistItems.forEach((m) => {
      const label = m.description.replace(/^Missing:\s*not stated by the client\s*—\s*/i, '');
      const resp = itemResponses[m.id]?.trim();
      if (channel === 'whatsapp') {
        lines.push(resp ? `${runningIndex++}. *${label}:* ${resp}` : `${runningIndex++}. *${label}:* Please confirm details.`);
      } else {
        lines.push(resp ? `${runningIndex++}. ${label} — ${resp}` : `${runningIndex++}. ${label} — Please specify.`);
      }
    });
    lines.push('');
  }

  // Fallback if user disabled or has zero items selected
  if (
    unclearItems.length === 0 &&
    openQuestions.length === 0 &&
    contradictions.length === 0 &&
    scopeChanges.length === 0 &&
    missingChecklistItems.length === 0 &&
    confirmedItems.length === 0
  ) {
    lines.push(
      purpose === 'submit_response'
        ? 'All currently listed items are noted and confirmed with no outstanding unclear clauses.'
        : 'Please confirm if there are any additional details or conditions to note before proceeding.'
    );
    lines.push('');
  }

  if (additionalNotes?.trim()) {
    lines.push(additionalNotes.trim());
    lines.push('');
  }

  // Closing
  if (closingNote?.trim()) {
    lines.push(closingNote.trim());
    lines.push('');
  } else if (purpose !== 'submit_response') {
    lines.push(
      isFormalTone(tone)
        ? 'Once your official confirmation is received, we will update the formal brief accordingly.'
        : isFirmTone(tone)
          ? 'We will lock the project brief and schedule kickoff as soon as these items are confirmed in writing.'
          : 'Once you confirm these points, I will update the project brief and share the next steps.'
    );
    lines.push('');
  }

  lines.push(...buildClosingSignOff(tone, personName));

  const body = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();

  return {
    channel,
    subject,
    body,
    characterCount: body.length,
    addressedUnclearCount: unclearItems.length,
    addressedQuestionCount: openQuestions.length,
    addressedContradictionCount: contradictions.length,
    addressedScopeChangeCount: scopeChanges.length,
  };
}
