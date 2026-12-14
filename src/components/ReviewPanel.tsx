import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Banknote,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Edit2,
  Eye,
  EyeOff,
  FileCheck2,
  FileDown,
  GitBranch,
  HelpCircle,
  History,
  Layers,
  ListChecks,
  Package,
  Plug,
  Plus,
  RefreshCw,
  Reply,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  buildStructuredBrief,
  formatBriefAsMarkdown,
  formatBriefSummaryForWhatsApp,
  formatChecklistAsText,
  formatQuestionsForClient,
  formatQuestionsForWhatsApp,
  segmentGraphemesWithOffsets,
  sortQuestionsByPriority,
  TBC_TEXT,
  type AnalysisState,
  type BriefSectionItem,
  type BriefSections,
  type Category,
  type Classification,
  type Priority,
  type Requirement,
} from '../engine/core';
import { MessageSquare } from 'lucide-react';
import type { Dictionary } from '../i18n';
import { OfficialReplyComposer, type ReplyFocusSeed } from './OfficialReplyComposer';
import { StatusBadge } from './StatusBadge';
import { TimelineVisualization } from './TimelineVisualization';

export type ReviewTabId =
  | 'review'
  | 'brief'
  | 'questions'
  | 'reply'
  | 'timeline'
  | 'traceability';

interface ReviewPanelProps {
  dict: Dictionary;
  analysis: AnalysisState;
  projectTitle: string;
  defaultPersonName?: string;
  selectedRequirementId: string | null;
  externalTabRequest?: { tab: ReviewTabId; nonce: number } | null;
  externalReplySeed?: ReplyFocusSeed | null;
  onSelectRequirement: (id: string) => void;
  onApproveNeedsReview: (reqId: string) => void;
  onUpdateRequirement: (
    reqId: string,
    updates: Partial<Pick<Requirement, 'description' | 'classification' | 'dismissed'>>
  ) => void;
  onDeleteRequirement: (reqId: string) => void;
  onAddManualRequirement: (params: {
    description: string;
    category: Category;
    classification: Classification;
  }) => void;
  onAnswerQuestion: (questionId: string, answer: string) => void;
  onUpdateQuestion: (questionId: string, text: string) => void;
  onRegenerateQuestion: (questionId: string) => void;
  onDismissOrDeleteQuestion: (questionId: string, mode: 'dismiss' | 'delete' | 'reopen') => void;
  onAddCustomQuestion: (params: { text: string; priority: Priority; reason: string }) => void;
  onDismissContradiction: (contradictionId: string) => void;
  onUpdateBriefOverride: (
    section: keyof BriefSections,
    value: BriefSectionItem[] | string
  ) => void;
  onToggleDeliverableCheck: (itemId: string) => void;
  onResetBriefOverrides: () => void;
  onOpenReadinessReport?: () => void;
  aiUnavailableNotice?: string | null;
}

const CLASSIFICATION_STYLES: Record<Classification, string> = {
  confirmed: 'text-emerald-700 dark:text-emerald-400',
  unclear: 'text-amber-700 dark:text-amber-400',
  missing: 'text-rose-700 dark:text-rose-400',
  suggested: 'text-[#2563EB] dark:text-[#38BDF8]',
};

const CLASSIFICATION_CARD_SURFACES: Record<Classification, string> = {
  confirmed:
    'border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/35 dark:bg-emerald-950/15',
  unclear:
    'border-amber-200/85 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/15',
  missing:
    'border-rose-200/80 dark:border-rose-900/60 bg-rose-50/35 dark:bg-rose-950/15',
  suggested:
    'border-blue-200/85 dark:border-[#1E3A5F] bg-[#2563EB]/[0.04] dark:bg-[#2563EB]/[0.09]',
};

const VERIFICATION_STYLES: Record<Requirement['verification'], string> = {
  verified: 'text-emerald-700 dark:text-emerald-400',
  needs_review: 'text-purple-700 dark:text-purple-400',
  unverified: 'text-[#475569] dark:text-slate-400',
  not_applicable: 'text-[#475569] dark:text-slate-400',
};

const CATEGORY_LABELS: Record<Category, string> = {
  deliverable: 'Deliverable',
  feature: 'Feature',
  functional: 'Functional',
  non_functional: 'Non-functional',
  constraint: 'Constraint',
  deadline: 'Deadline',
  responsibility: 'Responsibility',
  content_ownership: 'Content ownership',
  budget: 'Budget',
  platform: 'Platform',
  integration: 'Integration',
  revision: 'Revisions',
  acceptance: 'Acceptance',
};

const CATEGORY_ICONS: Record<Category, React.ComponentType<{ className?: string }>> = {
  deliverable: Package,
  feature: Sparkles,
  functional: Layers,
  non_functional: ShieldAlert,
  constraint: AlertTriangle,
  deadline: Calendar,
  responsibility: UserCheck,
  content_ownership: FileCheck2,
  budget: Banknote,
  platform: Layers,
  integration: Plug,
  revision: RefreshCw,
  acceptance: CheckCircle2,
};

const BRIEF_LIST_SECTIONS: Array<{
  key: Exclude<keyof BriefSections, 'overview'>;
  title: string;
  isChecklist?: boolean;
}> = [
  { key: 'objectives', title: '2. Project Objectives' },
  { key: 'deliverables', title: '3. Confirmed Deliverables', isChecklist: true },
  { key: 'functional', title: '4. Functional Requirements' },
  { key: 'nonFunctional', title: '5. Non-Functional Requirements' },
  { key: 'responsibilities', title: '6. Content and Responsibilities' },
  { key: 'technical', title: '7. Technical Requirements' },
  { key: 'timeline', title: '8. Timeline' },
  { key: 'constraints', title: '9. Constraints & Budget' },
  { key: 'openQuestions', title: '10. Open Questions' },
  { key: 'missingDecisions', title: '11. Missing Decisions' },
  { key: 'acceptanceCriteria', title: '12. Acceptance Criteria' },
  { key: 'explicitlyNotRequired', title: '13. Explicitly not required' },
];

function renderClauseQuoteWithFocus(req: Requirement): React.ReactNode {
  const quote = req.quote;
  if (!quote) return null;
  if (
    req.start === null ||
    req.focusStart == null ||
    req.focusEnd == null ||
    req.focusEnd <= req.focusStart
  ) {
    return <>“{quote}”</>;
  }
  const relStart = req.focusStart - req.start;
  const relEnd = req.focusEnd - req.start;
  if (relStart < 0 || relEnd > quote.length || relEnd <= relStart) {
    return <>“{quote}”</>;
  }
  const graphemes = segmentGraphemesWithOffsets(quote);
  const parts: Array<{ text: string; bold: boolean }> = [];
  for (const g of graphemes) {
    const gStart = g.index;
    const gEnd = g.index + g.segment.length;
    const isBold = gStart < relEnd && gEnd > relStart;
    const prev = parts[parts.length - 1];
    if (prev && prev.bold === isBold) {
      prev.text += g.segment;
    } else {
      parts.push({ text: g.segment, bold: isBold });
    }
  }
  return (
    <>
      “
      {parts.map((p, idx) =>
        p.bold ? (
          <strong key={idx} className="font-bold not-italic text-[#0F172A] dark:text-white">
            {p.text}
          </strong>
        ) : (
          <React.Fragment key={idx}>{p.text}</React.Fragment>
        )
      )}
      ”
    </>
  );
}

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const ReviewPanel: React.FC<ReviewPanelProps> = ({
  dict,
  analysis,
  projectTitle,
  defaultPersonName,
  selectedRequirementId,
  externalTabRequest,
  externalReplySeed,
  onSelectRequirement,
  onApproveNeedsReview,
  onUpdateRequirement,
  onDeleteRequirement,
  onAddManualRequirement,
  onAnswerQuestion,
  onUpdateQuestion,
  onRegenerateQuestion,
  onDismissOrDeleteQuestion,
  onAddCustomQuestion,
  onDismissContradiction,
  onUpdateBriefOverride,
  onToggleDeliverableCheck,
  onResetBriefOverrides,
  onOpenReadinessReport,
  aiUnavailableNotice,
}) => {
  const [activeTab, setActiveTab] = useState<ReviewTabId>('review');
  const [replyFocusSeed, setReplyFocusSeed] = useState<ReplyFocusSeed | null>(null);
  const [filterClass, setFilterClass] = useState<'all' | Classification | 'not_needed'>('all');
  const [showUnverifiedAi, setShowUnverifiedAi] = useState(false);
  const [showDismissed, setShowDismissed] = useState(false);
  const [showChangeLog, setShowChangeLog] = useState(false);
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});

  // Manual requirement creation state
  const [addingReq, setAddingReq] = useState(false);
  const [newReqDesc, setNewReqDesc] = useState('');
  const [newReqCat, setNewReqCat] = useState<Category>('deliverable');
  const [newReqClass, setNewReqClass] = useState<Classification>('confirmed');
  const [manualReqError, setManualReqError] = useState<string | null>(null);

  // Inline requirement editing
  const [editingReqId, setEditingReqId] = useState<string | null>(null);
  const [editingReqText, setEditingReqText] = useState('');

  // Question answer / edit / custom state
  const [answeringQId, setAnsweringQId] = useState<string | null>(null);
  const [answerDraft, setAnswerDraft] = useState('');
  const [answerQError, setAnswerQError] = useState<string | null>(null);
  const [editingQId, setEditingQId] = useState<string | null>(null);
  const [editingQText, setEditingQText] = useState('');
  const [editQError, setEditQError] = useState<string | null>(null);
  const [addingQ, setAddingQ] = useState(false);
  const [newQText, setNewQText] = useState('');
  const [newQPriority, setNewQPriority] = useState<Priority>('important');
  const [newQReason, setNewQReason] = useState('');
  const [customQError, setCustomQError] = useState<string | null>(null);

  // Brief inline add item state
  const [addingBriefSection, setAddingBriefSection] = useState<
    Exclude<keyof BriefSections, 'overview'> | null
  >(null);
  const [newBriefItemText, setNewBriefItemText] = useState('');

  // Feedback toast
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (externalTabRequest) {
      setActiveTab(externalTabRequest.tab);
    }
  }, [externalTabRequest]);

  useEffect(() => {
    if (externalReplySeed) {
      setReplyFocusSeed(externalReplySeed);
      setActiveTab('reply');
    }
  }, [externalReplySeed]);

  const flashFeedback = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback((prev) => (prev === msg ? null : prev)), 2500);
  };

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flashFeedback(`${label} copied to clipboard.`);
    } catch {
      flashFeedback(`Could not copy ${label}. Try downloading instead.`);
    }
  };

  const openReplyForItem = (itemId: string | null, quoteExcerpt: string) => {
    setReplyFocusSeed({
      itemId,
      quoteExcerpt,
      nonce: Date.now(),
    });
    setActiveTab('reply');
  };

  const brief = useMemo(
    () =>
      buildStructuredBrief({
        projectType: analysis.projectType,
        requirements: analysis.requirements,
        questions: analysis.questions,
        manualOverrides: analysis.manualBriefOverrides,
        deliverableChecks: analysis.deliverableChecks,
      }),
    [analysis]
  );

  const unverifiedAiItems = useMemo(
    () => analysis.requirements.filter((r) => r.verification === 'unverified' && !r.dismissed),
    [analysis.requirements]
  );

  const dismissedItems = useMemo(
    () => analysis.requirements.filter((r) => r.dismissed),
    [analysis.requirements]
  );

  const visibleRequirements = useMemo(() => {
    return analysis.requirements.filter((r) => {
      if (r.dismissed && !showDismissed) return false;
      if (r.verification === 'unverified' && !showUnverifiedAi) return false;
      if (filterClass === 'not_needed') return r.polarity === 'exclude';
      if (filterClass !== 'all') {
        if (filterClass === 'confirmed' && r.polarity === 'exclude') return false;
        if (r.classification !== filterClass) return false;
      }
      return true;
    });
  }, [analysis.requirements, filterClass, showUnverifiedAi, showDismissed]);

  const counts = useMemo(() => {
    const active = analysis.requirements.filter(
      (r) => !r.dismissed && r.verification !== 'unverified'
    );
    return {
      confirmed: active.filter((r) => r.classification === 'confirmed' && r.polarity !== 'exclude').length,
      unclear: active.filter((r) => r.classification === 'unclear').length,
      missing: active.filter((r) => r.classification === 'missing').length,
      suggested: active.filter((r) => r.classification === 'suggested').length,
      notNeeded: active.filter((r) => r.polarity === 'exclude').length,
    };
  }, [analysis.requirements]);

  const sortedQuestions = useMemo(
    () => sortQuestionsByPriority(analysis.questions),
    [analysis.questions]
  );
  const openQuestionsCount = sortedQuestions.filter((q) => q.status === 'open').length;

  const timelineItemsCount = useMemo(
    () =>
      analysis.requirements.filter(
        (r) => !r.dismissed && (r.category === 'deadline' || r.category === 'revision')
      ).length,
    [analysis.requirements]
  );

  const activeContradictions = analysis.contradictions.filter((c) => !c.dismissed);

  const handleSaveManualReq = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newReqDesc.trim()) {
      setManualReqError('Describe the requirement before adding it.');
      document.getElementById('manual-req-desc-input')?.focus();
      return;
    }
    setManualReqError(null);
    onAddManualRequirement({
      description: newReqDesc.trim(),
      category: newReqCat,
      classification: newReqClass,
    });
    setNewReqDesc('');
    setAddingReq(false);
  };

  const handleSaveCustomQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQText.trim()) {
      setCustomQError('Enter a question for your client before adding it.');
      document.getElementById('custom-q-text-input')?.focus();
      return;
    }
    setCustomQError(null);
    onAddCustomQuestion({
      text: newQText.trim(),
      priority: newQPriority,
      reason: newQReason.trim() || 'Added manually by freelancer.',
    });
    setNewQText('');
    setNewQReason('');
    setAddingQ(false);
  };

  const getProvenanceLabel = (req: Requirement): { label: string; tone: string } => {
    if (req.source === 'checklist' || req.classification === 'missing') {
      return { label: 'Missing checklist gap', tone: 'text-rose-700 dark:text-rose-300' };
    }
    if (req.userApproved && req.source === 'user') {
      return { label: 'User added & approved', tone: 'text-[#2563EB] dark:text-[#38BDF8]' };
    }
    if (req.userApproved) {
      return { label: 'User approved', tone: 'text-emerald-700 dark:text-emerald-300' };
    }
    if (req.source === 'ai') {
      return req.classification === 'suggested'
        ? { label: 'AI suggestion (not client-stated)', tone: 'text-[#06B6D4]' }
        : { label: 'AI assist (quote checked)', tone: 'text-[#06B6D4]' };
    }
    if (req.verification === 'verified') {
      return { label: 'Client stated (verbatim)', tone: 'text-emerald-700 dark:text-emerald-300' };
    }
    return { label: 'Rule detected', tone: 'text-[#475569] dark:text-slate-400' };
  };

  const getClassificationReasonText = (req: Requirement): string => {
    if (req.reason && req.reason.trim()) return req.reason.trim();
    if (req.classification === 'confirmed' && req.verification === 'verified') {
      return 'Explicit commitment verified verbatim against the immutable client request.';
    }
    if (req.classification === 'confirmed' && req.userApproved) {
      return 'Confirmed explicitly by human review.';
    }
    if (req.classification === 'unclear') {
      return 'Client wording is subjective or underspecified; clarify before committing scope.';
    }
    if (req.classification === 'missing') {
      return 'Standard project-type decision absent from the client request.';
    }
    return 'Optional recommendation for consideration — not stated by the client.';
  };

  const renderRequirementCard = (req: Requirement) => {
    const isSelected = selectedRequirementId === req.id;
    const isExpanded = Boolean(expandedCards[req.id]);
    const canBeConfirmed =
      req.verification === 'verified' || req.userApproved || req.source === 'user';
    const CategoryIcon = CATEGORY_ICONS[req.category] ?? Layers;
    const isNeedsReviewPending = req.verification === 'needs_review' && !req.userApproved;
    const provenance = getProvenanceLabel(req);
    const reasonText = getClassificationReasonText(req);

    const surfaceClass = isSelected
      ? 'border-[#2563EB] dark:border-[#22D3EE] ring-2 ring-[#2563EB]/20 dark:ring-[#22D3EE]/20 bg-[#2563EB]/[0.06] dark:bg-[#2563EB]/15'
      : isNeedsReviewPending
        ? 'border-purple-300/80 dark:border-purple-800 bg-purple-50/40 dark:bg-purple-950/20'
        : CLASSIFICATION_CARD_SURFACES[req.classification];

    return (
      <motion.article
        key={req.id}
        layout="position"
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18 }}
        onClick={() => {
          if (req.start !== null) onSelectRequirement(req.id);
        }}
        className={`p-4 rounded-xl border transition-colors ${surfaceClass} ${
          req.start !== null ? 'cursor-pointer' : ''
        } ${req.dismissed ? 'opacity-55' : ''}`}
      >
        {/* Top Metadata Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              status={req.polarity === 'exclude' ? 'not_needed' : req.classification}
              label={
                req.polarity === 'exclude'
                  ? 'Not needed'
                  : dict.status[req.classification]
              }
            />
            <span className="inline-flex items-center gap-1 text-[#0F172A] dark:text-slate-200 font-medium">
              <CategoryIcon className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#38BDF8]" />
              <span>{CATEGORY_LABELS[req.category]}</span>
            </span>
            {req.verification !== 'not_applicable' && (
              <StatusBadge
                status={
                  req.verification === 'verified'
                    ? 'confirmed'
                    : req.verification === 'needs_review'
                      ? 'needs_review'
                      : 'unverified'
                }
                label={
                  req.similarity !== undefined && req.verification === 'needs_review'
                    ? `${dict.status[req.verification]} (${Math.round(req.similarity * 100)}%)`
                    : dict.status[req.verification]
                }
              />
            )}
            <span className={`font-medium ${provenance.tone}`}>{provenance.label}</span>
            {req.priority && (
              <>
                <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                  ·
                </span>
                <span
                  title={
                    req.impactScore
                      ? `Impact score ${req.impactScore.total}/8 (Scope ${req.impactScore.scope} + Cost ${req.impactScore.cost} + Delivery ${req.impactScore.delivery} + Technical ${req.impactScore.technical})`
                      : undefined
                  }
                  className={`font-medium ${
                    req.priority === 'blocker'
                      ? 'text-rose-700 dark:text-rose-300'
                      : req.priority === 'important'
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-[#475569] dark:text-slate-400'
                  } ${req.impactScore ? 'cursor-help' : ''}`}
                >
                  {req.priority === 'blocker'
                    ? 'Critical priority'
                    : req.priority === 'important'
                      ? 'Important priority'
                      : 'Optional'}
                </span>
              </>
            )}
          </div>

          <div
            className="flex items-center gap-1"
            onClick={(e) => e.stopPropagation()}
          >
            <select
              aria-label={`Change classification for ${req.description}`}
              value={req.classification}
              onChange={(e) => {
                const next = e.target.value as Classification;
                if (next === 'confirmed' && !canBeConfirmed) {
                  flashFeedback('Unverified quotes cannot be marked Confirmed.');
                  return;
                }
                onUpdateRequirement(req.id, { classification: next });
              }}
              className="text-[11px] px-2 py-1 rounded-lg border border-slate-200 dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#10243A] dark:text-slate-200"
            >
              <option value="confirmed" disabled={!canBeConfirmed}>
                Confirmed
              </option>
              <option value="unclear">Unclear</option>
              <option value="missing">Missing</option>
              <option value="suggested">Suggested</option>
            </select>

            {(req.classification === 'unclear' || req.classification === 'missing' || req.quote) && (
              <button
                type="button"
                onClick={() => openReplyForItem(req.id, req.quote ?? req.description)}
                title="Draft official reply addressing this item"
                aria-label="Draft official reply for requirement"
                className="p-1.5 rounded-lg text-[#475569] dark:text-slate-300 hover:text-[#2563EB] dark:hover:text-[#22D3EE] hover:bg-white/70 dark:hover:bg-[#071A33] transition-colors"
              >
                <Reply className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setEditingReqId(req.id);
                setEditingReqText(req.description);
              }}
              aria-label="Edit requirement description"
              className="p-1.5 rounded-lg text-[#475569] dark:text-slate-300 hover:text-[#10243A] dark:hover:text-white hover:bg-white/70 dark:hover:bg-[#071A33] transition-colors"
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>

            {req.classification === 'missing' || req.classification === 'suggested' ? (
              <button
                type="button"
                onClick={() => onUpdateRequirement(req.id, { dismissed: !req.dismissed })}
                className="px-2 py-1 text-[11px] font-medium rounded-lg text-[#475569] dark:text-slate-300 hover:text-[#10243A] dark:hover:text-white"
              >
                {req.dismissed ? 'Restore' : 'Dismiss'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onDeleteRequirement(req.id)}
                aria-label="Delete requirement"
                className="p-1.5 rounded-lg text-[#475569] dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-white/70 dark:hover:bg-[#071A33] transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Description (editable) */}
        {editingReqId === req.id ? (
          <div className="flex items-center gap-2 my-1" onClick={(e) => e.stopPropagation()}>
            <input
              type="text"
              value={editingReqText}
              onChange={(e) => setEditingReqText(e.target.value)}
              className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#10243A] dark:text-white"
            />
            <button
              type="button"
              onClick={() => {
                if (editingReqText.trim()) {
                  onUpdateRequirement(req.id, { description: editingReqText.trim() });
                }
                setEditingReqId(null);
              }}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setEditingReqId(null)}
              className="px-2 py-1.5 text-xs text-[#475569] dark:text-slate-300"
            >
              Cancel
            </button>
          </div>
        ) : (
          <p className="text-sm font-semibold text-[#10243A] dark:text-white leading-snug">
            {req.description}
            {req.translatedDescription && (
              <span className="ml-2 text-[11px] font-normal text-[#475569] dark:text-slate-400">
                (Translated explanation)
              </span>
            )}
          </p>
        )}

        {/* Verbatim original quotation */}
        {req.quote && (
          <div className="mt-2.5 px-3 py-2 rounded-lg bg-white/85 dark:bg-[#071A33]/85 border border-slate-200/80 dark:border-[#1E3A5F] text-[13px] text-[#0F172A] dark:text-slate-200 flex flex-wrap items-center justify-between gap-2">
            <span dir="auto" className="italic">
              {req.source === 'client_question' && (
                <span className="not-italic font-semibold text-[#B45309] dark:text-amber-300 mr-1.5">
                  The client asked:
                </span>
              )}
              {renderClauseQuoteWithFocus(req)}
            </span>
            {req.start !== null && req.end !== null && (
              <span className="font-mono text-xs text-[#2563EB] dark:text-[#22D3EE] tabular-nums">
                offset {req.start}–{req.end}
                {req.multipleMatches ? ' · multiple matches' : ''}
              </span>
            )}
          </div>
        )}

        {/* Approximate match diff + explicit Approve button */}
        {isNeedsReviewPending && (
          <div
            className="mt-2.5 p-3 rounded-xl bg-purple-100/60 dark:bg-purple-950/35 border border-purple-200 dark:border-purple-900/70 space-y-2 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-purple-900 dark:text-purple-200 font-semibold">
              Approximate match ({Math.round((req.similarity ?? 0) * 100)}% similarity) — human review required before accepting:
            </div>
            {req.diff && req.diff.length > 0 && (
              <div className="font-mono text-[11px] leading-relaxed flex flex-wrap gap-1">
                {req.diff.map((tok, i) => (
                  <span
                    key={i}
                    className={
                      tok.type === 'removed'
                        ? 'bg-rose-200/80 dark:bg-rose-900/60 text-rose-900 dark:text-rose-200 line-through px-1 rounded-xs'
                        : tok.type === 'added'
                          ? 'bg-emerald-200/80 dark:bg-emerald-900/60 text-emerald-900 dark:text-emerald-200 px-1 rounded-xs'
                          : 'text-[#10243A] dark:text-slate-300'
                    }
                  >
                    {tok.value}
                  </span>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => onApproveNeedsReview(req.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-purple-700 text-white hover:bg-purple-800 transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Approve quotation &amp; confirm</span>
            </button>
          </div>
        )}

        {/* Reason / Classification Explanation + Expandable Impact Details */}
        <div className="mt-2 space-y-1.5">
          <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
            <span className="font-medium text-[#10243A] dark:text-slate-200">Why classified:</span>{' '}
            {reasonText}
          </p>
          {req.impactScore && (
            <div onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() =>
                  setExpandedCards((prev) => ({ ...prev, [req.id]: !prev[req.id] }))
                }
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2563EB] dark:text-[#22D3EE] hover:underline"
              >
                <span>{isExpanded ? 'Hide impact details' : 'View impact breakdown'}</span>
                {isExpanded ? (
                  <ChevronUp className="w-3 h-3" />
                ) : (
                  <ChevronDown className="w-3 h-3" />
                )}
              </button>
              {isExpanded && (
                <div className="mt-1.5 grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 rounded-lg bg-white/80 dark:bg-[#071A33] border border-slate-200/80 dark:border-[#1E3A5F] text-[11px] font-mono text-[#10243A] dark:text-slate-300 tabular-nums">
                  <span>Scope: {req.impactScore.scope}/2</span>
                  <span>Cost: {req.impactScore.cost}/2</span>
                  <span>Delivery: {req.impactScore.delivery}/2</span>
                  <span>Technical: {req.impactScore.technical}/2</span>
                </div>
              )}
            </div>
          )}
        </div>
      </motion.article>
    );
  };

  const tabItems: Array<{
    id: ReviewTabId;
    label: string;
    count?: number;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'review',
      label: dict.tabs.review,
      count: counts.confirmed + counts.unclear + counts.missing + counts.suggested,
      icon: ListChecks,
    },
    { id: 'brief', label: dict.tabs.brief, icon: FileCheck2 },
    { id: 'questions', label: dict.tabs.questions, count: openQuestionsCount, icon: HelpCircle },
    { id: 'reply', label: dict.tabs.reply, icon: Reply },
    { id: 'timeline', label: 'Project History', count: timelineItemsCount, icon: Clock },
    { id: 'traceability', label: dict.tabs.traceability, icon: GitBranch },
  ];

  return (
    <section
      aria-label="Analysis review workspace"
      className="flex flex-col bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-2xl overflow-hidden shadow-xs"
    >
      {/* Modern Horizontal Tab Header */}
      <div className="px-4 pt-2.5 pb-0 border-b border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/70 dark:bg-[#071A33]/50 flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
          {tabItems.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative inline-flex items-center gap-1.5 px-2.5 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'text-[#2563EB] dark:text-[#22D3EE]'
                    : 'text-[#475569] dark:text-slate-400 hover:text-[#10243A] dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`px-1.5 py-0.2 rounded-md font-mono text-[10px] tabular-nums ${
                      active
                        ? 'bg-[#2563EB]/15 text-[#1D4ED8] dark:bg-[#22D3EE]/15 dark:text-[#38BDF8]'
                        : 'bg-slate-200/70 dark:bg-[#13325C] text-[#475569] dark:text-slate-300'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
                {active && (
                  <motion.div
                    layoutId="review-tab-indicator"
                    className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-gradient-to-r from-[#2563EB] to-[#06B6D4]"
                  />
                )}
              </button>
            );
          })}
        </div>

        {feedback && (
          <span
            role="status"
            className="text-xs font-semibold text-[#2563EB] dark:text-[#22D3EE] pb-2"
          >
            {feedback}
          </span>
        )}
      </div>

      {/* TAB 1: REVIEW */}
      {activeTab === 'review' && (
        <div className="p-4 sm:p-5 space-y-4">
          {(analysis.truncationNotice || analysis.truncated) && (
            <div
              role="status"
              className="p-3 rounded-xl bg-amber-50/85 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-xs font-medium text-amber-900 dark:text-amber-200 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {analysis.truncationNotice ??
                  'Showing the first 150 items; split a very long request into parts'}
              </span>
            </div>
          )}

          {analysis.isUnanalysable && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800/80 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <div className="space-y-1">
                <div className="font-bold">Unanalysable or non-project input detected</div>
                <p className="leading-relaxed">
                  {analysis.inputQualityWarning ||
                    'BriefReady did not detect readable project sentences or requirements, so no scope items or gap checklists were invented. Paste a real client brief to begin.'}
                </p>
              </div>
            </div>
          )}

          {/* Deterministic vs AI-Enhanced Mode Provenance Banner */}
          <div
            data-testid="analysis-mode-banner"
            className="p-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/80 dark:bg-[#071A33]/75 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md font-semibold ${
                  analysis.aiUsed
                    ? 'bg-[#2563EB]/12 text-[#1D4ED8] dark:bg-[#22D3EE]/15 dark:text-[#38BDF8]'
                    : 'bg-emerald-500/12 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                }`}
              >
                {analysis.aiUsed ? (
                  <>
                    <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>AI-Enhanced Analysis</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Deterministic Analysis (Local Rules)</span>
                  </>
                )}
              </span>
              <span className="text-[#475569] dark:text-slate-300">
                {analysis.aiUsed
                  ? 'Local deterministic rules + quote-verified AI enhancements.'
                  : '100% local deterministic rules — every extraction matches exact source quotes.'}
              </span>
            </div>
          </div>

          {aiUnavailableNotice && (
            <div
              role="status"
              className="p-3 rounded-xl bg-amber-50/85 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{aiUnavailableNotice}</span>
            </div>
          )}

          {analysis.aiNotice && (
            <div className="p-3 rounded-xl bg-[#F5F8FD] dark:bg-[#071A33] border border-slate-200 dark:border-[#1E3A5F] text-xs text-[#10243A] dark:text-slate-200">
              {analysis.aiNotice}
            </div>
          )}

          {activeContradictions.length > 0 && (
            <div className="p-4 rounded-xl bg-amber-50/75 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/60 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Potential Contradictions Flagged for Clarification</span>
              </div>
              {activeContradictions.map((c) => (
                <div
                  key={c.id}
                  className="text-xs text-amber-950 dark:text-amber-100 space-y-1.5 border-t border-amber-200/70 dark:border-amber-900/50 pt-2"
                >
                  <div className="flex flex-wrap gap-2 font-mono text-[11px]">
                    <span className="px-2 py-0.5 rounded bg-white/80 dark:bg-[#071A33] border border-amber-200 dark:border-amber-800">
                      “{c.quoteA}”
                    </span>
                    <span className="text-amber-700 dark:text-amber-400">vs.</span>
                    <span className="px-2 py-0.5 rounded bg-white/80 dark:bg-[#071A33] border border-amber-200 dark:border-amber-800">
                      “{c.quoteB}”
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-amber-900/90 dark:text-amber-200/90">{c.note}</p>
                    <button
                      type="button"
                      onClick={() => onDismissContradiction(c.id)}
                      className="text-[11px] font-medium text-amber-800 dark:text-amber-300 hover:underline shrink-0"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Filter & Add Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 bg-[#F5F8FD] dark:bg-[#071A33] border border-slate-200/80 dark:border-[#1E3A5F] rounded-xl overflow-x-auto">
              {(
                [
                  { key: 'all', label: 'All' },
                  { key: 'confirmed', label: `Confirmed (${counts.confirmed})` },
                  { key: 'unclear', label: `Unclear (${counts.unclear})` },
                  { key: 'missing', label: `Missing (${counts.missing})` },
                  { key: 'suggested', label: `Suggested (${counts.suggested})` },
                  ...(counts.notNeeded > 0
                    ? [{ key: 'not_needed' as const, label: `Not needed (${counts.notNeeded})` }]
                    : []),
                ] as const
              ).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setFilterClass(f.key)}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    filterClass === f.key
                      ? 'bg-[#2563EB] text-white shadow-xs'
                      : 'text-[#475569] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAddingReq((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#1E3A5F] text-[#10243A] dark:text-slate-100 hover:border-[#2563EB] hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#22D3EE]" />
              <span>Add item</span>
            </button>
          </div>

          {addingReq && (
            <form
              onSubmit={handleSaveManualReq}
              noValidate
              className="p-4 rounded-xl border border-slate-200 dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33] space-y-2.5"
            >
              <div className="text-xs font-semibold text-[#10243A] dark:text-white">
                Add manual requirement (marked User approved, no auto-verification)
              </div>
              <input
                id="manual-req-desc-input"
                type="text"
                value={newReqDesc}
                aria-invalid={Boolean(manualReqError)}
                onChange={(e) => {
                  setNewReqDesc(e.target.value);
                  if (manualReqError) setManualReqError(null);
                }}
                placeholder="Describe the requirement or clarification..."
                className={`w-full px-3 py-1.5 text-xs rounded-lg border bg-white dark:bg-[#0B2545] text-[#10243A] dark:text-white ${
                  manualReqError
                    ? 'border-rose-400 dark:border-rose-600'
                    : 'border-slate-200 dark:border-[#1E3A5F]'
                }`}
              />
              {manualReqError && (
                <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {manualReqError}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={newReqCat}
                  onChange={(e) => setNewReqCat(e.target.value as Category)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] text-[#10243A] dark:text-white"
                >
                  {(Object.keys(CATEGORY_LABELS) as Category[]).map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </select>
                <select
                  value={newReqClass}
                  onChange={(e) => setNewReqClass(e.target.value as Classification)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] text-[#10243A] dark:text-white"
                >
                  <option value="confirmed">Confirmed (User approved)</option>
                  <option value="unclear">Unclear</option>
                  <option value="missing">Missing</option>
                  <option value="suggested">Suggested</option>
                </select>
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => setAddingReq(false)}
                  className="px-2.5 py-1.5 text-xs text-[#475569] dark:text-slate-300"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="space-y-3">
            {visibleRequirements.length === 0 ? (
              <p className="text-xs text-[#475569] dark:text-slate-400 py-6 text-center">
                No items match this filter.
              </p>
            ) : (
              visibleRequirements.map(renderRequirementCard)
            )}
          </div>

          {(unverifiedAiItems.length > 0 || dismissedItems.length > 0) && (
            <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-200 dark:border-[#1E3A5F] text-xs">
              {unverifiedAiItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowUnverifiedAi((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-[#475569] dark:text-slate-400 hover:text-[#10243A] dark:hover:text-white"
                >
                  {showUnverifiedAi ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>
                    {showUnverifiedAi ? 'Hide' : 'Show'} unverifiable AI items ({unverifiedAiItems.length})
                  </span>
                </button>
              )}
              {dismissedItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowDismissed((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-[#475569] dark:text-slate-400 hover:text-[#10243A] dark:hover:text-white"
                >
                  <span>
                    {showDismissed ? 'Hide' : 'Show'} dismissed items ({dismissedItems.length})
                  </span>
                </button>
              )}
            </div>
          )}

          {analysis.risks.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-[#1E3A5F] space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#10243A] dark:text-white">
                <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                <span>Scope Risk Radar ({analysis.risks.length} unresolved blockers)</span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-[#1E3A5F] border border-slate-200 dark:border-[#1E3A5F] rounded-xl overflow-hidden">
                {analysis.risks.map((risk) => (
                  <div
                    key={risk.id}
                    className="p-3 bg-[#F5F8FD]/60 dark:bg-[#071A33]/70 text-xs space-y-1"
                  >
                    <div className="font-semibold text-[#10243A] dark:text-white">
                      {risk.label}
                    </div>
                    <p className="text-[#475569] dark:text-slate-400">{risk.impactNote}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {analysis.changeLog.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-[#1E3A5F]">
              <button
                type="button"
                onClick={() => setShowChangeLog((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] dark:text-slate-300 hover:text-[#10243A] dark:hover:text-white"
              >
                <History className="w-3.5 h-3.5" />
                <span>Change Log ({analysis.changeLog.length})</span>
                {showChangeLog ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
              {showChangeLog && (
                <div className="mt-2 space-y-1.5 max-h-48 overflow-y-auto text-[11px] font-mono">
                  {[...analysis.changeLog].reverse().map((entry) => (
                    <div
                      key={entry.id}
                      className="p-2.5 rounded-lg bg-[#F5F8FD] dark:bg-[#071A33] border border-slate-200 dark:border-[#1E3A5F] text-[#475569] dark:text-slate-300"
                    >
                      <span className="text-slate-400">
                        {new Date(entry.timestamp).toLocaleTimeString()} ·{' '}
                      </span>
                      <strong className="text-[#10243A] dark:text-white">{entry.action}</strong>{' '}
                      ({entry.field}): “{entry.previousValue}” → “{entry.newValue}”
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: BRIEF & CHECKLIST */}
      {activeTab === 'brief' && (
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-[#1E3A5F]">
            <p className="text-xs text-[#475569] dark:text-slate-400">
              Built strictly from verified Confirmed or user-approved items. Unresolved fields show “{TBC_TEXT}”.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  copyToClipboard(
                    formatBriefAsMarkdown({
                      title: projectTitle || 'Project Scope Brief',
                      projectType: analysis.projectType,
                      brief,
                      clarity: analysis.clarity,
                      requirements: analysis.requirements,
                    }),
                    'Project brief'
                  )
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#1E3A5F] text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C]"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy brief</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const wa = formatBriefSummaryForWhatsApp({
                    title: projectTitle || 'Project Scope Brief',
                    projectType: analysis.projectType,
                    brief,
                    clarity: analysis.clarity,
                    outputLanguage: analysis.outputLanguage,
                  });
                  void copyToClipboard(
                    wa.parts[0] ?? wa.text,
                    wa.parts.length > 1
                      ? `WhatsApp brief summary (part 1 of ${wa.parts.length})`
                      : 'WhatsApp brief summary'
                  );
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 whitespace-nowrap shrink-0"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Copy as WhatsApp message</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  copyToClipboard(formatChecklistAsText(brief.deliverables), 'Deliverables checklist')
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#1E3A5F] text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C]"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy checklist</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    `${(projectTitle || 'briefready-scope').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`,
                    formatBriefAsMarkdown({
                      title: projectTitle || 'Project Scope Brief',
                      projectType: analysis.projectType,
                      brief,
                      clarity: analysis.clarity,
                      requirements: analysis.requirements,
                    }),
                    'text/markdown;charset=utf-8'
                  )
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#1E3A5F] text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>.md</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    `${(projectTitle || 'briefready-scope').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`,
                    formatBriefAsMarkdown({
                      title: projectTitle || 'Project Scope Brief',
                      projectType: analysis.projectType,
                      brief,
                      clarity: analysis.clarity,
                      requirements: analysis.requirements,
                    })
                  )
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#1E3A5F] text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>.txt</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void import('../engine/pdfExport').then(({ downloadBriefAsPdf }) => {
                    downloadBriefAsPdf({
                      title: projectTitle || 'Project Scope Brief',
                      analysis,
                    });
                    flashFeedback('Project brief PDF downloaded.');
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>Download as PDF</span>
              </button>
              {onOpenReadinessReport && (
                <button
                  type="button"
                  onClick={onOpenReadinessReport}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#2563EB]/40 text-[#2563EB] dark:text-[#22D3EE] dark:border-[#22D3EE]/40 hover:bg-[#2563EB]/10 transition-colors whitespace-nowrap shrink-0"
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  <span>Readiness Certificate</span>
                </button>
              )}
              {Object.keys(analysis.manualBriefOverrides).length > 0 && (
                <button
                  type="button"
                  onClick={onResetBriefOverrides}
                  title="Regenerate brief from current confirmed items"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#475569] dark:text-slate-300 hover:text-[#10243A] dark:hover:text-white"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reset edits</span>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="brief-overview-input"
              className="block text-xs font-bold text-[#10243A] dark:text-white"
            >
              1. Project Overview
            </label>
            <textarea
              id="brief-overview-input"
              rows={2}
              value={brief.overview}
              onChange={(e) => onUpdateBriefOverride('overview', e.target.value)}
              className="w-full p-2.5 text-xs leading-relaxed rounded-xl border border-slate-200 dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33] text-[#10243A] dark:text-slate-100"
            />
          </div>

          <div className="space-y-4">
            {BRIEF_LIST_SECTIONS.map((sec) => {
              const items = brief[sec.key];
              return (
                <div
                  key={sec.key}
                  className="pt-3 border-t border-slate-100 dark:border-[#1E3A5F] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-[#10243A] dark:text-white">
                      {sec.title}
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingBriefSection(sec.key);
                        setNewBriefItemText('');
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] dark:text-[#22D3EE] hover:underline"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add field</span>
                    </button>
                  </div>

                  {items.length === 0 ? (
                    <p className="text-xs italic text-[#475569] dark:text-slate-400">{TBC_TEXT}</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {items.map((item) => (
                        <li key={item.id} className="flex items-center gap-2 group">
                          {sec.isChecklist && (
                            <input
                              type="checkbox"
                              checked={Boolean(item.checked)}
                              onChange={() => onToggleDeliverableCheck(item.id)}
                              aria-label={`Mark deliverable ${item.text} complete`}
                              className="h-3.5 w-3.5 accent-[#2563EB] rounded cursor-pointer"
                            />
                          )}
                          <input
                            type="text"
                            value={item.text}
                            onChange={(e) => {
                              const nextList = items.map((it) =>
                                it.id === item.id ? { ...it, text: e.target.value, manual: true } : it
                              );
                              onUpdateBriefOverride(sec.key, nextList);
                            }}
                            className={`flex-1 px-2 py-1 text-xs rounded-lg border border-transparent hover:border-slate-200 dark:hover:border-[#1E3A5F] focus:border-[#2563EB] bg-transparent text-[#10243A] dark:text-slate-200 ${
                              item.checked ? 'line-through text-slate-400' : ''
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const nextList = items.filter((it) => it.id !== item.id);
                              onUpdateBriefOverride(sec.key, nextList);
                            }}
                            aria-label={`Remove ${item.text}`}
                            className="p-1 text-slate-400 hover:text-rose-600 opacity-70 group-hover:opacity-100"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  {addingBriefSection === sec.key && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={newBriefItemText}
                        onChange={(e) => setNewBriefItemText(e.target.value)}
                        placeholder={`Add item to ${sec.title}...`}
                        className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#10243A] dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (newBriefItemText.trim()) {
                            onUpdateBriefOverride(sec.key, [
                              ...items,
                              {
                                id: `manual_${Date.now().toString(36)}`,
                                text: newBriefItemText.trim(),
                                manual: true,
                              },
                            ]);
                          }
                          setAddingBriefSection(null);
                          setNewBriefItemText('');
                        }}
                        className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingBriefSection(null)}
                        className="px-2 py-1.5 text-xs text-[#475569] dark:text-slate-300"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: QUESTIONS */}
      {activeTab === 'questions' && (
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-[#1E3A5F]">
            <p className="text-xs text-[#475569] dark:text-slate-400">
              Ranked by transparent impact score. Nothing is sent automatically — copy or export when ready.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setAddingQ((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#1E3A5F] text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add custom</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('reply')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-[#2563EB]/40 text-[#2563EB] dark:text-[#22D3EE] dark:border-[#22D3EE]/40 hover:bg-[#2563EB]/10 whitespace-nowrap shrink-0"
              >
                <Reply className="w-3.5 h-3.5" />
                <span>Compose Official Reply</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const wa = formatQuestionsForWhatsApp({
                    questions: sortedQuestions,
                    projectTitle,
                    outputLanguage: analysis.outputLanguage,
                  });
                  void copyToClipboard(
                    wa.parts[0] ?? wa.text,
                    wa.parts.length > 1
                      ? `WhatsApp questions (part 1 of ${wa.parts.length})`
                      : 'WhatsApp questions'
                  );
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 whitespace-nowrap shrink-0"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Copy as WhatsApp message</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  copyToClipboard(
                    formatQuestionsForClient(sortedQuestions, projectTitle),
                    'Client question email'
                  )
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8]"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy all (email-ready)</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    `${(projectTitle || 'briefready-questions').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`,
                    formatQuestionsForClient(sortedQuestions, projectTitle)
                  )
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#1E3A5F] text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export .txt</span>
              </button>
            </div>
          </div>

          {(() => {
            const waQ = formatQuestionsForWhatsApp({
              questions: sortedQuestions,
              projectTitle,
              outputLanguage: analysis.outputLanguage,
            });
            if (waQ.parts.length <= 1) return null;
            return (
              <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/60 flex flex-wrap items-center gap-2 text-xs text-emerald-900 dark:text-emerald-200">
                <span>
                  WhatsApp message split into {waQ.parts.length} parts (each under 3,500 chars):
                </span>
                {waQ.parts.map((part, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      copyToClipboard(part, `WhatsApp part ${idx + 1}/${waQ.parts.length}`)
                    }
                    className="px-2 py-1 rounded-md bg-white dark:bg-[#071A33] border border-emerald-300 dark:border-emerald-800 font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-900/40"
                  >
                    Copy ({idx + 1}/{waQ.parts.length})
                  </button>
                ))}
              </div>
            );
          })()}

          {addingQ && (
            <form
              onSubmit={handleSaveCustomQuestion}
              noValidate
              className="p-3.5 rounded-xl border border-slate-200 dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33] space-y-2.5"
            >
              <input
                id="custom-q-text-input"
                type="text"
                value={newQText}
                aria-invalid={Boolean(customQError)}
                onChange={(e) => {
                  setNewQText(e.target.value);
                  if (customQError) setCustomQError(null);
                }}
                placeholder="Write a polite, clear question for your client..."
                className={`w-full px-3 py-1.5 text-xs rounded-lg border bg-white dark:bg-[#0B2545] text-[#10243A] dark:text-white ${
                  customQError
                    ? 'border-rose-400 dark:border-rose-600'
                    : 'border-slate-200 dark:border-[#1E3A5F]'
                }`}
              />
              {customQError && (
                <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {customQError}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={newQPriority}
                  onChange={(e) => setNewQPriority(e.target.value as Priority)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] text-[#10243A] dark:text-white"
                >
                  <option value="blocker">Critical Blocker</option>
                  <option value="important">Important Clarification</option>
                  <option value="optional">Optional Detail</option>
                </select>
                <input
                  type="text"
                  value={newQReason}
                  onChange={(e) => setNewQReason(e.target.value)}
                  placeholder="Why this matters (optional)"
                  className="flex-1 min-w-[160px] px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] text-[#10243A] dark:text-white"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => setAddingQ(false)}
                  className="px-2 py-1.5 text-xs text-[#475569] dark:text-slate-300"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {(
            [
              { key: 'blocker', title: 'Critical Blockers', accent: 'text-rose-700 dark:text-rose-400' },
              { key: 'important', title: 'Important Clarifications', accent: 'text-amber-700 dark:text-amber-400' },
              { key: 'optional', title: 'Optional Details', accent: 'text-[#2563EB] dark:text-[#38BDF8]' },
            ] as const
          ).map((group) => {
            const list = sortedQuestions.filter((q) => q.priority === group.key);
            if (list.length === 0) return null;

            return (
              <div key={group.key} className="space-y-2">
                <h3 className={`text-xs font-bold ${group.accent}`}>
                  {group.title} ({list.length})
                </h3>
                <div className="space-y-2">
                  {list.map((q) => (
                    <div
                      key={q.id}
                      className={`p-3.5 rounded-xl border border-slate-200 dark:border-[#1E3A5F] bg-[#F5F8FD]/50 dark:bg-[#071A33]/75 space-y-2 ${
                        q.status === 'dismissed' ? 'opacity-55' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1 flex-1 min-w-0">
                          {editingQId === q.id ? (
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={editingQText}
                                  aria-invalid={Boolean(editQError)}
                                  onChange={(e) => {
                                    setEditingQText(e.target.value);
                                    if (editQError) setEditQError(null);
                                  }}
                                  className={`flex-1 px-2.5 py-1 text-xs rounded-lg border bg-white dark:bg-[#0B2545] text-[#10243A] dark:text-white ${
                                    editQError
                                      ? 'border-rose-400 dark:border-rose-600'
                                      : 'border-slate-200 dark:border-[#1E3A5F]'
                                  }`}
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!editingQText.trim()) {
                                      setEditQError('Question text cannot be empty.');
                                      return;
                                    }
                                    setEditQError(null);
                                    onUpdateQuestion(q.id, editingQText.trim());
                                    setEditingQId(null);
                                  }}
                                  className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditQError(null);
                                    setEditingQId(null);
                                  }}
                                  className="px-2 py-1 text-xs text-[#475569] dark:text-slate-300"
                                >
                                  Cancel
                                </button>
                              </div>
                              {editQError && (
                                <p role="alert" className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                                  {editQError}
                                </p>
                              )}
                            </div>
                          ) : (
                            <p className="text-sm font-semibold text-[#0F172A] dark:text-white leading-snug">
                              {q.source === 'client_question' && (
                                <span className="text-xs font-semibold text-[#B45309] dark:text-amber-300 mr-1.5">
                                  The client asked:
                                </span>
                              )}
                              {q.text}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#475569] dark:text-slate-400">
                            <span>{q.reason}</span>
                            <span aria-hidden="true">·</span>
                            <span>Expected: {q.expectedAnswer.replace('_', ' ')}</span>
                            {q.impactScore && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span
                                  title={`Scope ${q.impactScore.scope} + Cost ${q.impactScore.cost} + Delivery ${q.impactScore.delivery} + Technical ${q.impactScore.technical}`}
                                  className="font-mono tabular-nums cursor-help"
                                >
                                  Impact {q.impactScore.total}/8
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => copyToClipboard(q.text, 'Question')}
                            aria-label="Copy question"
                            className="p-1 text-slate-400 hover:text-[#10243A] dark:hover:text-white"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingQId(q.id);
                              setEditingQText(q.text);
                            }}
                            aria-label="Edit question"
                            className="p-1 text-slate-400 hover:text-[#10243A] dark:hover:text-white"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          {q.defaultTemplate && (
                            <button
                              type="button"
                              onClick={() => onRegenerateQuestion(q.id)}
                              title="Reset to standard checklist wording"
                              className="p-1 text-slate-400 hover:text-[#10243A] dark:hover:text-white"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDismissOrDeleteQuestion(q.id, 'delete')}
                            aria-label="Delete question"
                            className="p-1 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {q.status === 'answered' && q.answer ? (
                        <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 text-emerald-900 dark:text-emerald-200">
                            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            <span>
                              <strong>Approved answer:</strong> {q.answer}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => onDismissOrDeleteQuestion(q.id, 'reopen')}
                            className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300 hover:underline shrink-0"
                          >
                            Reopen
                          </button>
                        </div>
                      ) : answeringQId === q.id ? (
                        <div className="space-y-1 pt-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={answerDraft}
                              aria-invalid={Boolean(answerQError)}
                              onChange={(e) => {
                                setAnswerDraft(e.target.value);
                                if (answerQError) setAnswerQError(null);
                              }}
                              placeholder="Record the client's confirmed answer..."
                              className={`flex-1 min-w-[200px] px-2.5 py-1.5 text-xs rounded-lg border bg-white dark:bg-[#0B2545] text-[#10243A] dark:text-white ${
                                answerQError
                                  ? 'border-rose-400 dark:border-rose-600'
                                  : 'border-slate-200 dark:border-[#1E3A5F]'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (!answerDraft.trim()) {
                                  setAnswerQError('Enter the client answer before approving.');
                                  return;
                                }
                                setAnswerQError(null);
                                onAnswerQuestion(q.id, answerDraft.trim());
                                setAnsweringQId(null);
                                setAnswerDraft('');
                              }}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                            >
                              Approve answer
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAnswerQError(null);
                                setAnsweringQId(null);
                                setAnswerDraft('');
                              }}
                              className="px-2 py-1.5 text-xs text-[#475569] dark:text-slate-300"
                            >
                              Cancel
                            </button>
                          </div>
                          {answerQError && (
                            <p role="alert" className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                              {answerQError}
                            </p>
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center gap-3 pt-1 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setAnsweringQId(q.id);
                              setAnswerDraft(q.answer ?? '');
                            }}
                            className="font-semibold text-[#2563EB] dark:text-[#22D3EE] hover:underline"
                          >
                            Record client answer
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const linked = q.relatedRequirementId
                                ? analysis.requirements.find((r) => r.id === q.relatedRequirementId)
                                : undefined;
                              openReplyForItem(q.id, linked?.quote ?? q.text);
                            }}
                            className="inline-flex items-center gap-1 text-[#475569] dark:text-slate-300 hover:text-[#2563EB] dark:hover:text-[#22D3EE]"
                          >
                            <Reply className="w-3 h-3" />
                            <span>Reply to officer</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onDismissOrDeleteQuestion(
                                q.id,
                                q.status === 'dismissed' ? 'reopen' : 'dismiss'
                              )
                            }
                            className="text-[#475569] dark:text-slate-300 hover:text-[#10243A] dark:hover:text-white"
                          >
                            {q.status === 'dismissed' ? 'Restore question' : 'Dismiss'}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 4: OFFICIAL REPLY COMPOSER */}
      {activeTab === 'reply' && (
        <div className="p-4 sm:p-5">
          <OfficialReplyComposer
            analysis={analysis}
            projectTitle={projectTitle}
            defaultPersonName={defaultPersonName}
            focusSeed={replyFocusSeed}
            onCopyText={copyToClipboard}
            onDownloadText={(filename, content) => {
              downloadTextFile(filename, content);
              flashFeedback('Official reply downloaded.');
            }}
          />
        </div>
      )}

      {/* TAB 5: TIMELINE */}
      {activeTab === 'timeline' && (
        <div className="p-4 sm:p-5">
          <TimelineVisualization
            requirements={analysis.requirements}
            analysedAt={analysis.analysedAt}
            selectedRequirementId={selectedRequirementId}
            onSelectRequirement={onSelectRequirement}
          />
        </div>
      )}

      {/* TAB 6: TRACEABILITY MAP */}
      {activeTab === 'traceability' && (
        <div className="p-4 sm:p-5 space-y-3">
          <p className="text-xs text-[#475569] dark:text-slate-400">
            Every item linked directly to its original quotation, verification status, source offset, and open clarification question.
          </p>
          <div className="overflow-x-auto border border-slate-200 dark:border-[#1E3A5F] rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33] text-[#475569] dark:text-slate-300">
                  <th className="py-2.5 px-3 font-semibold">Requirement</th>
                  <th className="py-2.5 px-3 font-semibold">Original Quote</th>
                  <th className="py-2.5 px-3 font-semibold">Verification</th>
                  <th className="py-2.5 px-3 font-semibold">Status</th>
                  <th className="py-2.5 px-3 font-semibold">Linked Question</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1E3A5F]">
                {analysis.requirements
                  .filter((r) => !r.dismissed)
                  .map((r) => {
                    const linkedQ = analysis.questions.find(
                      (q) => q.id === r.questionId || q.relatedRequirementId === r.id
                    );
                    return (
                      <tr
                        key={r.id}
                        onClick={() => {
                          if (r.start !== null) onSelectRequirement(r.id);
                        }}
                        className="hover:bg-[#F5F8FD] dark:hover:bg-[#13325C]/50 cursor-pointer"
                      >
                        <td className="py-2.5 px-3 text-[#10243A] dark:text-white max-w-[220px]">
                          <div className="font-semibold">{r.description}</div>
                          <div className="text-[11px] text-[#475569] dark:text-slate-400">
                            {CATEGORY_LABELS[r.category]}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-[#475569] dark:text-slate-300 max-w-[200px]">
                          {r.quote ? (
                            <div>
                              <span dir="auto" className="italic">
                                “{r.quote}”
                              </span>
                              {r.start !== null && (
                                <div className="text-[10px] font-mono text-[#2563EB] dark:text-[#22D3EE] tabular-nums">
                                  [{r.start}, {r.end}]
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">None (checklist gap)</span>
                          )}
                        </td>
                        <td className={`py-2.5 px-3 font-medium ${VERIFICATION_STYLES[r.verification]}`}>
                          {dict.status[r.verification]}
                        </td>
                        <td className={`py-2.5 px-3 font-semibold ${CLASSIFICATION_STYLES[r.classification]}`}>
                          {dict.status[r.classification]}
                        </td>
                        <td className="py-2.5 px-3 text-[#475569] dark:text-slate-400 max-w-[220px]">
                          {linkedQ ? (
                            <div>
                              <span>{linkedQ.text}</span>
                              <span className="ml-1 text-[10px] font-mono uppercase text-slate-400">
                                ({linkedQ.status})
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
