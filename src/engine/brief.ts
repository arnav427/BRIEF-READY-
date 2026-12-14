import type {
  BriefSectionItem,
  BriefSections,
  ClarityScoreResult,
  ProjectType,
  Question,
  Requirement,
  SupportedUiLanguage,
} from './types';
import { sortQuestionsByPriority } from './radar';

export const TBC_TEXT = 'To be confirmed';

export const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  website: 'Website Development',
  mobile_app: 'Mobile Application',
  software: 'Software Development',
  design_branding: 'UI/UX & Branding',
  video_content: 'Video & Content',
  digital_marketing: 'Digital Marketing',
  general: 'General Project',
};

function isConfirmedIncludeForBrief(r: Requirement): boolean {
  if (r.dismissed) return false;
  if (r.polarity === 'exclude') return false;
  return r.classification === 'confirmed' && (r.verification === 'verified' || r.userApproved);
}

function isConfirmedExcludeForBrief(r: Requirement): boolean {
  if (r.dismissed) return false;
  if (r.polarity !== 'exclude') return false;
  return r.classification === 'confirmed' && (r.verification === 'verified' || r.userApproved);
}

function toBriefItem(r: Requirement): BriefSectionItem {
  return {
    id: `brief_${r.id}`,
    text: r.description,
    sourceRequirementId: r.id,
  };
}

export interface EvidenceAppendixEntry {
  index: number;
  requirement: Requirement;
  quoteText: string;
  offsetLabel: string;
  statusLabel: string;
}

export interface BriefEvidenceIndex {
  footnoteByReqId: Record<string, number>;
  entries: EvidenceAppendixEntry[];
  notStatedItems: Requirement[];
}

export function getRequirementEvidenceStatusLabel(req: Requirement): string {
  if (req.verification === 'verified') return 'Verified';
  if (req.verification === 'needs_review') {
    return req.userApproved ? 'Needs review (approved by user)' : 'Needs review';
  }
  if (req.verification === 'unverified') {
    return req.userApproved ? 'User approved (unverified quote)' : 'Unverified (excluded)';
  }
  if (req.userApproved) return 'User approved';
  return 'Not applicable';
}

export function buildBriefEvidenceIndex(
  brief: BriefSections,
  requirements: Requirement[] = []
): BriefEvidenceIndex {
  const active = requirements.filter((r) => !r.dismissed);
  const reqMap = new Map<string, Requirement>();
  for (const r of active) {
    reqMap.set(r.id, r);
  }

  const orderedIds: string[] = [];
  const seen = new Set<string>();
  const sectionKeys: Array<Exclude<keyof BriefSections, 'overview'>> = [
    'objectives',
    'deliverables',
    'functional',
    'nonFunctional',
    'responsibilities',
    'technical',
    'timeline',
    'constraints',
    'openQuestions',
    'acceptanceCriteria',
    'explicitlyNotRequired',
  ];

  for (const key of sectionKeys) {
    for (const item of brief[key]) {
      if (item.sourceRequirementId && !seen.has(item.sourceRequirementId)) {
        const req = reqMap.get(item.sourceRequirementId);
        if (req && req.classification !== 'missing' && req.classification !== 'suggested') {
          seen.add(req.id);
          orderedIds.push(req.id);
        }
      }
    }
  }

  // Include remaining confirmed, unclear, or unverified-excluded extracted quotes so the appendix is complete
  for (const r of active) {
    if (
      !seen.has(r.id) &&
      (r.classification === 'confirmed' || r.classification === 'unclear' || r.verification === 'unverified')
    ) {
      seen.add(r.id);
      orderedIds.push(r.id);
    }
  }

  const footnoteByReqId: Record<string, number> = {};
  const entries: EvidenceAppendixEntry[] = [];

  orderedIds.forEach((id, idx) => {
    const req = reqMap.get(id);
    if (!req) return;
    const index = idx + 1;
    footnoteByReqId[id] = index;
    const quoteText = req.quote ? `"${req.quote}"` : 'No direct quote (user-entered item)';
    const offsetLabel =
      req.start !== null && req.end !== null ? `[${req.start}, ${req.end}]` : 'no source offset';
    entries.push({
      index,
      requirement: req,
      quoteText,
      offsetLabel,
      statusLabel: getRequirementEvidenceStatusLabel(req),
    });
  });

  const notStatedItems = active.filter(
    (r) => r.classification === 'missing' || r.classification === 'suggested'
  );

  return {
    footnoteByReqId,
    entries,
    notStatedItems,
  };
}

/**
 * Builds the structured Project Brief strictly from Confirmed (verified or user-approved) items.
 * Never fills unknown fields with invented values — unresolved sections render "To be confirmed".
 * Preserves any manual user edits stored in `manualOverrides`.
 */
export function buildStructuredBrief(params: {
  projectType: ProjectType;
  requirements: Requirement[];
  questions: Question[];
  manualOverrides?: Partial<Record<keyof BriefSections, BriefSectionItem[] | string>>;
  deliverableChecks?: Record<string, boolean>;
}): BriefSections {
  const { projectType, requirements, questions, manualOverrides = {}, deliverableChecks = {} } = params;
  const active = requirements.filter((r) => !r.dismissed);
  const confirmed = active.filter(isConfirmedIncludeForBrief);
  const explicitlyNotRequired = active.filter(isConfirmedExcludeForBrief).map(toBriefItem);

  const deliverables = confirmed
    .filter((r) => r.category === 'deliverable')
    .map((r) => ({
      ...toBriefItem(r),
      checked: Boolean(deliverableChecks[`brief_${r.id}`] ?? deliverableChecks[r.id]),
    }));

  const functional = confirmed
    .filter((r) => r.category === 'feature' || r.category === 'functional')
    .map(toBriefItem);

  const nonFunctional = confirmed
    .filter((r) => r.category === 'non_functional')
    .map(toBriefItem);

  const responsibilities = confirmed
    .filter((r) => r.category === 'responsibility' || r.category === 'content_ownership')
    .map(toBriefItem);

  const technical = confirmed
    .filter((r) => r.category === 'platform' || r.category === 'integration')
    .map(toBriefItem);

  const timeline = confirmed
    .filter((r) => r.category === 'deadline')
    .map(toBriefItem);

  const constraints = confirmed
    .filter((r) => r.category === 'constraint' || r.category === 'budget')
    .map(toBriefItem);

  const acceptanceCriteria = confirmed
    .filter((r) => r.category === 'acceptance' || r.category === 'revision')
    .map(toBriefItem);

  const openQuestions = sortQuestionsByPriority(
    questions.filter((q) => q.status === 'open')
  ).map((q) => ({
    id: `brief_q_${q.id}`,
    text: `[${q.priority.toUpperCase()}] ${q.text}`,
    sourceRequirementId: q.relatedRequirementId ?? undefined,
  }));

  const missingDecisions = active
    .filter((r) => r.classification === 'missing')
    .map((r) => ({
      id: `brief_miss_${r.id}`,
      text: r.description.replace(/^Missing:\s*not stated by the client\s*—\s*/i, ''),
      sourceRequirementId: r.id,
    }));

  const defaultOverview =
    deliverables.length > 0
      ? `${PROJECT_TYPE_LABELS[projectType]} brief covering ${deliverables
          .map((d) => d.text.replace(/^Deliverable:\s*/i, ''))
          .join(', ')}. Unresolved fields remain explicitly marked "${TBC_TEXT}".`
      : TBC_TEXT;

  const mergeList = (
    key: Exclude<keyof BriefSections, 'overview'>,
    generated: BriefSectionItem[]
  ): BriefSectionItem[] => {
    const override = manualOverrides[key];
    if (Array.isArray(override)) {
      return override;
    }
    return generated;
  };

  return {
    overview: typeof manualOverrides.overview === 'string' ? manualOverrides.overview : defaultOverview,
    objectives: mergeList('objectives', []),
    deliverables: mergeList('deliverables', deliverables),
    functional: mergeList('functional', functional),
    nonFunctional: mergeList('nonFunctional', nonFunctional),
    responsibilities: mergeList('responsibilities', responsibilities),
    technical: mergeList('technical', technical),
    timeline: mergeList('timeline', timeline),
    constraints: mergeList('constraints', constraints),
    openQuestions: mergeList('openQuestions', openQuestions),
    missingDecisions: mergeList('missingDecisions', missingDecisions),
    acceptanceCriteria: mergeList('acceptanceCriteria', acceptanceCriteria),
    explicitlyNotRequired: mergeList('explicitlyNotRequired', explicitlyNotRequired),
  };
}

export function formatBriefAsMarkdown(params: {
  title: string;
  projectType: ProjectType;
  brief: BriefSections;
  clarity: ClarityScoreResult;
  requirements?: Requirement[];
}): string {
  const { title, projectType, brief, clarity, requirements } = params;
  const evidence = requirements ? buildBriefEvidenceIndex(brief, requirements) : null;

  const renderList = (items: BriefSectionItem[], checkbox = false) => {
    if (items.length === 0) return `- ${TBC_TEXT}`;
    return items
      .map((item) => {
        const footnote =
          evidence && item.sourceRequirementId && evidence.footnoteByReqId[item.sourceRequirementId]
            ? ` [${evidence.footnoteByReqId[item.sourceRequirementId]}]`
            : '';
        return checkbox
          ? `- [${item.checked ? 'x' : ' '}] ${item.text}${footnote}`
          : `- ${item.text}${footnote}`;
      })
      .join('\n');
  };

  const scoreLine =
    clarity.score !== null
      ? `${clarity.score}% (${clarity.settledCount} of ${clarity.applicableCount} applicable decisions settled)`
      : clarity.message;

  const lines = [
    `# ${title || 'Project Scope Brief'}`,
    '',
    `- **Project Type:** ${PROJECT_TYPE_LABELS[projectType]}`,
    `- **Clarity Score:** ${scoreLine}`,
    `- **Generated by:** BriefReady (evidence-verified draft — review before sharing)`,
    '- **Verification note:** Quotes were checked by software against the original message.',
    '',
    '## 1. Project Overview',
    brief.overview || TBC_TEXT,
    '',
    '## 2. Project Objectives',
    renderList(brief.objectives),
    '',
    '## 3. Confirmed Deliverables',
    renderList(brief.deliverables, true),
    '',
    '## 4. Functional Requirements',
    renderList(brief.functional),
    '',
    '## 5. Non-Functional Requirements',
    renderList(brief.nonFunctional),
    '',
    '## 6. Content and Responsibilities',
    renderList(brief.responsibilities),
    '',
    '## 7. Technical Requirements',
    renderList(brief.technical),
    '',
    '## 8. Timeline',
    renderList(brief.timeline),
    '',
    '## 9. Constraints & Budget',
    renderList(brief.constraints),
    '',
    '## 10. Open Questions',
    renderList(brief.openQuestions),
    '',
    '## 11. Missing Decisions',
    renderList(brief.missingDecisions),
    '',
    '## 12. Acceptance Criteria',
    renderList(brief.acceptanceCriteria),
    '',
    '## 13. Explicitly not required',
    brief.explicitlyNotRequired.length > 0
      ? renderList(brief.explicitlyNotRequired)
      : '- None stated',
    '',
  ];

  if (evidence) {
    lines.push('## Evidence Appendix');
    lines.push('Quotes were checked by software against the original message.');
    lines.push('');
    if (evidence.entries.length === 0) {
      lines.push('- No client-quoted items verified yet.');
    } else {
      for (const entry of evidence.entries) {
        lines.push(
          `- [${entry.index}] ${entry.requirement.description} — ${entry.quoteText} ${entry.offsetLabel} — Status: ${entry.statusLabel}`
        );
      }
    }
    lines.push('');
    lines.push('### Not stated by the client');
    if (evidence.notStatedItems.length === 0) {
      lines.push('- None');
    } else {
      for (const item of evidence.notStatedItems) {
        const tag = item.classification === 'missing' ? 'Missing' : 'Suggested';
        lines.push(`- [${tag}] ${item.description}`);
      }
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function formatChecklistAsText(deliverables: BriefSectionItem[]): string {
  if (deliverables.length === 0) {
    return `Deliverables Checklist\n- [ ] ${TBC_TEXT}\n`;
  }
  return [
    'Deliverables Checklist',
    ...deliverables.map((d) => `- [${d.checked ? 'x' : ' '}] ${d.text}`),
    '',
  ].join('\n');
}

export function formatQuestionsForClient(questions: Question[], projectTitle?: string): string {
  const open = sortQuestionsByPriority(questions.filter((q) => q.status === 'open'));
  if (open.length === 0) {
    return 'All scope questions have been resolved.';
  }

  const blockers = open.filter((q) => q.priority === 'blocker');
  const important = open.filter((q) => q.priority === 'important');
  const optional = open.filter((q) => q.priority === 'optional');

  const lines: string[] = [
    `Subject: Quick scope clarifications before we begin${projectTitle ? ` — ${projectTitle}` : ''}`,
    '',
    'Hi,',
    '',
    'Thanks for sharing your project request. Before preparing a firm quote and timeline, could you please clarify the following points?',
    '',
  ];

  let idx = 1;
  if (blockers.length > 0) {
    lines.push('Critical items needed for quote & scope:');
    for (const q of blockers) {
      lines.push(`${idx++}. ${q.text}`);
    }
    lines.push('');
  }

  if (important.length > 0) {
    lines.push('Important clarifications:');
    for (const q of important) {
      lines.push(`${idx++}. ${q.text}`);
    }
    lines.push('');
  }

  if (optional.length > 0) {
    lines.push('Helpful details (optional for initial estimate):');
    for (const q of optional) {
      lines.push(`${idx++}. ${q.text}`);
    }
    lines.push('');
  }

  lines.push('Once these details are confirmed, I will send over the finalised scope brief and schedule.');
  lines.push('');
  lines.push('Best regards,');

  return lines.join('\n');
}

export const WHATSAPP_MAX_PART_CHARS = 3500;

/**
 * Splits a WhatsApp message into numbered parts `(1/N)`, `(2/N)` so every chunk
 * stays within `maxLength` characters without using Markdown tables or `##` headings.
 */
export function splitWhatsAppMessageParts(
  fullText: string,
  maxLength = WHATSAPP_MAX_PART_CHARS
): string[] {
  const clean = fullText.trim();
  if (!clean) return [];
  if (clean.length <= maxLength) return [clean];

  const blocks = clean.split(/\n{2,}/);
  const rawChunks: string[] = [];
  // Reserve space for `(99/99)\n` prefix
  const payloadBudget = Math.max(200, maxLength - 14);
  let current = '';

  const pushOversizedBlock = (block: string) => {
    const lines = block.split('\n');
    for (const line of lines) {
      if (line.length > payloadBudget) {
        if (current) {
          rawChunks.push(current);
          current = '';
        }
        let cursor = 0;
        while (cursor < line.length) {
          let end = Math.min(line.length, cursor + payloadBudget);
          if (end < line.length) {
            const spaceIdx = line.lastIndexOf(' ', end);
            if (spaceIdx > cursor + Math.floor(payloadBudget * 0.4)) {
              end = spaceIdx;
            }
          }
          rawChunks.push(line.slice(cursor, end).trim());
          cursor = end;
          while (cursor < line.length && line[cursor] === ' ') cursor++;
        }
        continue;
      }

      const candidate = current ? `${current}\n${line}` : line;
      if (candidate.length <= payloadBudget) {
        current = candidate;
      } else {
        if (current) rawChunks.push(current);
        current = line;
      }
    }
  };

  for (const block of blocks) {
    const candidate = current ? `${current}\n\n${block}` : block;
    if (candidate.length <= payloadBudget) {
      current = candidate;
    } else if (block.length <= payloadBudget) {
      if (current) rawChunks.push(current);
      current = block;
    } else {
      pushOversizedBlock(block);
    }
  }
  if (current) rawChunks.push(current);

  if (rawChunks.length <= 1) return rawChunks;
  const total = rawChunks.length;
  return rawChunks.map((chunk, idx) => `(${idx + 1}/${total})\n${chunk}`);
}

function sanitizeWhatsAppLine(text: string): string {
  return text.replace(/\|/g, ' - ').replace(/^#{1,6}\s*/g, '').trim();
}

export function formatQuestionsForWhatsApp(params: {
  questions: Question[];
  projectTitle?: string;
  outputLanguage?: SupportedUiLanguage;
}): { parts: string[]; text: string } {
  const { questions, projectTitle, outputLanguage = 'en' } = params;
  const open = sortQuestionsByPriority(questions.filter((q) => q.status === 'open'));

  const copyByLang: Record<
    SupportedUiLanguage,
    {
      resolved: string;
      header: string;
      intro: string;
      blockers: string;
      important: string;
      optional: string;
      closing: string;
    }
  > = {
    en: {
      resolved: 'All scope questions have been resolved.',
      header: `*Project Scope Clarifications${projectTitle ? ` - ${sanitizeWhatsAppLine(projectTitle)}` : ''}*`,
      intro:
        'Hi! Thank you for sharing your project details. Before sending a firm quote and timeline, could you please confirm a few points?',
      blockers: '*Critical items needed first:*',
      important: '*Important clarifications:*',
      optional: '*Optional helpful details:*',
      closing: 'Thank you! Once confirmed, I will share the finalised brief and schedule.',
    },
    hi: {
      resolved: 'सभी स्कोप प्रश्न हल हो चुके हैं।',
      header: `*प्रोजेक्ट स्कोप स्पष्टीकरण${projectTitle ? ` - ${sanitizeWhatsAppLine(projectTitle)}` : ''}*`,
      intro:
        'नमस्ते! प्रोजेक्ट विवरण साझा करने के लिए धन्यवाद। पक्का कोट और टाइमलाइन भेजने से पहले कृपया नीचे दिए गए बिंदुओं की पुष्टि करें:',
      blockers: '*ज़रूरी मुख्य प्रश्न:*',
      important: '*महत्वपूर्ण स्पष्टीकरण:*',
      optional: '*अतिरिक्त विवरण (वैकल्पिक):*',
      closing: 'धन्यवाद! आपकी पुष्टि के बाद मैं अंतिम प्रोजेक्ट ब्रीफ और शेड्यूल साझा करूँगा।',
    },
    ar: {
      resolved: 'تمت الإجابة على جميع أسئلة النطاق.',
      header: `*استفسارات توضيح نطاق المشروع${projectTitle ? ` - ${sanitizeWhatsAppLine(projectTitle)}` : ''}*`,
      intro:
        'مرحباً! شكراً لمشاركة تفاصيل مشروعك. قبل إعداد عرض السعر والجدول الزمني النهائي، يرجى توضيح النقاط التالية:',
      blockers: '*نقاط أساسية مطلوبة أولاً:*',
      important: '*توضيحات مهمة:*',
      optional: '*تفاصيل إضافية اختيارية:*',
      closing: 'شكراً لك! فور تأكيد هذه النقاط سأرسل لك ملخص النطاق والجدول النهائي.',
    },
  };

  const t = copyByLang[outputLanguage] ?? copyByLang.en;

  if (open.length === 0) {
    return { parts: [t.resolved], text: t.resolved };
  }

  const blockers = open.filter((q) => q.priority === 'blocker');
  const important = open.filter((q) => q.priority === 'important');
  const optional = open.filter((q) => q.priority === 'optional');

  const lines: string[] = [t.header, '', t.intro, ''];
  let idx = 1;

  if (blockers.length > 0) {
    lines.push(t.blockers);
    for (const q of blockers) {
      lines.push(`${idx++}. ${sanitizeWhatsAppLine(q.text)}`);
    }
    lines.push('');
  }
  if (important.length > 0) {
    lines.push(t.important);
    for (const q of important) {
      lines.push(`${idx++}. ${sanitizeWhatsAppLine(q.text)}`);
    }
    lines.push('');
  }
  if (optional.length > 0) {
    lines.push(t.optional);
    for (const q of optional) {
      lines.push(`${idx++}. ${sanitizeWhatsAppLine(q.text)}`);
    }
    lines.push('');
  }

  lines.push(t.closing);
  const joined = lines.join('\n');
  const parts = splitWhatsAppMessageParts(joined, WHATSAPP_MAX_PART_CHARS);
  return { parts, text: parts.join('\n\n---\n\n') };
}

export function formatBriefSummaryForWhatsApp(params: {
  title: string;
  projectType: ProjectType;
  brief: BriefSections;
  clarity: ClarityScoreResult;
  outputLanguage?: SupportedUiLanguage;
}): { parts: string[]; text: string } {
  const { title, projectType, brief, clarity, outputLanguage = 'en' } = params;

  const headings: Record<
    SupportedUiLanguage,
    {
      prefix: string;
      clarity: string;
      overview: string;
      deliverables: string;
      timeline: string;
      constraints: string;
      questions: string;
      closing: string;
    }
  > = {
    en: {
      prefix: 'Project Scope Summary',
      clarity: 'Clarity Score',
      overview: 'Overview',
      deliverables: 'Confirmed Deliverables',
      timeline: 'Timeline',
      constraints: 'Budget & Constraints',
      questions: 'Open Questions',
      closing: 'Please reply to confirm if everything looks accurate or if anything needs adjustment.',
    },
    hi: {
      prefix: 'प्रोजेक्ट स्कोप सारांश',
      clarity: 'स्पष्टता स्कोर',
      overview: 'सारांश',
      deliverables: 'पुष्ट डिलिवरेबल्स',
      timeline: 'समय-सीमा',
      constraints: 'बजट और शर्तें',
      questions: 'बाकी प्रश्न',
      closing: 'कृपया पुष्टि करें कि ऊपर दिया गया विवरण सही है या किसी बदलाव की आवश्यकता है।',
    },
    ar: {
      prefix: 'ملخص نطاق المشروع',
      clarity: 'درجة الوضوح',
      overview: 'نظرة عامة',
      deliverables: 'المخرجات المؤكدة',
      timeline: 'الجدول الزمني',
      constraints: 'الميزانية والقيود',
      questions: 'الأسئلة المفتوحة',
      closing: 'يرجى الرد لتأكيد دقة التفاصيل أو إبلاغنا بأي تعديل مطلوب.',
    },
  };

  const h = headings[outputLanguage] ?? headings.en;
  const cleanTitle = sanitizeWhatsAppLine(title || PROJECT_TYPE_LABELS[projectType]);
  const scoreText =
    clarity.score !== null
      ? `${clarity.score}% (${clarity.settledCount}/${clarity.applicableCount})`
      : clarity.message;

  const formatNumbered = (items: BriefSectionItem[]): string[] => {
    if (items.length === 0) return [`1. ${TBC_TEXT}`];
    return items.map((item, i) => `${i + 1}. ${sanitizeWhatsAppLine(item.text)}`);
  };

  const lines: string[] = [
    `*${h.prefix}: ${cleanTitle}*`,
    `*${h.clarity}:* ${scoreText}`,
    '',
    `*${h.overview}*`,
    sanitizeWhatsAppLine(brief.overview || TBC_TEXT),
    '',
    `*${h.deliverables}*`,
    ...formatNumbered(brief.deliverables),
    '',
    `*${h.timeline}*`,
    ...formatNumbered(brief.timeline),
    '',
    `*${h.constraints}*`,
    ...formatNumbered(brief.constraints),
    '',
    `*${h.questions}*`,
    ...formatNumbered(brief.openQuestions),
    '',
    h.closing,
  ];

  const joined = lines.join('\n');
  const parts = splitWhatsAppMessageParts(joined, WHATSAPP_MAX_PART_CHARS);
  return { parts, text: parts.join('\n\n---\n\n') };
}
