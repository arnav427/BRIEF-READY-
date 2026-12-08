import React, { useEffect, useMemo, useRef } from 'react';
import {
  AlertCircle,
  BookOpen,
  Edit3,
  FileText,
  Lock,
  RotateCcw,
  Save,
  Sparkles,
  Upload,
} from 'lucide-react';
import { AI_CONFIG } from '../config/ai';
import {
  buildHighlightPieces,
  PROJECT_TYPE_LABELS,
  type AnalysisLanguage,
  type HighlightRange,
  type ProjectType,
  type Requirement,
  type SupportedUiLanguage,
} from '../engine';
import { ANALYSIS_LANGUAGE_OPTIONS, type Dictionary, UI_LANGUAGE_OPTIONS } from '../i18n';
import { isMacPlatform } from '../hooks/useGlobalHotkeys';

export const EXAMPLE_REQUESTS = {
  enBakery: {
    label: 'Bakery Website (English)',
    projectType: 'website' as ProjectType,
    sourceLanguage: 'en' as AnalysisLanguage,
    text: "Build a modern website quickly for my bakery. It needs online ordering and should look clean. I'll send photos later.",
  },
  hiBakery: {
    label: 'Bakery Website (Hindi / हिन्दी)',
    projectType: 'website' as ProjectType,
    sourceLanguage: 'hi' as AnalysisLanguage,
    text: 'मुझे अपनी बेकरी के लिए एक आधुनिक वेबसाइट जल्दी चाहिए। इसमें ऑनलाइन ऑर्डरिंग होनी चाहिए। फ़ोटो मैं बाद में भेजूँगा।',
  },
};

interface OriginalRequestPanelProps {
  dict: Dictionary;
  rawText: string;
  onRawTextChange: (val: string) => void;
  projectType: ProjectType;
  onProjectTypeChange: (val: ProjectType) => void;
  sourceLanguage: AnalysisLanguage;
  onSourceLanguageChange: (val: AnalysisLanguage) => void;
  outputLanguage: SupportedUiLanguage;
  onOutputLanguageChange: (val: SupportedUiLanguage) => void;
  enhanceWithAi: boolean;
  onEnhanceWithAiChange: (val: boolean) => void;
  isAnalysed: boolean;
  isEditingOriginal: boolean;
  onToggleEditOriginal: (editing: boolean) => void;
  isExampleLoaded: boolean;
  onLoadExample: (key: keyof typeof EXAMPLE_REQUESTS) => void;
  requirements: Requirement[];
  selectedRequirementId: string | null;
  onSelectRequirement: (id: string) => void;
  validationError: string | null;
  aiLoading: boolean;
  onAnalyse: () => void;
  onClear: () => void;
  onOpenSave: () => void;
  savedProjectTitle: string | null;
  focusInputNonce?: number;
  isSignedIn?: boolean;
  onOpenAuth?: () => void;
  aiBudgetNotice?: string | null;
}

export const OriginalRequestPanel: React.FC<OriginalRequestPanelProps> = ({
  dict,
  rawText,
  onRawTextChange,
  projectType,
  onProjectTypeChange,
  sourceLanguage,
  onSourceLanguageChange,
  outputLanguage,
  onOutputLanguageChange,
  enhanceWithAi,
  onEnhanceWithAiChange,
  isAnalysed,
  isEditingOriginal,
  onToggleEditOriginal,
  isExampleLoaded,
  onLoadExample,
  requirements,
  selectedRequirementId,
  onSelectRequirement,
  validationError,
  aiLoading,
  onAnalyse,
  onClear,
  onOpenSave,
  savedProjectTitle,
  focusInputNonce,
  isSignedIn = true,
  onOpenAuth,
  aiBudgetNotice,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const highlightContainerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isMac = isMacPlatform();

  useEffect(() => {
    if (!focusInputNonce) return;
    textareaRef.current?.focus();
  }, [focusInputNonce]);

  const charCount = rawText.length;
  const isOverLimit = charCount > AI_CONFIG.maxInputChars;

  const highlightRanges = useMemo<HighlightRange[]>(() => {
    return requirements
      .filter(
        (r) =>
          !r.dismissed &&
          r.start !== null &&
          r.end !== null &&
          (r.verification === 'verified' || r.verification === 'needs_review')
      )
      .map((r) => ({
        id: r.id,
        start: r.start as number,
        end: r.end as number,
        classification:
          r.verification === 'needs_review' && !r.userApproved
            ? 'needs_review'
            : r.classification === 'confirmed'
              ? 'confirmed'
              : 'unclear',
        active: r.id === selectedRequirementId,
      }));
  }, [requirements, selectedRequirementId]);

  const highlightPieces = useMemo(
    () => buildHighlightPieces(rawText, highlightRanges),
    [rawText, highlightRanges]
  );

  // Scroll smoothly to active highlight when a requirement card is clicked
  useEffect(() => {
    if (!selectedRequirementId || !highlightContainerRef.current) return;
    const activeMark = highlightContainerRef.current.querySelector<HTMLElement>(
      `[data-active-highlight="true"]`
    );
    if (activeMark) {
      activeMark.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [selectedRequirementId]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 100_000) {
      onRawTextChange(rawText);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onRawTextChange(reader.result.slice(0, AI_CONFIG.maxInputChars + 200));
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const showLockedView = isAnalysed && !isEditingOriginal;
  const selectedLangInfo = ANALYSIS_LANGUAGE_OPTIONS.find((l) => l.code === sourceLanguage);

  return (
    <section
      aria-label={dict.input.heading}
      className="flex flex-col bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-2xl overflow-hidden shadow-xs"
    >
      {/* Panel Header */}
      <div className="px-4 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E3A5F] flex flex-wrap items-center justify-between gap-2 bg-[#F5F8FD]/70 dark:bg-[#071A33]/50">
        <div className="flex items-center gap-2 min-w-0">
          {showLockedView ? (
            <span className="p-1.5 rounded-lg bg-[#06B6D4]/15 text-[#06B6D4] shrink-0">
              <Lock className="w-3.5 h-3.5" />
            </span>
          ) : (
            <span className="p-1.5 rounded-lg bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#3B82F6]/20 dark:text-[#38BDF8] shrink-0">
              <FileText className="w-3.5 h-3.5" />
            </span>
          )}
          <h2 className="text-sm font-bold text-[#10243A] dark:text-white truncate">
            {savedProjectTitle ? savedProjectTitle : dict.input.heading}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          {!showLockedView && (
            <>
              <button
                type="button"
                onClick={() => onLoadExample('enBakery')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg text-[#2563EB] dark:text-[#22D3EE] hover:bg-[#2563EB]/10 transition-colors whitespace-nowrap shrink-0"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>{dict.header.tryExample}</span>
              </button>
              <button
                type="button"
                onClick={() => onLoadExample('hiBakery')}
                title="Load Hindi example request"
                className="px-2 py-1 text-xs font-medium rounded-lg text-[#64748B] dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-[#13325C] transition-colors whitespace-nowrap shrink-0"
              >
                हिन्दी
              </button>
            </>
          )}
          {showLockedView && (
            <button
              type="button"
              onClick={() => onToggleEditOriginal(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#10243A] dark:text-slate-200 hover:border-[#2563EB] whitespace-nowrap shrink-0"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{dict.input.editOriginal}</span>
            </button>
          )}
        </div>
      </div>

      {/* Clearly labelled example disclosure */}
      {isExampleLoaded && (
        <div className="px-4 py-2 bg-[#2563EB]/5 dark:bg-[#2563EB]/15 border-b border-[#E2E8F0] dark:border-[#1E3A5F] flex items-center justify-between text-xs text-[#10243A] dark:text-slate-200">
          <span>
            <strong className="font-semibold text-[#2563EB] dark:text-[#22D3EE]">
              {dict.header.exampleLabel}
            </strong>{' '}
            — Loaded strictly for testing the deterministic engine.
          </span>
        </div>
      )}

      {/* Configuration Row */}
      <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-[#1E3A5F] grid grid-cols-1 sm:grid-cols-3 gap-3 bg-[#F5F8FD]/45 dark:bg-[#071A33]/30">
        <div>
          <label
            htmlFor="project-type-select"
            className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1"
          >
            {dict.input.projectType}
          </label>
          <select
            id="project-type-select"
            value={projectType}
            onChange={(e) => onProjectTypeChange(e.target.value as ProjectType)}
            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#10243A] dark:text-slate-100"
          >
            {(Object.keys(PROJECT_TYPE_LABELS) as ProjectType[]).map((key) => (
              <option key={key} value={key}>
                {PROJECT_TYPE_LABELS[key]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="source-lang-select"
            className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1"
          >
            {dict.input.sourceLanguage}
          </label>
          <select
            id="source-lang-select"
            value={sourceLanguage}
            onChange={(e) => onSourceLanguageChange(e.target.value as AnalysisLanguage)}
            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#10243A] dark:text-slate-100"
          >
            {ANALYSIS_LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="output-lang-select"
            className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1"
          >
            {dict.input.outputLanguage}
          </label>
          <select
            id="output-lang-select"
            value={outputLanguage}
            onChange={(e) => onOutputLanguageChange(e.target.value as SupportedUiLanguage)}
            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#10243A] dark:text-slate-100"
          >
            {UI_LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Language coverage transparency notice */}
      {selectedLangInfo && selectedLangInfo.ruleCoverage !== 'full' && (
        <div className="px-4 py-2 bg-amber-50/80 dark:bg-amber-950/30 border-b border-amber-200/70 dark:border-amber-900/50 text-xs text-amber-900 dark:text-amber-200">
          {selectedLangInfo.ruleCoverage === 'basic'
            ? 'Hindi rule support is basic (deliverables, vague terms, ownership). Original quotes remain verbatim; optional AI assist improves semantic coverage.'
            : 'Local rules have full coverage for English and basic coverage for Hindi. For this language, enable optional AI assist or add items manually; original quotes stay verbatim.'}
        </div>
      )}

      {/* Main Text Area OR Immutable Highlighted Viewer */}
      <div className="p-4 flex-1 flex flex-col gap-3">
        {!showLockedView ? (
          <div className="flex-1 flex flex-col">
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="client-request-input"
                className="text-xs font-medium text-[#10243A] dark:text-slate-200"
              >
                Client message (kept in browser memory by default)
              </label>
              <div className="flex items-center gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.md,text/plain,text/markdown"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] dark:text-[#22D3EE] hover:underline"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload .txt / .md</span>
                </button>
                <span
                  className={`text-xs font-mono tabular-nums ${
                    isOverLimit
                      ? 'text-rose-600 dark:text-rose-400 font-semibold'
                      : 'text-[#64748B] dark:text-slate-400'
                  }`}
                >
                  {charCount.toLocaleString()} / {AI_CONFIG.maxInputChars.toLocaleString()}
                </span>
              </div>
            </div>

            <textarea
              ref={textareaRef}
              id="client-request-input"
              dir="auto"
              value={rawText}
              onChange={(e) => onRawTextChange(e.target.value)}
              placeholder={dict.input.placeholder}
              rows={11}
              className={`w-full flex-1 min-h-[240px] p-3.5 text-sm leading-relaxed rounded-xl border bg-[#F5F8FD]/60 dark:bg-[#071A33] text-[#10243A] dark:text-slate-100 placeholder:text-[#64748B] dark:placeholder:text-slate-500 resize-y focus:bg-white dark:focus:bg-[#071A33] transition-colors ${
                isOverLimit
                  ? 'border-rose-400 dark:border-rose-700'
                  : 'border-[#E2E8F0] dark:border-[#1E3A5F]'
              }`}
            />
          </div>
        ) : (
          <div className="flex-1 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B] dark:text-slate-400">
              <span>{dict.input.immutableNote}</span>
              <span className="font-mono tabular-nums">
                {charCount.toLocaleString()} chars · Immutable source
              </span>
            </div>

            {(() => {
              const activeReq = selectedRequirementId
                ? requirements.find((r) => r.id === selectedRequirementId && !r.dismissed)
                : undefined;
              if (!activeReq) return null;
              return (
                <div className="px-3 py-2 rounded-xl border border-[#2563EB]/30 bg-[#2563EB]/5 dark:bg-[#2563EB]/15 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-semibold text-[#2563EB] dark:text-[#22D3EE]">
                      Focused evidence:
                    </span>{' '}
                    <span className="text-[#10243A] dark:text-slate-100 font-medium">
                      {activeReq.description}
                    </span>
                  </div>
                  {activeReq.start !== null && activeReq.end !== null && (
                    <span className="font-mono text-[11px] text-[#2563EB] dark:text-[#22D3EE] tabular-nums shrink-0">
                      UTF-16 [{activeReq.start}..{activeReq.end}]
                      {activeReq.verification === 'needs_review' && activeReq.similarity !== undefined
                        ? ` · ${Math.round(activeReq.similarity * 100)}% match`
                        : activeReq.verification === 'verified'
                          ? ' · Exact verbatim'
                          : ''}
                    </span>
                  )}
                </div>
              );
            })()}

            <div
              ref={highlightContainerRef}
              dir="auto"
              className="flex-1 min-h-[240px] max-h-[520px] overflow-y-auto p-4 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33] text-sm leading-7 text-[#10243A] dark:text-slate-100 whitespace-pre-wrap break-words"
            >
              {highlightPieces.map((piece, idx) => {
                if (!piece.primaryClassification) {
                  return <React.Fragment key={idx}>{piece.text}</React.Fragment>;
                }

                const colorClasses =
                  piece.primaryClassification === 'confirmed'
                    ? piece.active
                      ? 'bg-emerald-300/80 dark:bg-emerald-500/50 text-slate-950 dark:text-white ring-2 ring-emerald-600 dark:ring-emerald-400'
                      : 'bg-emerald-100 dark:bg-emerald-900/45 text-emerald-950 dark:text-emerald-100 hover:bg-emerald-200/80 dark:hover:bg-emerald-800/60'
                    : piece.primaryClassification === 'needs_review'
                      ? piece.active
                        ? 'bg-purple-300/80 dark:bg-purple-500/50 text-slate-950 dark:text-white ring-2 ring-purple-600 dark:ring-purple-400'
                        : 'bg-purple-100 dark:bg-purple-900/45 text-purple-950 dark:text-purple-100 hover:bg-purple-200/80'
                      : piece.active
                        ? 'bg-amber-300/85 dark:bg-amber-500/50 text-slate-950 dark:text-white ring-2 ring-amber-600 dark:ring-amber-400'
                        : 'bg-amber-100 dark:bg-amber-900/45 text-amber-950 dark:text-amber-100 hover:bg-amber-200/80';

                return (
                  <mark
                    key={idx}
                    data-active-highlight={piece.active ? 'true' : 'false'}
                    onClick={() => {
                      if (piece.highlightIds[0]) {
                        onSelectRequirement(piece.highlightIds[0]);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && piece.highlightIds[0]) {
                        e.preventDefault();
                        onSelectRequirement(piece.highlightIds[0]);
                      }
                    }}
                    title="Click to inspect linked requirement"
                    className={`rounded-xs px-0.5 cursor-pointer transition-colors ${colorClasses}`}
                  >
                    {piece.text}
                  </mark>
                );
              })}
            </div>

            {/* Legend */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#64748B] dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-3 h-3 rounded-xs bg-emerald-200 dark:bg-emerald-800 border border-emerald-400/60" />
                {dict.status.confirmed} ({dict.status.verified})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-3 h-3 rounded-xs bg-amber-200 dark:bg-amber-800 border border-amber-400/60" />
                {dict.status.unclear}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-3 h-3 rounded-xs bg-purple-200 dark:bg-purple-800 border border-purple-400/60" />
                {dict.status.needs_review}
              </span>
            </div>
          </div>
        )}

        {/* Validation Error */}
        {validationError && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{validationError}</span>
          </div>
        )}

        {/* Opt-in AI Toggle */}
        <div className="p-3.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33]/65 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5">
              <label
                htmlFor="enhance-ai-toggle"
                className="text-xs font-semibold text-[#10243A] dark:text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#22D3EE]" />
                <span>{dict.input.enhanceWithAi}</span>
              </label>
              <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                {dict.input.enhanceHint}
              </p>
            </div>
            <input
              id="enhance-ai-toggle"
              type="checkbox"
              checked={enhanceWithAi}
              onChange={(e) => onEnhanceWithAiChange(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-slate-300 dark:border-[#1E3A5F] accent-[#2563EB] cursor-pointer shrink-0"
            />
          </div>

          {enhanceWithAi && !isSignedIn && (
            <div
              role="status"
              className="p-2.5 rounded-lg border border-[#2563EB]/25 bg-white dark:bg-[#0B2545] flex flex-wrap items-center justify-between gap-2 text-xs text-[#10243A] dark:text-slate-200"
            >
              <span>Sign in to use AI assistance. The rule-based analysis works without an account.</span>
              {onOpenAuth && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] transition-colors shrink-0"
                >
                  Sign in
                </button>
              )}
            </div>
          )}

          {aiBudgetNotice && (
            <div
              role="status"
              className="p-2.5 rounded-lg border border-amber-300/70 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200"
            >
              {aiBudgetNotice}
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onAnalyse}
              disabled={aiLoading || isOverLimit}
              title={`Run analysis (${isMac ? '⌘↵' : 'Ctrl+Enter'})`}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] text-white shadow-sm hover:brightness-110 transition-all disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <span>
                {aiLoading
                  ? 'Analysing...'
                  : isAnalysed
                    ? dict.input.reanalyse
                    : dict.input.analyse}
              </span>
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono bg-white/15 border border-white/20 rounded text-white/95">
                {isMac ? '⌘↵' : 'Ctrl+↵'}
              </kbd>
            </button>
            <button
              type="button"
              onClick={onClear}
              disabled={aiLoading || (!rawText && !isAnalysed)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{dict.input.clear}</span>
            </button>
          </div>

          {isAnalysed && (
            <button
              type="button"
              onClick={onOpenSave}
              title={`Save project (${isMac ? '⌘S' : 'Ctrl+S'})`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl border border-[#2563EB]/40 text-[#2563EB] dark:text-[#22D3EE] dark:border-[#22D3EE]/40 hover:bg-[#2563EB]/10 transition-colors whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{dict.input.saveProject}</span>
              <kbd className="hidden sm:inline-block ml-0.5 px-1 py-0.5 text-[10px] font-mono rounded border border-[#2563EB]/25 dark:border-[#22D3EE]/25 text-[#2563EB]/85 dark:text-[#22D3EE]/85">
                {isMac ? '⌘S' : 'Ctrl+S'}
              </kbd>
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
