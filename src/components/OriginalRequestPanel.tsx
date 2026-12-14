import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  Edit3,
  FileText,
  Globe,
  Languages,
  Loader2,
  Lock,
  RotateCcw,
  Save,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { AI_CONFIG } from '../config/ai';
import {
  buildHighlightPieces,
  PROJECT_TYPE_LABELS,
  segmentGraphemesWithOffsets,
  type AnalysisLanguage,
  type HighlightRange,
  type ProjectType,
  type Requirement,
  type SupportedUiLanguage,
} from '../engine/core';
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

interface UploadedFileInfo {
  name: string;
  sizeBytes: number;
  truncated: boolean;
}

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
  onAnalyse: () => void | Promise<void>;
  onClear: () => void;
  onOpenSave: () => void;
  savedProjectTitle: string | null;
  focusInputNonce?: number;
  isSignedIn?: boolean;
  onOpenAuth?: () => void;
  aiBudgetNotice?: string | null;
  aiAssistInFlight?: boolean;
  onCancelAi?: () => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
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
  aiAssistInFlight = false,
  onCancelAi,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const highlightContainerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isMac = isMacPlatform();

  const [uploadedFile, setUploadedFile] = useState<UploadedFileInfo | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  useEffect(() => {
    if (!focusInputNonce && !validationError) return;
    textareaRef.current?.focus();
  }, [focusInputNonce, validationError]);

  useEffect(() => {
    if (!rawText && uploadedFile) {
      setUploadedFile(null);
    }
  }, [rawText, uploadedFile]);

  const charCount = rawText.length;
  const isOverLimit = charCount > AI_CONFIG.maxInputChars;
  const isEmptyInput = rawText.trim().length === 0;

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

  const selectedRequirement = useMemo(
    () =>
      selectedRequirementId
        ? requirements.find((r) => r.id === selectedRequirementId && !r.dismissed)
        : undefined,
    [requirements, selectedRequirementId]
  );

  const renderPieceWithFocusSpan = (text: string, pieceStart: number, active: boolean) => {
    if (
      !active ||
      !selectedRequirement ||
      selectedRequirement.focusStart == null ||
      selectedRequirement.focusEnd == null
    ) {
      return text;
    }
    const fStart = selectedRequirement.focusStart;
    const fEnd = selectedRequirement.focusEnd;
    if (fEnd <= pieceStart || fStart >= pieceStart + text.length) {
      return text;
    }
    const graphemes = segmentGraphemesWithOffsets(text);
    const segments: Array<{ txt: string; bold: boolean }> = [];
    for (const g of graphemes) {
      const absStart = pieceStart + g.index;
      const absEnd = absStart + g.segment.length;
      const isBold = absStart < fEnd && absEnd > fStart;
      const prev = segments[segments.length - 1];
      if (prev && prev.bold === isBold) {
        prev.txt += g.segment;
      } else {
        segments.push({ txt: g.segment, bold: isBold });
      }
    }
    return segments.map((seg, i) =>
      seg.bold ? (
        <strong key={i} className="font-bold underline decoration-current/50 underline-offset-2">
          {seg.txt}
        </strong>
      ) : (
        <React.Fragment key={i}>{seg.txt}</React.Fragment>
      )
    );
  };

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
    e.target.value = '';
    if (!file) return;

    setFileError(null);
    const lowerName = file.name.toLowerCase();
    const validExtension = lowerName.endsWith('.txt') || lowerName.endsWith('.md');
    const validMime =
      file.type === '' ||
      file.type === 'text/plain' ||
      file.type === 'text/markdown' ||
      file.type === 'text/x-markdown';

    if (!validExtension && !validMime) {
      setFileError('Unsupported file format. Please select a .txt or .md document.');
      return;
    }

    if (file.size === 0) {
      setFileError(`“${file.name}” is empty. Choose a file containing client requirements.`);
      return;
    }

    if (file.size > 100_000) {
      setFileError(
        `“${file.name}” (${formatFileSize(file.size)}) exceeds the 100 KB upload limit.`
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        setFileError(`Could not read “${file.name}” as plain text.`);
        return;
      }
      const text = reader.result;
      if (!text.trim()) {
        setFileError(`“${file.name}” contains only whitespace.`);
        return;
      }
      const truncated = text.length > AI_CONFIG.maxInputChars;
      onRawTextChange(text.slice(0, AI_CONFIG.maxInputChars + 200));
      setUploadedFile({
        name: file.name,
        sizeBytes: file.size,
        truncated,
      });
      if (truncated) {
        setFileError(
          `“${file.name}” exceeds ${AI_CONFIG.maxInputChars.toLocaleString()} characters—trim the text before running analysis.`
        );
      }
    };
    reader.onerror = () => {
      setFileError(`Failed to read “${file.name}”. Please try another file or paste text directly.`);
    };
    reader.readAsText(file);
  };

  const handleRemoveUploadedFile = () => {
    setUploadedFile(null);
    setFileError(null);
    onRawTextChange('');
    textareaRef.current?.focus();
  };

  const handleClearAll = () => {
    setUploadedFile(null);
    setFileError(null);
    onClear();
  };

  const showLockedView = isAnalysed && !isEditingOriginal;
  const selectedLangInfo = ANALYSIS_LANGUAGE_OPTIONS.find((l) => l.code === sourceLanguage);

  return (
    <section
      aria-label={dict.input.heading}
      className="flex flex-col bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-2xl overflow-hidden shadow-xs h-full"
    >
      {/* Panel Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E3A5F] flex flex-wrap items-center justify-between gap-2.5 bg-[#F5F8FD]/75 dark:bg-[#071A33]/60">
        <div className="flex items-center gap-2.5 min-w-0">
          {showLockedView ? (
            <span className="w-8 h-8 rounded-lg bg-[#06B6D4]/15 text-[#06B6D4] flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" aria-hidden="true" />
            </span>
          ) : (
            <span className="w-8 h-8 rounded-lg bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#3B82F6]/20 dark:text-[#38BDF8] flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#10243A] dark:text-white truncate">
              {savedProjectTitle ? savedProjectTitle : dict.input.heading}
            </h2>
            <p className="text-[11px] text-[#475569] dark:text-slate-400 truncate">
              {showLockedView
                ? 'Source text locked for exact quote verification'
                : 'Configure scope context and enter the client message'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {!showLockedView && (
            <>
              <button
                type="button"
                onClick={() => {
                  setUploadedFile(null);
                  setFileError(null);
                  onLoadExample('enBakery');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#2563EB]/25 dark:border-[#06B6D4]/30 bg-[#2563EB]/[0.06] dark:bg-[#06B6D4]/10 text-[#2563EB] dark:text-[#38BDF8] hover:bg-[#2563EB]/12 dark:hover:bg-[#06B6D4]/20 transition-all duration-150 whitespace-nowrap shrink-0"
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{dict.header.tryExample}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setUploadedFile(null);
                  setFileError(null);
                  onLoadExample('hiBakery');
                }}
                title="Load Hindi example request"
                className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#0B2545] text-[#10243A] dark:text-slate-200 hover:border-[#2563EB]/50 hover:text-[#2563EB] dark:hover:text-[#38BDF8] transition-colors whitespace-nowrap shrink-0"
              >
                हिन्दी
              </button>
            </>
          )}
          {showLockedView && (
            <button
              type="button"
              onClick={() => onToggleEditOriginal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#10243A] dark:text-slate-200 hover:border-[#2563EB] hover:text-[#2563EB] dark:hover:text-[#38BDF8] transition-colors whitespace-nowrap shrink-0"
            >
              <Edit3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{dict.input.editOriginal}</span>
            </button>
          )}
        </div>
      </div>

      {/* Clearly labelled example disclosure */}
      {isExampleLoaded && (
        <div className="px-4 sm:px-5 py-2 bg-[#2563EB]/[0.06] dark:bg-[#2563EB]/15 border-b border-[#E2E8F0] dark:border-[#1E3A5F] flex items-center justify-between text-xs text-[#10243A] dark:text-slate-200">
          <span>
            <strong className="font-semibold text-[#2563EB] dark:text-[#38BDF8]">
              {dict.header.exampleLabel}
            </strong>{' '}
            — Loaded strictly to demonstrate deterministic verification.
          </span>
        </div>
      )}

      {/* Project Configuration Dropdowns */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1E3A5F] grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#F5F8FD]/45 dark:bg-[#071A33]/35">
        <div className="sm:col-span-2">
          <label
            htmlFor="project-type-select"
            className="block text-[11px] font-semibold text-[#475569] dark:text-slate-400 mb-1.5"
          >
            {dict.input.projectType}
          </label>
          <div className="relative">
            <Briefcase
              className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#38BDF8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <select
              id="project-type-select"
              value={projectType}
              onChange={(e) => onProjectTypeChange(e.target.value as ProjectType)}
              className="w-full appearance-none pl-8 pr-8 py-2 text-xs font-medium rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#10243A] dark:text-slate-100 hover:border-[#2563EB]/50 dark:hover:border-[#06B6D4]/50 focus:outline-none focus:border-[#2563EB] focus:ring-3 focus:ring-[#2563EB]/15 dark:focus:border-[#06B6D4] dark:focus:ring-[#06B6D4]/20 transition-all duration-150 cursor-pointer"
            >
              {(Object.keys(PROJECT_TYPE_LABELS) as ProjectType[]).map((key) => (
                <option key={key} value={key}>
                  {PROJECT_TYPE_LABELS[key]}
                </option>
              ))}
            </select>
            <ChevronDown
              className="w-3.5 h-3.5 text-[#475569] dark:text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="source-lang-select"
            className="block text-[11px] font-semibold text-[#475569] dark:text-slate-400 mb-1.5"
          >
            {dict.input.sourceLanguage}
          </label>
          <div className="relative">
            <Languages
              className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#38BDF8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <select
              id="source-lang-select"
              value={sourceLanguage}
              onChange={(e) => onSourceLanguageChange(e.target.value as AnalysisLanguage)}
              className="w-full appearance-none pl-8 pr-8 py-2 text-xs font-medium rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#10243A] dark:text-slate-100 hover:border-[#2563EB]/50 dark:hover:border-[#06B6D4]/50 focus:outline-none focus:border-[#2563EB] focus:ring-3 focus:ring-[#2563EB]/15 dark:focus:border-[#06B6D4] dark:focus:ring-[#06B6D4]/20 transition-all duration-150 cursor-pointer"
            >
              {ANALYSIS_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
            <ChevronDown
              className="w-3.5 h-3.5 text-[#475569] dark:text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="output-lang-select"
            className="block text-[11px] font-semibold text-[#475569] dark:text-slate-400 mb-1.5"
          >
            {dict.input.outputLanguage}
          </label>
          <div className="relative">
            <Globe
              className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#38BDF8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <select
              id="output-lang-select"
              value={outputLanguage}
              onChange={(e) => onOutputLanguageChange(e.target.value as SupportedUiLanguage)}
              className="w-full appearance-none pl-8 pr-8 py-2 text-xs font-medium rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-white dark:bg-[#071A33] text-[#10243A] dark:text-slate-100 hover:border-[#2563EB]/50 dark:hover:border-[#06B6D4]/50 focus:outline-none focus:border-[#2563EB] focus:ring-3 focus:ring-[#2563EB]/15 dark:focus:border-[#06B6D4] dark:focus:ring-[#06B6D4]/20 transition-all duration-150 cursor-pointer"
            >
              {UI_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
            <ChevronDown
              className="w-3.5 h-3.5 text-[#475569] dark:text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
          </div>
        </div>
      </div>

      {/* Language coverage transparency notice */}
      {selectedLangInfo && selectedLangInfo.ruleCoverage !== 'full' && (
        <div className="px-4 sm:px-5 py-2.5 bg-amber-50/80 dark:bg-amber-950/30 border-b border-amber-200/70 dark:border-amber-900/50 text-xs text-amber-900 dark:text-amber-200">
          {selectedLangInfo.ruleCoverage === 'basic'
            ? 'Hindi / Hinglish rules cover deliverables, budgets, timelines, ownership, and ambiguity markers. Original quotes remain verbatim; optional AI assist expands nuance.'
            : 'Deterministic rules cover English, Hindi, Hinglish, and mixed-script requests. For this language, enable optional AI assist or add items manually; original quotes stay verbatim.'}
        </div>
      )}

      {/* Client Message Editor OR Immutable Highlighted Viewer */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col gap-3.5">
        {!showLockedView ? (
          <div className="flex-1 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="client-request-input"
                className="text-xs font-semibold text-[#10243A] dark:text-slate-100"
              >
                Client message
                <span className="font-normal text-[#475569] dark:text-slate-400 ml-1.5">
                  (kept in browser memory)
                </span>
              </label>

              <div className="flex items-center gap-2.5">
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
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33] text-[#2563EB] dark:text-[#38BDF8] hover:border-[#2563EB]/50 hover:bg-[#2563EB]/[0.07] dark:hover:bg-[#13325C] transition-colors whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Upload .txt / .md</span>
                </button>
                <span
                  aria-live="polite"
                  className={`text-xs font-mono tabular-nums ${
                    isOverLimit
                      ? 'text-rose-600 dark:text-rose-400 font-semibold'
                      : charCount > AI_CONFIG.maxInputChars * 0.85
                        ? 'text-amber-700 dark:text-amber-300 font-medium'
                        : 'text-[#475569] dark:text-slate-400'
                  }`}
                >
                  {charCount.toLocaleString()} / {AI_CONFIG.maxInputChars.toLocaleString()}
                </span>
              </div>
            </div>

            {/* Uploaded file status bar */}
            {uploadedFile && (
              <div className="px-3 py-2 rounded-xl bg-emerald-50/75 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2
                    className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="font-semibold text-[#10243A] dark:text-white truncate">
                    {uploadedFile.name}
                  </span>
                  <span className="text-[#475569] dark:text-slate-300 font-mono tabular-nums shrink-0">
                    {formatFileSize(uploadedFile.sizeBytes)} · Loaded
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleRemoveUploadedFile}
                  aria-label={`Remove uploaded file ${uploadedFile.name}`}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100/80 dark:hover:bg-rose-950/60 transition-colors shrink-0"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Remove file</span>
                </button>
              </div>
            )}

            {/* File upload validation error */}
            {fileError && (
              <div
                role="alert"
                className="px-3 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-start justify-between gap-2"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{fileError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setFileError(null)}
                  aria-label="Dismiss file upload error"
                  className="p-0.5 rounded hover:bg-rose-200/60 dark:hover:bg-rose-900/50 shrink-0"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            <textarea
              ref={textareaRef}
              id="client-request-input"
              dir="auto"
              value={rawText}
              aria-invalid={Boolean(validationError) || isOverLimit}
              aria-describedby={validationError ? 'client-request-error' : undefined}
              onChange={(e) => {
                setFileError(null);
                onRawTextChange(e.target.value);
              }}
              placeholder={dict.input.placeholder}
              rows={12}
              className={`w-full flex-1 min-h-[268px] p-4 text-sm sm:text-[15px] leading-relaxed rounded-xl border bg-[#F5F8FD]/55 dark:bg-[#071A33] text-[#10243A] dark:text-slate-100 placeholder:text-[#475569]/85 dark:placeholder:text-slate-500 resize-y shadow-inner focus:bg-white dark:focus:bg-[#071A33] focus:outline-none focus:ring-4 transition-all duration-150 ${
                Boolean(validationError) || isOverLimit
                  ? 'border-rose-400 dark:border-rose-600 focus:border-rose-500 focus:ring-rose-500/15'
                  : 'border-[#E2E8F0] dark:border-[#1E3A5F] focus:border-[#2563EB] focus:ring-[#2563EB]/12 dark:focus:border-[#06B6D4] dark:focus:ring-[#06B6D4]/15'
              }`}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569] dark:text-slate-400">
              <span>
                Paste full emails, chat threads, or .txt / .md specs. Quotes stay unmodified.
              </span>
              <span
                className={`font-mono tabular-nums ${
                  isOverLimit ? 'font-semibold text-rose-600 dark:text-rose-400' : ''
                }`}
              >
                {charCount.toLocaleString()} / {AI_CONFIG.maxInputChars.toLocaleString()} chars
                {isOverLimit
                  ? ` (shorten by ${(charCount - AI_CONFIG.maxInputChars).toLocaleString()})`
                  : ''}
              </span>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569] dark:text-slate-400">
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
              className="flex-1 min-h-[268px] max-h-[540px] overflow-y-auto p-4 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33] text-sm leading-7 text-[#10243A] dark:text-slate-100 whitespace-pre-wrap break-words"
            >
              {highlightPieces.map((piece, idx) => {
                if (!piece.primaryClassification) {
                  return <React.Fragment key={idx}>{piece.text}</React.Fragment>;
                }

                const isExcluded =
                  piece.highlightIds.some(
                    (id) => requirements.find((r) => r.id === id)?.polarity === 'exclude'
                  ) && piece.primaryClassification === 'confirmed';

                const colorClasses = isExcluded
                  ? piece.active
                    ? 'bg-slate-300 dark:bg-slate-600 text-slate-950 dark:text-white ring-2 ring-slate-600 dark:ring-slate-300'
                    : 'bg-slate-200/85 dark:bg-slate-700/75 text-slate-900 dark:text-slate-100 hover:bg-slate-300/80'
                  : piece.primaryClassification === 'confirmed'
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
                    {renderPieceWithFocusSpan(piece.text, piece.start, piece.active)}
                  </mark>
                );
              })}
            </div>

            {/* Legend */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#475569] dark:text-slate-400">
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
            id="client-request-error"
            role="alert"
            className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{validationError}</span>
          </div>
        )}

        {/* Optional Gemini AI Assistance (Disabled by Default) */}
        <div
          className={`p-3.5 rounded-xl border transition-colors space-y-2.5 ${
            enhanceWithAi
              ? 'border-[#2563EB]/40 dark:border-[#06B6D4]/45 bg-[#2563EB]/[0.045] dark:bg-[#071A33]'
              : 'border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/75 dark:bg-[#071A33]/65'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Sparkles
                  className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#22D3EE] shrink-0"
                  aria-hidden="true"
                />
                <label
                  htmlFor="enhance-ai-toggle"
                  className="text-xs font-semibold text-[#10243A] dark:text-white cursor-pointer"
                >
                  {dict.input.enhanceWithAi}
                </label>
                <span className="text-[11px] font-medium text-[#475569] dark:text-slate-400">
                  · {enhanceWithAi ? 'Consent prompt enabled' : 'Disabled by default'}
                </span>
              </div>
              <p className="text-[11px] text-[#475569] dark:text-slate-400 leading-relaxed">
                {dict.input.enhanceHint} When enabled, BriefReady shows the exact text and asks for explicit consent before calling Gemini AI.
              </p>
            </div>

            <button
              id="enhance-ai-toggle"
              type="button"
              role="switch"
              aria-checked={enhanceWithAi}
              aria-label={dict.input.enhanceWithAi}
              onClick={() => onEnhanceWithAiChange(!enhanceWithAi)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 ${
                enhanceWithAi
                  ? 'bg-[#2563EB] border-[#2563EB]'
                  : 'bg-slate-200 dark:bg-[#13325C] border-slate-300 dark:border-[#1E3A5F]'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform duration-150 ${
                  enhanceWithAi ? 'translate-x-5.5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>

          {enhanceWithAi && !isSignedIn && (
            <div
              role="status"
              className="p-2.5 rounded-lg border border-[#2563EB]/25 bg-white dark:bg-[#0B2545] flex flex-wrap items-center justify-between gap-2 text-xs text-[#10243A] dark:text-slate-200"
            >
              <span>Sign in to use AI assistance. Local deterministic rules work without an account.</span>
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
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onAnalyse}
              disabled={aiLoading || isOverLimit}
              title={
                isEmptyInput
                  ? 'Paste or upload a client request first'
                  : `Run analysis (${isMac ? '⌘↵' : 'Ctrl+Enter'})`
              }
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] text-white shadow-sm hover:brightness-110 hover:-translate-y-px active:translate-y-0 transition-all duration-150 disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap shrink-0"
            >
              {aiLoading && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />}
              <span>
                {aiLoading
                  ? 'Analysing...'
                  : isAnalysed
                    ? dict.input.reanalyse
                    : dict.input.analyse}
              </span>
              {!aiLoading && (
                <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono bg-white/15 border border-white/20 rounded text-white/95">
                  {isMac ? '⌘↵' : 'Ctrl+↵'}
                </kbd>
              )}
            </button>

            {aiAssistInFlight && onCancelAi && (
              <button
                type="button"
                onClick={onCancelAi}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Cancel AI</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleClearAll}
              disabled={aiLoading || (!rawText && !isAnalysed && !uploadedFile)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] text-[#10243A] dark:text-slate-200 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{dict.input.clear}</span>
            </button>
          </div>

          {isAnalysed && (
            <button
              type="button"
              onClick={onOpenSave}
              title={`Save project (${isMac ? '⌘S' : 'Ctrl+S'})`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-[#2563EB]/40 text-[#1D4ED8] dark:text-[#38BDF8] dark:border-[#22D3EE]/40 hover:bg-[#2563EB]/10 transition-colors whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{dict.input.saveProject}</span>
              <kbd className="hidden sm:inline-block ml-0.5 px-1 py-0.5 text-[10px] font-mono rounded border border-[#2563EB]/30 dark:border-[#22D3EE]/30 text-[#1D4ED8] dark:text-[#38BDF8]">
                {isMac ? '⌘S' : 'Ctrl+S'}
              </kbd>
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
