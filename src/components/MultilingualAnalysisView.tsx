import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Globe,
  HelpCircle,
  Languages,
  Lock,
  Play,
  ShieldCheck,
} from 'lucide-react';
import {
  buildHighlightPieces,
  detectRequestLanguage,
  MULTILINGUAL_CAPABILITY_MATRIX,
  type AnalysisLanguage,
  type AnalysisState,
  type ProjectType,
  type SupportedUiLanguage,
} from '../engine/core';
import { ANALYSIS_LANGUAGE_OPTIONS, UI_LANGUAGE_OPTIONS } from '../i18n';
import {
  Badge,
  Button,
  Card,
  PageHeader,
  SectionHeader,
  Select,
  StatCard,
  Textarea,
} from './ui';

interface MultilingualAnalysisViewProps {
  rawText: string;
  sourceLanguage: AnalysisLanguage;
  outputLanguage?: SupportedUiLanguage;
  projectType: ProjectType;
  analysis: AnalysisState | null;
  onRawTextChange: (text: string) => void;
  onSourceLanguageChange: (lang: AnalysisLanguage) => void;
  onOutputLanguageChange?: (lang: SupportedUiLanguage) => void;
  onRunMultilingualAnalysis: (manualOverride: boolean) => void;
  onApplyAndOpenBrief: () => void;
  onLoadPreset: (text: string, lang: AnalysisLanguage) => void;
}

const MULTILINGUAL_PRESETS: Array<{
  label: string;
  lang: AnalysisLanguage;
  text: string;
}> = [
  {
    label: 'Hinglish (Client WhatsApp)',
    lang: 'hinglish',
    text: 'Mujhe ecommerce website chahiye with Razorpay payment gateway. Delivery Diwali se pehle chahiye. Budget baad mein decide karenge. Content kaun dega aur kuch achha sa modern design banana.',
  },
  {
    label: 'Hindi Devanagari (हिन्दी)',
    lang: 'hi',
    text: 'हमें अपने क्लिनिक के लिए एक वेबसाइट और ऑनलाइन बुकिंग सिस्टम बनवाना है। डिलीवरी दिवाली से पहले चाहिए। लगभग ₹50,000 का बजट है। कंटेंट कौन देगा और डिज़ाइन अच्छा सा होना चाहिए।',
  },
  {
    label: 'Mixed (English + Hinglish)',
    lang: 'mixed',
    text: 'Build a React Native fitness mobile app with Apple Health sync. Launch 15 November tak chahiye, approx budget ₹85,000 hai. 2 revision rounds included, client will provide brand assets.',
  },
  {
    label: 'Arabic (Honest Unsupported Disclosure)',
    lang: 'ar',
    text: 'نريد بناء تطبيق جوال للتجارة الإلكترونية مع بوابة دفع وتصميم حديث قبل نهاية الشهر.',
  },
];

export const MultilingualAnalysisView: React.FC<MultilingualAnalysisViewProps> = ({
  rawText,
  sourceLanguage,
  outputLanguage,
  projectType,
  analysis,
  onRawTextChange,
  onSourceLanguageChange,
  onOutputLanguageChange,
  onRunMultilingualAnalysis,
  onApplyAndOpenBrief,
  onLoadPreset,
}) => {
  const [manualOverride, setManualOverride] = useState(false);

  const liveDetection = useMemo(() => detectRequestLanguage(rawText), [rawText]);

  const highlightPieces = useMemo(() => {
    if (!analysis || analysis.originalText !== rawText) return null;
    const ranges = analysis.requirements
      .filter((r) => !r.dismissed && typeof r.start === 'number' && typeof r.end === 'number')
      .map((r) => ({
        id: r.id,
        start: r.start as number,
        end: r.end as number,
        classification:
          r.classification === 'confirmed'
            ? ('confirmed' as const)
            : ('unclear' as const),
        active: false,
      }));
    return buildHighlightPieces(rawText, ranges);
  }, [analysis, rawText]);

  const coverageTone =
    liveDetection.ruleCoverage === 'full'
      ? 'success'
      : liveDetection.ruleCoverage === 'partial'
        ? 'warning'
        : 'danger';

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Languages}
        title="Multilingual Scope Intelligence"
        subtitle="Automatic language and script identification across English, Hindi (Devanagari), Hinglish (Romanized Hindi), and Mixed code-switched requests — with grapheme-safe quote offsets and honest unsupported-script reporting."
        meta={[
          `Detected: ${liveDetection.detectedLanguage.toUpperCase()}`,
          `Confidence: ${Math.round(liveDetection.confidence * 100)}%`,
          `Project pack: ${projectType.replace(/_/g, ' ')}`,
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              leadingIcon={Play}
              disabled={!rawText.trim()}
              onClick={() => onRunMultilingualAnalysis(manualOverride)}
            >
              Run Multilingual Analysis
            </Button>
            {analysis && (
              <Button
                variant="outline"
                size="sm"
                trailingIcon={ArrowRight}
                onClick={onApplyAndOpenBrief}
              >
                Inspect in Brief Workspace
              </Button>
            )}
          </div>
        }
      />

      {/* Live Detection Telemetry */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Detected Language"
          value={liveDetection.detectedLanguage.toUpperCase()}
          sublabel={
            liveDetection.isMixedScript ? 'Multi-script code switching' : 'Single primary script'
          }
          icon={Globe}
          tone="brand"
        />
        <StatCard
          label="Detection Confidence"
          value={`${Math.round(liveDetection.confidence * 100)}%`}
          sublabel={
            liveDetection.uncertainOrAmbiguous
              ? 'Uncertain / short input'
              : 'High deterministic signal'
          }
          icon={ShieldCheck}
          tone={liveDetection.uncertainOrAmbiguous ? 'warning' : 'success'}
        />
        <StatCard
          label="Latin / Devanagari Chars"
          value={`${liveDetection.scriptBreakdown.latinChars} / ${liveDetection.scriptBreakdown.devanagariChars}`}
          sublabel={`Arabic: ${liveDetection.scriptBreakdown.arabicChars} · Other: ${liveDetection.scriptBreakdown.otherScriptChars}`}
          icon={Languages}
          tone="default"
        />
        <StatCard
          label="Deterministic Coverage"
          value={
            liveDetection.ruleCoverage === 'full'
              ? 'Full'
              : liveDetection.ruleCoverage === 'partial'
                ? 'Partial'
                : 'Unsupported'
          }
          sublabel="Honest local capability scope"
          icon={AlertCircle}
          tone={coverageTone}
        />
      </div>

      {/* Input & Language Controls */}
      <Card className="space-y-4">
        <SectionHeader
          title="Multilingual Client Request Input"
          subtitle="Original UTF-8 / NFC / NFD text is preserved verbatim; combining marks and Devanagari nuktas are never broken by offset slices."
          actions={
            <div className="flex flex-wrap gap-1.5">
              {MULTILINGUAL_PRESETS.map((p) => (
                <Button
                  key={p.label}
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setManualOverride(false);
                    onLoadPreset(p.text, p.lang);
                  }}
                >
                  {p.label}
                </Button>
              ))}
            </div>
          }
        />

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <label
              htmlFor="ml-language-select"
              className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1"
            >
              Source Language
            </label>
            <Select
              id="ml-language-select"
              value={sourceLanguage}
              onChange={(e) => onSourceLanguageChange(e.target.value as AnalysisLanguage)}
            >
              {ANALYSIS_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>

          {outputLanguage && onOutputLanguageChange && (
            <div>
              <label
                htmlFor="ml-output-language-select"
                className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1"
              >
                Output Language
              </label>
              <Select
                id="ml-output-language-select"
                value={outputLanguage}
                onChange={(e) => onOutputLanguageChange(e.target.value as SupportedUiLanguage)}
              >
                {UI_LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label} ({opt.nativeLabel})
                  </option>
                ))}
              </Select>
            </div>
          )}

          <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33]">
            <input
              id="ml-manual-override"
              type="checkbox"
              checked={manualOverride}
              onChange={(e) => setManualOverride(e.target.checked)}
              className="rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
            />
            <label
              htmlFor="ml-manual-override"
              className="text-xs font-medium text-[#10243A] dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#22D3EE]" />
              Lock manual override
            </label>
          </div>

          <div className="flex justify-end">
            <Button
              variant="primary"
              size="sm"
              leadingIcon={Play}
              disabled={!rawText.trim()}
              onClick={() => onRunMultilingualAnalysis(manualOverride)}
            >
              Analyse Now
            </Button>
          </div>
        </div>

        <Textarea
          rows={5}
          value={rawText}
          onChange={(e) => onRawTextChange(e.target.value)}
          dir="auto"
          placeholder="Paste English, हिन्दी, Hinglish, or mixed client requirements..."
          aria-label="Multilingual client request"
        />

        <div
          className={`rounded-xl border p-3 text-xs leading-relaxed ${
            liveDetection.ruleCoverage === 'unsupported'
              ? 'border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
              : 'border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33] text-[#10243A] dark:text-slate-200'
          }`}
        >
          <span className="font-semibold">Honest Coverage Disclosure: </span>
          {liveDetection.limitationsNotice}
        </div>
      </Card>

      {/* Extracted Items + Grapheme Offset Inspector + Language-Aware Questions */}
      {analysis && analysis.originalText === rawText && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <Card className="xl:col-span-6 space-y-4">
            <SectionHeader
              title="Verbatim Grapheme-Safe Quote Highlights"
              subtitle="UTF-16 offsets verified directly against the untouched source text."
            />

            <div
              dir="auto"
              className="rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#071A33] p-4 text-sm leading-relaxed text-[#10243A] dark:text-slate-100 whitespace-pre-wrap"
            >
              {highlightPieces
                ? highlightPieces.map((piece, i) =>
                    piece.primaryClassification ? (
                      <mark
                        key={`${piece.start}-${i}`}
                        className={`rounded px-0.5 ${
                          piece.primaryClassification === 'confirmed'
                            ? 'bg-emerald-200/75 dark:bg-emerald-900/60 text-[#10243A] dark:text-emerald-100'
                            : 'bg-amber-200/75 dark:bg-amber-900/60 text-[#10243A] dark:text-amber-100'
                        }`}
                      >
                        {piece.text}
                      </mark>
                    ) : (
                      <React.Fragment key={`${piece.start}-${i}`}>{piece.text}</React.Fragment>
                    )
                  )
                : rawText}
            </div>

            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {analysis.requirements
                .filter((r) => !r.dismissed)
                .map((r) => (
                  <div
                    key={r.id}
                    className="rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] p-3 bg-white dark:bg-[#0B2545] space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Badge
                          tone={
                            r.classification === 'confirmed'
                              ? 'success'
                              : r.classification === 'unclear'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {r.classification}
                        </Badge>
                        <Badge tone="neutral">{r.category}</Badge>
                        {r.originalLanguage && (
                          <Badge tone="info">{r.originalLanguage}</Badge>
                        )}
                      </div>
                      <span className="text-[11px] font-mono text-[#475569] dark:text-slate-400 tabular-nums">
                        {r.start !== null && r.end !== null
                          ? `[${r.start}:${r.end}]`
                          : r.verification}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-[#10243A] dark:text-white">
                      {r.description}
                    </p>
                    {r.quote && (
                      <p dir="auto" className="text-xs text-[#2563EB] dark:text-[#38BDF8]">
                        &ldquo;{r.quote}&rdquo;
                      </p>
                    )}
                    {r.reason && (
                      <p className="text-[11px] text-[#475569] dark:text-slate-400">
                        {r.reason}
                      </p>
                    )}
                  </div>
                ))}
            </div>
          </Card>

          <Card className="xl:col-span-6 space-y-4">
            <SectionHeader
              title="Language-Aware Clarification Questions"
              subtitle="Generated in English, Hindi, or Hinglish matching the detected client phrasing."
            />

            <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-1">
              {analysis.questions.map((q) => (
                <div
                  key={q.id}
                  className="rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F] bg-[#F5F8FD]/70 dark:bg-[#071A33]/70 p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <HelpCircle className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#22D3EE]" />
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
                    </div>
                    <Badge tone="info">{q.language ?? analysis.sourceLanguage}</Badge>
                  </div>
                  <p dir="auto" className="text-xs sm:text-sm font-semibold text-[#10243A] dark:text-white">
                    {q.text}
                  </p>
                  <p className="text-[11px] text-[#475569] dark:text-slate-400">
                    {q.reason}
                  </p>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* Honest Multilingual Capability Matrix */}
      <Card className="space-y-4">
        <SectionHeader
          title="Multilingual Capability Matrix"
          subtitle="BriefReady never claims deterministic support for languages it does not implement."
        />
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] dark:border-[#1E3A5F] text-[#475569] dark:text-slate-400">
                <th className="py-2.5 pr-4 font-semibold">Language / Script</th>
                <th className="py-2.5 pr-4 font-semibold">Deterministic Rules</th>
                <th className="py-2.5 pr-4 font-semibold">Ambiguity Detection</th>
                <th className="py-2.5 pr-4 font-semibold">Clarification Templates</th>
                <th className="py-2.5 font-semibold">Coverage Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]/70 dark:divide-[#1E3A5F]/70">
              {MULTILINGUAL_CAPABILITY_MATRIX.map((row) => (
                <tr key={row.code}>
                  <td className="py-3 pr-4 font-semibold text-[#10243A] dark:text-white whitespace-nowrap">
                    {row.language}
                  </td>
                  <td className="py-3 pr-4">
                    <Badge
                      tone={
                        row.ruleExtraction.startsWith('Full')
                          ? 'success'
                          : row.ruleExtraction.startsWith('Partial')
                            ? 'warning'
                            : 'neutral'
                      }
                    >
                      {row.ruleExtraction}
                    </Badge>
                  </td>
                  <td className="py-3 pr-4 text-[#10243A] dark:text-slate-200">
                    {row.ambiguityDetection}
                  </td>
                  <td className="py-3 pr-4">
                    <span className="inline-flex items-center gap-1 text-[#10243A] dark:text-slate-200">
                      {row.clarificationTemplates === 'Supported' && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                      )}
                      {row.clarificationTemplates}
                    </span>
                  </td>
                  <td className="py-3 text-[#475569] dark:text-slate-300 leading-relaxed">
                    {row.notes}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
