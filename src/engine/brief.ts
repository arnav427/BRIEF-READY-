import type {
  BriefSectionItem,
  BriefSections,
  ClarityScoreResult,
  ProjectType,
  Question,
  Requirement,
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

function isConfirmedForBrief(r: Requirement): boolean {
  if (r.dismissed) return false;
  return r.classification === 'confirmed' && (r.verification === 'verified' || r.userApproved);
}

function toBriefItem(r: Requirement): BriefSectionItem {
  return {
    id: `brief_${r.id}`,
    text: r.description,
    sourceRequirementId: r.id,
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
  const confirmed = active.filter(isConfirmedForBrief);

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
  };
}

export function formatBriefAsMarkdown(params: {
  title: string;
  projectType: ProjectType;
  brief: BriefSections;
  clarity: ClarityScoreResult;
}): string {
  const { title, projectType, brief, clarity } = params;
  const renderList = (items: BriefSectionItem[], checkbox = false) => {
    if (items.length === 0) return `- ${TBC_TEXT}`;
    return items
      .map((item) =>
        checkbox ? `- [${item.checked ? 'x' : ' '}] ${item.text}` : `- ${item.text}`
      )
      .join('\n');
  };

  const scoreLine =
    clarity.score !== null
      ? `${clarity.score}% (${clarity.settledCount} of ${clarity.applicableCount} applicable decisions settled)`
      : clarity.message;

  return [
    `# ${title || 'Project Scope Brief'}`,
    '',
    `- **Project Type:** ${PROJECT_TYPE_LABELS[projectType]}`,
    `- **Clarity Score:** ${scoreLine}`,
    `- **Generated by:** BriefReady (evidence-verified draft — review before sharing)`,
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
  ].join('\n');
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
