import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Edit3,
  FileText,
  GitBranch,
  HelpCircle,
  Lock,
  Mail,
  MessageSquare,
  MessagesSquare,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  addConversationMessage,
  analyseConversationThread,
  buildConversationUpdatedBrief,
  buildHighlightPieces,
  deleteConversationMessage,
  editConversationMessage,
  getLatestScopeVersion,
  parseConversationInput,
  reorderConversationMessage,
  type AnalysisLanguage,
  type AnalysisState,
  type ConversationConflict,
  type ConversationDecisionItem,
  type ConversationEvolutionStatus,
  type ConversationMessage,
  type ConversationParticipantRole,
  type ConversationSourceFormat,
  type ConversationThread,
  type ProjectType,
  type SavedProject,
} from '../engine/core';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ExpandablePanel,
  Input,
  PageHeader,
  SectionHeader,
  Select,
  StatCard,
  Tabs,
  Textarea,
  type BadgeTone,
} from './ui';

interface ConversationIntelligenceViewProps {
  analysis: AnalysisState | null;
  projectType: ProjectType;
  sourceLanguage: AnalysisLanguage;
  projectTitle: string;
  projects: SavedProject[];
  onReopenProject: (project: SavedProject) => void;
  onStartNewAnalysis: () => void;
  onUpdateThread: (thread: ConversationThread) => void;
  onApplyThreadToBrief: (thread: ConversationThread) => void;
  onCreateChangeRequestFromDecision?: (decision: ConversationDecisionItem) => void;
  onNotify: (msg: string) => void;
}

const SAMPLE_THREADS: Array<{
  label: string;
  format: ConversationSourceFormat;
  content: string;
}> = [
  {
    label: 'Load Website Revision Chain (Email)',
    format: 'email',
    content: `From: Priya <priya@client.com>
Date: 2026-05-01T09:00:00Z
Need a 5 page website for our dental clinic with appointment booking by 30 May. Budget is ₹45,000.

From: Priya <priya@client.com>
Date: 2026-05-02T11:30:00Z
Actually make it 7 pages instead of 5 pages, and add WhatsApp appointment reminders.

From: Studio Team <pm@studio.com>
Date: 2026-05-02T14:15:00Z
Got it — updating structure to 7 pages. Should the homepage stay separate from the other 6 pages?

From: Priya <priya@client.com>
Date: 2026-05-03T10:00:00Z
Yes, keep the homepage separate from the other 6 pages. Also remove the WhatsApp appointment reminders for phase 1.`,
  },
  {
    label: 'Load WhatsApp Export (Hinglish + English)',
    format: 'whatsapp_export',
    content: `04/05/2026, 10:15 am - Rohan: Hume ecommerce website chahiye with Razorpay payment gateway.
04/05/2026, 10:20 am - Rohan: Launch Diwali se pehle chahiye, budget baad mein decide karenge.
04/05/2026, 11:05 am - Team: Can you confirm exact launch date and budget cap?
04/05/2026, 04:40 pm - Rohan: Budget is ₹80,000 fixed. Delivery date 18 October.`,
  },
];

const EVOLUTION_LABELS: Record<
  ConversationEvolutionStatus,
  { label: string; tone: BadgeTone }
> = {
  new_requirement: { label: 'New Requirement', tone: 'info' },
  clarification: { label: 'Clarification', tone: 'success' },
  modification: { label: 'Modification', tone: 'purple' },
  contradiction: { label: 'Contradiction', tone: 'danger' },
  withdrawal: { label: 'Withdrawn', tone: 'neutral' },
  superseded_decision: { label: 'Superseded', tone: 'neutral' },
  unresolved_ambiguity: { label: 'Unresolved Ambiguity', tone: 'warning' },
  already_agreed: { label: 'Already Agreed', tone: 'info' },
};

type BriefTabKey = 'confirmed' | 'unclear' | 'missing' | 'superseded' | 'conflicts';

export const ConversationIntelligenceView: React.FC<ConversationIntelligenceViewProps> = ({
  analysis,
  projectType,
  sourceLanguage,
  projectTitle,
  projects,
  onReopenProject,
  onStartNewAnalysis,
  onUpdateThread,
  onApplyThreadToBrief,
  onCreateChangeRequestFromDecision,
  onNotify,
}) => {
  const thread = analysis?.conversationThread ?? null;
  const activeVersion = useMemo(
    () => getLatestScopeVersion(analysis?.scopeVersions),
    [analysis?.scopeVersions]
  );

  const [importText, setImportText] = useState('');
  const [importFormat, setImportFormat] = useState<ConversationSourceFormat>('email');
  const [ownSpeakerInput, setOwnSpeakerInput] = useState('');
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);

  const ownSpeakerLabels = useMemo(
    () =>
      ownSpeakerInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    [ownSpeakerInput]
  );

  const CONVERSATION_IMPORT_MAX_CHARS = 24_000;
  const CONVERSATION_MESSAGE_MAX_CHARS = 8_000;

  // Composer for appending individual messages
  const [msgSender, setMsgSender] = useState('Client');
  const [msgRole, setMsgRole] = useState<ConversationParticipantRole>('client');
  const [msgTimestamp, setMsgTimestamp] = useState(() =>
    new Date().toISOString().slice(0, 16)
  );
  const [msgText, setMsgText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [msgError, setMsgError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  // Message editing state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSender, setEditSender] = useState('');
  const [editText, setEditText] = useState('');
  const [editTimestamp, setEditTimestamp] = useState('');

  // Highlighted decision -> scrolls/highlights message
  const [selectedDecisionId, setSelectedDecisionId] = useState<string | null>(null);
  const [briefTab, setBriefTab] = useState<BriefTabKey>('confirmed');

  const workingBrief = useMemo(() => {
    if (!thread) return null;
    return buildConversationUpdatedBrief(thread, {
      activeApprovedVersion:
        activeVersion?.version ?? analysis?.activeApprovedVersion ?? null,
      approvedAt: activeVersion?.approvedAt ?? null,
    });
  }, [thread, activeVersion, analysis?.activeApprovedVersion]);

  const runAnalysisOnMessages = (
    messages: ConversationMessage[],
    existingThread?: ConversationThread | null,
    overrideOwnSpeakers?: string[]
  ) => {
    const analysed = analyseConversationThread({
      threadId: existingThread?.id,
      projectId: existingThread?.projectId ?? null,
      title: existingThread?.title ?? (projectTitle || 'Client Conversation Thread'),
      messages,
      projectType: analysis?.projectType ?? projectType,
      preferredLanguage: analysis?.sourceLanguage ?? sourceLanguage,
      existingConflicts: existingThread?.conflicts,
      ownSpeakerLabels: overrideOwnSpeakers ?? ownSpeakerLabels,
    });
    onUpdateThread(analysed);
  };

  const handleImportThread = () => {
    if (!importText.trim()) {
      setImportError('Paste an email thread, WhatsApp export, or plain message log first.');
      document.getElementById('conv-import-text')?.focus();
      return;
    }
    if (importText.length > CONVERSATION_IMPORT_MAX_CHARS) {
      setImportError(
        `Thread exceeds the ${CONVERSATION_IMPORT_MAX_CHARS.toLocaleString()} character limit. Split it into smaller chunks.`
      );
      document.getElementById('conv-import-text')?.focus();
      return;
    }
    setImportError(null);
    const parsed = parseConversationInput(
      importText,
      importFormat,
      'Client',
      ownSpeakerLabels
    );
    setParseWarnings(parsed.warnings);
    if (parsed.messages.length === 0) {
      setImportError('Could not extract readable messages from the pasted text.');
      return;
    }
    const merged = thread
      ? [...thread.messages, ...parsed.messages]
      : parsed.messages;
    runAnalysisOnMessages(merged, thread);
    setImportText('');
    onNotify(`Parsed and analysed ${parsed.messages.length} conversation message(s).`);
  };

  const handleAddSingleMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgText.trim()) {
      setMsgError('Enter a message before adding it to the conversation.');
      document.getElementById('conv-msg-body')?.focus();
      return;
    }
    if (msgText.length > CONVERSATION_MESSAGE_MAX_CHARS) {
      setMsgError(
        `Message exceeds the ${CONVERSATION_MESSAGE_MAX_CHARS.toLocaleString()} character limit.`
      );
      document.getElementById('conv-msg-body')?.focus();
      return;
    }
    setMsgError(null);
    const baseMessages = thread?.messages ?? [];
    const isoTs = msgTimestamp
      ? new Date(msgTimestamp).toISOString()
      : new Date().toISOString();
    const updatedMessages = addConversationMessage(baseMessages, {
      sender: msgSender.trim() || (msgRole === 'team' ? 'Team' : 'Client'),
      role: msgRole,
      timestamp: isoTs,
      text: msgText.trim(),
      sourceFormat: 'plain',
    });
    runAnalysisOnMessages(updatedMessages, thread);
    setMsgText('');
    onNotify('Message added to chronological thread and re-analysed.');
  };

  const handleStartEdit = (m: ConversationMessage) => {
    setEditingId(m.id);
    setEditSender(m.sender);
    setEditText(m.text);
    setEditTimestamp(m.timestamp.slice(0, 16));
    setEditError(null);
  };

  const handleSaveEdit = (messageId: string) => {
    if (!thread) return;
    if (!editText.trim()) {
      setEditError('Message text cannot be empty.');
      document.getElementById('conv-edit-text')?.focus();
      return;
    }
    if (editText.length > CONVERSATION_MESSAGE_MAX_CHARS) {
      setEditError(
        `Edited message exceeds ${CONVERSATION_MESSAGE_MAX_CHARS.toLocaleString()} characters.`
      );
      document.getElementById('conv-edit-text')?.focus();
      return;
    }
    setEditError(null);
    const next = editConversationMessage(thread.messages, messageId, {
      sender: editSender.trim() || 'Client',
      text: editText.trim(),
      timestamp: editTimestamp
        ? new Date(editTimestamp).toISOString()
        : undefined,
    });
    runAnalysisOnMessages(next, thread);
    setEditingId(null);
    onNotify('Message updated and thread evolution re-evaluated.');
  };

  const handleDeleteMessage = (messageId: string) => {
    if (!thread) return;
    const next = deleteConversationMessage(thread.messages, messageId);
    runAnalysisOnMessages(next, thread);
    onNotify('Message removed from thread.');
  };

  const handleReorder = (messageId: string, direction: 'up' | 'down') => {
    if (!thread) return;
    const next = reorderConversationMessage(thread.messages, messageId, direction);
    runAnalysisOnMessages(next, thread);
  };

  const handleResolveConflict = (
    conflictId: string,
    resolution: ConversationConflict['resolution']
  ) => {
    if (!thread) return;
    const updatedConflicts = thread.conflicts.map((c) =>
      c.id === conflictId
        ? { ...c, resolution, dismissed: resolution === 'dismissed' }
        : c
    );
    const nextThread: ConversationThread = {
      ...thread,
      conflicts: updatedConflicts,
      updatedAt: new Date().toISOString(),
    };
    onUpdateThread(nextThread);
    onNotify(`Conflict marked as ${resolution.replace(/_/g, ' ')}.`);
  };

  const selectedDecision = useMemo(
    () => thread?.decisions.find((d) => d.id === selectedDecisionId) ?? null,
    [thread, selectedDecisionId]
  );

  const briefTabItems = useMemo(() => {
    if (!workingBrief) return [];
    return [
      { id: 'confirmed' as BriefTabKey, label: 'Confirmed', count: workingBrief.confirmed.length },
      { id: 'unclear' as BriefTabKey, label: 'Unclear', count: workingBrief.unclear.length },
      { id: 'missing' as BriefTabKey, label: 'Missing', count: workingBrief.missing.length },
      { id: 'superseded' as BriefTabKey, label: 'Superseded', count: workingBrief.superseded.length },
      { id: 'conflicts' as BriefTabKey, label: 'Conflicts', count: workingBrief.conflicting.length },
    ];
  }, [workingBrief]);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={MessagesSquare}
        title="Conversation Intelligence"
        subtitle="Track how scope evolves across email threads, WhatsApp exports, and multi-turn client replies — preserving per-message quote offsets, superseded changes, withdrawals, and conflicts."
        meta={
          thread
            ? [
                projectTitle || thread.title,
                `${thread.messages.length} message(s)`,
                `${thread.decisions.length} tracked decision(s)`,
                activeVersion ? `Baseline v${activeVersion.version} locked` : 'No locked baseline yet',
              ]
            : ['Ready to parse plain, email, or WhatsApp threads']
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {thread && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  leadingIcon={RefreshCw}
                  onClick={() => runAnalysisOnMessages(thread.messages, thread)}
                >
                  Re-analyse Thread
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  leadingIcon={Sparkles}
                  onClick={() => onApplyThreadToBrief(thread)}
                >
                  Sync Decisions to Working Brief
                </Button>
              </>
            )}
          </div>
        }
      />

      {workingBrief?.postApprovalNotice && (
        <Card className="border-amber-300 dark:border-amber-700/70 bg-amber-50/70 dark:bg-amber-950/30">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <Lock className="w-4.5 h-4.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                  Approved Baseline Protection Active
                </p>
                <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5 leading-relaxed">
                  {workingBrief.postApprovalNotice}
                </p>
              </div>
            </div>
            <Badge tone="warning">
              {workingBrief.requiresChangeRequestCount} pending CR(s)
            </Badge>
          </div>
        </Card>
      )}

      {/* Telemetry */}
      {thread && workingBrief && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <StatCard
            label="Messages"
            value={thread.messages.length}
            sublabel="Chronological order"
            icon={MessageSquare}
            tone="default"
          />
          <StatCard
            label="Active Confirmed"
            value={workingBrief.confirmed.length}
            sublabel="Verified verbatim quotes"
            icon={CheckCircle2}
            tone="success"
          />
          <StatCard
            label="Unclear / Ambiguous"
            value={workingBrief.unclear.length}
            sublabel="Needs clarification"
            icon={HelpCircle}
            tone="warning"
          />
          <StatCard
            label="Superseded"
            value={workingBrief.superseded.length}
            sublabel="Replaced by newer turns"
            icon={GitBranch}
            tone="brand"
          />
          <StatCard
            label="Open Conflicts"
            value={workingBrief.conflicting.filter((c) => c.resolution === 'pending_review').length}
            sublabel="Cross-message clashes"
            icon={AlertTriangle}
            tone={
              workingBrief.conflicting.some((c) => c.resolution === 'pending_review')
                ? 'danger'
                : 'default'
            }
          />
        </div>
      )}

      {/* Import & Add Message Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <Card className="xl:col-span-7 space-y-4">
          <SectionHeader
            title="Import Multi-Message Thread"
            subtitle="Paste raw emails, WhatsApp exports, or chat messages. Every sentence stays tied to its sender, timestamp, and exact UTF-16 quote offsets."
            actions={
              <div className="flex flex-wrap gap-1.5">
                {SAMPLE_THREADS.map((s) => (
                  <Button
                    key={s.label}
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      setImportFormat(s.format);
                      setImportText(s.content);
                      setParseWarnings([]);
                    }}
                  >
                    {s.label}
                  </Button>
                ))}
              </div>
            }
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="conv-import-format"
                className="block text-[11px] font-semibold text-[#475569] dark:text-slate-400 mb-1"
              >
                Source Format
              </label>
              <Select
                id="conv-import-format"
                value={importFormat}
                onChange={(e) => setImportFormat(e.target.value as ConversationSourceFormat)}
              >
                <option value="email">Email Thread (From: / Date: / On wrote:)</option>
                <option value="whatsapp_export">WhatsApp Export (DD/MM/YY, HH:MM - Name:)</option>
                <option value="plain">Plain Messages / Blank-line Blocks</option>
              </Select>
            </div>
            <div>
              <label
                htmlFor="conv-own-speaker"
                className="block text-[11px] font-semibold text-[#475569] dark:text-slate-400 mb-1"
              >
                My name in this chat (optional)
              </label>
              <Input
                id="conv-own-speaker"
                value={ownSpeakerInput}
                onChange={(e) => setOwnSpeakerInput(e.target.value)}
                placeholder="e.g. Rahul, Studio Team (Me/You default)"
              />
            </div>
            <div className="flex items-end justify-end gap-2">
              <Button
                variant="primary"
                size="sm"
                leadingIcon={Upload}
                onClick={handleImportThread}
                disabled={importText.length > CONVERSATION_IMPORT_MAX_CHARS}
              >
                Parse & Analyse Thread
              </Button>
            </div>
          </div>

          <Textarea
            id="conv-import-text"
            rows={6}
            value={importText}
            aria-invalid={Boolean(importError) || importText.length > CONVERSATION_IMPORT_MAX_CHARS}
            onChange={(e) => {
              setImportText(e.target.value);
              if (importError) setImportError(null);
            }}
            placeholder="Paste client email chain, WhatsApp chat export, or follow-up replies..."
            aria-label="Paste conversation thread"
            className={
              Boolean(importError) || importText.length > CONVERSATION_IMPORT_MAX_CHARS
                ? '!border-rose-400 dark:!border-rose-600 focus:outline-none focus:ring-2 focus:ring-rose-500/20'
                : ''
            }
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569] dark:text-slate-400">
            <span>Supports email headers, WhatsApp exports, and plain chat turns.</span>
            <span
              className={`font-mono tabular-nums ${
                importText.length > CONVERSATION_IMPORT_MAX_CHARS
                  ? 'font-semibold text-rose-600 dark:text-rose-400'
                  : ''
              }`}
            >
              {importText.length.toLocaleString()} / {CONVERSATION_IMPORT_MAX_CHARS.toLocaleString()} chars
            </span>
          </div>

          {importError && (
            <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {importError}
            </p>
          )}

          {parseWarnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-3 space-y-1">
              <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                Format Notes (Transparent Parsing)
              </p>
              {parseWarnings.map((w, i) => (
                <p key={i} className="text-[11px] text-amber-700 dark:text-amber-300">
                  · {w}
                </p>
              ))}
            </div>
          )}
        </Card>

        <Card className="xl:col-span-5 space-y-4">
          <SectionHeader
            title="Append Single Message"
            subtitle="Add a client reply or team clarification turn chronologically."
          />
          <form onSubmit={handleAddSingleMessage} className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="conv-msg-sender"
                  className="block text-[11px] font-semibold text-[#475569] dark:text-slate-400 mb-1"
                >
                  Sender Name
                </label>
                <Input
                  id="conv-msg-sender"
                  value={msgSender}
                  onChange={(e) => setMsgSender(e.target.value)}
                  placeholder="Client or Team name"
                />
              </div>
              <div>
                <label
                  htmlFor="conv-msg-role"
                  className="block text-[11px] font-semibold text-[#475569] dark:text-slate-400 mb-1"
                >
                  Participant Role
                </label>
                <Select
                  id="conv-msg-role"
                  value={msgRole}
                  onChange={(e) => setMsgRole(e.target.value as ConversationParticipantRole)}
                >
                  <option value="client">Client</option>
                  <option value="team">Team / Freelancer</option>
                </Select>
              </div>
            </div>

            <div>
              <label
                htmlFor="conv-msg-ts"
                className="block text-[11px] font-semibold text-[#475569] dark:text-slate-400 mb-1"
              >
                Message Timestamp (UTC/Local)
              </label>
              <Input
                id="conv-msg-ts"
                type="datetime-local"
                value={msgTimestamp}
                onChange={(e) => setMsgTimestamp(e.target.value)}
              />
            </div>

            <div>
              <label
                htmlFor="conv-msg-body"
                className="block text-[11px] font-semibold text-[#475569] dark:text-slate-400 mb-1"
              >
                Message Text
              </label>
              <Textarea
                id="conv-msg-body"
                rows={3}
                value={msgText}
                aria-invalid={Boolean(msgError) || msgText.length > CONVERSATION_MESSAGE_MAX_CHARS}
                onChange={(e) => {
                  setMsgText(e.target.value);
                  if (msgError) setMsgError(null);
                }}
                placeholder="e.g., Make it 7 pages instead of 5, and keep the homepage separate."
                className={
                  Boolean(msgError) || msgText.length > CONVERSATION_MESSAGE_MAX_CHARS
                    ? '!border-rose-400 dark:!border-rose-600 focus:outline-none focus:ring-2 focus:ring-rose-500/20'
                    : ''
                }
              />
              <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                {msgError ? (
                  <span role="alert" className="font-medium text-rose-600 dark:text-rose-400">
                    {msgError}
                  </span>
                ) : (
                  <span className="text-[#475569] dark:text-slate-400">Turn will be placed chronologically.</span>
                )}
                <span
                  className={`font-mono tabular-nums ${
                    msgText.length > CONVERSATION_MESSAGE_MAX_CHARS
                      ? 'font-semibold text-rose-600 dark:text-rose-400'
                      : 'text-[#475569] dark:text-slate-400'
                  }`}
                >
                  {msgText.length.toLocaleString()} / {CONVERSATION_MESSAGE_MAX_CHARS.toLocaleString()} chars
                </span>
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                leadingIcon={Plus}
                disabled={msgText.length > CONVERSATION_MESSAGE_MAX_CHARS}
              >
                Add Message & Re-analyse
              </Button>
            </div>
          </form>
        </Card>
      </div>

      {!thread || thread.messages.length === 0 ? (
        <EmptyState
          icon={MessagesSquare}
          title="No conversation thread loaded yet"
          description="Paste an email thread or WhatsApp export above, append individual client replies, or load a saved project to trace scope decisions across turns."
          action={
            <Button variant="primary" size="sm" onClick={onStartNewAnalysis}>
              Go to Request Workspace
            </Button>
          }
          secondaryAction={
            projects.length > 0 ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onReopenProject(projects[0])}
              >
                Open Latest Project ({projects[0].title})
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Chronological Thread Messages */}
          <Card className="xl:col-span-6 space-y-4">
            <SectionHeader
              title="Chronological Message Stream"
              subtitle="Click any extracted decision on the right to highlight its exact verbatim quote here."
            />

            <div className="space-y-3">
              {thread.messages.map((m, idx) => {
                const msgDecisions = thread.decisions.filter((d) => d.messageId === m.id);
                const highlightRanges = msgDecisions
                  .filter(
                    (d) =>
                      typeof d.start === 'number' &&
                      typeof d.end === 'number' &&
                      d.briefStatus !== 'superseded'
                  )
                  .map((d) => ({
                    id: d.id,
                    start: d.start as number,
                    end: d.end as number,
                    classification:
                      d.briefStatus === 'confirmed'
                        ? ('confirmed' as const)
                        : ('unclear' as const),
                    active: d.id === selectedDecisionId,
                  }));
                const pieces = buildHighlightPieces(m.text, highlightRanges);

                return (
                  <div
                    key={m.id}
                    className={`rounded-xl border p-4 transition-colors ${
                      selectedDecision?.messageId === m.id
                        ? 'border-[#2563EB] bg-[#2563EB]/[0.03] dark:border-[#38BDF8] dark:bg-[#06B6D4]/[0.06]'
                        : 'border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/50 dark:bg-[#071A33]/60'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Badge tone={m.role === 'team' ? 'purple' : 'info'}>
                          {m.role === 'team' ? 'Team' : 'Client'}
                        </Badge>
                        <span className="text-xs font-bold text-[#10243A] dark:text-white truncate">
                          {m.sender}
                        </span>
                        <span className="text-[11px] text-[#475569] dark:text-slate-400 tabular-nums flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {new Date(m.timestamp).toLocaleString()}
                        </span>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleReorder(m.id, 'up')}
                          disabled={idx === 0}
                          aria-label="Move message earlier"
                          className="p-1 rounded-md text-[#475569] dark:text-slate-300 hover:text-[#10243A] dark:hover:text-white disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReorder(m.id, 'down')}
                          disabled={idx === thread.messages.length - 1}
                          aria-label="Move message later"
                          className="p-1 rounded-md text-[#475569] dark:text-slate-300 hover:text-[#10243A] dark:hover:text-white disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStartEdit(m)}
                          aria-label="Edit message"
                          className="p-1 rounded-md text-[#475569] dark:text-slate-300 hover:text-[#2563EB]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMessage(m.id)}
                          aria-label="Delete message"
                          className="p-1 rounded-md text-[#475569] dark:text-slate-300 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {editingId === m.id ? (
                      <div className="space-y-2 pt-1">
                        <div className="grid grid-cols-2 gap-2">
                          <Input
                            value={editSender}
                            onChange={(e) => setEditSender(e.target.value)}
                            aria-label="Edit sender"
                          />
                          <Input
                            type="datetime-local"
                            value={editTimestamp}
                            onChange={(e) => setEditTimestamp(e.target.value)}
                            aria-label="Edit timestamp"
                          />
                        </div>
                        <Textarea
                          id="conv-edit-text"
                          rows={3}
                          value={editText}
                          aria-invalid={Boolean(editError) || editText.length > CONVERSATION_MESSAGE_MAX_CHARS}
                          onChange={(e) => {
                            setEditText(e.target.value);
                            if (editError) setEditError(null);
                          }}
                          aria-label="Edit message text"
                          className={
                            Boolean(editError) || editText.length > CONVERSATION_MESSAGE_MAX_CHARS
                              ? '!border-rose-400 dark:!border-rose-600'
                              : ''
                          }
                        />
                        {editError && (
                          <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                            {editError}
                          </p>
                        )}
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => setEditingId(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            variant="primary"
                            size="xs"
                            onClick={() => handleSaveEdit(m.id)}
                          >
                            Save & Re-analyse
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs sm:text-sm leading-relaxed text-[#10243A] dark:text-slate-100 whitespace-pre-wrap">
                        {pieces.map((piece, pIdx) =>
                          piece.primaryClassification ? (
                            <mark
                              key={`${piece.start}-${pIdx}`}
                              className={`rounded px-0.5 ${
                                piece.active
                                  ? 'bg-[#2563EB]/25 text-[#10243A] dark:text-white ring-1 ring-[#2563EB]'
                                  : piece.primaryClassification === 'confirmed'
                                    ? 'bg-emerald-200/70 dark:bg-emerald-900/60 text-[#10243A] dark:text-emerald-100'
                                    : 'bg-amber-200/70 dark:bg-amber-900/60 text-[#10243A] dark:text-amber-100'
                              }`}
                            >
                              {piece.text}
                            </mark>
                          ) : (
                            <React.Fragment key={`${piece.start}-${pIdx}`}>
                              {piece.text}
                            </React.Fragment>
                          )
                        )}
                      </p>
                    )}

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#475569] dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        {m.sourceFormat === 'email' ? (
                          <Mail className="w-3 h-3" />
                        ) : (
                          <FileText className="w-3 h-3" />
                        )}
                        Turn #{idx + 1}
                      </span>
                      <span>·</span>
                      <span>{msgDecisions.length} extracted item(s)</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          {/* Continuously Updated Working Brief & Evolution */}
          <Card className="xl:col-span-6 space-y-4">
            <SectionHeader
              title="Continuously Updated Thread Brief"
              subtitle="Confirmed, unclear, superseded, missing, and conflicting decisions across the full chain."
            />

            {workingBrief && (
              <Tabs
                items={briefTabItems}
                activeId={briefTab}
                onChange={setBriefTab}
                ariaLabel="Conversation brief categories"
              />
            )}

            {workingBrief && briefTab === 'confirmed' && (
              <DecisionList
                items={workingBrief.confirmed}
                emptyMessage="No confirmed thread decisions yet."
                selectedId={selectedDecisionId}
                onSelect={setSelectedDecisionId}
                activeVersionLabel={activeVersion?.version ?? null}
                onCreateChangeRequest={onCreateChangeRequestFromDecision}
              />
            )}

            {workingBrief && briefTab === 'unclear' && (
              <DecisionList
                items={workingBrief.unclear}
                emptyMessage="No unclear items remaining across the conversation."
                selectedId={selectedDecisionId}
                onSelect={setSelectedDecisionId}
                activeVersionLabel={activeVersion?.version ?? null}
                onCreateChangeRequest={onCreateChangeRequestFromDecision}
              />
            )}

            {workingBrief && briefTab === 'superseded' && (
              <DecisionList
                items={workingBrief.superseded}
                emptyMessage="No earlier decisions have been superseded yet."
                selectedId={selectedDecisionId}
                onSelect={setSelectedDecisionId}
                activeVersionLabel={activeVersion?.version ?? null}
              />
            )}

            {workingBrief && briefTab === 'missing' && (
              <div className="space-y-2.5">
                {workingBrief.missing.length === 0 ? (
                  <p className="text-xs text-[#475569] dark:text-slate-400 py-4 text-center">
                    No unresolved missing questions detected across the thread.
                  </p>
                ) : (
                  workingBrief.missing.map((q) => (
                    <div
                      key={q.id}
                      className="rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] p-3.5 bg-[#F5F8FD]/60 dark:bg-[#071A33]/60 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Badge
                          tone={
                            q.priority === 'blocker'
                              ? 'danger'
                              : q.priority === 'important'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {q.priority}
                        </Badge>
                        {q.language && <Badge tone="info">{q.language}</Badge>}
                      </div>
                      <p className="text-xs sm:text-sm font-semibold text-[#10243A] dark:text-white">
                        {q.text}
                      </p>
                      <p className="text-[11px] text-[#475569] dark:text-slate-400">
                        {q.reason}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}

            {workingBrief && briefTab === 'conflicts' && (
              <div className="space-y-3">
                {workingBrief.conflicting.length === 0 ? (
                  <p className="text-xs text-[#475569] dark:text-slate-400 py-4 text-center">
                    No active cross-message conflicts detected.
                  </p>
                ) : (
                  workingBrief.conflicting.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/40 dark:bg-rose-950/20 p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                          <span className="text-xs font-bold text-[#10243A] dark:text-white">
                            {c.topic}
                          </span>
                        </div>
                        <Badge tone={c.resolution === 'pending_review' ? 'danger' : 'success'}>
                          {c.resolution.replace(/_/g, ' ')}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] p-2.5 space-y-1">
                          <p className="text-[11px] font-semibold text-[#475569] dark:text-slate-400">
                            Earlier ({c.senderA}) · {new Date(c.timestampA).toLocaleDateString()}
                          </p>
                          <p className="text-xs text-[#10243A] dark:text-slate-100 font-medium">
                            &ldquo;{c.quoteA}&rdquo;
                          </p>
                        </div>
                        <div className="rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] p-2.5 space-y-1">
                          <p className="text-[11px] font-semibold text-[#475569] dark:text-slate-400">
                            Later ({c.senderB}) · {new Date(c.timestampB).toLocaleDateString()}
                          </p>
                          <p className="text-xs text-[#10243A] dark:text-slate-100 font-medium">
                            &ldquo;{c.quoteB}&rdquo;
                          </p>
                        </div>
                      </div>

                      <p className="text-[11px] text-[#475569] dark:text-slate-300">
                        {c.note}
                      </p>

                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          size="xs"
                          variant={c.resolution === 'kept_latest' ? 'primary' : 'outline'}
                          onClick={() => handleResolveConflict(c.id, 'kept_latest')}
                        >
                          Keep Latest Quote
                        </Button>
                        <Button
                          size="xs"
                          variant={c.resolution === 'kept_earlier' ? 'primary' : 'outline'}
                          onClick={() => handleResolveConflict(c.id, 'kept_earlier')}
                        >
                          Keep Earlier Quote
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => handleResolveConflict(c.id, 'dismissed')}
                        >
                          Dismiss
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
};

interface DecisionListProps {
  items: ConversationDecisionItem[];
  emptyMessage: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  activeVersionLabel: string | null;
  onCreateChangeRequest?: (decision: ConversationDecisionItem) => void;
}

const DecisionList: React.FC<DecisionListProps> = ({
  items,
  emptyMessage,
  selectedId,
  onSelect,
  activeVersionLabel,
  onCreateChangeRequest,
}) => {
  if (items.length === 0) {
    return (
      <p className="text-xs text-[#475569] dark:text-slate-400 py-5 text-center">
        {emptyMessage}
      </p>
    );
  }
  return (
    <div className="space-y-2.5 max-h-[560px] overflow-y-auto pr-1">
      {items.map((item) => {
        const evo = EVOLUTION_LABELS[item.evolutionStatus];
        const isSelected = selectedId === item.id;
        return (
          <div
            key={item.id}
            onClick={() => onSelect(item.id)}
            className={`cursor-pointer rounded-xl border p-3.5 transition-colors ${
              isSelected
                ? 'border-[#2563EB] bg-[#2563EB]/[0.04] dark:border-[#38BDF8]'
                : 'border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/50 dark:bg-[#071A33]/60 hover:border-[#2563EB]/40'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone={evo.tone}>{evo.label}</Badge>
                <Badge tone="neutral">{item.category}</Badge>
                {item.detectedLanguage && (
                  <Badge tone="info">{item.detectedLanguage}</Badge>
                )}
              </div>
              <span className="text-[11px] font-mono text-[#475569] dark:text-slate-400 tabular-nums">
                {item.verification === 'verified' && item.start !== null
                  ? `[${item.start}:${item.end}]`
                  : item.verification}
              </span>
            </div>

            <p className="text-xs sm:text-sm font-semibold text-[#10243A] dark:text-white">
              {item.description}
            </p>
            <p className="text-xs text-[#2563EB] dark:text-[#38BDF8] mt-1 font-medium">
              &ldquo;{item.quote}&rdquo;
            </p>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569] dark:text-slate-400">
              <span>
                {item.sender} · {new Date(item.timestamp).toLocaleString()}
              </span>
              {activeVersionLabel &&
                item.briefStatus !== 'superseded' &&
                onCreateChangeRequest && (
                  <Button
                    size="xs"
                    variant="outline"
                    leadingIcon={Send}
                    onClick={(e) => {
                      e.stopPropagation();
                      onCreateChangeRequest(item);
                    }}
                  >
                    Draft CR vs v{activeVersionLabel}
                  </Button>
                )}
            </div>

            {(item.reason || item.supersededByDecisionId || item.relatedEarlierDecisionId) && (
              <ExpandablePanel title="Evolution & Traceability" className="mt-2">
                {item.reason && <p>{item.reason}</p>}
                {item.relatedEarlierDecisionId && (
                  <p>Updates earlier decision: {item.relatedEarlierDecisionId}</p>
                )}
                {item.supersededByDecisionId && (
                  <p>Superseded by later decision: {item.supersededByDecisionId}</p>
                )}
              </ExpandablePanel>
            )}
          </div>
        );
      })}
    </div>
  );
};
