import React, { useState } from 'react';
import { AlertTriangle, Database, ShieldAlert, Sparkles, X } from 'lucide-react';
import { AI_CONFIG } from '../config/ai';
import type { ProjectStatus, ProjectType } from '../engine/types';
import { PROJECT_TYPE_LABELS } from '../engine/brief';

interface AiConsentModalProps {
  open: boolean;
  textToSend: string;
  projectType: ProjectType;
  loading: boolean;
  onConfirmSend: () => void;
  onSkipAi: () => void;
  onCancelAi?: () => void;
  onClose: () => void;
}

export const AiConsentModal: React.FC<AiConsentModalProps> = ({
  open,
  textToSend,
  projectType,
  loading,
  onConfirmSend,
  onSkipAi,
  onCancelAi,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071A33]/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-consent-title"
    >
      <div className="w-full max-w-xl bg-white dark:bg-[#0B2545] border border-slate-200 dark:border-[#1E3A5F] rounded-2xl shadow-2xl p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-[#2563EB] dark:text-[#22D3EE] shrink-0" />
            <h2
              id="ai-consent-title"
              className="text-base font-bold text-[#14243A] dark:text-white"
            >
              Explicit consent required before sending text to Gemini AI
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              if (loading && onCancelAi) {
                onCancelAi();
              } else {
                onClose();
              }
            }}
            aria-label={loading ? 'Cancel AI request and close dialog' : 'Close AI consent dialog'}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-[#F4F7FC] dark:hover:bg-[#13325C]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="text-xs text-[#475569] dark:text-slate-300 space-y-2 leading-relaxed">
          <p>
            <strong className="text-[#14243A] dark:text-white">Destination:</strong> Google Gemini API via BriefReady’s server-side endpoint (no account data or authentication tokens are sent).
          </p>
          <p>
            <strong className="text-[#14243A] dark:text-white">Purpose:</strong> Detect subtle requirements, ambiguities, contradictions, and project-specific gaps ({PROJECT_TYPE_LABELS[projectType]}) that deterministic rules may miss. Every AI extraction is verified against the original text before display.
          </p>
        </div>

        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-[#14243A] dark:text-slate-200">
            Exact text that will be transmitted ({textToSend.length.toLocaleString()} characters):
          </span>
          <div className="max-h-40 overflow-y-auto p-3 rounded-xl bg-[#F4F7FC] dark:bg-[#071A33] border border-slate-200 dark:border-[#1E3A5F] text-xs text-[#14243A] dark:text-slate-200 whitespace-pre-wrap font-mono">
            {textToSend}
          </div>
        </div>

        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/70 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span>{AI_CONFIG.retentionNotice}</span>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-[#1E3A5F]">
          {loading && onCancelAi ? (
            <button
              type="button"
              onClick={onCancelAi}
              className="px-4 py-2 text-xs font-semibold rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
            >
              Cancel AI request
            </button>
          ) : (
            <button
              type="button"
              onClick={onSkipAi}
              disabled={loading}
              className="px-4 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-[#1E3A5F] text-[#14243A] dark:text-slate-200 hover:bg-[#F4F7FC] dark:hover:bg-[#13325C]"
            >
              Skip AI (use local rules only)
            </button>
          )}
          <button
            type="button"
            onClick={onConfirmSend}
            disabled={loading}
            className="px-4 py-2 text-xs font-semibold rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] text-white hover:brightness-110 transition-all disabled:opacity-60 disabled:pointer-events-none"
          >
            {loading ? 'Sending & verifying...' : 'Send to AI'}
          </button>
        </div>
      </div>
    </div>
  );
};

interface SaveProjectModalProps {
  open: boolean;
  isUpdating: boolean;
  initialTitle: string;
  initialStatus: ProjectStatus;
  originalLength: number;
  requirementsCount: number;
  questionsCount: number;
  saving: boolean;
  error: string | null;
  onConfirmSave: (title: string, status: ProjectStatus) => void;
  onClose: () => void;
}

const STATUS_OPTIONS: Array<{ value: ProjectStatus; label: string }> = [
  { value: 'draft', label: 'Draft' },
  { value: 'awaiting_clarification', label: 'Awaiting Clarification' },
  { value: 'ready_for_review', label: 'Ready for Review' },
  { value: 'scope_confirmed', label: 'Scope Confirmed' },
  { value: 'archived', label: 'Archived' },
];

export const SaveProjectModal: React.FC<SaveProjectModalProps> = ({
  open,
  isUpdating,
  initialTitle,
  initialStatus,
  originalLength,
  requirementsCount,
  questionsCount,
  saving,
  error,
  onConfirmSave,
  onClose,
}) => {
  const [title, setTitle] = useState(initialTitle);
  const [status, setStatus] = useState<ProjectStatus>(initialStatus);

  const [titleError, setTitleError] = useState<string | null>(null);
  const titleInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (open) {
      setTitle(initialTitle);
      setStatus(initialStatus);
      setTitleError(null);
    }
  }, [open, initialTitle, initialStatus]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setTitleError('Please enter a project title before saving.');
      titleInputRef.current?.focus();
      return;
    }
    setTitleError(null);
    onConfirmSave(title.trim(), status);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071A33]/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-project-title"
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#0B2545] border border-slate-200 dark:border-[#1E3A5F] rounded-2xl shadow-2xl p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Database className="w-5 h-5 text-[#2563EB] dark:text-[#22D3EE] shrink-0" />
            <h2
              id="save-project-title"
              className="text-base font-bold text-[#14243A] dark:text-white"
            >
              {isUpdating ? 'Save project update' : 'Save project to your private workspace'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close save dialog"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-[#F4F7FC] dark:hover:bg-[#13325C]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label
              htmlFor="save-title-input"
              className="block text-xs font-medium text-[#14243A] dark:text-slate-300 mb-1"
            >
              Project title
            </label>
            <input
              ref={titleInputRef}
              id="save-title-input"
              type="text"
              value={title}
              aria-invalid={Boolean(titleError)}
              aria-describedby={titleError ? 'save-title-error' : undefined}
              onChange={(e) => {
                setTitle(e.target.value);
                if (titleError) setTitleError(null);
              }}
              maxLength={160}
              placeholder="e.g. Bakery Online Ordering Website"
              className={`w-full px-3 py-2 text-sm rounded-xl border bg-white dark:bg-[#071A33] text-[#14243A] dark:text-white ${
                titleError
                  ? 'border-rose-400 dark:border-rose-600 focus:outline-none focus:ring-2 focus:ring-rose-500/20'
                  : 'border-slate-200 dark:border-[#1E3A5F]'
              }`}
            />
            {titleError && (
              <p id="save-title-error" role="alert" className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                {titleError}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="save-status-select"
              className="block text-xs font-medium text-[#14243A] dark:text-slate-300 mb-1"
            >
              Project status
            </label>
            <select
              id="save-status-select"
              value={status}
              onChange={(e) => setStatus(e.target.value as ProjectStatus)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#14243A] dark:text-white"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F4F7FC] dark:bg-[#071A33] border border-slate-200 dark:border-[#1E3A5F] space-y-2 text-xs text-[#475569] dark:text-slate-300">
            <div className="font-semibold text-[#14243A] dark:text-white">
              Data that will be stored in Cloud Firestore (scoped strictly to your account):
            </div>
            <ul className="list-disc pl-4 space-y-1">
              <li>
                Immutable original client request ({originalLength.toLocaleString()} characters) so source quotes and phrase highlights remain accurate when reopened.
              </li>
              <li>
                {requirementsCount} extracted / gap requirements, source quotations, verification states, and UTF-16 offsets.
              </li>
              <li>
                {questionsCount} clarification questions, manual brief edits, Clarity Score history, and audit change log.
              </li>
            </ul>
            <p className="text-[11px] text-[#475569] dark:text-slate-400 pt-1">
              Retention: retained until you delete this project or delete your account in Settings &amp; Privacy. Never shared with other users.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-[#1E3A5F]">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-[#1E3A5F] text-[#14243A] dark:text-slate-200 hover:bg-[#F4F7FC] dark:hover:bg-[#13325C]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors disabled:opacity-60"
            >
              {saving ? 'Saving...' : isUpdating ? 'Confirm & Update' : 'Confirm & Save Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
