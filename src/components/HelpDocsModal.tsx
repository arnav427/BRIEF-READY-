import React from 'react';
import { BookOpen, CheckCircle2, Compass, FileCheck2, Lock, ShieldCheck, Sparkles, X } from 'lucide-react';
import { TrustSelfTestPanel } from './TrustSelfTestPanel';

interface HelpDocsModalProps {
  open: boolean;
  onClose: () => void;
  onExploreBriefReady?: () => void;
}

export const HelpDocsModal: React.FC<HelpDocsModalProps> = ({
  open,
  onClose,
  onExploreBriefReady,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071A33]/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-docs-title"
    >
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col bg-white dark:bg-[#0B2545] border border-slate-200 dark:border-[#1E3A5F] rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-[#1E3A5F] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#06B6D4]/15 dark:text-[#22D3EE]">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="help-docs-title"
                className="text-base font-semibold text-[#14243A] dark:text-white"
              >
                BriefReady Documentation &amp; Verification Guide
              </h2>
              <p className="text-xs text-[#475569] dark:text-slate-400">
                How deterministic verification, Clarity Score, and privacy modes work.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close documentation"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#13325C] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-xs text-[#10243A] dark:text-slate-200 leading-relaxed">
          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-[#0B2545] dark:text-white flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-[#2563EB] dark:text-[#3B82F6]" />
              <span>1. Evidence-Verified Requirement Classifications</span>
            </h3>
            <ul className="space-y-1.5 pl-6 list-disc text-[#475569] dark:text-slate-300">
              <li>
                <strong className="text-emerald-700 dark:text-emerald-400">Confirmed:</strong>{' '}
                Explicitly stated in the client request and verified against exact UTF-16 source offsets, or explicitly approved by you.
              </li>
              <li>
                <strong className="text-amber-700 dark:text-amber-400">Unclear:</strong>{' '}
                Present in the message, but relies on vague or relative wording (such as “modern”, “quickly”, “later”) without concrete criteria.
              </li>
              <li>
                <strong className="text-rose-700 dark:text-rose-400">Missing (Readiness Check):</strong>{' '}
                Essential checklist decision not stated by the client. Never presented as an assumption.
              </li>
              <li>
                <strong className="text-[#2563EB] dark:text-[#3B82F6]">Suggested:</strong>{' '}
                Optional checklist or AI recommendation that stays dismissible until approved.
              </li>
              <li>
                <strong className="text-purple-700 dark:text-purple-400">Needs Review:</strong>{' '}
                Approximate quotation match requiring your explicit human review before it can become Confirmed.
              </li>
            </ul>
          </section>

          <section className="space-y-1.5 pt-4 border-t border-[#E2E8F0] dark:border-[#1E3A5F]">
            <h3 className="text-sm font-semibold text-[#0B2545] dark:text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#06B6D4]" />
              <span>2. Transparent Clarity Score Formula</span>
            </h3>
            <p className="text-[#475569] dark:text-slate-300">
              Clarity Score is computed from applicable checklist decisions for the selected project type (excluding any decisions you mark as Not Applicable). A decision counts as settled only when backed by verified evidence with no open question, or an explicitly approved answer.
            </p>
          </section>

          <section className="space-y-1.5 pt-4 border-t border-[#E2E8F0] dark:border-[#1E3A5F]">
            <h3 className="text-sm font-semibold text-[#0B2545] dark:text-white flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#2563EB] dark:text-[#22D3EE]" />
              <span>3. Temporary Analysis vs. Saved Project Mode</span>
            </h3>
            <p className="text-[#475569] dark:text-slate-300">
              By default, BriefReady runs deterministic rules locally in your browser with zero network requests and zero automatic storage. Cloud Firestore persistence occurs only after sign-in and your explicit Save confirmation.
            </p>
          </section>

          <section className="space-y-1.5 pt-4 border-t border-[#E2E8F0] dark:border-[#1E3A5F]">
            <h3 className="text-sm font-semibold text-[#0B2545] dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#2563EB] dark:text-[#3B82F6]" />
              <span>4. Optional AI Assist, Language Limits &amp; Client Export</span>
            </h3>
            <p className="text-[#475569] dark:text-slate-300">
              Optional Gemini AI assistance is off by default, requires sign-in and explicit confirmation on each run, and checks every claim deterministically against the immutable request. You can export verified briefs as PDF, Markdown, or text, and draft channel-ready messages for Email, Messages, or WhatsApp.
            </p>
            <p className="text-[#475569] dark:text-slate-300">
              <strong className="text-[#10243A] dark:text-white">Language &amp; rule coverage:</strong>{' '}
              Deterministic scope and ambiguity rules cover English, Hindi (Devanagari), Hinglish (Romanized Hindi), and Mixed code-switched requests with grapheme-safe quote verification. Arabic and other scripts retain verbatim original quotes with optional AI assist. Conversation Intelligence tracks multi-message evolution, and immutable Scope Versions preserve v1.0 / v1.1 baselines across Change Requests.
            </p>
          </section>

          <section className="space-y-1.5 pt-4 border-t border-[#E2E8F0] dark:border-[#1E3A5F]">
            <h3 className="text-sm font-semibold text-[#0B2545] dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#06B6D4]" />
              <span>5. Power-User Keyboard Shortcuts</span>
            </h3>
            <div className="text-[#475569] dark:text-slate-300 space-y-1">
              <p>
                Press <kbd className="px-1.5 py-0.5 rounded border border-[#E2E8F0] dark:border-[#1E3A5F] font-mono text-[11px]">?</kbd> or{' '}
                <kbd className="px-1.5 py-0.5 rounded border border-[#E2E8F0] dark:border-[#1E3A5F] font-mono text-[11px]">⌘/</kbd>{' '}
                (<kbd className="px-1.5 py-0.5 rounded border border-[#E2E8F0] dark:border-[#1E3A5F] font-mono text-[11px]">Ctrl+/</kbd>) to view all shortcuts, including{' '}
                <kbd className="px-1.5 py-0.5 rounded border border-[#E2E8F0] dark:border-[#1E3A5F] font-mono text-[11px]">⌘K</kbd> search,{' '}
                <kbd className="px-1.5 py-0.5 rounded border border-[#E2E8F0] dark:border-[#1E3A5F] font-mono text-[11px]">⌘↵</kbd> run analysis,{' '}
                <kbd className="px-1.5 py-0.5 rounded border border-[#E2E8F0] dark:border-[#1E3A5F] font-mono text-[11px]">⌘S</kbd> save project, and{' '}
                <kbd className="px-1.5 py-0.5 rounded border border-[#E2E8F0] dark:border-[#1E3A5F] font-mono text-[11px]">G</kbd> chords for instant workspace switching.
              </p>
            </div>
          </section>

          <section className="space-y-2 pt-4 border-t border-[#E2E8F0] dark:border-[#1E3A5F]">
            <TrustSelfTestPanel compact />
          </section>
        </div>

        <div className="px-6 py-3.5 border-t border-[#E2E8F0] dark:border-[#1E3A5F] flex flex-wrap items-center justify-between gap-2">
          {onExploreBriefReady ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onExploreBriefReady();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] text-[#1D4ED8] dark:text-[#38BDF8] hover:bg-[#EFF6FF] dark:hover:bg-[#13325C] transition-colors"
            >
              <Compass className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Explore BriefReady</span>
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
