import type {
  ActorType,
  AnalysisState,
  Category,
  Classification,
  DecisionEventType,
  ProjectDecisionEvent,
  Requirement,
  Verification,
} from './types';

export interface TimelineItem {
  id: string;
  requirement: Requirement;
  category: 'deadline' | 'revision';
  classification: Classification;
  verification: Verification;
  label: string;
  quote: string | null;
  /** Resolved calendar date if a concrete or relative timeframe could be mapped */
  date: Date | null;
  /** Exact ISO yyyy-mm-dd for tabular display */
  isoDate: string | null;
  /** Human-readable date label (e.g. "20 Jan 2027" or "Est. +14 days (20 Dec)") */
  dateLabel: string;
  /** Whether date was explicit, calculated from relative phrasing, or unscheduled */
  precision: 'exact_date' | 'relative_estimate' | 'unscheduled';
  /** Normalized 0..100 position along the graphical date axis (null if unscheduled) */
  axisPercent: number | null;
}

export interface TimelineModel {
  anchorDate: Date;
  minDate: Date;
  maxDate: Date;
  scheduled: TimelineItem[];
  unscheduled: TimelineItem[];
  ticks: Array<{ isoDate: string; label: string; percent: number }>;
}

export type TimelineEventCategoryFilter =
  | 'all'
  | 'requirements'
  | 'clarifications'
  | 'scope_changes'
  | 'approvals'
  | 'user_edits';

export const DECISION_EVENT_LABELS: Record<DecisionEventType, string> = {
  project_created: 'Project created',
  request_analysed: 'Request analysed',
  requirement_added: 'Requirement added',
  requirement_edited: 'Requirement edited',
  requirement_verified: 'Requirement verified',
  question_answered: 'Question answered',
  decision_na: 'Decision marked N/A',
  brief_updated: 'Brief updated',
  scope_change_detected: 'Scope change detected',
  scope_change_accepted: 'Scope change accepted',
  scope_change_rejected: 'Scope change rejected',
  client_approval_requested: 'Client approval requested',
  client_approval_received: 'Client approval received',
  conversation_message_added: 'Client message added',
  conversation_analysed: 'Conversation thread analysed',
  change_request_created: 'Change request created',
  change_request_approved: 'Change request approved',
  change_request_rejected: 'Change request rejected',
  scope_version_created: 'Scope version created',
  client_clarification_recorded: 'Client clarification recorded',
};

const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

function startOfDayUtc(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function toIsoDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatShortDate(d: Date): string {
  return `${d.getUTCDate()} ${SHORT_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function resolveMonthDayYear(day: number, monthIdx: number, explicitYear: number | null, anchor: Date): Date | null {
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return null;
  let year = explicitYear ?? anchor.getUTCFullYear();
  let candidate = new Date(Date.UTC(year, monthIdx, day));
  if (candidate.getUTCMonth() !== monthIdx) return null;
  if (explicitYear === null && candidate.getTime() < anchor.getTime() - 30 * 86_400_000) {
    year += 1;
    candidate = new Date(Date.UTC(year, monthIdx, day));
  }
  return candidate;
}

export function parseDateFromRequirement(
  req: Requirement,
  anchorInput: Date
): { date: Date | null; dateLabel: string; precision: TimelineItem['precision'] } {
  const anchor = startOfDayUtc(anchorInput);
  let focusedQuote = '';
  if (
    req.quote &&
    req.start != null &&
    req.focusStart != null &&
    req.focusEnd != null &&
    req.focusEnd > req.focusStart
  ) {
    const relStart = Math.max(0, req.focusStart - req.start);
    const relEnd = Math.min(req.quote.length, req.focusEnd - req.start);
    if (relEnd > relStart) {
      focusedQuote = req.quote.slice(relStart, relEnd);
    }
  }
  const text = focusedQuote
    ? `${focusedQuote} ${req.description}`.trim()
    : `${req.quote ?? ''} ${req.description}`.trim();

  // 1. ISO yyyy-mm-dd
  const isoMatch = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]) - 1;
    const d = Number(isoMatch[3]);
    const dt = new Date(Date.UTC(y, m, d));
    if (!Number.isNaN(dt.getTime()) && dt.getUTCMonth() === m) {
      return { date: dt, dateLabel: formatShortDate(dt), precision: 'exact_date' };
    }
  }

  // 2. "20 Jan", "20th January 2027"
  const dmyMatch = text.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?:,?\s+(\d{4}))?\b/i
  );
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const monthIdx = MONTHS[dmyMatch[2].toLowerCase()];
    const year = dmyMatch[3] ? Number(dmyMatch[3]) : null;
    const dt = resolveMonthDayYear(day, monthIdx, year, anchor);
    if (dt) {
      return { date: dt, dateLabel: formatShortDate(dt), precision: 'exact_date' };
    }
  }

  // 3. "Jan 20", "January 20, 2027"
  const mdyMatch = text.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i
  );
  if (mdyMatch) {
    const monthIdx = MONTHS[mdyMatch[1].toLowerCase()];
    const day = Number(mdyMatch[2]);
    const year = mdyMatch[3] ? Number(mdyMatch[3]) : null;
    const dt = resolveMonthDayYear(day, monthIdx, year, anchor);
    if (dt) {
      return { date: dt, dateLabel: formatShortDate(dt), precision: 'exact_date' };
    }
  }

  // 4. Slash date dd/mm/yyyy or mm/dd/yyyy (prefer dd/mm when first > 12)
  const slashMatch = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    let y = slashMatch[3] ? Number(slashMatch[3]) : anchor.getUTCFullYear();
    if (y < 100) y += 2000;
    const day = p1 > 12 ? p1 : p2 > 12 ? p2 : p1;
    const monthIdx = (p1 > 12 ? p2 : p2 > 12 ? p1 : p2) - 1;
    const dt = resolveMonthDayYear(day, monthIdx, slashMatch[3] ? y : null, anchor);
    if (dt) {
      return { date: dt, dateLabel: formatShortDate(dt), precision: 'exact_date' };
    }
  }

  // 5. Relative numeric duration: "within 2 weeks", "in 10 days", "within 1 month"
  const relNumMatch = text.match(/\b(?:within|in)\s+(\d+)\s+(days?|weeks?|months?)\b/i);
  if (relNumMatch) {
    const amount = Number(relNumMatch[1]);
    const unit = relNumMatch[2].toLowerCase();
    const dt = new Date(anchor.getTime());
    if (unit.startsWith('day')) dt.setUTCDate(dt.getUTCDate() + amount);
    else if (unit.startsWith('week')) dt.setUTCDate(dt.getUTCDate() + amount * 7);
    else if (unit.startsWith('month')) dt.setUTCMonth(dt.getUTCMonth() + amount);
    return {
      date: dt,
      dateLabel: `Est. ${formatShortDate(dt)} (+${amount} ${unit})`,
      precision: 'relative_estimate',
    };
  }

  // 6. Relative weekday / end-of-period phrasing ("next Friday", "end of week", "end of month")
  const nextWeekdayMatch = text.match(/\bnext\s+(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i);
  if (nextWeekdayMatch) {
    const targetDay = WEEKDAYS[nextWeekdayMatch[1].toLowerCase()];
    const currentDay = anchor.getUTCDay();
    const delta = ((targetDay - currentDay + 7) % 7) + 7;
    const dt = new Date(anchor.getTime());
    dt.setUTCDate(dt.getUTCDate() + delta);
    return {
      date: dt,
      dateLabel: `Est. ${formatShortDate(dt)} (${nextWeekdayMatch[0]})`,
      precision: 'relative_estimate',
    };
  }

  if (/\bend\s+of\s+(?:the\s+|this\s+)?week\b/i.test(text)) {
    const dt = new Date(anchor.getTime());
    const daysToFriday = (5 - anchor.getUTCDay() + 7) % 7 || 7;
    dt.setUTCDate(dt.getUTCDate() + daysToFriday);
    return {
      date: dt,
      dateLabel: `Est. ${formatShortDate(dt)} (end of week)`,
      precision: 'relative_estimate',
    };
  }

  if (/\bend\s+of\s+(?:the\s+|this\s+)?month\b/i.test(text)) {
    const dt = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0));
    return {
      date: dt,
      dateLabel: `Est. ${formatShortDate(dt)} (end of month)`,
      precision: 'relative_estimate',
    };
  }

  return {
    date: null,
    dateLabel:
      req.classification === 'missing'
        ? 'Missing — date or allowance not provided'
        : 'Unscheduled — needs exact date',
    precision: 'unscheduled',
  };
}

function isTimelineCategory(cat: Category): cat is 'deadline' | 'revision' {
  return cat === 'deadline' || cat === 'revision';
}

/**
 * Maps requirements with `'deadline'` or `'revision'` categories onto a chronological
 * date-based model + an explicit unscheduled lane for relative/missing items without dates.
 */
export function buildTimelineModel(
  requirements: Requirement[],
  anchorIso?: string | null
): TimelineModel {
  const parsedAnchor = anchorIso ? new Date(anchorIso) : new Date();
  const anchorDate = startOfDayUtc(
    Number.isNaN(parsedAnchor.getTime()) ? new Date() : parsedAnchor
  );

  const relevant = requirements.filter(
    (r) => !r.dismissed && r.polarity !== 'exclude' && isTimelineCategory(r.category)
  );

  const mapped: TimelineItem[] = relevant.map((req) => {
    const parsed = parseDateFromRequirement(req, anchorDate);
    return {
      id: req.id,
      requirement: req,
      category: req.category as 'deadline' | 'revision',
      classification: req.classification,
      verification: req.verification,
      label: req.description.replace(/^Missing:\s*not stated by the client\s*—\s*/i, ''),
      quote: req.quote,
      date: parsed.date,
      isoDate: parsed.date ? toIsoDate(parsed.date) : null,
      dateLabel: parsed.dateLabel,
      precision: parsed.precision,
      axisPercent: null,
    };
  });

  const scheduled = mapped
    .filter((item): item is TimelineItem & { date: Date } => item.date !== null)
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  const unscheduled = mapped.filter((item) => item.date === null);

  let minDate = anchorDate;
  let maxDate = new Date(anchorDate.getTime() + 14 * 86_400_000);

  if (scheduled.length > 0) {
    const firstScheduled = scheduled[0].date;
    const lastScheduled = scheduled[scheduled.length - 1].date;
    if (firstScheduled && lastScheduled) {
      minDate = firstScheduled.getTime() < anchorDate.getTime() ? firstScheduled : anchorDate;
      maxDate =
        lastScheduled.getTime() > minDate.getTime()
          ? lastScheduled
          : new Date(minDate.getTime() + 7 * 86_400_000);
    }
  }

  const totalSpanMs = Math.max(86_400_000, maxDate.getTime() - minDate.getTime());

  for (const item of scheduled) {
    if (!item.date) continue;
    const rawPct = ((item.date.getTime() - minDate.getTime()) / totalSpanMs) * 100;
    item.axisPercent = Math.max(4, Math.min(96, Math.round(rawPct * 10) / 10));
  }

  const tickCount = 4;
  const ticks: TimelineModel['ticks'] = [];
  for (let i = 0; i < tickCount; i++) {
    const ratio = i / (tickCount - 1);
    const tickDate = startOfDayUtc(new Date(minDate.getTime() + totalSpanMs * ratio));
    ticks.push({
      isoDate: toIsoDate(tickDate),
      label: formatShortDate(tickDate),
      percent: Math.round(ratio * 100),
    });
  }

  return {
    anchorDate,
    minDate,
    maxDate,
    scheduled,
    unscheduled,
    ticks,
  };
}

export function mapChangeLogActionToDecisionEventType(
  action: string,
  field: string
): DecisionEventType {
  const act = action.toLowerCase();
  const fld = field.toLowerCase();
  if (act.includes('approve')) return 'requirement_verified';
  if (act.includes('add')) return 'requirement_added';
  if (act.includes('answer') || fld.includes('question')) return 'question_answered';
  if (fld.includes('na') || act.includes('n/a')) return 'decision_na';
  if (fld.includes('brief')) return 'brief_updated';
  if (act.includes('scope change') && act.includes('accept')) return 'scope_change_accepted';
  if (act.includes('scope change') && act.includes('reject')) return 'scope_change_rejected';
  if (act.includes('scope')) return 'scope_change_detected';
  return 'requirement_edited';
}

export function inferDecisionActor(eventType: DecisionEventType, note?: string): ActorType {
  if (
    eventType === 'client_approval_received' ||
    eventType === 'change_request_approved' ||
    eventType === 'change_request_rejected' ||
    eventType === 'client_clarification_recorded'
  ) {
    return 'client';
  }
  if (note && /ai assist/i.test(note)) return 'ai_assistant';
  if (
    eventType === 'request_analysed' ||
    eventType === 'scope_change_detected' ||
    eventType === 'project_created' ||
    eventType === 'conversation_analysed' ||
    eventType === 'scope_version_created'
  ) {
    return 'system';
  }
  return 'user';
}

/**
 * Unifies persisted history events, decisionEvents, changeLog entries, clarityHistory,
 * scopeChanges, and reviewRequests into one deduplicated chronological decision feed
 * covering all 13 ProjectDecisionEvent types.
 */
export function buildUnifiedDecisionTimeline(params: {
  projectId?: string | null;
  analysis: AnalysisState;
  historyEvents?: ProjectDecisionEvent[];
}): ProjectDecisionEvent[] {
  const { projectId = 'session', analysis, historyEvents = [] } = params;
  const events: ProjectDecisionEvent[] = [];
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();

  const pushUnique = (ev: ProjectDecisionEvent) => {
    if (seenIds.has(ev.id)) return;
    const semanticKey = `${ev.eventType}|${ev.timestamp.slice(0, 19)}|${ev.description}`;
    if (seenKeys.has(semanticKey)) return;
    seenIds.add(ev.id);
    seenKeys.add(semanticKey);
    events.push(ev);
  };

  for (const ev of historyEvents) {
    pushUnique(ev);
  }

  for (const ev of analysis.decisionEvents ?? []) {
    pushUnique(ev);
  }

  for (const entry of analysis.changeLog) {
    const eventType = mapChangeLogActionToDecisionEventType(entry.action, entry.field);
    pushUnique({
      id: entry.id,
      projectId: projectId ?? 'session',
      eventType,
      description: `${entry.action} (${entry.field})`,
      timestamp: entry.timestamp,
      actorType: 'user',
      previousValue: entry.previousValue,
      newValue: entry.newValue,
    });
  }

  for (let idx = 0; idx < analysis.clarityHistory.length; idx++) {
    const snap = analysis.clarityHistory[idx];
    const isAi = /ai/i.test(snap.note);
    const eventType: DecisionEventType = 'request_analysed';
    pushUnique({
      id: `clarity_${snap.timestamp}_${idx}`,
      projectId: projectId ?? 'session',
      eventType,
      description:
        snap.score !== null
          ? `${snap.note} — Clarity ${snap.score}% (${snap.settledCount}/${snap.applicableCount} decisions settled)`
          : snap.note,
      timestamp: snap.timestamp,
      actorType: isAi ? 'ai_assistant' : 'system',
    });
  }

  for (const sc of analysis.scopeChanges ?? []) {
    pushUnique({
      id: `sc_det_${sc.id}`,
      projectId: projectId ?? 'session',
      eventType: 'scope_change_detected',
      description: `Scope drift flagged [${sc.classification.replace(/_/g, ' ')}]: ${sc.title}`,
      timestamp: sc.detectedAt,
      actorType: sc.source === 'ai' ? 'ai_assistant' : 'system',
      relatedRequirementId: sc.baselineRequirementId ?? null,
    });

    if (sc.decision === 'accepted_addition') {
      pushUnique({
        id: `sc_acc_${sc.id}`,
        projectId: projectId ?? 'session',
        eventType: 'scope_change_accepted',
        description: `Accepted scope addition: ${sc.title}`,
        timestamp: sc.updatedAt,
        actorType: 'user',
        relatedRequirementId: sc.baselineRequirementId ?? null,
      });
    } else if (sc.decision === 'rejected_already_included' || sc.decision === 'dismissed') {
      pushUnique({
        id: `sc_rej_${sc.id}`,
        projectId: projectId ?? 'session',
        eventType: 'scope_change_rejected',
        description: `Rejected/dismissed scope change: ${sc.title}`,
        timestamp: sc.updatedAt,
        actorType: 'user',
        relatedRequirementId: sc.baselineRequirementId ?? null,
      });
    }
  }

  for (const req of analysis.reviewRequests ?? []) {
    pushUnique({
      id: `rev_req_${req.id}`,
      projectId: projectId ?? 'session',
      eventType: 'client_approval_requested',
      description: `Client approval requested (v${req.version}) for ${req.recipientLabel}`,
      timestamp: req.createdAt,
      actorType: 'user',
    });

    if (req.respondedAt && (req.status === 'approved' || req.status === 'changes_requested')) {
      pushUnique({
        id: `rev_res_${req.id}`,
        projectId: projectId ?? 'session',
        eventType: 'client_approval_received',
        description:
          req.status === 'approved'
            ? `Client approved scope v${req.version}${req.clientName ? ` (${req.clientName})` : ''}`
            : `Client requested changes on v${req.version}${req.clientName ? ` (${req.clientName})` : ''}`,
        timestamp: req.respondedAt,
        actorType: 'client',
        newValue: req.clientFeedback ?? undefined,
      });
    }
  }

  for (const msg of analysis.conversationThread?.messages ?? []) {
    pushUnique({
      id: `conv_msg_${msg.id}`,
      projectId: projectId ?? 'session',
      eventType: 'conversation_message_added',
      description: `Message from ${msg.sender} (${msg.role}): "${msg.text.slice(0, 90)}"`,
      timestamp: msg.timestamp,
      actorType: msg.role === 'client' ? 'client' : 'user',
    });
  }

  if (analysis.conversationThread?.analysedAt) {
    pushUnique({
      id: `conv_ana_${analysis.conversationThread.id}_${analysis.conversationThread.analysedAt}`,
      projectId: projectId ?? 'session',
      eventType: 'conversation_analysed',
      description: `Thread analysed (${analysis.conversationThread.messages.length} messages, ${analysis.conversationThread.decisions.length} decisions)`,
      timestamp: analysis.conversationThread.analysedAt,
      actorType: 'system',
    });
  }

  for (const cr of analysis.changeRequests ?? []) {
    pushUnique({
      id: `cr_cre_${cr.id}`,
      projectId: projectId ?? 'session',
      eventType: 'change_request_created',
      description: `Change Request created against v${cr.baseVersion} → v${cr.targetProposedVersion}: ${cr.title}`,
      timestamp: cr.createdAt,
      actorType: 'user',
    });
    if (cr.status === 'approved' && cr.decidedAt) {
      pushUnique({
        id: `cr_app_${cr.id}`,
        projectId: projectId ?? 'session',
        eventType: 'change_request_approved',
        description: `Change Request approved by ${cr.decidedBy || 'Client'}: ${cr.title} (created v${cr.resultingVersion ?? cr.targetProposedVersion})`,
        timestamp: cr.decidedAt,
        actorType: 'client',
        newValue: cr.clientFeedback ?? undefined,
      });
    } else if (cr.status === 'rejected' && cr.decidedAt) {
      pushUnique({
        id: `cr_rej_${cr.id}`,
        projectId: projectId ?? 'session',
        eventType: 'change_request_rejected',
        description: `Change Request rejected by ${cr.decidedBy || 'Client'}: ${cr.title} (v${cr.baseVersion} preserved)`,
        timestamp: cr.decidedAt,
        actorType: 'client',
        newValue: cr.clientFeedback ?? undefined,
      });
    }
  }

  for (const sv of analysis.scopeVersions ?? []) {
    pushUnique({
      id: `sv_cre_${sv.id}`,
      projectId: projectId ?? 'session',
      eventType: 'scope_version_created',
      description: `Immutable Scope Version v${sv.version} locked (${sv.approvedBy})`,
      timestamp: sv.approvedAt,
      actorType: 'system',
    });
  }

  return events.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export function filterDecisionTimeline(
  events: ProjectDecisionEvent[],
  filter: TimelineEventCategoryFilter
): ProjectDecisionEvent[] {
  if (filter === 'all') return events;
  switch (filter) {
    case 'requirements':
      return events.filter((e) =>
        [
          'project_created',
          'request_analysed',
          'requirement_added',
          'requirement_edited',
          'requirement_verified',
          'conversation_message_added',
          'conversation_analysed',
        ].includes(e.eventType)
      );
    case 'clarifications':
      return events.filter((e) =>
        ['question_answered', 'decision_na', 'client_clarification_recorded'].includes(e.eventType)
      );
    case 'scope_changes':
      return events.filter((e) =>
        [
          'scope_change_detected',
          'scope_change_accepted',
          'scope_change_rejected',
          'change_request_created',
        ].includes(e.eventType)
      );
    case 'approvals':
      return events.filter((e) =>
        [
          'client_approval_requested',
          'client_approval_received',
          'change_request_approved',
          'change_request_rejected',
          'scope_version_created',
        ].includes(e.eventType)
      );
    case 'user_edits':
      return events.filter((e) => e.actorType === 'user');
    default:
      return events;
  }
}
