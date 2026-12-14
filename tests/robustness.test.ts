import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  calculateClarityScore,
  detectRequestLanguage,
  parseConversationInput,
  runRuleBasedAnalysis,
  runScopeGapRadar,
  verifyQuote,
} from '../src/engine';
import {
  getItem,
  getStoredThemeMode,
  getStoredUiLanguage,
  isIntroSkipped,
  removeItem,
  setItem,
} from '../src/utils/safeStorage';
import {
  clearLocalAvatarFallback,
  getLocalAvatarFallback,
  saveLocalAvatarFallback,
} from '../src/firebase/projectStore';

describe('B1. Crash safety (safeStorage & engine null/hostile input safety)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('a) falls back safely when window.localStorage throws or is blocked', () => {
    const throwingStorage = {
      getItem: () => {
        throw new DOMException('Blocked by third-party cookie policy', 'SecurityError');
      },
      setItem: () => {
        throw new DOMException('Quota exceeded or blocked', 'SecurityError');
      },
      removeItem: () => {
        throw new DOMException('Blocked', 'SecurityError');
      },
      clear: () => {},
      key: () => null,
      length: 0,
    };

    vi.stubGlobal('window', { localStorage: throwingStorage });

    expect(() => getItem('briefready_theme')).not.toThrow();
    expect(getItem('briefready_theme')).toBeNull();
    expect(() => setItem('briefready_theme', 'dark')).not.toThrow();
    expect(() => removeItem('briefready_theme')).not.toThrow();

    expect(getStoredThemeMode()).toBe('light');
    expect(getStoredUiLanguage()).toBe('en');
    expect(isIntroSkipped('briefready_intro_skipped_v1')).toBe(false);

    expect(() => saveLocalAvatarFallback('uid_1', 'data:image/png;base64,AAA')).not.toThrow();
    expect(getLocalAvatarFallback('uid_1')).toBeNull();
    expect(() => clearLocalAvatarFallback('uid_1')).not.toThrow();
  });

  it('b) handles null, undefined, numbers, and plain objects gracefully without throwing', () => {
    const oddInputs: unknown[] = [null, undefined, 123, {}];

    for (const odd of oddInputs) {
      expect(() =>
        detectRequestLanguage(odd as Parameters<typeof detectRequestLanguage>[0])
      ).not.toThrow();
      const langRes = detectRequestLanguage(odd as Parameters<typeof detectRequestLanguage>[0]);
      expect(langRes.detectedLanguage).toBe('en');
      expect(langRes.confidence).toBe(0);

      expect(() =>
        parseConversationInput(odd as Parameters<typeof parseConversationInput>[0])
      ).not.toThrow();
      const convRes = parseConversationInput(odd as Parameters<typeof parseConversationInput>[0]);
      expect(convRes.messages).toEqual([]);
      expect(convRes.warnings).toContain('No conversation text provided.');

      expect(() =>
        runScopeGapRadar(
          odd as Parameters<typeof runScopeGapRadar>[0],
          odd as Parameters<typeof runScopeGapRadar>[1],
          odd as Parameters<typeof runScopeGapRadar>[2],
          odd as Parameters<typeof runScopeGapRadar>[3]
        )
      ).not.toThrow();
      const radarRes = runScopeGapRadar(
        odd as Parameters<typeof runScopeGapRadar>[0],
        odd as Parameters<typeof runScopeGapRadar>[1],
        odd as Parameters<typeof runScopeGapRadar>[2],
        odd as Parameters<typeof runScopeGapRadar>[3]
      );
      expect(Array.isArray(radarRes.missingRequirements)).toBe(true);
      expect(radarRes.missingRequirements.length).toBeGreaterThan(0);

      expect(() =>
        calculateClarityScore({
          projectType: odd as Parameters<typeof calculateClarityScore>[0]['projectType'],
          requirements: odd as Parameters<typeof calculateClarityScore>[0]['requirements'],
          questions: odd as Parameters<typeof calculateClarityScore>[0]['questions'],
          naDecisions: odd as Parameters<typeof calculateClarityScore>[0]['naDecisions'],
        })
      ).not.toThrow();
      const clarityRes = calculateClarityScore({
        projectType: odd as Parameters<typeof calculateClarityScore>[0]['projectType'],
        requirements: odd as Parameters<typeof calculateClarityScore>[0]['requirements'],
        questions: odd as Parameters<typeof calculateClarityScore>[0]['questions'],
        naDecisions: odd as Parameters<typeof calculateClarityScore>[0]['naDecisions'],
      });
      expect(clarityRes.settledCount).toBe(0);
      expect(clarityRes.applicableCount).toBeGreaterThan(0);
    }

    expect(() =>
      calculateClarityScore(null as unknown as Parameters<typeof calculateClarityScore>[0])
    ).not.toThrow();
  });

  it('c) runs runRuleBasedAnalysis and verifyQuote under 300ms on hostile and edge-case inputs', () => {
    const hostileInputs: Array<{ label: string; text: string }> = [
      { label: 'empty', text: '' },
      { label: 'whitespace', text: '   ' },
      { label: 'emoji-only', text: '🚀✨🎨💻📱🔥✅' },
      { label: 'lone surrogate', text: 'abc\uD83D def' },
      { label: 'xss html + deliverable', text: '<script>alert(1)</script> Build a website' },
      { label: '8000 a chars', text: 'a'.repeat(8000) },
      { label: '8000 dollar signs', text: '$'.repeat(8000) },
    ];

    for (const item of hostileInputs) {
      const startRule = performance.now();
      const ruleRes = runRuleBasedAnalysis(item.text, 'website', 'en');
      const ruleMs = performance.now() - startRule;
      expect(ruleMs).toBeLessThan(300);
      expect(Array.isArray(ruleRes.requirements)).toBe(true);

      const startVerify = performance.now();
      const verifyRes = verifyQuote(item.text, item.text.slice(0, 64));
      const verifyMs = performance.now() - startVerify;
      expect(verifyMs).toBeLessThan(300);
      expect(['verified', 'needs_review', 'unverified']).toContain(verifyRes.status);
    }
  });
});

describe('B4 Trust Self-Test Suite', () => {
  it('contains at least 30 real test cases and passes 100% deterministically', async () => {
    const { SELF_TEST_CASES, runSelfTestSuite } = await import('../src/engine/selfTestCases.ts');
    expect(SELF_TEST_CASES.length).toBeGreaterThanOrEqual(30);
    const report = runSelfTestSuite();
    expect(report.totalCount).toBe(SELF_TEST_CASES.length);
    if (report.failedCount > 0) {
      const failures = report.results
        .filter((r) => !r.passed)
        .map((r) => `${r.id}: ${r.actualSummary}`)
        .join('\n');
      throw new Error(`Self-test failures:\n${failures}`);
    }
    expect(report.passedCount).toBe(report.totalCount);
  });
});

