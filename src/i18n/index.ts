import en from './en.json';
import hi from './hi.json';
import ar from './ar.json';
import type { AnalysisLanguage, SupportedUiLanguage } from '../engine/types';

export type Dictionary = typeof en;

const DICTIONARIES: Record<SupportedUiLanguage, Dictionary> = {
  en,
  hi,
  ar,
};

export const UI_LANGUAGE_OPTIONS: Array<{
  code: SupportedUiLanguage;
  label: string;
  nativeLabel: string;
  dir: 'ltr' | 'rtl';
}> = [
  { code: 'en', label: 'English', nativeLabel: 'English', dir: 'ltr' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी', dir: 'ltr' },
  { code: 'ar', label: 'Arabic (RTL)', nativeLabel: 'العربية', dir: 'rtl' },
];

/**
 * Additional languages can be added by adding a single JSON dictionary under src/i18n/
 * and registering the code here. Languages marked as coming later are kept in code
 * metadata rather than showing unimplemented UI placeholders.
 */
export const PLANNED_UI_LANGUAGES = [
  'bn', 'ta', 'te', 'mr', 'gu', 'kn', 'ml', 'pa', 'or', 'ur',
  'es', 'fr', 'de', 'pt', 'zh-CN', 'ja', 'ko', 'id',
] as const;

export const ANALYSIS_LANGUAGE_OPTIONS: Array<{
  code: AnalysisLanguage;
  label: string;
  ruleCoverage: 'full' | 'basic' | 'ai_only';
}> = [
  { code: 'en', label: 'English (Full rules)', ruleCoverage: 'full' },
  { code: 'hi', label: 'Hindi / हिन्दी (Basic rules)', ruleCoverage: 'basic' },
  { code: 'hinglish', label: 'Hinglish / Romanized Hindi (Full rules)', ruleCoverage: 'full' },
  { code: 'mixed', label: 'Mixed English + Hindi / Hinglish (Full rules)', ruleCoverage: 'full' },
  { code: 'ar', label: 'Arabic / العربية (RTL · AI recommended)', ruleCoverage: 'ai_only' },
  { code: 'es', label: 'Spanish / Español (AI recommended)', ruleCoverage: 'ai_only' },
  { code: 'fr', label: 'French / Français (AI recommended)', ruleCoverage: 'ai_only' },
  { code: 'de', label: 'German / Deutsch (AI recommended)', ruleCoverage: 'ai_only' },
  { code: 'bn', label: 'Bengali / বাংলা (AI recommended)', ruleCoverage: 'ai_only' },
  { code: 'ta', label: 'Tamil / தமிழ் (AI recommended)', ruleCoverage: 'ai_only' },
  { code: 'te', label: 'Telugu / తెలుగు (AI recommended)', ruleCoverage: 'ai_only' },
  { code: 'other', label: 'Other / Unsupported script (Verbatim + AI)', ruleCoverage: 'ai_only' },
];

export function getDictionary(lang: SupportedUiLanguage): Dictionary {
  return DICTIONARIES[lang] ?? en;
}

export function getTextDirection(lang: SupportedUiLanguage): 'ltr' | 'rtl' {
  return lang === 'ar' ? 'rtl' : 'ltr';
}
