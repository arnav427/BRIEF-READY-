import { jsPDF } from 'jspdf';
import {
  CORE_DECISION_LABELS,
  evaluateProjectReadiness,
  type ReadinessEvaluationParams,
} from './clarity';
export { evaluateProjectReadiness, type ReadinessEvaluationParams };
import {
  buildBriefEvidenceIndex,
  buildStructuredBrief,
  PROJECT_TYPE_LABELS,
  TBC_TEXT,
} from './brief';
import { buildScopeAgreementDocument } from './scopeControl';
import { buildTimelineModel } from './timeline';
import type {
  AnalysisState,
  ApprovalSnapshot,
  BriefSectionItem,
  ChangeRequestRecord,
  ProjectReadinessResult,
  ReviewRequestRecord,
  ScopeChangeRecord,
  ScopeVersion,
} from './types';

export interface BuildBriefPdfParams {
  title: string;
  analysis: AnalysisState;
}

export interface BuildReadinessReportPdfParams {
  title: string;
  analysis: AnalysisState;
  readiness?: ProjectReadinessResult;
  ownerName?: string;
  projectVersion?: number;
  logoDataUrl?: string | null;
  scopeChanges?: ScopeChangeRecord[];
  approvalSnapshot?: ApprovalSnapshot | null;
  latestReviewRequest?: ReviewRequestRecord | null;
}

/**
 * Normalises characters that standard PDF Type1 fonts cannot encode directly
 * while preserving readable Latin/punctuation text cleanly.
 */
function pdfSafeText(input: string): string {
  return input
    .normalize('NFC')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ');
}

function containsNonWinAnsi(input: string): boolean {
  // Standard PDF WinAnsi font cannot reliably glyph non-Latin scripts (Devanagari, Arabic, CJK, etc.)
  return /[^\u0009\u000A\u000D\u0020-\u00FF]/.test(pdfSafeText(input));
}

function renderUnicodeLineAsPng(
  line: string,
  opts: {
    fontSize: number;
    bold: boolean;
    color: [number, number, number];
    maxWidthPt: number;
  }
): { dataUrl: string; widthPt: number; heightPt: number } | null {
  if (typeof document === 'undefined') return null;
  try {
    const scale = 2;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const fontFamily = '"Noto Sans", "Noto Sans Devanagari", "Noto Sans Arabic", system-ui, sans-serif';
    const fontSpec = `${opts.bold ? '700 ' : ''}${opts.fontSize * scale}px ${fontFamily}`;
    ctx.font = fontSpec;
    const metrics = ctx.measureText(line);
    const widthPt = Math.min(opts.maxWidthPt, Math.max(24, Math.ceil(metrics.width / scale) + 4));
    const heightPt = Math.ceil(opts.fontSize * 1.45);
    canvas.width = Math.ceil(widthPt * scale);
    canvas.height = Math.ceil(heightPt * scale);
    ctx.font = fontSpec;
    ctx.fillStyle = `rgb(${opts.color[0]}, ${opts.color[1]}, ${opts.color[2]})`;
    ctx.textBaseline = 'top';
    ctx.fillText(line, 0, Math.round(opts.fontSize * 0.15 * scale));
    return {
      dataUrl: canvas.toDataURL('image/png'),
      widthPt,
      heightPt,
    };
  } catch {
    return null;
  }
}

function drawSafeWrappedText(
  doc: jsPDF,
  text: string,
  opts: {
    marginX: number;
    maxWidth: number;
    fontSize: number;
    bold: boolean;
    color: [number, number, number];
    indent: number;
    lineHeight: number;
    ensureSpace: (h: number) => void;
    getY: () => number;
    setY: (nextY: number) => void;
  }
): void {
  const safe = pdfSafeText(text);
  const availWidth = opts.maxWidth - opts.indent;

  if (containsNonWinAnsi(safe)) {
    // Try crisp Canvas rendering in browser DOM so Devanagari / Arabic / CJK never corrupt
    const roughCharsPerLine = Math.max(20, Math.floor(availWidth / (opts.fontSize * 0.62)));
    const words = safe.split(/\s+/);
    const wrappedLines: string[] = [];
    let cur = '';
    for (const w of words) {
      if (!cur) {
        cur = w;
      } else if ((cur + ' ' + w).length <= roughCharsPerLine) {
        cur += ' ' + w;
      } else {
        wrappedLines.push(cur);
        cur = w;
      }
    }
    if (cur) wrappedLines.push(cur);

    for (const line of wrappedLines) {
      const rendered = renderUnicodeLineAsPng(line, {
        fontSize: opts.fontSize,
        bold: opts.bold,
        color: opts.color,
        maxWidthPt: availWidth,
      });
      if (rendered) {
        opts.ensureSpace(rendered.heightPt);
        doc.addImage(rendered.dataUrl, 'PNG', opts.marginX + opts.indent, opts.getY() - opts.fontSize * 0.85, rendered.widthPt, rendered.heightPt);
        opts.setY(opts.getY() + opts.lineHeight);
      } else {
        // Headless fallback: write clean text without throwing; strip non-WinAnsi glyphs cleanly if needed while preserving readable context
        const asciiSafe = line.replace(/[^\u0020-\u00FF]+/g, '[Unicode text]').trim() || '[Unicode text]';
        doc.setFont('helvetica', opts.bold ? 'bold' : 'normal');
        doc.setFontSize(opts.fontSize);
        doc.setTextColor(opts.color[0], opts.color[1], opts.color[2]);
        opts.ensureSpace(opts.lineHeight);
        doc.text(asciiSafe, opts.marginX + opts.indent, opts.getY());
        opts.setY(opts.getY() + opts.lineHeight);
      }
    }
    return;
  }

  doc.setFont('helvetica', opts.bold ? 'bold' : 'normal');
  doc.setFontSize(opts.fontSize);
  doc.setTextColor(opts.color[0], opts.color[1], opts.color[2]);
  const lines = doc.splitTextToSize(safe, availWidth) as string[];
  for (const line of lines) {
    opts.ensureSpace(opts.lineHeight);
    doc.text(line, opts.marginX + opts.indent, opts.getY());
    opts.setY(opts.getY() + opts.lineHeight);
  }
}

function formatSectionItems(
  items: BriefSectionItem[],
  checkbox = false,
  footnoteByReqId?: Record<string, number>
): string[] {
  if (items.length === 0) {
    return [`- ${TBC_TEXT}`];
  }
  return items.map((item) => {
    const fn =
      footnoteByReqId && item.sourceRequirementId && footnoteByReqId[item.sourceRequirementId]
        ? ` [${footnoteByReqId[item.sourceRequirementId]}]`
        : '';
    return checkbox ? `[${item.checked ? 'x' : ' '}] ${item.text}${fn}` : `- ${item.text}${fn}`;
  });
}

/**
 * Loads the official BriefReady shield icon as a base64 PNG data URL in browsers.
 * Returns null gracefully in non-browser/test environments.
 */
export async function loadBriefReadyLogoDataUrl(): Promise<string | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  try {
    const res = await fetch('/brand/briefready-icon.png');
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/**
 * Generates a clean, formatted A4 PDF document for the current project brief,
 * core decisions breakdown, structured scope sections, and verified evidence quotes.
 */
export function buildBriefPdfDocument({ title, analysis }: BuildBriefPdfParams): jsPDF {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 48;
  const maxWidth = pageWidth - marginX * 2;
  let y = 52;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - 54) {
      doc.addPage();
      y = 52;
    }
  };

  const writeWrapped = (
    text: string,
    opts: {
      fontSize?: number;
      bold?: boolean;
      color?: [number, number, number];
      indent?: number;
      lineHeight?: number;
      spaceAfter?: number;
    } = {}
  ) => {
    const {
      fontSize = 10,
      bold = false,
      color = [15, 23, 42],
      indent = 0,
      lineHeight = fontSize * 1.4,
      spaceAfter = 4,
    } = opts;
    drawSafeWrappedText(doc, text, {
      marginX,
      maxWidth,
      fontSize,
      bold,
      color,
      indent,
      lineHeight,
      ensureSpace,
      getY: () => y,
      setY: (nextY) => {
        y = nextY;
      },
    });
    y += spaceAfter;
  };

  const drawRule = (color: [number, number, number] = [226, 232, 240], thickness = 0.75) => {
    ensureSpace(12);
    doc.setDrawColor(color[0], color[1], color[2]);
    doc.setLineWidth(thickness);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 12;
  };

  const brief = buildStructuredBrief({
    projectType: analysis.projectType,
    requirements: analysis.requirements,
    questions: analysis.questions,
    manualOverrides: analysis.manualBriefOverrides,
    deliverableChecks: analysis.deliverableChecks,
  });
  const evidence = buildBriefEvidenceIndex(brief, analysis.requirements);

  const cleanTitle = (title || 'Project Scope Brief').trim();
  const scoreSummary =
    analysis.clarity.score !== null
      ? `${analysis.clarity.score}% (${analysis.clarity.settledCount} of ${analysis.clarity.applicableCount} applicable decisions settled)`
      : analysis.clarity.message;

  // Document Header
  writeWrapped('BRIEFREADY · PROJECT SCOPE BRIEF', {
    fontSize: 8.5,
    bold: true,
    color: [37, 99, 235],
    spaceAfter: 4,
  });
  writeWrapped(cleanTitle, {
    fontSize: 20,
    bold: true,
    color: [11, 37, 69],
    lineHeight: 24,
    spaceAfter: 6,
  });
  writeWrapped(
    `Project Type: ${PROJECT_TYPE_LABELS[analysis.projectType]}   |   Clarity Score: ${scoreSummary}   |   Generated: ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}`,
    {
      fontSize: 9,
      color: [71, 85, 105],
      spaceAfter: 4,
    }
  );
  writeWrapped('Quotes were checked by software against the original message.', {
    fontSize: 8.5,
    color: [71, 85, 105],
    spaceAfter: 8,
  });
  drawRule([37, 99, 235], 1.5);

  // Core Decisions Summary
  writeWrapped('Core Decisions Status', {
    fontSize: 12,
    bold: true,
    color: [11, 37, 69],
    spaceAfter: 6,
  });

  for (const decision of analysis.clarity.decisions) {
    const statusLabel = decision.markedNotApplicable
      ? 'Not applicable'
      : decision.settled
        ? 'Settled'
        : 'Unsettled';
    const statusColor: [number, number, number] = decision.markedNotApplicable
      ? [100, 116, 139]
      : decision.settled
        ? [22, 163, 74]
        : [217, 119, 6];

    ensureSpace(26);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafeText(CORE_DECISION_LABELS[decision.decision]), marginX, y);

    doc.setTextColor(statusColor[0], statusColor[1], statusColor[2]);
    doc.text(statusLabel, pageWidth - marginX, y, { align: 'right' });
    y += 12;

    writeWrapped(decision.reason, {
      fontSize: 8.5,
      color: [100, 116, 139],
      indent: 0,
      spaceAfter: 5,
    });
  }

  drawRule();

  // 13 Structured Brief Sections
  const sections: Array<{ title: string; lines: string[] }> = [
    { title: '1. Project Overview', lines: [brief.overview || TBC_TEXT] },
    { title: '2. Project Objectives', lines: formatSectionItems(brief.objectives, false, evidence.footnoteByReqId) },
    { title: '3. Confirmed Deliverables', lines: formatSectionItems(brief.deliverables, true, evidence.footnoteByReqId) },
    { title: '4. Functional Requirements', lines: formatSectionItems(brief.functional, false, evidence.footnoteByReqId) },
    { title: '5. Non-Functional Requirements', lines: formatSectionItems(brief.nonFunctional, false, evidence.footnoteByReqId) },
    { title: '6. Content and Responsibilities', lines: formatSectionItems(brief.responsibilities, false, evidence.footnoteByReqId) },
    { title: '7. Technical Requirements', lines: formatSectionItems(brief.technical, false, evidence.footnoteByReqId) },
    { title: '8. Timeline', lines: formatSectionItems(brief.timeline, false, evidence.footnoteByReqId) },
    { title: '9. Constraints & Budget', lines: formatSectionItems(brief.constraints, false, evidence.footnoteByReqId) },
    { title: '10. Open Questions', lines: formatSectionItems(brief.openQuestions, false, evidence.footnoteByReqId) },
    { title: '11. Missing Decisions', lines: formatSectionItems(brief.missingDecisions, false, evidence.footnoteByReqId) },
    { title: '12. Acceptance Criteria', lines: formatSectionItems(brief.acceptanceCriteria, false, evidence.footnoteByReqId) },
    {
      title: '13. Explicitly not required',
      lines:
        brief.explicitlyNotRequired.length > 0
          ? formatSectionItems(brief.explicitlyNotRequired, false, evidence.footnoteByReqId)
          : ['- None stated'],
    },
  ];

  for (const section of sections) {
    ensureSpace(34);
    writeWrapped(section.title, {
      fontSize: 11.5,
      bold: true,
      color: [11, 37, 69],
      spaceAfter: 3,
    });
    for (const itemLine of section.lines) {
      const isTbc = itemLine === `- ${TBC_TEXT}`;
      writeWrapped(itemLine, {
        fontSize: 9.5,
        color: isTbc ? [100, 116, 139] : [15, 23, 42],
        indent: 8,
        spaceAfter: 3,
      });
    }
    y += 4;
  }

  // Evidence Appendix
  drawRule();
  writeWrapped('Evidence Appendix', {
    fontSize: 11.5,
    bold: true,
    color: [11, 37, 69],
    spaceAfter: 3,
  });
  writeWrapped('Quotes were checked by software against the original message.', {
    fontSize: 8.5,
    color: [71, 85, 105],
    spaceAfter: 5,
  });
  if (evidence.entries.length === 0) {
    writeWrapped('- No client-quoted items verified yet.', {
      fontSize: 8.5,
      color: [100, 116, 139],
      indent: 6,
      spaceAfter: 4,
    });
  } else {
    for (const entry of evidence.entries) {
      writeWrapped(
        `[${entry.index}] ${entry.requirement.description} — ${entry.quoteText} ${entry.offsetLabel} — Status: ${entry.statusLabel}`,
        {
          fontSize: 8.5,
          color: [51, 65, 85],
          indent: 6,
          spaceAfter: 3,
        }
      );
    }
  }

  writeWrapped('Not stated by the client', {
    fontSize: 10,
    bold: true,
    color: [11, 37, 69],
    spaceAfter: 3,
  });
  if (evidence.notStatedItems.length === 0) {
    writeWrapped('- None', {
      fontSize: 8.5,
      color: [100, 116, 139],
      indent: 6,
      spaceAfter: 3,
    });
  } else {
    for (const item of evidence.notStatedItems) {
      const tag = item.classification === 'missing' ? 'Missing' : 'Suggested';
      writeWrapped(`- [${tag}] ${item.description}`, {
        fontSize: 8.5,
        color: [71, 85, 105],
        indent: 6,
        spaceAfter: 3,
      });
    }
  }

  // Add page numbers footer across all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `BriefReady · Make the scope clear before the work begins. · Page ${p} of ${totalPages}`,
      marginX,
      pageHeight - 24
    );
  }

  return doc;
}

/**
 * Generates the comprehensive 16-section branded A4 Project Readiness Certificate PDF.
 */
export function buildReadinessReportPdfDocument(params: BuildReadinessReportPdfParams): jsPDF {
  const {
    title,
    analysis,
    readiness: providedReadiness,
    ownerName,
    projectVersion = 1,
    logoDataUrl,
    scopeChanges,
    approvalSnapshot,
    latestReviewRequest,
  } = params;

  const readiness =
    providedReadiness ??
    evaluateProjectReadiness({
      analysis,
      scopeChanges,
      reviewRequests: latestReviewRequest ? [latestReviewRequest] : analysis.reviewRequests,
    });

  const brief = buildStructuredBrief({
    projectType: analysis.projectType,
    requirements: analysis.requirements,
    questions: analysis.questions,
    manualOverrides: analysis.manualBriefOverrides,
    deliverableChecks: analysis.deliverableChecks,
  });

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 44;
  const maxWidth = pageWidth - marginX * 2;
  let y = 44;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - 52) {
      doc.addPage();
      y = 48;
    }
  };

  const writeSectionHeading = (heading: string) => {
    ensureSpace(34);
    doc.setFillColor(244, 247, 252);
    doc.rect(marginX, y - 11, maxWidth, 18, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(11, 37, 69);
    doc.text(pdfSafeText(heading), marginX + 6, y + 1);
    y += 18;
  };

  const writeLine = (
    text: string,
    opts: {
      fontSize?: number;
      bold?: boolean;
      color?: [number, number, number];
      indent?: number;
      spaceAfter?: number;
    } = {}
  ) => {
    const {
      fontSize = 9.2,
      bold = false,
      color = [20, 36, 58],
      indent = 6,
      spaceAfter = 3.5,
    } = opts;
    const lineHeight = fontSize * 1.38;
    drawSafeWrappedText(doc, text, {
      marginX,
      maxWidth,
      fontSize,
      bold,
      color,
      indent,
      lineHeight,
      ensureSpace,
      getY: () => y,
      setY: (nextY) => {
        y = nextY;
      },
    });
    y += spaceAfter;
  };

  // Top Branded Header Banner (#071A33)
  doc.setFillColor(7, 26, 51);
  doc.rect(0, 0, pageWidth, 88, 'F');
  doc.setFillColor(6, 182, 212);
  doc.rect(0, 88, pageWidth, 3, 'F');

  let textStartX = marginX;
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', marginX, 20, 42, 42);
      textStartX = marginX + 54;
    } catch {
      // Fallback cleanly to text-only header if image decode fails
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(6, 182, 212);
  doc.text('BRIEFREADY · PROJECT READINESS CERTIFICATE', textStartX, 32);

  doc.setFontSize(15);
  doc.setTextColor(255, 255, 255);
  const safeTitle = pdfSafeText((title || 'Project Scope Brief').trim());
  const titleMaxWidth = pageWidth - marginX - 148 - textStartX;
  const wrappedTitle = (doc.splitTextToSize(
    containsNonWinAnsi(safeTitle)
      ? safeTitle.replace(/[^\u0020-\u00FF]+/g, 'Project Scope').trim() || 'Project Scope Brief'
      : safeTitle,
    Math.max(140, titleMaxWidth)
  ) as string[]).slice(0, 2);
  doc.text(wrappedTitle, textStartX, 49);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text('Make the scope clear before the work begins. · Evidence-Verified Scope Summary', textStartX, 74);

  // Readiness Pill on Top-Right of Header
  const badgeColor: [number, number, number] =
    readiness.status === 'Client Approved' || readiness.status === 'Ready for Client Review'
      ? [22, 163, 74]
      : readiness.status === 'Needs Clarification'
        ? [217, 119, 6]
        : [225, 29, 72];
  doc.setFillColor(badgeColor[0], badgeColor[1], badgeColor[2]);
  doc.roundedRect(pageWidth - marginX - 134, 24, 134, 22, 4, 4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text(readiness.status.toUpperCase(), pageWidth - marginX - 67, 38, { align: 'center' });

  y = 112;

  // 1. Project Metadata
  writeSectionHeading('1. Project Metadata & Ownership');
  writeLine(`Project Title: ${title || 'Not provided'}`, { bold: true });
  writeLine(`Category: ${PROJECT_TYPE_LABELS[analysis.projectType]}`);
  writeLine(`Prepared By: ${ownerName?.trim() || 'Not provided'}`);
  writeLine(`Project Version: v${projectVersion}`);
  writeLine(`Generated At: ${new Date().toISOString()}`);

  // 2. Readiness Status & Clarity Score
  writeSectionHeading('2. Readiness Status & Clarity Score Breakdown');
  writeLine(`Readiness Classification: ${readiness.status}`, { bold: true });
  writeLine(
    `Clarity Score: ${readiness.clarityScore !== null ? `${readiness.clarityScore}% (${analysis.clarity.settledCount} of ${analysis.clarity.applicableCount} applicable decisions settled)` : analysis.clarity.message}`
  );
  writeLine(readiness.summary, { color: [71, 85, 105] });
  if (readiness.blockers.length > 0) {
    for (const blocker of readiness.blockers) {
      writeLine(`- Blocker: ${blocker}`, { color: [190, 18, 60] });
    }
  }

  // 3. Original Client Request Reference
  writeSectionHeading('3. Original Client Request Reference');
  const trimmedOriginal = analysis.originalText.trim();
  writeLine(
    trimmedOriginal
      ? `Source Length: ${trimmedOriginal.length} characters · Analysed: ${analysis.analysedAt ? new Date(analysis.analysedAt).toLocaleString() : 'Not provided'}`
      : 'Source Text: Not provided'
  );
  if (trimmedOriginal) {
    const excerpt =
      trimmedOriginal.length > 420 ? `${trimmedOriginal.slice(0, 420)}...` : trimmedOriginal;
    writeLine(`Excerpt: "${excerpt}"`, { color: [71, 85, 105], fontSize: 8.5 });
  }

  // 4. Confirmed Deliverables Checklist
  writeSectionHeading('4. Confirmed Deliverables Checklist');
  for (const line of formatSectionItems(brief.deliverables, true)) {
    writeLine(line, { color: line.includes(TBC_TEXT) ? [100, 116, 139] : [20, 36, 58] });
  }

  // 5. Verified & User-Approved Requirements
  writeSectionHeading('5. Verified & User-Approved Requirements');
  const verifiedReqs = analysis.requirements.filter(
    (r) =>
      !r.dismissed &&
      r.polarity !== 'exclude' &&
      r.classification === 'confirmed' &&
      (r.verification === 'verified' || r.userApproved)
  );
  if (verifiedReqs.length === 0) {
    writeLine(`- ${TBC_TEXT}`, { color: [100, 116, 139] });
  } else {
    for (const req of verifiedReqs) {
      const provenance = req.userApproved
        ? 'User approved'
        : req.start !== null
          ? `Verbatim [${req.start}..${req.end}]`
          : 'Verified';
      writeLine(`- ${req.description} (${provenance})`);
    }
  }

  // 6. Client vs Provider Responsibilities
  writeSectionHeading('6. Client vs Provider Responsibilities');
  for (const line of formatSectionItems(brief.responsibilities)) {
    writeLine(line, { color: line.includes(TBC_TEXT) ? [100, 116, 139] : [20, 36, 58] });
  }

  // 7. Open & Answered Questions
  writeSectionHeading('7. Clarification Questions Status');
  if (analysis.questions.length === 0) {
    writeLine('- No open clarification questions recorded.', { color: [100, 116, 139] });
  } else {
    for (const q of analysis.questions.filter((item) => item.status !== 'dismissed')) {
      const answerPart =
        q.status === 'answered' && q.answer ? ` -> Answer: ${q.answer}` : ' -> Open';
      writeLine(`- [${q.priority.toUpperCase()}] ${q.text}${answerPart}`);
    }
  }

  // 8. Scope Gap Radar Summary
  writeSectionHeading('8. Scope Gap Radar Unresolved Risks');
  if (analysis.risks.length === 0) {
    writeLine('- Zero active critical blockers in Scope Gap Radar.');
  } else {
    for (const risk of analysis.risks) {
      writeLine(`- [${risk.priority.toUpperCase()}] ${risk.label} — ${risk.impactNote}`);
    }
  }

  // 9. Contradictions
  writeSectionHeading('9. Flagged Contradictions');
  const contradictions = analysis.contradictions.filter((c) => !c.dismissed);
  if (contradictions.length === 0) {
    writeLine('- No unresolved contradictions detected.');
  } else {
    for (const c of contradictions) {
      writeLine(`- Conflict: "${c.quoteA}" vs "${c.quoteB}" — ${c.note}`, {
        color: [190, 18, 60],
      });
    }
  }

  // 10. Timeline Milestones & Deadlines
  writeSectionHeading('10. Timeline Milestones & Deadlines');
  const timeline = buildTimelineModel(analysis.requirements, analysis.analysedAt);
  const timelineItems = [...timeline.scheduled, ...timeline.unscheduled];
  if (timelineItems.length === 0 && brief.timeline.length === 0) {
    writeLine(`- ${TBC_TEXT}`, { color: [100, 116, 139] });
  } else if (timelineItems.length > 0) {
    for (const item of timelineItems) {
      writeLine(
        `- ${item.label} (${item.dateLabel} · ${item.category === 'deadline' ? 'Deadline' : 'Revision'})`
      );
    }
  } else {
    for (const line of formatSectionItems(brief.timeline)) {
      writeLine(line);
    }
  }

  // 11. Budget & Constraints
  writeSectionHeading('11. Budget & Project Constraints');
  for (const line of formatSectionItems(brief.constraints)) {
    writeLine(line, { color: line.includes(TBC_TEXT) ? [100, 116, 139] : [20, 36, 58] });
  }

  // 12. Scope Changes Summary
  writeSectionHeading('12. Scope Drift & Change Requests Summary');
  const changes = scopeChanges ?? analysis.scopeChanges ?? [];
  if (changes.length === 0) {
    writeLine('- No post-baseline scope changes recorded.');
  } else {
    for (const sc of changes) {
      writeLine(
        `- [${sc.classification.toUpperCase()} / ${sc.decision.replace(/_/g, ' ')}] ${sc.title}: ${sc.reason}`
      );
    }
  }

  // 13. Acceptance Criteria
  writeSectionHeading('13. Acceptance Criteria');
  for (const line of formatSectionItems(brief.acceptanceCriteria)) {
    writeLine(line, { color: line.includes(TBC_TEXT) ? [100, 116, 139] : [20, 36, 58] });
  }

  // 14. Client Approval Status & Snapshot Record
  writeSectionHeading('14. Client Approval Status & Lock Record');
  if (latestReviewRequest) {
    writeLine(`Review Status: ${latestReviewRequest.status.replace(/_/g, ' ').toUpperCase()} (v${latestReviewRequest.version})`, {
      bold: true,
    });
    writeLine(`Recipient Label: ${latestReviewRequest.recipientLabel}`);
    writeLine(`Expires At: ${latestReviewRequest.expiresAt}`);
    if (latestReviewRequest.clientName) {
      writeLine(`Client Responder: ${latestReviewRequest.clientName}`);
    }
    if (latestReviewRequest.respondedAt) {
      writeLine(`Responded At: ${latestReviewRequest.respondedAt}`);
    }
    if (latestReviewRequest.clientFeedback) {
      writeLine(`Client Feedback: ${latestReviewRequest.clientFeedback}`);
    }
  } else {
    writeLine('Review Status: Not sent for client approval yet.');
  }
  if (approvalSnapshot) {
    writeLine(`Snapshot Scope Hash: ${approvalSnapshot.scopeHash}`, {
      fontSize: 8.5,
      color: [71, 85, 105],
    });
  }

  // 15. Evidence & Quote Verification Reference
  writeSectionHeading('15. Evidence & Quote Verification Reference');
  if (verifiedReqs.length === 0) {
    writeLine('- Not provided.');
  } else {
    for (const req of verifiedReqs) {
      const sourceText = req.quote
        ? `"${req.quote}" (${req.verification === 'verified' ? `UTF-16 ${req.start}-${req.end}` : 'User approved'})`
        : 'Manually entered and user approved';
      writeLine(`- ${req.description} -> ${sourceText}`, {
        fontSize: 8.5,
        color: [71, 85, 105],
      });
    }
  }

  // 16. Scope Integrity Disclaimer
  writeSectionHeading('16. Record Integrity & Scope Disclaimer');
  writeLine(
    'This Project Readiness Certificate reflects verified scope inputs, user approvals, and logged clarifications at the time of export. It is a structured scope alignment record and is not a legally certified e-signature or binding legal contract.'
  );

  // Page X of Y footer across all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `BriefReady | Make the scope clear before the work begins. | Readiness Certificate | Page ${p} of ${totalPages}`,
      marginX,
      pageHeight - 22
    );
  }

  return doc;
}

export function downloadBriefAsPdf(params: BuildBriefPdfParams): void {
  const doc = buildBriefPdfDocument(params);
  const slug = (params.title || 'briefready-scope')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  doc.save(`${slug || 'briefready-scope'}.pdf`);
}

export async function downloadReadinessReportPdf(
  params: BuildReadinessReportPdfParams
): Promise<void> {
  const logoDataUrl =
    params.logoDataUrl !== undefined ? params.logoDataUrl : await loadBriefReadyLogoDataUrl();
  const doc = buildReadinessReportPdfDocument({
    ...params,
    logoDataUrl,
  });
  const slug = (params.title || 'briefready-readiness-certificate')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  doc.save(`${slug || 'briefready'}-readiness-certificate.pdf`);
}

export function buildScopeAgreementPdfDocument(params: {
  projectTitle: string;
  scopeVersion: ScopeVersion;
  changeRequests?: ChangeRequestRecord[];
}): jsPDF {
  const agreement = buildScopeAgreementDocument(params);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 48;
  const maxWidth = pageWidth - marginX * 2;
  let y = 52;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - 54) {
      doc.addPage();
      y = 52;
    }
  };

  const writeWrapped = (
    text: string,
    opts: {
      fontSize?: number;
      bold?: boolean;
      color?: [number, number, number];
      indent?: number;
      lineHeight?: number;
      spaceAfter?: number;
    } = {}
  ) => {
    const {
      fontSize = 10,
      bold = false,
      color = [15, 23, 42],
      indent = 0,
      lineHeight = fontSize * 1.4,
      spaceAfter = 4,
    } = opts;
    drawSafeWrappedText(doc, text, {
      marginX,
      maxWidth,
      fontSize,
      bold,
      color,
      indent,
      lineHeight,
      ensureSpace,
      getY: () => y,
      setY: (nextY) => {
        y = nextY;
      },
    });
    y += spaceAfter;
  };

  const drawRule = (color: [number, number, number] = [226, 232, 240], thickness = 0.75) => {
    ensureSpace(12);
    doc.setDrawColor(color[0], color[1], color[2]);
    doc.setLineWidth(thickness);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 12;
  };

  writeWrapped('BRIEFREADY · LOCKED SCOPE AGREEMENT', {
    fontSize: 8.5,
    bold: true,
    color: [37, 99, 235],
    spaceAfter: 4,
  });
  writeWrapped(agreement.projectTitle, {
    fontSize: 19,
    bold: true,
    color: [11, 37, 69],
    lineHeight: 23,
    spaceAfter: 6,
  });
  writeWrapped(
    `Version: v${agreement.version}   |   Locked: ${new Date(agreement.approvedAt).toLocaleDateString()}   |   Approved By: ${agreement.approvedBy}`,
    {
      fontSize: 9,
      color: [71, 85, 105],
      spaceAfter: 4,
    }
  );
  writeWrapped('Quotes were checked by software against the original message.', {
    fontSize: 8.5,
    color: [71, 85, 105],
    spaceAfter: 8,
  });
  drawRule([37, 99, 235], 1.5);

  writeWrapped('Included', { fontSize: 12, bold: true, color: [11, 37, 69], spaceAfter: 4 });
  if (agreement.included.length === 0) {
    writeWrapped('- No confirmed items recorded in this version.', {
      fontSize: 9.5,
      color: [100, 116, 139],
      indent: 6,
    });
  } else {
    for (const item of agreement.included) {
      const quoteStr = item.quote ? `"${item.quote}"` : 'User approved';
      const offsetStr =
        item.start !== null && item.end !== null ? `[${item.start}, ${item.end}]` : 'no offset';
      writeWrapped(
        `[${item.footnote}] ${item.description} — Source: ${quoteStr} (${offsetStr}, ${item.statusLabel})`,
        { fontSize: 9.2, color: [15, 23, 42], indent: 6, spaceAfter: 4 }
      );
    }
  }

  drawRule();
  if (agreement.notIncludedClientSaidNotNeeded.length > 0) {
    writeWrapped('Not included (client said not needed)', {
      fontSize: 12,
      bold: true,
      color: [11, 37, 69],
      spaceAfter: 4,
    });
    for (const item of agreement.notIncludedClientSaidNotNeeded) {
      const q = item.quote ? `"${item.quote}"` : 'User approved';
      writeWrapped(`- [NOT NEEDED] ${item.description} — Source: ${q}`, {
        fontSize: 9.2,
        color: [71, 85, 105],
        indent: 6,
      });
    }
    drawRule();
  }
  writeWrapped('Not included until agreed', {
    fontSize: 12,
    bold: true,
    color: [11, 37, 69],
    spaceAfter: 4,
  });
  if (agreement.notIncludedUntilAgreed.length === 0) {
    writeWrapped(
      '- Any deliverables or features outside the Included section require a separate Change Request before work begins.',
      { fontSize: 9.2, color: [71, 85, 105], indent: 6 }
    );
  } else {
    for (const item of agreement.notIncludedUntilAgreed) {
      writeWrapped(`- [${item.classification.toUpperCase()}] ${item.description}`, {
        fontSize: 9.2,
        color: [71, 85, 105],
        indent: 6,
      });
    }
  }

  drawRule();
  writeWrapped('Open questions', { fontSize: 12, bold: true, color: [11, 37, 69], spaceAfter: 4 });
  if (agreement.openQuestions.length === 0) {
    writeWrapped('- None open at the time this scope version was locked.', {
      fontSize: 9.2,
      color: [100, 116, 139],
      indent: 6,
    });
  } else {
    for (const q of agreement.openQuestions) {
      writeWrapped(`- [${q.priority.toUpperCase()}] ${q.text}`, {
        fontSize: 9.2,
        color: [15, 23, 42],
        indent: 6,
      });
    }
  }

  drawRule();
  writeWrapped('How changes are handled', {
    fontSize: 12,
    bold: true,
    color: [11, 37, 69],
    spaceAfter: 4,
  });
  writeWrapped(
    'Any request that adds, modifies, or removes work beyond this locked version is logged as a formal Change Request and only updates the active scope upon explicit approval.',
    { fontSize: 9, color: [71, 85, 105], spaceAfter: 5 }
  );
  if (agreement.changesHandling.length === 0) {
    writeWrapped('- No Change Requests recorded yet.', {
      fontSize: 9.2,
      color: [100, 116, 139],
      indent: 6,
    });
  } else {
    for (const cr of agreement.changesHandling) {
      writeWrapped(
        `- ${cr.title} (${cr.status.replace(/_/g, ' ')}, ${cr.versionTransition}) — ${cr.estimateSummary}. ${cr.estimateDisclaimer}`,
        { fontSize: 9.2, color: [15, 23, 42], indent: 6, spaceAfter: 4 }
      );
    }
  }

  drawRule();
  writeWrapped(agreement.disclaimer, { fontSize: 8.5, color: [100, 116, 139], spaceAfter: 4 });

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `BriefReady · Scope Agreement v${agreement.version} · Page ${p} of ${totalPages}`,
      marginX,
      pageHeight - 24
    );
  }
  return doc;
}

export function downloadScopeAgreementPdf(params: {
  projectTitle: string;
  scopeVersion: ScopeVersion;
  changeRequests?: ChangeRequestRecord[];
}): void {
  const doc = buildScopeAgreementPdfDocument(params);
  const slug = (params.projectTitle || 'briefready-scope-agreement')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  doc.save(`${slug || 'briefready'}-scope-agreement-v${params.scopeVersion.version}.pdf`);
}
