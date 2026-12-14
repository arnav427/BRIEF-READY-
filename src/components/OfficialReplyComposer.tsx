import React, { useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Download,
  Mail,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  collectReplyableItems,
  COMMUNICATION_TEMPLATES,
  COMMUNICATION_TONES,
  generateOfficialReply,
  type AnalysisState,
  type CommunicationTemplateId,
  type ReplyChannel,
  type ReplyPurpose,
  type ReplyTone,
  type ReplyableItem,
} from '../engine/core';
import { Badge, type BadgeTone, Button, Input, Select, Textarea } from './ui';

export interface ReplyFocusSeed {
  itemId: string | null;
  quoteExcerpt: string;
  nonce: number;
  templateId?: CommunicationTemplateId;
  scopeChangeIds?: string[];
}

interface OfficialReplyComposerProps {
  analysis: AnalysisState;
  projectTitle: string;
  defaultPersonName?: string;
  focusSeed?: ReplyFocusSeed | null;
  onCopyText: (text: string, label: string) => void;
  onDownloadText: (filename: string, content: string) => void;
}

const CHANNEL_OPTIONS: Array<{
  id: ReplyChannel;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'email',
    label: 'Email',
    hint: 'Formal subject, structured clarifications, and official sign-off',
    icon: Mail,
  },
  {
    id: 'message',
    label: 'Messages',
    hint: 'Concise official message for portals, SMS, Teams, or Slack',
    icon: MessageSquare,
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp',
    hint: 'Formatted with WhatsApp bold headings and > quote blocks',
    icon: MessageCircle,
  },
];

const KIND_LABELS: Record<ReplyableItem['kind'], string> = {
  unclear: 'Unclear / Vague',
  question: 'Question',
  contradiction: 'Conflict',
  missing: 'Missing decision',
  scope_change: 'Scope change',
};

const KIND_BADGE_TONE: Record<ReplyableItem['kind'], BadgeTone> = {
  unclear: 'warning',
  question: 'info',
  contradiction: 'danger',
  missing: 'neutral',
  scope_change: 'info',
};

export const OfficialReplyComposer: React.FC<OfficialReplyComposerProps> = ({
  analysis,
  projectTitle,
  defaultPersonName,
  focusSeed,
  onCopyText,
  onDownloadText,
}) => {
  const replyableItems = useMemo(() => collectReplyableItems(analysis), [analysis]);
  const confirmedRequirements = useMemo(
    () =>
      analysis.requirements.filter(
        (r) =>
          !r.dismissed &&
          r.classification === 'confirmed' &&
          (r.verification === 'verified' || r.userApproved)
      ),
    [analysis.requirements]
  );

  const [channel, setChannel] = useState<ReplyChannel>('email');
  const [templateId, setTemplateId] = useState<CommunicationTemplateId>('initial_clarification');
  const [purpose, setPurpose] = useState<ReplyPurpose>('request_clarification');
  const [tone, setTone] = useState<ReplyTone>('professional');
  const [personName, setPersonName] = useState(
    () => defaultPersonName?.trim() || 'Project Lead'
  );
  const [officerName, setOfficerName] = useState('Client / Reviewing Officer');
  const [officerRole, setOfficerRole] = useState('');
  const [referenceCode, setReferenceCode] = useState('');
  const [includeQuotedContent, setIncludeQuotedContent] = useState(true);
  const [includeConfirmedSummary, setIncludeConfirmedSummary] = useState(false);
  const [repliedToContent, setRepliedToContent] = useState('');
  const [additionalNotes, setAdditionalNotes] = useState('');
  const [closingNote, setClosingNote] = useState('');

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    replyableItems
      .filter(
        (i) =>
          i.kind === 'unclear' ||
          i.kind === 'question' ||
          i.kind === 'contradiction' ||
          i.kind === 'scope_change'
      )
      .map((i) => i.id)
  );
  const [selectedConfirmedIds, setSelectedConfirmedIds] = useState<string[]>(() =>
    confirmedRequirements.map((r) => r.id)
  );
  const [itemResponses, setItemResponses] = useState<Record<string, string>>({});
  const [editedSubject, setEditedSubject] = useState<string | null>(null);
  const [editedBody, setEditedBody] = useState<string | null>(null);

  useEffect(() => {
    const validIds = new Set(replyableItems.map((i) => i.id));
    setSelectedIds((prev) => {
      const kept = prev.filter((id) => validIds.has(id));
      if (kept.length > 0) return kept;
      return replyableItems
        .filter(
          (i) =>
            i.kind === 'unclear' ||
            i.kind === 'question' ||
            i.kind === 'contradiction' ||
            i.kind === 'scope_change'
        )
        .map((i) => i.id);
    });
  }, [replyableItems]);

  useEffect(() => {
    const validConfirmedIds = new Set(confirmedRequirements.map((r) => r.id));
    setSelectedConfirmedIds((prev) => {
      const kept = prev.filter((id) => validConfirmedIds.has(id));
      return kept.length > 0 ? kept : confirmedRequirements.map((r) => r.id);
    });
  }, [confirmedRequirements]);

  useEffect(() => {
    if (repliedToContent.trim()) return;
    const unclearQuotes = analysis.requirements
      .filter((r) => !r.dismissed && r.classification === 'unclear' && r.quote)
      .slice(0, 4)
      .map((r) => `“${r.quote}”`);
    if (unclearQuotes.length > 0) {
      setRepliedToContent(unclearQuotes.join(' / '));
    }
  }, [analysis.requirements, repliedToContent]);

  useEffect(() => {
    if (!focusSeed) return;
    if (focusSeed.templateId) {
      setTemplateId(focusSeed.templateId);
      const tpl = COMMUNICATION_TEMPLATES.find((t) => t.id === focusSeed.templateId);
      if (tpl) setPurpose(tpl.defaultPurpose);
    }
    if (focusSeed.scopeChangeIds && focusSeed.scopeChangeIds.length > 0) {
      setSelectedIds(focusSeed.scopeChangeIds);
    } else if (focusSeed.itemId) {
      setSelectedIds([focusSeed.itemId]);
    }
    if (focusSeed.quoteExcerpt.trim()) {
      setRepliedToContent(focusSeed.quoteExcerpt.trim());
      setIncludeQuotedContent(true);
    }
    setEditedBody(null);
    setEditedSubject(null);
  }, [focusSeed]);

  const handleTemplateChange = (nextTemplate: CommunicationTemplateId) => {
    setTemplateId(nextTemplate);
    const meta = COMMUNICATION_TEMPLATES.find((t) => t.id === nextTemplate);
    if (meta) {
      setPurpose(meta.defaultPurpose);
    }
    if (
      nextTemplate === 'project_scope_confirmation' ||
      nextTemplate === 'final_project_approval'
    ) {
      setIncludeConfirmedSummary(true);
    }
    if (
      nextTemplate === 'scope_change_notification' ||
      nextTemplate === 'additional_work_approval_request'
    ) {
      const scopeIds = replyableItems
        .filter((i) => i.kind === 'scope_change')
        .map((i) => i.id);
      if (scopeIds.length > 0) {
        setSelectedIds(scopeIds);
      }
    }
    if (nextTemplate === 'missing_information_request') {
      const missingIds = replyableItems
        .filter((i) => i.kind === 'missing' || i.kind === 'question')
        .map((i) => i.id);
      if (missingIds.length > 0) {
        setSelectedIds(missingIds);
      }
    }
  };

  const generated = useMemo(
    () =>
      generateOfficialReply({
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
        includeUnclearItems: true,
        includeOpenQuestions: true,
        includeContradictions: true,
        includeConfirmedSummary,
        includeScopeChanges: true,
        selectedItemIds: selectedIds,
        selectedConfirmedIds,
        itemResponses,
        closingNote,
        additionalNotes,
      }),
    [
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
      includeConfirmedSummary,
      selectedIds,
      selectedConfirmedIds,
      itemResponses,
      closingNote,
      additionalNotes,
    ]
  );

  useEffect(() => {
    setEditedBody(null);
    setEditedSubject(null);
  }, [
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
    includeConfirmedSummary,
    selectedIds,
    selectedConfirmedIds,
    itemResponses,
    closingNote,
    additionalNotes,
  ]);

  const activeSubject = editedSubject ?? generated.subject;
  const activeBody = editedBody ?? generated.body;
  const isManuallyEdited = editedBody !== null || editedSubject !== null;

  const toggleItemSelection = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleConfirmedSelection = (id: string) => {
    setSelectedConfirmedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleCopyReply = () => {
    const label =
      channel === 'email'
        ? 'Official email reply'
        : channel === 'whatsapp'
          ? 'WhatsApp official reply'
          : 'Official message reply';
    const textToCopy =
      channel === 'email' && editedSubject !== null && !activeBody.startsWith('Subject:')
        ? `Subject: ${activeSubject}\n\n${activeBody}`
        : activeBody;
    onCopyText(textToCopy, label);
  };

  const handleDownloadReply = () => {
    const slug = (projectTitle || 'official-reply')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    const content =
      channel === 'email' && !activeBody.startsWith('Subject:')
        ? `Subject: ${activeSubject}\n\n${activeBody}`
        : activeBody;
    onDownloadText(`${slug}-${channel}-${templateId}.txt`, content);
  };

  const activeChannelMeta = CHANNEL_OPTIONS.find((c) => c.id === channel)!;
  const activeTemplateMeta =
    COMMUNICATION_TEMPLATES.find((t) => t.id === templateId) ?? COMMUNICATION_TEMPLATES[0];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0] dark:border-[#1E3A5F]">
        <div>
          <h3 className="text-sm font-bold text-[#10243A] dark:text-white">
            Message Composer
          </h3>
          <p className="text-xs text-[#475569] dark:text-slate-400">
            Generate structured messages from verified quotes, clarifications, and scope changes across Email, Messages, or WhatsApp.
          </p>
        </div>

        <div
          role="group"
          aria-label="Select reply channel"
          className="flex items-center gap-1 p-1 bg-[#F5F8FD] dark:bg-[#071A33] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-xl"
        >
          {CHANNEL_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = channel === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setChannel(opt.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#2563EB] text-white shadow-xs'
                    : 'text-[#475569] dark:text-slate-300 hover:text-[#10243A] dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Template & Tone Bar */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33]/70">
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-[#10243A] dark:text-slate-200">
            Message Template
          </span>
          <Select
            value={templateId}
            onChange={(e) => handleTemplateChange(e.target.value as CommunicationTemplateId)}
            className="bg-white dark:bg-[#0B2545] py-1.5 text-xs font-medium"
          >
            {COMMUNICATION_TEMPLATES.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.label}
              </option>
            ))}
          </Select>
          <span className="block text-[11px] text-[#475569] dark:text-slate-400">
            {activeTemplateMeta.description}
          </span>
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[#10243A] dark:text-slate-200">
              Tone Preset
            </span>
            <Select
              value={tone}
              onChange={(e) => setTone(e.target.value as ReplyTone)}
              className="bg-white dark:bg-[#0B2545] py-1.5 text-xs"
            >
              {COMMUNICATION_TONES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
              {tone === 'formal_official' && (
                <option value="formal_official">Formal Official (Legacy)</option>
              )}
              {tone === 'polite_professional' && (
                <option value="polite_professional">Polite Professional (Legacy)</option>
              )}
            </Select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[#10243A] dark:text-slate-200">
              Reply Purpose
            </span>
            <Select
              value={purpose}
              onChange={(e) => setPurpose(e.target.value as ReplyPurpose)}
              className="bg-white dark:bg-[#0B2545] py-1.5 text-xs"
            >
              <option value="request_clarification">Request clarification</option>
              <option value="submit_response">Submit official response</option>
              <option value="acknowledge_and_clarify">Acknowledge &amp; clarify</option>
            </Select>
          </label>
        </div>
      </div>

      {/* Sender / Recipient Metadata */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <label className="block space-y-1">
          <span className="text-xs font-medium text-[#10243A] dark:text-slate-300">
            From (Sender)
          </span>
          <Input
            type="text"
            value={personName}
            onChange={(e) => setPersonName(e.target.value)}
            placeholder="Your full name or role"
            className="bg-white dark:bg-[#071A33] py-1.5 text-xs"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-[#10243A] dark:text-slate-300">
            To (Client / Officer)
          </span>
          <Input
            type="text"
            value={officerName}
            onChange={(e) => setOfficerName(e.target.value)}
            placeholder="e.g., Reviewing Officer"
            className="bg-white dark:bg-[#071A33] py-1.5 text-xs"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-[#10243A] dark:text-slate-300">
            Role / Department
          </span>
          <Input
            type="text"
            value={officerRole}
            onChange={(e) => setOfficerRole(e.target.value)}
            placeholder="Optional (e.g., Procurement)"
            className="bg-white dark:bg-[#071A33] py-1.5 text-xs"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-[#10243A] dark:text-slate-300">
            Reference ID
          </span>
          <Input
            type="text"
            value={referenceCode}
            onChange={(e) => setReferenceCode(e.target.value)}
            placeholder="Optional reference ID"
            className="bg-white dark:bg-[#071A33] py-1.5 text-xs"
          />
        </label>
      </div>

      {/* Quoted Excerpt */}
      <div className="p-3.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33]/70 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#10243A] dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={includeQuotedContent}
              onChange={(e) => setIncludeQuotedContent(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#2563EB] rounded"
            />
            <span>Include client quote excerpt in reply</span>
          </label>

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => {
                const unclearQuotes = analysis.requirements
                  .filter((r) => !r.dismissed && r.classification === 'unclear' && r.quote)
                  .map((r) => `“${r.quote}”`)
                  .join(' / ');
                setRepliedToContent(unclearQuotes || analysis.originalText.slice(0, 220));
                setIncludeQuotedContent(true);
              }}
              className="font-medium text-[#2563EB] dark:text-[#38BDF8] hover:underline whitespace-nowrap shrink-0"
            >
              Use unclear quotes
            </button>
            <span className="text-[#CBD5E1] dark:text-slate-600" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={() => {
                setRepliedToContent(analysis.originalText.trim().slice(0, 320));
                setIncludeQuotedContent(true);
              }}
              className="font-medium text-[#2563EB] dark:text-[#38BDF8] hover:underline whitespace-nowrap shrink-0"
            >
              Use original message
            </button>
            {repliedToContent && (
              <>
                <span className="text-[#CBD5E1] dark:text-slate-600" aria-hidden="true">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => setRepliedToContent('')}
                  className="text-[#475569] dark:text-slate-300 hover:text-[#10243A] dark:hover:text-white whitespace-nowrap shrink-0"
                >
                  Clear
                </button>
              </>
            )}
          </div>
        </div>

        {includeQuotedContent && (
          <Textarea
            dir="auto"
            rows={2}
            value={repliedToContent}
            onChange={(e) => setRepliedToContent(e.target.value)}
            placeholder="Paste or edit the specific message, clause, or vague phrase you are replying to..."
            className="bg-white dark:bg-[#0B2545] py-1.5 text-xs"
          />
        )}
      </div>

      {/* Items to Address */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-[#10243A] dark:text-white tabular-nums">
            Items to Include ({selectedIds.length} of {replyableItems.length})
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => setSelectedIds(replyableItems.map((i) => i.id))}
              className="font-medium text-[#2563EB] dark:text-[#38BDF8] hover:underline"
            >
              Select all
            </button>
            <span className="text-[#CBD5E1] dark:text-slate-600" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  replyableItems.filter((i) => i.kind === 'unclear').map((i) => i.id)
                )
              }
              className="font-medium text-[#2563EB] dark:text-[#38BDF8] hover:underline"
            >
              Unclear
            </button>
            <span className="text-[#CBD5E1] dark:text-slate-600" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  replyableItems.filter((i) => i.kind === 'question').map((i) => i.id)
                )
              }
              className="font-medium text-[#2563EB] dark:text-[#38BDF8] hover:underline"
            >
              Questions
            </button>
            {replyableItems.some((i) => i.kind === 'scope_change') && (
              <>
                <span className="text-[#CBD5E1] dark:text-slate-600" aria-hidden="true">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(
                      replyableItems.filter((i) => i.kind === 'scope_change').map((i) => i.id)
                    )
                  }
                  className="font-medium text-[#06B6D4] hover:underline"
                >
                  Scope changes
                </button>
              </>
            )}
            <span className="text-[#CBD5E1] dark:text-slate-600" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-[#475569] dark:text-slate-300 hover:text-[#10243A] dark:hover:text-white"
            >
              None
            </button>
          </div>
        </div>

        {replyableItems.length === 0 ? (
          <p className="p-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] text-xs text-[#475569] dark:text-slate-400">
            No unclear phrases, open questions, or scope changes are active. You can still compose a confirmation or approval reply below.
          </p>
        ) : (
          <div className="max-h-64 overflow-y-auto divide-y divide-[#E2E8F0] dark:divide-[#1E3A5F] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-xl bg-white dark:bg-[#071A33]/70">
            {replyableItems.map((item) => {
              const checked = selectedIds.includes(item.id);
              return (
                <div key={item.id} className="p-3 space-y-1.5">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleItemSelection(item.id)}
                      className="mt-0.5 h-3.5 w-3.5 accent-[#2563EB] rounded shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <Badge tone={KIND_BADGE_TONE[item.kind]}>
                          {KIND_LABELS[item.kind]}
                        </Badge>
                        {item.quote && (
                          <span dir="auto" className="italic text-[#475569] dark:text-slate-400">
                            “{item.quote}”
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-medium text-[#10243A] dark:text-white leading-snug">
                        {item.title}
                      </div>
                    </div>
                  </label>

                  {checked && (
                    <div className="pl-6">
                      <Input
                        type="text"
                        value={itemResponses[item.id] ?? ''}
                        onChange={(e) =>
                          setItemResponses((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                        placeholder="Optional: type your specific clarification, question, or response..."
                        className="py-1.5 text-xs"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Confirmed Scope Inclusion & Additional Notes */}
        <div className="space-y-2.5 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs text-[#10243A] dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeConfirmedSummary}
                onChange={(e) => setIncludeConfirmedSummary(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#2563EB] rounded"
              />
              <span>
                Include confirmed requirements summary ({confirmedRequirements.length} verified)
              </span>
            </label>
            <Input
              type="text"
              value={closingNote}
              onChange={(e) => setClosingNote(e.target.value)}
              placeholder="Optional custom closing note..."
              className="flex-1 min-w-[200px] max-w-sm bg-white dark:bg-[#071A33] py-1.5 text-xs"
            />
          </div>

          {includeConfirmedSummary && confirmedRequirements.length > 0 && (
            <div className="p-2.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33]/60 space-y-1.5">
              <div className="text-[11px] font-semibold text-[#475569] dark:text-slate-400">
                Confirmed items included ({selectedConfirmedIds.length} of {confirmedRequirements.length}):
              </div>
              <div className="max-h-32 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {confirmedRequirements.map((req) => (
                  <label
                    key={req.id}
                    className="flex items-start gap-2 text-xs text-[#10243A] dark:text-slate-200 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedConfirmedIds.includes(req.id)}
                      onChange={() => toggleConfirmedSelection(req.id)}
                      className="mt-0.5 h-3.5 w-3.5 accent-[#2563EB] rounded shrink-0"
                    />
                    <span className="truncate">{req.description}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#475569] dark:text-slate-400">
              Additional notes (optional — appended before sign-off)
            </span>
            <Input
              type="text"
              value={additionalNotes}
              onChange={(e) => setAdditionalNotes(e.target.value)}
              placeholder="Add any verified scheduling note or handover context..."
              className="bg-white dark:bg-[#071A33] py-1.5 text-xs"
            />
          </label>
        </div>
      </div>

      {/* Live Preview & Actions */}
      <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#1E3A5F] space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-[#475569] dark:text-slate-400 flex flex-wrap items-center gap-x-2">
            <span className="font-bold text-[#10243A] dark:text-white">
              {activeChannelMeta.label} Draft
            </span>
            <span aria-hidden="true">·</span>
            <span>{activeChannelMeta.hint}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{activeBody.length} chars</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              size="xs"
              leadingIcon={RefreshCw}
              title="Regenerate message from selected items and template"
              onClick={() => {
                setEditedBody(null);
                setEditedSubject(null);
              }}
            >
              {isManuallyEdited ? 'Reset draft' : 'Regenerate'}
            </Button>
            <Button
              variant="outline"
              size="xs"
              leadingIcon={Download}
              onClick={handleDownloadReply}
            >
              Download .txt
            </Button>
            <Button
              variant="primary"
              size="xs"
              leadingIcon={Copy}
              onClick={handleCopyReply}
            >
              Copy {activeChannelMeta.label} reply
            </Button>
          </div>
        </div>

        {channel === 'email' && (
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[#475569] dark:text-slate-400">
              Email Subject
            </span>
            <Input
              type="text"
              value={activeSubject}
              onChange={(e) => setEditedSubject(e.target.value)}
              className="py-1.5 text-xs font-medium"
            />
          </label>
        )}

        <label className="block">
          <span className="sr-only">Editable official reply preview</span>
          <Textarea
            dir="auto"
            rows={12}
            value={activeBody}
            onChange={(e) => setEditedBody(e.target.value)}
            className="text-xs leading-relaxed font-sans"
          />
        </label>

        <div className="flex items-center gap-2 text-[11px] text-[#475569] dark:text-slate-400">
          <ShieldCheck className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#22D3EE] shrink-0" />
          <span>
            Evidence-grounded draft: built strictly from verified client quotes, open questions,
            and confirmed scope changes. Never fabricates prices, hours, or deadlines.
          </span>
        </div>
      </div>
    </div>
  );
};
