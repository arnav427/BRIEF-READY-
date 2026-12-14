import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { signOut } from 'firebase/auth';
import { MotionConfig } from 'motion/react';
import { AlertCircle } from 'lucide-react';
import { AI_CONFIG } from './config/ai';
import {
  assessChangeImpact,
  buildActiveRisks,
  buildApprovalSnapshot,
  buildProjectSyncFingerprint,
  calculateClarityScore,
  convertThreadDecisionsToRequirements,
  createChangeRequestRecord,
  createInitialScopeVersion,
  createNextScopeVersion,
  detectScopeDrift,
  evaluateProjectReadiness,
  generateReviewToken,
  getLatestScopeVersion,
  mergeVerifiedAiResults,
  mergeVerifiedScopeDriftAiResults,
  portableProjectToAnalysisState,
  resolveCloudSyncInfo,
  resolveScopeDriftBaseline,
  runLocalAnalysisAsync,
  runLocalAnalysisPipeline,
  sha256HexSync,
  type ActorType,
  type AnalysisLanguage,
  type AnalysisState,
  type BriefSectionItem,
  type BriefSections,
  type Category,
  type ChangeLogEntry,
  type ChangeRequestRecord,
  type Classification,
  type ConversationThread,
  type CoreDecision,
  type DecisionEventType,
  type PortableProjectData,
  type Priority,
  type ProjectDecisionEvent,
  type ProjectStatus,
  type ProjectType,
  type Requirement,
  type ReviewRequestRecord,
  type SavedProject,
  type ScopeChangeRecord,
  type ScopeDriftClassification,
  type ScopeDriftDecision,
  type ScopeVersion,
  type SupportedUiLanguage,
} from './engine/core';
import { auth, getOptionalAppCheckToken } from './firebase/firebase';
import {
  approveChangeRequestAtomically,
  commitImmutableScopeVersionTransaction,
  createChangeRequestReviewLink,
  createPublicReviewLink,
  createSavedProject,
  deleteReviewLinkByHash,
  fetchReviewLinkStatus,
  listProjectChangeRequests,
  listProjectDecisionHistory,
  listProjectHistory,
  listProjectScopeVersions,
  loadSavedProjectById,
  rejectChangeRequestTransaction,
  renameOrUpdateProjectStatus,
  revokePublicReviewLink,
  saveChangeRequestDoc,
  saveConversationThreadDoc,
  saveUserProfile,
  updateSavedProject,
} from './firebase/projectStore';
import { getDictionary, getTextDirection } from './i18n';
import {
  getStoredThemeMode,
  getStoredUiLanguage,
  isIntroSkipped,
  setItem as safeSetStorageItem,
} from './utils/safeStorage';
import {
  buildWorkspaceNotifications,
  extractPublicReviewRequest,
  makeDecisionEvent,
  makeLogEntry,
  markReapprovalIfNeeded,
  recalculateAnalysis,
} from './utils/analysisStateHelpers';
import {
  getStoredSidebarTheme,
  resolveNavigationTarget,
  setStoredSidebarTheme,
  type SidebarThemeMode,
} from './config/navigation';
import {
  AppShell,
  type PrivacyAnchorSection,
  type WorkspacePageId,
} from './components/AppShell';
import { AuthModal, OnboardingModal } from './components/AuthModal';
import { BrandLoadingScreen } from './components/BrandMark';
import { AiConsentModal, SaveProjectModal } from './components/ConsentAndSaveModals';
import { type ReplyFocusSeed } from './components/OfficialReplyComposer';
import { EXAMPLE_REQUESTS } from './components/OriginalRequestPanel';
import { type ThemeMode } from './components/PrivacySettingsView';
import { type ReviewTabId } from './components/ReviewPanel';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';
import { WorkspacePageRenderer } from './components/WorkspacePageRenderer';
import { useAuthAndProfile } from './hooks/useAuthAndProfile';
import { useGlobalHotkeys } from './hooks/useGlobalHotkeys';

const CinematicIntroExperience = lazy(() =>
  import('./components/intro').then((m) => ({ default: m.CinematicIntroExperience }))
);
const PublicClientReviewView = lazy(() =>
  import('./components/PublicClientReviewView').then((m) => ({
    default: m.PublicClientReviewView,
  }))
);
const HelpDocsModal = lazy(() =>
  import('./components/HelpDocsModal').then((m) => ({ default: m.HelpDocsModal }))
);
const ReadinessReportModal = lazy(() =>
  import('./components/ReadinessReportModal').then((m) => ({ default: m.ReadinessReportModal }))
);

const INTRO_SKIPPED_STORAGE_KEY = 'briefready_intro_skipped';

export default function App() {
  const reviewRoute = extractPublicReviewRequest();
  if (reviewRoute?.present) {
    return (
      <MotionConfig reducedMotion="user">
        <Suspense fallback={<BrandLoadingScreen />}>
          <PublicClientReviewView token={reviewRoute.token} />
        </Suspense>
      </MotionConfig>
    );
  }
  return <WorkspaceApp />;
}

function WorkspaceApp() {
  // Navigation, Theme, Language & Modals
  const [activeView, setActiveView] = useState<WorkspacePageId>('overview');
  const [mobilePane, setMobilePane] = useState<'input' | 'review'>('input');
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredThemeMode());
  const [sidebarTheme, setSidebarTheme] = useState<SidebarThemeMode>(() => getStoredSidebarTheme());
  const [uiLanguage, setUiLanguage] = useState<SupportedUiLanguage>(() => getStoredUiLanguage());

  // Modals & UI Shell State
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showIntro, setShowIntro] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return !isIntroSkipped(INTRO_SKIPPED_STORAGE_KEY);
  });
  const [introReplayReveal, setIntroReplayReveal] = useState(true);
  const [showHelpDocs, setShowHelpDocs] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchFocusNonce, setSearchFocusNonce] = useState(0);
  const [inputFocusNonce, setInputFocusNonce] = useState(0);
  const [escapeNonce, setEscapeNonce] = useState(0);
  const [goChordActive, setGoChordActive] = useState(false);

  // Active Analysis State (kept in browser memory until user explicitly saves)
  const [rawText, setRawText] = useState('');
  const [projectType, setProjectType] = useState<ProjectType>('website');
  const [sourceLanguage, setSourceLanguage] = useState<AnalysisLanguage>('en');
  const [outputLanguage, setOutputLanguage] = useState<SupportedUiLanguage>('en');
  const [enhanceWithAi, setEnhanceWithAi] = useState(false);
  const [isExampleLoaded, setIsExampleLoaded] = useState(false);
  const [isEditingOriginal, setIsEditingOriginal] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisState | null>(null);
  const [selectedRequirementId, setSelectedRequirementId] = useState<string | null>(null);

  // Cross-view deep-link triggers
  const [privacyAnchor, setPrivacyAnchor] = useState<{
    section: PrivacyAnchorSection;
    nonce: number;
  } | null>(null);
  const [reviewTabRequest, setReviewTabRequest] = useState<{
    tab: ReviewTabId;
    nonce: number;
  } | null>(null);
  const [reviewReplySeed, setReviewReplySeed] = useState<ReplyFocusSeed | null>(null);

  // Active Saved Project Metadata (null when in Temporary Analysis mode)
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeProjectTitle, setActiveProjectTitle] = useState('');
  const [activeProjectStatus, setActiveProjectStatus] = useState<ProjectStatus>('draft');
  const [activeProjectVersion, setActiveProjectVersion] = useState(1);
  const [lastSyncedFingerprint, setLastSyncedFingerprint] = useState<string | null>(null);
  const [persistedHistoryEvents, setPersistedHistoryEvents] = useState<ProjectDecisionEvent[]>([]);
  const [pendingDecisionEvents, setPendingDecisionEvents] = useState<ProjectDecisionEvent[]>([]);

  // Scope Drift & Readiness Preview State
  const [scopeDriftMessage, setScopeDriftMessage] = useState('');
  const [scopeDriftAiLoading, setScopeDriftAiLoading] = useState(false);
  const [scopeDriftAiNotice, setScopeDriftAiNotice] = useState<string | null>(null);
  const [readinessModalOpen, setReadinessModalOpen] = useState(false);

  // Modals & Async feedback
  const [showAiConsent, setShowAiConsent] = useState(false);
  const [localAnalysing, setLocalAnalysing] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiBudgetNotice, setAiBudgetNotice] = useState<string | null>(null);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [savingProject, setSavingProject] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [projectUrlLoading, setProjectUrlLoading] = useState(false);
  const [projectUrlError, setProjectUrlError] = useState<string | null>(null);

  // Single-flight operation lock prevents duplicate submissions from rapid double-clicks
  const inFlightOpsRef = useRef<Set<string>>(new Set());
  const aiAbortControllerRef = useRef<AbortController | null>(null);
  const scopeDriftAbortControllerRef = useRef<AbortController | null>(null);
  const runSingleFlight = useCallback(
    async <T,>(opKey: string, fn: () => Promise<T>): Promise<T | undefined> => {
      if (inFlightOpsRef.current.has(opKey)) return undefined;
      inFlightOpsRef.current.add(opKey);
      try {
        return await fn();
      } finally {
        inFlightOpsRef.current.delete(opKey);
      }
    },
    []
  );

  const initialRequestedProjectRef = useRef<string | null>(
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('project')?.trim() || null
      : null
  );
  const handledUrlProjectKeyRef = useRef<string | null>(null);
  const prevAuthUidRef = useRef<string | null | undefined>(undefined);

  const syncProjectUrlParam = useCallback((projectId: string | null) => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (projectId) {
        url.searchParams.set('project', projectId);
      } else {
        url.searchParams.delete('project');
      }
      window.history.replaceState(null, '', url.toString());
    } catch {
      // Ignore history API restrictions in embedded sandboxes
    }
  }, []);

  const dict = getDictionary(uiLanguage);

  const applyProfilePreferences = useCallback(
    (prefs: { preferredLanguage: SupportedUiLanguage; defaultProjectType: ProjectType }) => {
      setUiLanguage(prefs.preferredLanguage);
      setProjectType(prefs.defaultProjectType);
    },
    []
  );

  const {
    user,
    authReady,
    profile,
    setProfile,
    avatarUrl,
    setAvatarUrl,
    showOnboarding,
    setShowOnboarding,
    projects,
    setProjects,
    projectsLoading,
    refreshProjects,
  } = useAuthAndProfile({
    initialUiLanguage: uiLanguage,
    initialProjectType: projectType,
    onApplyProfilePreferences: applyProfilePreferences,
  });

  const handleCancelAiAssist = useCallback(() => {
    if (aiAbortControllerRef.current) {
      aiAbortControllerRef.current.abort();
      aiAbortControllerRef.current = null;
    }
    setAiLoading(false);
    setShowAiConsent(false);
  }, []);

  const handleCancelScopeDriftAi = useCallback(() => {
    if (scopeDriftAbortControllerRef.current) {
      scopeDriftAbortControllerRef.current.abort();
      scopeDriftAbortControllerRef.current = null;
    }
    setScopeDriftAiLoading(false);
  }, []);

  // Cancel active AI requests if the user leaves the relevant workspace view or unmounts
  useEffect(() => {
    if (activeView !== 'analyse' && aiAbortControllerRef.current) {
      aiAbortControllerRef.current.abort();
      aiAbortControllerRef.current = null;
      setAiLoading(false);
      setShowAiConsent(false);
    }
    if (activeView !== 'scope_drift' && scopeDriftAbortControllerRef.current) {
      scopeDriftAbortControllerRef.current.abort();
      scopeDriftAbortControllerRef.current = null;
      setScopeDriftAiLoading(false);
    }
  }, [activeView]);

  useEffect(() => {
    return () => {
      aiAbortControllerRef.current?.abort();
      scopeDriftAbortControllerRef.current?.abort();
    };
  }, []);

  const resetAllWorkspaceState = useCallback(
    (clearUrl = true) => {
      aiAbortControllerRef.current?.abort();
      aiAbortControllerRef.current = null;
      scopeDriftAbortControllerRef.current?.abort();
      scopeDriftAbortControllerRef.current = null;
      setAiLoading(false);
      setScopeDriftAiLoading(false);
      setRawText('');
      setAnalysis(null);
      setSelectedRequirementId(null);
      setValidationError(null);
      setAiError(null);
      setAiBudgetNotice(null);
      setScopeDriftAiNotice(null);
      setIsExampleLoaded(false);
      setIsEditingOriginal(false);
      setEnhanceWithAi(false);
      setActiveProjectId(null);
      setActiveProjectTitle('');
      setActiveProjectStatus('draft');
      setActiveProjectVersion(1);
      setLastSyncedFingerprint(null);
      setPersistedHistoryEvents([]);
      setPendingDecisionEvents([]);
      setScopeDriftMessage('');
      setShowSaveModal(false);
      setShowAiConsent(false);
      setSaveError(null);
      setProjectUrlError(null);
      setMobilePane('input');
      if (clearUrl) {
        syncProjectUrlParam(null);
      }
    },
    [syncProjectUrlParam]
  );

  // Strict account isolation: wipe active workspace whenever signed-in UID changes or signs out
  useEffect(() => {
    if (!authReady) return;
    const currentUid = user?.uid ?? null;
    if (prevAuthUidRef.current !== undefined && prevAuthUidRef.current !== currentUid) {
      resetAllWorkspaceState(true);
      handledUrlProjectKeyRef.current = null;
      initialRequestedProjectRef.current = null;
    }
    prevAuthUidRef.current = currentUid;
  }, [authReady, user?.uid, resetAllWorkspaceState]);

  // Apply light/dark class on <html>
  useEffect(() => {
    safeSetStorageItem('briefready_theme', themeMode);
    const applyTheme = () => {
      const prefersDark =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      const shouldBeDark = themeMode === 'dark' || (themeMode === 'system' && prefersDark);
      document.documentElement.classList.toggle('dark', shouldBeDark);
    };
    applyTheme();
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => {
      if (themeMode === 'system') applyTheme();
    };
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [themeMode]);

  // Apply sidebar theme attribute on <html>
  useEffect(() => {
    setStoredSidebarTheme(sidebarTheme);
    document.documentElement.setAttribute('data-sidebar-theme', sidebarTheme);
  }, [sidebarTheme]);

  // Apply language & RTL direction
  useEffect(() => {
    safeSetStorageItem('briefready_lang', uiLanguage);
    document.documentElement.lang = uiLanguage;
    document.documentElement.dir = getTextDirection(uiLanguage);
  }, [uiLanguage]);

  const showToast = (msg: string) => {
    setBannerMessage(msg);
    setTimeout(() => setBannerMessage((prev) => (prev === msg ? null : prev)), 4000);
  };

  // Run local browser-first analysis (zero network calls)
  const executeLocalAnalysis = useCallback(
    async (manualLanguageOverride = false): Promise<AnalysisState | null> => {
      if (inFlightOpsRef.current.has('local_analysis')) return null;
      setValidationError(null);
      setAiError(null);

      const trimmed = rawText.trim();
      if (!trimmed) {
        setValidationError(dict.input.emptyError);
        setInputFocusNonce((n) => n + 1);
        return null;
      }
      if (rawText.length > AI_CONFIG.maxInputChars) {
        setValidationError(dict.input.tooLongError);
        setInputFocusNonce((n) => n + 1);
        return null;
      }

      inFlightOpsRef.current.add('local_analysis');
      setLocalAnalysing(true);
      const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      try {
        const result = await runLocalAnalysisAsync({
          originalText: rawText,
          projectType,
          sourceLanguage,
          outputLanguage,
          manualLanguageOverride,
          previousState: analysis ?? undefined,
        });
        const endMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const durationMs = Math.max(0, Math.round((endMs - startMs) * 10) / 10);

        const analyseEvent = makeDecisionEvent(
          activeProjectId,
          'request_analysed',
          'system',
          result.isUnanalysable
            ? 'Input flagged as unanalysable — no requirements extracted'
            : `Ran deterministic scope verification (${result.requirements.filter((r) => !r.dismissed && r.classification === 'confirmed').length} confirmed, ${result.questions.filter((q) => q.status === 'open').length} open questions)`
        );
        const enrichedResult: AnalysisState = {
          ...result,
          analysisDurationMs: durationMs,
          manualEstimateMinutes: analysis?.manualEstimateMinutes ?? null,
          scopeChanges: analysis?.scopeChanges,
          scopeDriftDraftMessage: analysis?.scopeDriftDraftMessage,
          approvalSnapshots: analysis?.approvalSnapshots,
          reviewRequests: analysis?.reviewRequests,
          scopeVersions: analysis?.scopeVersions,
          changeRequests: analysis?.changeRequests,
          activeApprovedVersion: analysis?.activeApprovedVersion,
          conversationThread: analysis?.conversationThread,
          decisionEvents: [...(analysis?.decisionEvents ?? []), analyseEvent],
        };

        setAnalysis(enrichedResult);
        setPendingDecisionEvents((prev) => [...prev, analyseEvent]);
        setIsEditingOriginal(false);
        setMobilePane('review');
        return enrichedResult;
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Analysis took too long and was stopped. Try splitting a very long request into smaller parts.';
        setValidationError(message);
        return null;
      } finally {
        inFlightOpsRef.current.delete('local_analysis');
        setLocalAnalysing(false);
      }
    },
    [rawText, projectType, sourceLanguage, outputLanguage, analysis, activeProjectId, dict]
  );

  const handleManualEstimateChange = useCallback((minutes: number | null) => {
    setAnalysis((prev) =>
      prev
        ? {
            ...prev,
            manualEstimateMinutes: minutes,
          }
        : prev
    );
  }, []);

  const handleAnalyseClick = async () => {
    const localResult = await executeLocalAnalysis();
    if (!localResult) return;

    if (enhanceWithAi) {
      if (!user) {
        return;
      }
      setShowAiConsent(true);
    }
  };

  // Opt-in server-side Gemini AI Assist after explicit user consent
  const handleConfirmSendToAi = async () => {
    await runSingleFlight('ai_assist', async () => {
      const baseState = analysis ?? (await executeLocalAnalysis());
      if (!baseState) return;
      if (!user) {
        setShowAiConsent(false);
        return;
      }

      const controller = new AbortController();
      aiAbortControllerRef.current?.abort();
      aiAbortControllerRef.current = controller;

      setAiLoading(true);
      setAiError(null);
      setAiBudgetNotice(null);

      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        try {
          const idToken = await user.getIdToken();
          headers['Authorization'] = `Bearer ${idToken}`;
        } catch {
          // Proceed without token; server will reject cleanly with 401 SIGN_IN_REQUIRED
        }
        const appCheckToken = await getOptionalAppCheckToken();
        if (appCheckToken) {
          headers['X-Firebase-AppCheck'] = appCheckToken;
        }

        const response = await fetch('/api/ai-assist', {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            text: baseState.originalText,
            projectType: baseState.projectType,
            sourceLanguage: baseState.sourceLanguage,
            outputLanguage: baseState.outputLanguage,
            consentConfirmed: true,
          }),
        });

        const json = await response.json().catch(() => null);
        if (!response.ok || !json || !json.ok) {
          if (json?.code === 'AI_CANCELLED') {
            showToast('AI enhancement cancelled. Deterministic results are preserved.');
            return;
          }
          if (response.status === 413) {
            setAiError(
              json?.message ||
                'The request exceeded the maximum size accepted by the server. Deterministic results remain ready.'
            );
            return;
          }
          if (json?.code === 'AI_BUDGET_REACHED') {
            setAiBudgetNotice(
              json?.message || 'AI assistance is paused for today. The rule-based analysis still works.'
            );
            return;
          }
          if (response.status === 401 && json?.code === 'SIGN_IN_REQUIRED') {
            showToast(
              json?.message || 'Sign in to use AI assistance. The rule-based analysis works without an account.'
            );
            return;
          }
          const msg =
            json?.message ||
            'AI enhancement is temporarily unavailable. Deterministic results are preserved.';
          const nextStep =
            json?.nextStep ||
            'Your browser-based deterministic results remain intact and ready to edit.';
          setAiError(msg === nextStep || msg.includes('Deterministic') ? msg : `${msg} ${nextStep}`);
          return;
        }

        const merged = mergeVerifiedAiResults(baseState, {
          requirements: json.data.requirements,
          questions: json.data.questions,
          contradictions: json.data.contradictions,
        });

        const aiEvent = makeDecisionEvent(
          activeProjectId,
          'request_analysed',
          'ai_assistant',
          `Verified optional AI assist (${json.data.requirements.length} candidate items checked against source quotes)`
        );
        setAnalysis({
          ...merged,
          decisionEvents: [...(merged.decisionEvents ?? []), aiEvent],
        });
        setPendingDecisionEvents((prev) => [...prev, aiEvent]);
        showToast(
          `AI assist verified and merged (${json.data.requirements.length} items checked against original quotes).`
        );
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
          showToast('AI enhancement cancelled. Deterministic results are preserved.');
          return;
        }
        setAiError(
          'AI enhancement is temporarily unavailable due to a network error. Your browser-based deterministic results remain intact.'
        );
      } finally {
        if (aiAbortControllerRef.current === controller) {
          aiAbortControllerRef.current = null;
        }
        setAiLoading(false);
        setShowAiConsent(false);
        setEnhanceWithAi(false);
      }
    });
  };

  const handleClear = () => {
    resetAllWorkspaceState(true);
  };

  const handleLoadExample = (key: keyof typeof EXAMPLE_REQUESTS) => {
    const ex = EXAMPLE_REQUESTS[key];
    setRawText(ex.text);
    setProjectType(ex.projectType);
    setSourceLanguage(ex.sourceLanguage);
    setIsExampleLoaded(true);
    setIsEditingOriginal(false);
    setAnalysis(null);
    setSelectedRequirementId(null);
    setValidationError(null);
    setAiError(null);
    setEnhanceWithAi(false);
    setActiveProjectId(null);
    setActiveProjectTitle('');
    setLastSyncedFingerprint(null);
  };

  const handleLoadSampleAndOpen = () => {
    const ex = EXAMPLE_REQUESTS.enBakery;
    setRawText(ex.text);
    setProjectType(ex.projectType);
    setSourceLanguage(ex.sourceLanguage);
    setIsExampleLoaded(true);
    setIsEditingOriginal(false);
    setValidationError(null);
    setAiError(null);
    setEnhanceWithAi(false);
    setActiveProjectId(null);
    setActiveProjectTitle('');
    setLastSyncedFingerprint(null);
    setSelectedRequirementId(null);

    const result = runLocalAnalysisPipeline({
      originalText: ex.text,
      projectType: ex.projectType,
      sourceLanguage: ex.sourceLanguage,
      outputLanguage,
    });
    setAnalysis(result);
    setReviewTabRequest({ tab: 'review', nonce: Date.now() });
    setActiveView('analyse');
    setMobilePane('review');
  };

  // Requirement & Question refinement mutations (recorded in Change Log & Unified Decision Timeline)
  const handleApproveNeedsReview = (reqId: string) => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'requirement_verified',
      'user',
      'Approved approximate quote match into confirmed scope',
      { relatedRequirementId: reqId, previousValue: 'needs_review', newValue: 'confirmed' }
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      const target = prev.requirements.find((r) => r.id === reqId);
      if (!target) return prev;
      const nextReqs = prev.requirements.map((r) =>
        r.id === reqId
          ? {
              ...r,
              classification: 'confirmed' as const,
              userApproved: true,
              quote: r.matchedSourceSnippet ?? r.quote,
            }
          : r
      );
      const nextQs = prev.questions.map((q) =>
        q.relatedRequirementId === reqId && q.status === 'open'
          ? { ...q, status: 'answered' as const, answer: 'Approved from approximate match review.' }
          : q
      );
      return recalculateAnalysis(
        {
          ...prev,
          requirements: nextReqs,
          questions: nextQs,
          reviewRequests: markReapprovalIfNeeded(prev.reviewRequests),
          decisionEvents: [
            ...(prev.decisionEvents ?? []),
            { ...ev, description: `Approved approximate match: ${target.description}` },
          ],
          changeLog: [
            ...prev.changeLog,
            makeLogEntry('Approved approximate quote', target.description, 'needs_review', 'confirmed'),
          ],
        },
        'Approved approximate quote'
      );
    });
  };

  const handleUpdateRequirement = (
    reqId: string,
    updates: Partial<Pick<Requirement, 'description' | 'classification' | 'dismissed'>>
  ) => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'requirement_edited',
      'user',
      `Updated requirement ${reqId}`,
      { relatedRequirementId: reqId }
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      const target = prev.requirements.find((r) => r.id === reqId);
      if (!target) return prev;

      const nextReqs = prev.requirements.map((r) =>
        r.id === reqId
          ? {
              ...r,
              ...updates,
              userApproved:
                updates.description !== undefined || updates.classification === 'confirmed'
                  ? true
                  : r.userApproved,
            }
          : r
      );

      const nextQs =
        updates.dismissed !== undefined
          ? prev.questions.map((q) =>
              q.relatedRequirementId === reqId
                ? { ...q, status: updates.dismissed ? ('dismissed' as const) : ('open' as const) }
                : q
            )
          : prev.questions;

      const field =
        updates.description !== undefined
          ? 'description'
          : updates.classification !== undefined
            ? 'classification'
            : 'dismissed';
      const oldVal = String(target[field as keyof Requirement] ?? '');
      const newVal = String(updates[field as keyof typeof updates] ?? '');

      return recalculateAnalysis(
        {
          ...prev,
          requirements: nextReqs,
          questions: nextQs,
          reviewRequests: markReapprovalIfNeeded(prev.reviewRequests),
          decisionEvents: [
            ...(prev.decisionEvents ?? []),
            {
              ...ev,
              description: `Edited ${field} on "${target.description.slice(0, 64)}" (${oldVal} -> ${newVal})`,
              previousValue: oldVal,
              newValue: newVal,
            },
          ],
          changeLog: [...prev.changeLog, makeLogEntry('Edited requirement', field, oldVal, newVal)],
        },
        updates.classification ? `Changed status to ${updates.classification}` : undefined
      );
    });
  };

  const handleDeleteRequirement = (reqId: string) => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'requirement_edited',
      'user',
      `Removed requirement ${reqId}`,
      { relatedRequirementId: reqId, newValue: '(removed)' }
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      const target = prev.requirements.find((r) => r.id === reqId);
      if (!target) return prev;
      return recalculateAnalysis(
        {
          ...prev,
          requirements: prev.requirements.filter((r) => r.id !== reqId),
          questions: prev.questions.filter((q) => q.relatedRequirementId !== reqId),
          reviewRequests: markReapprovalIfNeeded(prev.reviewRequests),
          decisionEvents: [
            ...(prev.decisionEvents ?? []),
            {
              ...ev,
              description: `Removed requirement: ${target.description}`,
              previousValue: target.description,
            },
          ],
          changeLog: [
            ...prev.changeLog,
            makeLogEntry('Deleted requirement', target.id, target.description, '(removed)'),
          ],
        },
        'Removed requirement'
      );
    });
  };

  const handleAddManualRequirement = (params: {
    description: string;
    category: Category;
    classification: Classification;
  }) => {
    const id = `usr_${Date.now().toString(36)}`;
    const ev = makeDecisionEvent(
      activeProjectId,
      'requirement_added',
      'user',
      `Added manual ${params.category} requirement: ${params.description}`,
      { relatedRequirementId: id, newValue: params.description }
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      const coreMap: Record<Category, CoreDecision> = {
        deliverable: 'scope',
        constraint: 'scope',
        feature: 'features',
        functional: 'features',
        non_functional: 'features',
        responsibility: 'content_owner',
        content_ownership: 'content_owner',
        deadline: 'deadline',
        budget: 'budget',
        platform: 'platform',
        integration: 'integrations',
        revision: 'acceptance',
        acceptance: 'acceptance',
      };
      const newReq: Requirement = {
        id,
        description: params.description,
        category: params.category,
        classification: params.classification,
        quote: null,
        start: null,
        end: null,
        verification: 'not_applicable',
        userApproved: params.classification === 'confirmed',
        source: 'user',
        coreDecision: coreMap[params.category],
      };
      return recalculateAnalysis(
        {
          ...prev,
          requirements: [newReq, ...prev.requirements],
          reviewRequests: markReapprovalIfNeeded(prev.reviewRequests),
          decisionEvents: [...(prev.decisionEvents ?? []), ev],
          changeLog: [
            ...prev.changeLog,
            makeLogEntry('Added manual item', params.category, '(none)', params.description),
          ],
        },
        'Added manual requirement'
      );
    });
  };

  const handleAnswerQuestion = (questionId: string, answer: string) => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'question_answered',
      'user',
      `Answered clarification question: ${answer}`,
      { previousValue: 'open', newValue: answer }
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      const targetQ = prev.questions.find((q) => q.id === questionId);
      if (!targetQ) return prev;

      const nextQs = prev.questions.map((q) =>
        q.id === questionId ? { ...q, status: 'answered' as const, answer } : q
      );

      let nextReqs = prev.requirements;
      if (targetQ.relatedRequirementId) {
        nextReqs = prev.requirements.map((r) =>
          r.id === targetQ.relatedRequirementId
            ? {
                ...r,
                description: `${r.description.replace(/^Missing:\s*not stated by the client\s*—\s*/i, '')}: ${answer}`,
                classification: 'confirmed' as const,
                userApproved: true,
                source: 'user' as const,
              }
            : r
        );
      } else {
        nextReqs = [
          ...prev.requirements,
          {
            id: `ans_${Date.now().toString(36)}`,
            description: `${targetQ.text} — ${answer}`,
            category: 'functional',
            classification: 'confirmed',
            quote: null,
            start: null,
            end: null,
            verification: 'not_applicable',
            userApproved: true,
            source: 'user',
            coreDecision: targetQ.coreDecision,
            questionId: targetQ.id,
          },
        ];
      }

      return recalculateAnalysis(
        {
          ...prev,
          requirements: nextReqs,
          questions: nextQs,
          reviewRequests: markReapprovalIfNeeded(prev.reviewRequests),
          decisionEvents: [
            ...(prev.decisionEvents ?? []),
            {
              ...ev,
              description: `Resolved "${targetQ.text.slice(0, 60)}" -> ${answer}`,
              relatedRequirementId: targetQ.relatedRequirementId ?? null,
            },
          ],
          changeLog: [
            ...prev.changeLog,
            makeLogEntry('Approved client answer', targetQ.text.slice(0, 60), 'open', answer),
          ],
        },
        'Answered clarification'
      );
    });
  };

  const handleUpdateQuestion = (questionId: string, text: string) => {
    setAnalysis((prev) => {
      if (!prev) return prev;
      const target = prev.questions.find((q) => q.id === questionId);
      if (!target) return prev;
      return {
        ...prev,
        questions: prev.questions.map((q) => (q.id === questionId ? { ...q, text } : q)),
        changeLog: [...prev.changeLog, makeLogEntry('Edited question', questionId, target.text, text)],
      };
    });
  };

  const handleRegenerateQuestion = (questionId: string) => {
    setAnalysis((prev) => {
      if (!prev) return prev;
      const target = prev.questions.find((q) => q.id === questionId);
      if (!target || !target.defaultTemplate) return prev;
      return {
        ...prev,
        questions: prev.questions.map((q) =>
          q.id === questionId ? { ...q, text: target.defaultTemplate! } : q
        ),
        changeLog: [
          ...prev.changeLog,
          makeLogEntry('Regenerated question', questionId, target.text, target.defaultTemplate),
        ],
      };
    });
  };

  const handleDismissOrDeleteQuestion = (
    questionId: string,
    mode: 'dismiss' | 'delete' | 'reopen',
    reason?: string
  ) => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'question_answered',
      'user',
      mode === 'dismiss'
        ? `Dismissed question${reason ? `: ${reason}` : ''}`
        : mode === 'reopen'
          ? 'Reopened clarification question'
          : 'Removed clarification question',
      { newValue: reason || mode }
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      const target = prev.questions.find((q) => q.id === questionId);
      if (!target) return prev;
      const nextQs =
        mode === 'delete'
          ? prev.questions.filter((q) => q.id !== questionId)
          : prev.questions.map((q) =>
              q.id === questionId
                ? {
                    ...q,
                    status: mode === 'dismiss' ? ('dismissed' as const) : ('open' as const),
                    dismissReason: mode === 'dismiss' ? reason : undefined,
                  }
                : q
            );
      const nextReqs =
        mode === 'dismiss' && target.relatedRequirementId
          ? prev.requirements.map((r) =>
              r.id === target.relatedRequirementId && r.classification === 'missing'
                ? { ...r, dismissed: true }
                : r
            )
          : mode === 'reopen' && target.relatedRequirementId
            ? prev.requirements.map((r) =>
                r.id === target.relatedRequirementId ? { ...r, dismissed: false } : r
              )
            : prev.requirements;

      return recalculateAnalysis(
        {
          ...prev,
          requirements: nextReqs,
          questions: nextQs,
          decisionEvents: [...(prev.decisionEvents ?? []), ev],
          changeLog: [
            ...prev.changeLog,
            makeLogEntry(`Question ${mode}`, questionId, target.status, reason || mode),
          ],
        },
        `Question ${mode}`
      );
    });
  };

  const handleAddCustomQuestion = (params: {
    text: string;
    priority: Priority;
    reason: string;
  }) => {
    setAnalysis((prev) => {
      if (!prev) return prev;
      const newQ = {
        id: `q_usr_${Date.now().toString(36)}`,
        text: params.text,
        priority: params.priority,
        relatedRequirementId: null,
        reason: params.reason,
        expectedAnswer: 'free_text' as const,
        status: 'open' as const,
        source: 'user' as const,
      };
      return recalculateAnalysis({
        ...prev,
        questions: [newQ, ...prev.questions],
        changeLog: [
          ...prev.changeLog,
          makeLogEntry('Added custom question', params.priority, '(none)', params.text),
        ],
      });
    });
  };

  const handleToggleNaDecision = (decision: CoreDecision) => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'decision_na',
      'user',
      `Toggled Not Applicable for ${decision}`
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      const exists = prev.naDecisions.includes(decision);
      const nextNa = exists
        ? prev.naDecisions.filter((d) => d !== decision)
        : [...prev.naDecisions, decision];
      return recalculateAnalysis(
        {
          ...prev,
          naDecisions: nextNa,
          decisionEvents: [
            ...(prev.decisionEvents ?? []),
            {
              ...ev,
              description: exists
                ? `Restored ${decision} as applicable`
                : `Marked ${decision} as Not Applicable`,
            },
          ],
          changeLog: [
            ...prev.changeLog,
            makeLogEntry(
              exists ? 'Restored decision' : 'Marked decision N/A',
              decision,
              exists ? 'not_applicable' : 'applicable',
              exists ? 'applicable' : 'not_applicable'
            ),
          ],
        },
        exists ? `Restored ${decision}` : `Marked ${decision} N/A`
      );
    });
  };

  const handleDismissContradiction = (contradictionId: string) => {
    setAnalysis((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        contradictions: prev.contradictions.map((c) =>
          c.id === contradictionId ? { ...c, dismissed: true } : c
        ),
      };
    });
  };

  const handleUpdateBriefOverride = (
    section: keyof BriefSections,
    value: BriefSectionItem[] | string
  ) => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'brief_updated',
      'user',
      `Updated brief section: ${String(section)}`
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        manualBriefOverrides: {
          ...prev.manualBriefOverrides,
          [section]: value,
        },
        reviewRequests: markReapprovalIfNeeded(prev.reviewRequests),
        decisionEvents: [...(prev.decisionEvents ?? []), ev],
      };
    });
  };

  const handleToggleDeliverableCheck = (itemId: string) => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'brief_updated',
      'user',
      `Toggled deliverable checklist item ${itemId}`
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        deliverableChecks: {
          ...prev.deliverableChecks,
          [itemId]: !prev.deliverableChecks[itemId],
        },
        decisionEvents: [...(prev.decisionEvents ?? []), ev],
      };
    });
  };

  const handleResetBriefOverrides = () => {
    const ev = makeDecisionEvent(
      activeProjectId,
      'brief_updated',
      'user',
      'Reset manual brief overrides to verified requirements'
    );
    setPendingDecisionEvents((prev) => [...prev, ev]);
    setAnalysis((prev) =>
      prev
        ? {
            ...prev,
            manualBriefOverrides: {},
            reviewRequests: markReapprovalIfNeeded(prev.reviewRequests),
            decisionEvents: [...(prev.decisionEvents ?? []), ev],
          }
        : prev
    );
  };

  // Scope Drift Comparison & Decision Handlers
  const handleCompareScopeDrift = async (newMessage: string, useAiAssist: boolean) => {
    if (!analysis || !newMessage.trim() || newMessage.length > AI_CONFIG.maxInputChars) return;
    await runSingleFlight('scope_drift', async () => {
      setScopeDriftMessage(newMessage);

      const baseline = resolveScopeDriftBaseline(analysis);
      let detected = detectScopeDrift({
        baselineRequirements: baseline.baselineRequirements,
        baselineOriginalText: baseline.baselineOriginalText,
        newMessage,
        projectType: analysis.projectType,
        sourceLanguage: analysis.sourceLanguage,
        existingChanges: analysis.scopeChanges ?? [],
      });

      // Immediately render deterministic comparison results before any optional AI call
      setAnalysis((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          scopeDriftDraftMessage: newMessage,
          scopeChanges: detected,
        };
      });

      let actor: ActorType = 'system';
      setScopeDriftAiNotice(null);
      if (useAiAssist && user) {
        const controller = new AbortController();
        scopeDriftAbortControllerRef.current?.abort();
        scopeDriftAbortControllerRef.current = controller;

        setScopeDriftAiLoading(true);
        setAiBudgetNotice(null);
        try {
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          try {
            const idToken = await user.getIdToken();
            headers['Authorization'] = `Bearer ${idToken}`;
          } catch {
            // Proceed; server rejects unverified tokens cleanly
          }
          const appCheckToken = await getOptionalAppCheckToken();
          if (appCheckToken) {
            headers['X-Firebase-AppCheck'] = appCheckToken;
          }
          const response = await fetch('/api/scope-drift-assist', {
            method: 'POST',
            headers,
            signal: controller.signal,
            body: JSON.stringify({
              baselineRequirements: baseline.baselineRequirements.slice(0, 120).map((r) => ({
                id: r.id.slice(0, 128),
                description: r.description.slice(0, 400),
                category: r.category.slice(0, 40),
                quote: r.quote ? r.quote.slice(0, 600) : null,
              })),
              newMessage: newMessage.slice(0, AI_CONFIG.maxInputChars),
              consentConfirmed: true,
            }),
          });
          const json = await response.json().catch(() => null);
          if (response.ok && json?.ok && Array.isArray(json.data?.changes)) {
            detected = mergeVerifiedScopeDriftAiResults(detected, json.data.changes);
            actor = 'ai_assistant';
            showToast(
              `Scope drift comparison verified (${detected.length} change item(s) ready for review).`
            );
          } else if (json?.code === 'AI_CANCELLED') {
            showToast('AI scope drift comparison cancelled. Deterministic results are shown.');
          } else if (response.status === 413) {
            const msg =
              json?.message || 'Payload exceeded server limit — deterministic rule comparison results shown.';
            setScopeDriftAiNotice(msg);
            showToast(msg);
          } else if (json?.code === 'AI_BUDGET_REACHED') {
            setAiBudgetNotice(
              json?.message || 'AI assistance is paused for today. The rule-based analysis still works.'
            );
          } else {
            const msg =
              json?.message ||
              'AI drift assist is temporarily unavailable — deterministic rule comparison results are preserved.';
            setScopeDriftAiNotice(msg);
            showToast(msg);
          }
        } catch (err) {
          if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
            showToast('AI scope drift comparison cancelled. Deterministic results are shown.');
          } else {
            const msg =
              'AI drift assist is temporarily unavailable due to a network error — deterministic results are preserved.';
            setScopeDriftAiNotice(msg);
            showToast(msg);
          }
        } finally {
          if (scopeDriftAbortControllerRef.current === controller) {
            scopeDriftAbortControllerRef.current = null;
          }
          setScopeDriftAiLoading(false);
        }
      } else {
        showToast(
          baseline.isClientApprovedBaseline
            ? `Compared against Approved Snapshot v${baseline.approvedSnapshotVersion}: ${detected.length} item(s) detected.`
            : `Detected ${detected.length} scope comparison item(s). Review each decision below.`
        );
      }

      const driftEvent = makeDecisionEvent(
        activeProjectId,
        'scope_change_detected',
        actor,
        `Compared new client message against baseline (${detected.length} item(s) detected)`
      );
      setPendingDecisionEvents((prev) => [...prev, driftEvent]);

      setAnalysis((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          scopeDriftDraftMessage: newMessage,
          scopeChanges: detected,
          decisionEvents: [...(prev.decisionEvents ?? []), driftEvent],
          changeLog: [
            ...prev.changeLog,
            makeLogEntry(
              'Scope drift detected',
              'scopeChanges',
              String(prev.scopeChanges?.length ?? 0),
              String(detected.length)
            ),
          ],
        };
      });
    });
  };

  const handleDecideScopeChange = (
    changeId: string,
    decision: ScopeDriftDecision,
    dismissReason?: string
  ) => {
    setAnalysis((prev) => {
      if (!prev) return prev;
      const target = (prev.scopeChanges ?? []).find((c) => c.id === changeId);
      if (!target) return prev;
      const now = new Date().toISOString();

      const updatedChanges: ScopeChangeRecord[] = (prev.scopeChanges ?? []).map((c) =>
        c.id === changeId
          ? {
              ...c,
              decision,
              dismissReason: dismissReason || c.dismissReason,
              updatedAt: now,
            }
          : c
      );

      let nextReqs = prev.requirements;
      let nextReviewRequests = prev.reviewRequests;
      let eventType: DecisionEventType = 'scope_change_detected';
      let eventDesc = `Marked scope change "${target.title}" as ${decision}`;

      if (decision === 'accepted_addition') {
        eventType = 'scope_change_accepted';
        eventDesc = `Accepted scope change addition: ${target.title}`;
        const derivedId = `sc_${changeId}`;
        if (!nextReqs.some((r) => r.id === derivedId)) {
          nextReqs = [
            {
              id: derivedId,
              description: target.title,
              category: 'feature',
              classification: 'confirmed',
              quote: target.newQuote,
              start: null,
              end: null,
              verification: target.newQuote ? 'verified' : 'not_applicable',
              userApproved: true,
              source: 'user',
              coreDecision: 'features',
            },
            ...nextReqs,
          ];
        }
        nextReviewRequests = markReapprovalIfNeeded(prev.reviewRequests);
      } else if (decision === 'rejected_already_included' || decision === 'dismissed') {
        eventType = 'scope_change_rejected';
        eventDesc = `Rejected/dismissed scope change "${target.title}"${dismissReason ? ` (${dismissReason})` : ''}`;
      } else if (decision === 'clarification_required' || decision === 'client_confirmation_requested') {
        eventType = 'scope_change_detected';
        eventDesc = `Flagged scope change "${target.title}" for client clarification`;
      }

      const ev = makeDecisionEvent(activeProjectId, eventType, 'user', eventDesc, {
        previousValue: target.decision,
        newValue: decision,
      });
      setPendingDecisionEvents((old) => [...old, ev]);

      return recalculateAnalysis(
        {
          ...prev,
          requirements: nextReqs,
          scopeChanges: updatedChanges,
          reviewRequests: nextReviewRequests,
          decisionEvents: [...(prev.decisionEvents ?? []), ev],
          changeLog: [
            ...prev.changeLog,
            makeLogEntry('Scope change decision', target.title.slice(0, 60), target.decision, decision),
          ],
        },
        decision === 'accepted_addition' ? 'Accepted scope change addition' : undefined
      );
    });
  };

  // Client Approval & Public Review Link Handlers
  const handlePrepareClientApproval = async (params: {
    recipientLabel: string;
    expiresInDays: number;
  }) => {
    if (!user || !user.emailVerified || !activeProjectId || !analysis) {
      showToast('Save the project with a verified account before creating a client review link.');
      return;
    }
    const readiness = evaluateProjectReadiness({
      analysis,
      projectStatus: activeProjectStatus,
      scopeChanges: analysis.scopeChanges,
      reviewRequests: analysis.reviewRequests,
    });
    const nextVersion = activeProjectVersion + 1;
    const projectTitleValue = activeProjectTitle || 'Untitled Project';
    const token = generateReviewToken();
    const tokenHash = sha256HexSync(token);
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(
      Date.now() + Math.max(1, params.expiresInDays) * 86_400_000
    ).toISOString();

    const snapshot = buildApprovalSnapshot({
      projectId: activeProjectId,
      projectTitle: projectTitleValue,
      analysis,
      readiness,
      version: nextVersion,
      confirmedByFreelancer: true,
    });

    const shareUrl = `${window.location.origin}/?review=${token}`;
    const request: ReviewRequestRecord = {
      id: `rev_${Date.now().toString(36)}`,
      projectId: activeProjectId,
      snapshotId: snapshot.id,
      version: nextVersion,
      tokenHash,
      shareUrl,
      recipientLabel: params.recipientLabel,
      status: 'awaiting_client_review',
      createdAt: nowIso,
      expiresAt,
      revokedAt: null,
      respondedAt: null,
      clientName: null,
      clientFeedback: null,
      requiresReapproval: false,
    };

    // Clean up any retired review links that would exceed the 25-item Firestore document cap
    const currentRequests = analysis.reviewRequests ?? [];
    if (currentRequests.length >= 25) {
      const overflow = currentRequests.slice(0, currentRequests.length - 24);
      for (const oldReq of overflow) {
        await deleteReviewLinkByHash(oldReq.tokenHash);
      }
    }

    await createPublicReviewLink({
      ownerUid: user.uid,
      projectId: activeProjectId,
      snapshot,
      request,
    });

    const approvalReqEvent = makeDecisionEvent(
      activeProjectId,
      'client_approval_requested',
      'user',
      `Prepared v${nextVersion} scope snapshot and generated review link for ${params.recipientLabel}`,
      { newValue: snapshot.id }
    );

    const updatedState: AnalysisState = {
      ...analysis,
      approvalSnapshots: [...(analysis.approvalSnapshots ?? []), snapshot],
      reviewRequests: [...currentRequests, request],
      decisionEvents: [...(analysis.decisionEvents ?? []), approvalReqEvent],
      changeLog: [
        ...analysis.changeLog,
        makeLogEntry('Prepared client approval', `v${nextVersion}`, activeProjectStatus, 'ready_for_review'),
      ],
    };

    await runSingleFlight('prepare_review_link', async () => {
      try {
        const committedVersion = await updateSavedProject({
          projectId: activeProjectId,
          ownerUid: user.uid,
          title: projectTitleValue,
          status: 'ready_for_review',
          state: updatedState,
          nextVersion,
          expectedCurrentVersion: activeProjectVersion,
          newDecisionEvents: [...pendingDecisionEvents, approvalReqEvent],
        });

        setAnalysis(updatedState);
        setActiveProjectVersion(committedVersion);
        setActiveProjectStatus('ready_for_review');
        setPendingDecisionEvents([]);
        setLastSyncedFingerprint(
          buildProjectSyncFingerprint({
            rawText: updatedState.originalText,
            projectType: updatedState.projectType,
            sourceLanguage: updatedState.sourceLanguage,
            outputLanguage: updatedState.outputLanguage,
            analysis: updatedState,
          })
        );
        await refreshProjects(user.uid);
        try {
          await navigator.clipboard.writeText(shareUrl);
          showToast(`Review link v${committedVersion} created and copied to clipboard.`);
        } catch {
          showToast(`Review link v${committedVersion} created and saved.`);
        }
      } catch (err) {
        // Roll back the orphaned public review link if saving the project fails
        await deleteReviewLinkByHash(tokenHash);
        showToast(
          err instanceof Error
            ? err.message
            : 'Could not save review link. Refresh to sync the latest project state.'
        );
      }
    });
  };

  const handleRevokeClientReviewLink = async (request: ReviewRequestRecord) => {
    if (!user || !activeProjectId || !analysis) return;
    await runSingleFlight(`revoke_link_${request.id}`, async () => {
      await revokePublicReviewLink(request.tokenHash);
      const nowIso = new Date().toISOString();
      const revokeEvent = makeDecisionEvent(
        activeProjectId,
        'client_approval_requested',
        'user',
        `Revoked client review link v${request.version} (${request.recipientLabel})`,
        { previousValue: request.status, newValue: 'revoked' }
      );
      const nextVersion = activeProjectVersion + 1;
      const updatedState: AnalysisState = {
        ...analysis,
        reviewRequests: (analysis.reviewRequests ?? []).map((r) =>
          r.id === request.id ? { ...r, status: 'revoked', revokedAt: nowIso } : r
        ),
        decisionEvents: [...(analysis.decisionEvents ?? []), revokeEvent],
      };
      const committedVersion = await updateSavedProject({
        projectId: activeProjectId,
        ownerUid: user.uid,
        title: activeProjectTitle || 'Untitled Project',
        status: activeProjectStatus,
        state: updatedState,
        nextVersion,
        newDecisionEvents: [revokeEvent],
      });
      setAnalysis(updatedState);
      setActiveProjectVersion(committedVersion);
      setLastSyncedFingerprint(
        buildProjectSyncFingerprint({
          rawText: updatedState.originalText,
          projectType: updatedState.projectType,
          sourceLanguage: updatedState.sourceLanguage,
          outputLanguage: updatedState.outputLanguage,
          analysis: updatedState,
        })
      );
      await refreshProjects(user.uid);
      showToast(`Revoked review link v${request.version}.`);
    });
  };

  const handleSyncClientReviewStatuses = async () => {
    if (!user || !activeProjectId || !analysis) return;
    await runSingleFlight('sync_client_reviews', async () => {
      const requests = analysis.reviewRequests ?? [];
      if (requests.length === 0) {
        showToast('No client review requests exist yet for this project.');
        return;
      }

    let changedCount = 0;
    let nextProjectStatus: ProjectStatus = activeProjectStatus;
    const newEvents: ProjectDecisionEvent[] = [];
    const updatedRequests: ReviewRequestRecord[] = [];
    let currentVersions: ScopeVersion[] = [...(analysis.scopeVersions ?? [])];
    let currentCrs: ChangeRequestRecord[] = [...(analysis.changeRequests ?? [])];
    let nextActiveApprovedVersion = analysis.activeApprovedVersion ?? null;

    for (const req of requests) {
      try {
        const remote = await fetchReviewLinkStatus(req.tokenHash);
        if (
          remote &&
          (remote.status !== req.status ||
            remote.respondedAt !== (req.respondedAt ?? null) ||
            remote.clientFeedback !== (req.clientFeedback ?? null))
        ) {
          changedCount += 1;
          const updatedReq: ReviewRequestRecord = {
            ...req,
            status: remote.revoked ? 'revoked' : remote.status,
            respondedAt: remote.respondedAt,
            clientName: remote.clientName,
            clientFeedback: remote.clientFeedback,
            requiresReapproval: remote.status === 'approved' ? false : req.requiresReapproval,
          };
          updatedRequests.push(updatedReq);

          const linkedCr = req.changeRequestId
            ? currentCrs.find((c) => c.id === req.changeRequestId)
            : undefined;

          if (linkedCr && linkedCr.status !== 'approved' && linkedCr.status !== 'rejected') {
            if (remote.status === 'approved') {
              const baseVer =
                currentVersions.find((v) => v.id === linkedCr.baseVersionId) ??
                getLatestScopeVersion(currentVersions);
              if (baseVer) {
                const nextVer = createNextScopeVersion({
                  parentVersion: baseVer,
                  changeRequest: linkedCr,
                  approvedBy: remote.clientName || 'Client',
                  approvedAt: remote.respondedAt ?? new Date().toISOString(),
                });
                await approveChangeRequestAtomically({
                  projectId: activeProjectId,
                  ownerUid: user.uid,
                  changeRequest: linkedCr,
                  nextScopeVersion: nextVer,
                  approvedBy: remote.clientName || 'Client',
                  clientFeedback: remote.clientFeedback,
                });
                currentVersions = [...currentVersions, nextVer];
                nextActiveApprovedVersion = nextVer.version;
                currentCrs = currentCrs.map((c) =>
                  c.id === linkedCr.id
                    ? {
                        ...c,
                        status: 'approved',
                        decidedAt: nextVer.approvedAt,
                        decidedBy: remote.clientName || 'Client',
                        clientFeedback: remote.clientFeedback,
                        resultingVersionId: nextVer.id,
                        resultingVersion: nextVer.version,
                      }
                    : c
                );
                nextProjectStatus = 'scope_confirmed';
                newEvents.push(
                  makeDecisionEvent(
                    activeProjectId,
                    'change_request_approved',
                    'client',
                    `Client approved Change Request "${linkedCr.title}" -> Scope v${nextVer.version}`,
                    { previousValue: `v${linkedCr.baseVersion}`, newValue: `v${nextVer.version}` }
                  )
                );
              }
            } else if (remote.status === 'changes_requested') {
              await rejectChangeRequestTransaction({
                projectId: activeProjectId,
                ownerUid: user.uid,
                changeRequest: linkedCr,
                rejectedBy: remote.clientName || 'Client',
                clientFeedback: remote.clientFeedback,
              });
              currentCrs = currentCrs.map((c) =>
                c.id === linkedCr.id
                  ? {
                      ...c,
                      status: 'rejected',
                      decidedAt: remote.respondedAt ?? new Date().toISOString(),
                      decidedBy: remote.clientName || 'Client',
                      clientFeedback: remote.clientFeedback,
                    }
                  : c
              );
              newEvents.push(
                makeDecisionEvent(
                  activeProjectId,
                  'change_request_rejected',
                  'client',
                  `Client rejected Change Request "${linkedCr.title}" — baseline v${linkedCr.baseVersion} unchanged`,
                  { previousValue: linkedCr.status, newValue: 'rejected' }
                )
              );
            }
          } else if (remote.status === 'approved') {
            nextProjectStatus = 'scope_confirmed';
            newEvents.push(
              makeDecisionEvent(
                activeProjectId,
                'client_approval_received',
                'client',
                `Client approved scope v${req.version}${remote.clientName ? ` (${remote.clientName})` : ''}`,
                { previousValue: req.status, newValue: 'approved' }
              )
            );
          } else if (remote.status === 'changes_requested') {
            nextProjectStatus = 'awaiting_clarification';
            newEvents.push(
              makeDecisionEvent(
                activeProjectId,
                'client_approval_received',
                'client',
                `Client requested changes on v${req.version}${remote.clientName ? ` (${remote.clientName})` : ''}`,
                { previousValue: req.status, newValue: 'changes_requested' }
              )
            );
          }
        } else {
          updatedRequests.push(req);
        }
      } catch {
        updatedRequests.push(req);
      }
    }

    if (changedCount === 0) {
      showToast('Client review statuses are already up to date.');
      return;
    }

    const nextVersion = activeProjectVersion + 1;
    const updatedState: AnalysisState = {
      ...analysis,
      scopeVersions: currentVersions,
      changeRequests: currentCrs,
      activeApprovedVersion: nextActiveApprovedVersion,
      reviewRequests: updatedRequests,
      decisionEvents: [...(analysis.decisionEvents ?? []), ...newEvents],
    };

    const committedVersion = await updateSavedProject({
      projectId: activeProjectId,
      ownerUid: user.uid,
      title: activeProjectTitle || 'Untitled Project',
      status: nextProjectStatus,
      state: updatedState,
      nextVersion,
      newDecisionEvents: newEvents,
    });
    setAnalysis(updatedState);
    setActiveProjectStatus(nextProjectStatus);
    setActiveProjectVersion(committedVersion);
    setLastSyncedFingerprint(
      buildProjectSyncFingerprint({
        rawText: updatedState.originalText,
        projectType: updatedState.projectType,
        sourceLanguage: updatedState.sourceLanguage,
        outputLanguage: updatedState.outputLanguage,
        analysis: updatedState,
      })
    );
    await refreshProjects(user.uid);
    showToast(`Synced ${changedCount} client review response(s).`);
    });
  };

  // Round 3 Handlers: Conversation Intelligence & Versioned Scope Control
  const handleUpdateConversationThread = (nextThread: ConversationThread) => {
    const convEvent = makeDecisionEvent(
      activeProjectId,
      'conversation_analysed',
      'system',
      `Analysed conversation thread (${nextThread.messages.length} message(s), ${nextThread.decisions.length} decision(s))`
    );
    setPendingDecisionEvents((prev) => [...prev, convEvent]);

    setAnalysis((prev) => {
      if (prev) {
        return {
          ...prev,
          conversationThread: nextThread,
          decisionEvents: [...(prev.decisionEvents ?? []), convEvent],
        };
      }
      const combinedText =
        nextThread.messages.map((m) => `${m.sender}: ${m.text}`).join('\n') ||
        'Conversation thread';
      const base = runLocalAnalysisPipeline({
        originalText: combinedText,
        projectType,
        sourceLanguage,
        outputLanguage,
      });
      setRawText(combinedText);
      return {
        ...base,
        conversationThread: nextThread,
        decisionEvents: [convEvent],
      };
    });

    if (activeProjectId && user?.emailVerified) {
      void saveConversationThreadDoc({
        projectId: activeProjectId,
        ownerUid: user.uid,
        thread: nextThread,
      }).catch(() => undefined);
    }
  };

  const handleApplyConversationToBrief = (thread: ConversationThread) => {
    const { requirements, questions } = convertThreadDecisionsToRequirements(thread);
    const combinedText = thread.messages.map((m) => `${m.sender}: ${m.text}`).join('\n');
    const briefEvent = makeDecisionEvent(
      activeProjectId,
      'brief_updated',
      'user',
      `Synced ${requirements.length} thread decisions into active working brief`
    );
    setPendingDecisionEvents((prev) => [...prev, briefEvent]);

    if (!rawText.trim() && combinedText.trim()) {
      setRawText(combinedText);
    }

    setAnalysis((prev) => {
      const base: AnalysisState =
        prev ??
        runLocalAnalysisPipeline({
          originalText: combinedText,
          projectType,
          sourceLanguage,
          outputLanguage,
        });

      return recalculateAnalysis(
        {
          ...base,
          originalText: base.originalText || combinedText,
          requirements,
          questions,
          conversationThread: thread,
          decisionEvents: [...(base.decisionEvents ?? []), briefEvent],
        },
        'Synced conversation thread decisions to working brief'
      );
    });
    setActiveView('analyse');
    setMobilePane('review');
    showToast(`Synced ${requirements.length} thread decision(s) to the working brief.`);
  };

  const handleLockInitialScopeVersion = async (approvedBy: string) => {
    if (!analysis) return;
    await runSingleFlight('lock_v1', async () => {
      const v1 = createInitialScopeVersion({
        projectId: activeProjectId ?? 'local',
        title: activeProjectTitle || 'Untitled Project',
        analysis,
        approvedBy,
      });
      const ev = makeDecisionEvent(
        activeProjectId,
        'scope_version_created',
        'user',
        `Locked immutable Scope Baseline v1.0 (${approvedBy})`,
        { newValue: 'v1.0' }
      );
      if (activeProjectId && user?.emailVerified) {
        try {
          await commitImmutableScopeVersionTransaction({
            projectId: activeProjectId,
            ownerUid: user.uid,
            scopeVersion: v1,
          });
          await refreshProjects(user.uid);
        } catch (err) {
          if (err instanceof Error && err.message.startsWith('CONFLICT:')) {
            await refreshProjects(user.uid);
          }
          showToast(
            err instanceof Error
              ? err.message
              : 'Scope baseline v1.0 is already locked.'
          );
          return;
        }
      } else {
        setPendingDecisionEvents((prev) => [...prev, ev]);
      }
      setAnalysis((prev) =>
        prev
          ? {
              ...prev,
              scopeVersions: [...(prev.scopeVersions ?? []), v1],
              activeApprovedVersion: v1.version,
              decisionEvents: [...(prev.decisionEvents ?? []), ev],
            }
          : prev
      );
      setActiveProjectStatus('scope_confirmed');
      showToast('Locked immutable Scope Baseline v1.0.');
    });
  };

  const createChangeRequestInternal = async (params: {
    title: string;
    proposedChange: string;
    classification: ScopeDriftClassification;
    originalQuote: string | null;
    baselineQuote?: string | null;
    baselineDescription?: string | null;
    supportingExplanation: string;
    sourceScopeChangeId?: string | null;
    extraHours?: number | null;
    hourlyRate?: number | null;
    rateCurrency?: string;
  }) => {
    if (!analysis) return;
    await runSingleFlight('create_cr', async () => {
      let currentVersions = analysis.scopeVersions ?? [];
      let latestVer = getLatestScopeVersion(currentVersions);

      if (!latestVer) {
        latestVer = createInitialScopeVersion({
          projectId: activeProjectId ?? 'local',
          title: activeProjectTitle || 'Untitled Project',
          analysis,
          approvedBy: 'Freelancer Baseline Lock',
        });
        if (activeProjectId && user?.emailVerified) {
          try {
            await commitImmutableScopeVersionTransaction({
              projectId: activeProjectId,
              ownerUid: user.uid,
              scopeVersion: latestVer,
            });
          } catch (err) {
            showToast(
              err instanceof Error
                ? err.message
                : 'Could not lock initial baseline before creating Change Request.'
            );
            return;
          }
        }
        currentVersions = [latestVer];
      }

      const impact = assessChangeImpact({
        classification: params.classification,
        proposedDescription: params.proposedChange,
        newQuote: params.originalQuote,
        baselineQuote: params.baselineQuote,
        baselineRequirements: latestVer.requirements,
      });

      const cr = createChangeRequestRecord({
        projectId: activeProjectId ?? 'local',
        baseVersion: latestVer,
        title: params.title,
        proposedChange: params.proposedChange,
        driftClassification: params.classification,
        originalQuote: params.originalQuote,
        baselineQuote: params.baselineQuote,
        baselineDescription: params.baselineDescription,
        impactAssessment: impact,
        supportingExplanation: params.supportingExplanation,
        sourceScopeChangeId: params.sourceScopeChangeId,
        extraHours: params.extraHours,
        hourlyRate: params.hourlyRate,
        rateCurrency: params.rateCurrency,
      });

      if (activeProjectId && user?.emailVerified) {
        await saveChangeRequestDoc({
          projectId: activeProjectId,
          ownerUid: user.uid,
          changeRequest: cr,
        });
      }

      const ev = makeDecisionEvent(
        activeProjectId,
        'change_request_created',
        'user',
        `Created Change Request "${cr.title}" (v${cr.baseVersion} -> v${cr.targetProposedVersion})`,
        { newValue: cr.id }
      );
      setPendingDecisionEvents((prev) => [...prev, ev]);

      setAnalysis((prev) =>
        prev
          ? {
              ...prev,
              scopeVersions: currentVersions,
              activeApprovedVersion: latestVer?.version ?? prev.activeApprovedVersion,
              changeRequests: [cr, ...(prev.changeRequests ?? [])],
              decisionEvents: [...(prev.decisionEvents ?? []), ev],
            }
          : prev
      );
      setActiveView('scope_versions');
      showToast(`Created Change Request targeting v${cr.targetProposedVersion}.`);
    });
  };

  const handleGenerateChangeRequestReviewLink = async (
    crId: string,
    recipientLabel: string,
    expiresInDays: number
  ) => {
    if (!user?.emailVerified || !activeProjectId || !analysis) {
      showToast('Save the project with a verified account before generating a client sign-off link.');
      return;
    }
    await runSingleFlight(`cr_link_${crId}`, async () => {
      const cr = (analysis.changeRequests ?? []).find((c) => c.id === crId);
      const baseVer =
        (analysis.scopeVersions ?? []).find((v) => v.id === cr?.baseVersionId) ??
        getLatestScopeVersion(analysis.scopeVersions);
      if (!cr || !baseVer) return;

      const token = generateReviewToken();
      const tokenHash = sha256HexSync(token);
      const shareUrl = `${window.location.origin}/?review=${token}`;
      const nowIso = new Date().toISOString();
      const expiresAt = new Date(
        Date.now() + Math.max(1, expiresInDays) * 86_400_000
      ).toISOString();
      const nextVersion = activeProjectVersion + 1;

      const revReq: ReviewRequestRecord = {
        id: `rev_cr_${Date.now().toString(36)}`,
        projectId: activeProjectId,
        snapshotId: baseVer.id,
        version: nextVersion,
        tokenHash,
        shareUrl,
        recipientLabel,
        status: 'awaiting_client_review',
        createdAt: nowIso,
        expiresAt,
        revokedAt: null,
        respondedAt: null,
        clientName: null,
        clientFeedback: null,
        requiresReapproval: false,
        changeRequestId: cr.id,
      };

      const updatedCr: ChangeRequestRecord = {
        ...cr,
        status: 'pending_client_approval',
        reviewTokenHash: tokenHash,
        shareUrl,
        recipientLabel,
        expiresAt,
        updatedAt: nowIso,
      };

      await createChangeRequestReviewLink({
        ownerUid: user.uid,
        projectId: activeProjectId,
        projectTitle: activeProjectTitle || 'Untitled Project',
        baseVersion: baseVer,
        changeRequest: updatedCr,
        reviewRequest: revReq,
        clarityScore: analysis.clarity.score,
      });

      const ev = makeDecisionEvent(
        activeProjectId,
        'client_approval_requested',
        'user',
        `Sent Change Request "${cr.title}" link to ${recipientLabel}`,
        { newValue: cr.id }
      );

      const updatedState: AnalysisState = {
        ...analysis,
        changeRequests: (analysis.changeRequests ?? []).map((item) =>
          item.id === cr.id ? updatedCr : item
        ),
        reviewRequests: [...(analysis.reviewRequests ?? []), revReq],
        decisionEvents: [...(analysis.decisionEvents ?? []), ev],
      };

      const committedVersion = await updateSavedProject({
        projectId: activeProjectId,
        ownerUid: user.uid,
        title: activeProjectTitle || 'Untitled Project',
        status: activeProjectStatus,
        state: updatedState,
        nextVersion,
        newDecisionEvents: [ev],
      });
      setAnalysis(updatedState);
      setActiveProjectVersion(committedVersion);
      await refreshProjects(user.uid);
      try {
        await navigator.clipboard?.writeText(shareUrl);
        showToast('Client Change Request sign-off link created and copied.');
      } catch {
        showToast('Client Change Request sign-off link created.');
      }
    });
  };

  const handleApproveChangeRequestDirect = async (
    crId: string,
    approvedBy: string,
    feedback?: string
  ) => {
    if (!analysis) return;
    await runSingleFlight(`cr_decide_${crId}`, async () => {
      const cr = (analysis.changeRequests ?? []).find((c) => c.id === crId);
      const baseVer =
        (analysis.scopeVersions ?? []).find((v) => v.id === cr?.baseVersionId) ??
        getLatestScopeVersion(analysis.scopeVersions);
      if (!cr || !baseVer) return;
      if (cr.status === 'approved' || cr.status === 'rejected') {
        showToast(`Change Request is already ${cr.status}.`);
        return;
      }

      const nextVer = createNextScopeVersion({
        parentVersion: baseVer,
        changeRequest: cr,
        approvedBy,
      });

      if (activeProjectId && user?.emailVerified) {
        try {
          await approveChangeRequestAtomically({
            projectId: activeProjectId,
            ownerUid: user.uid,
            changeRequest: cr,
            nextScopeVersion: nextVer,
            approvedBy,
            clientFeedback: feedback ?? null,
          });
          await refreshProjects(user.uid);
        } catch (err) {
          if (err instanceof Error && err.message.startsWith('CONFLICT:')) {
            const latest = await loadSavedProjectById(activeProjectId, user.uid).catch(() => null);
            if (latest) {
              await handleReopenProject(latest, 'review');
            }
          }
          showToast(
            err instanceof Error
              ? err.message
              : 'Could not approve Change Request because another update occurred.'
          );
          return;
        }
      }

      const evApproved = makeDecisionEvent(
        activeProjectId,
        'change_request_approved',
        'client',
        `Approved Change Request "${cr.title}" (${approvedBy})`,
        { previousValue: `v${cr.baseVersion}`, newValue: `v${nextVer.version}` }
      );
      const evVersion = makeDecisionEvent(
        activeProjectId,
        'scope_version_created',
        'system',
        `Created immutable Scope Version v${nextVer.version}`,
        { previousValue: `v${cr.baseVersion}`, newValue: `v${nextVer.version}` }
      );

      setAnalysis((prev) =>
        prev
          ? {
              ...prev,
              scopeVersions: [...(prev.scopeVersions ?? []), nextVer],
              activeApprovedVersion: nextVer.version,
              changeRequests: (prev.changeRequests ?? []).map((item) =>
                item.id === cr.id
                  ? {
                      ...item,
                      status: 'approved',
                      decidedAt: nextVer.approvedAt,
                      decidedBy: approvedBy,
                      clientFeedback: feedback ?? null,
                      resultingVersionId: nextVer.id,
                      resultingVersion: nextVer.version,
                      updatedAt: nextVer.approvedAt,
                    }
                  : item
              ),
              decisionEvents: [...(prev.decisionEvents ?? []), evApproved, evVersion],
            }
          : prev
      );
      showToast(`Change Request approved — immutable Scope v${nextVer.version} created.`);
    });
  };

  const handleRejectChangeRequest = async (
    crId: string,
    rejectedBy: string,
    feedback?: string
  ) => {
    if (!analysis) return;
    await runSingleFlight(`cr_decide_${crId}`, async () => {
      const cr = (analysis.changeRequests ?? []).find((c) => c.id === crId);
      if (!cr) return;
      if (cr.status === 'approved' || cr.status === 'rejected') {
        showToast(`Change Request is already ${cr.status}.`);
        return;
      }

      if (activeProjectId && user?.emailVerified) {
        try {
          await rejectChangeRequestTransaction({
            projectId: activeProjectId,
            ownerUid: user.uid,
            changeRequest: cr,
            rejectedBy,
            clientFeedback: feedback ?? null,
          });
          await refreshProjects(user.uid);
        } catch (err) {
          if (err instanceof Error && err.message.startsWith('CONFLICT:')) {
            const latest = await loadSavedProjectById(activeProjectId, user.uid).catch(() => null);
            if (latest) {
              await handleReopenProject(latest, 'review');
            }
          }
          showToast(
            err instanceof Error
              ? err.message
              : 'Could not reject Change Request because another update occurred.'
          );
          return;
        }
      }

      const nowIso = new Date().toISOString();
      const ev = makeDecisionEvent(
        activeProjectId,
        'change_request_rejected',
        'client',
        `Rejected Change Request "${cr.title}" (${rejectedBy}) — baseline v${cr.baseVersion} unchanged`,
        { previousValue: cr.status, newValue: 'rejected' }
      );

      setAnalysis((prev) =>
        prev
          ? {
              ...prev,
              changeRequests: (prev.changeRequests ?? []).map((item) =>
                item.id === cr.id
                  ? {
                      ...item,
                      status: 'rejected',
                      decidedAt: nowIso,
                      decidedBy: rejectedBy,
                      clientFeedback: feedback ?? null,
                      updatedAt: nowIso,
                    }
                  : item
              ),
              decisionEvents: [...(prev.decisionEvents ?? []), ev],
            }
          : prev
      );
      showToast(`Change Request rejected — Scope v${cr.baseVersion} remains unchanged.`);
    });
  };

  // Explicit Save Project to Cloud Firestore
  const handleOpenSaveDialog = async () => {
    setSaveError(null);
    if (!user) {
      setShowAuthModal(true);
      return;
    }
    if (!user.emailVerified) {
      try {
        await user.reload();
        await user.getIdToken(true);
      } catch {
        // Ignore network errors on reload; fall back to current verified state
      }
    }
    if (!user.emailVerified) {
      showToast(
        'Verify your email address in Settings & Privacy (or sign in with Google) before saving to Cloud Firestore.'
      );
      return;
    }
    setShowSaveModal(true);
  };

  const handleConfirmSaveProject = async (title: string, status: ProjectStatus) => {
    if (!user || !analysis) return;
    await runSingleFlight('save_project', async () => {
      setSavingProject(true);
      setSaveError(null);

      try {
        if (activeProjectId) {
          if (activeProjectStatus === 'archived' && status === 'archived') {
            setSaveError(
              'Archived projects are locked against full edits. Choose an active status (such as Draft or Ready for review) to save changes.'
            );
            return;
          }
          if (activeProjectStatus === 'archived' && status !== 'archived') {
            // Firestore Action 1 unarchives status before Action 2 saves full brief edits
            await renameOrUpdateProjectStatus(activeProjectId, title, status);
            setActiveProjectStatus(status);
          }
          const nextVersion = activeProjectVersion + 1;
          const committedVersion = await updateSavedProject({
            projectId: activeProjectId,
            ownerUid: user.uid,
            title,
            status,
            state: analysis,
            nextVersion,
            expectedCurrentVersion: activeProjectVersion,
            newAuditEntries: analysis.changeLog.slice(-5),
            newDecisionEvents: pendingDecisionEvents,
          });
          setActiveProjectTitle(title);
          setActiveProjectStatus(status);
          setActiveProjectVersion(committedVersion);
          setPendingDecisionEvents([]);
          setLastSyncedFingerprint(
            buildProjectSyncFingerprint({
              rawText: analysis.originalText,
              projectType: analysis.projectType,
              sourceLanguage: analysis.sourceLanguage,
              outputLanguage: analysis.outputLanguage,
              analysis,
            })
          );
          syncProjectUrlParam(activeProjectId);
          showToast(`Project “${title}” updated (v${committedVersion}).`);
        } else {
          const newId = await createSavedProject({
            ownerUid: user.uid,
            title,
            status,
            state: analysis,
          });
          setActiveProjectId(newId);
          setActiveProjectTitle(title);
          setActiveProjectStatus(status);
          setActiveProjectVersion(1);
          setPendingDecisionEvents([]);
          setLastSyncedFingerprint(
            buildProjectSyncFingerprint({
              rawText: analysis.originalText,
              projectType: analysis.projectType,
              sourceLanguage: analysis.sourceLanguage,
              outputLanguage: analysis.outputLanguage,
              analysis,
            })
          );
          syncProjectUrlParam(newId);
          showToast(`Project “${title}” saved to your private workspace.`);
        }
        setShowSaveModal(false);
        await refreshProjects(user.uid);
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : '';
        if (
          rawMsg.startsWith('VERSION_CONFLICT:') ||
          rawMsg.startsWith('PERMISSION_DENIED:')
        ) {
          setSaveError(rawMsg);
        } else {
          let friendly = 'Could not save the project. Check your connection and try again.';
          try {
            const parsedErr = JSON.parse(rawMsg) as { error?: string };
            if (
              typeof parsedErr?.error === 'string' &&
              (parsedErr.error.toLowerCase().includes('permission') ||
                parsedErr.error.includes('PERMISSION_DENIED'))
            ) {
              friendly =
                'Permission denied while saving. Confirm your account is verified and you own this project.';
            }
          } catch {
            if (rawMsg && rawMsg.length <= 200 && !rawMsg.startsWith('{')) {
              friendly = rawMsg;
            }
          }
          setSaveError(friendly);
        }
      } finally {
        setSavingProject(false);
      }
    });
  };

  // Reopen a saved project with exact highlights, requirements, edits, and history
  const handleReopenProject = async (
    project: SavedProject,
    targetTab: ReviewTabId = 'review'
  ) => {
    let history: ChangeLogEntry[] = [];
    let decisionHistory: ProjectDecisionEvent[] = [];
    let subVersions: ScopeVersion[] = [];
    let subCrs: ChangeRequestRecord[] = [];
    if (user) {
      try {
        [history, decisionHistory, subVersions, subCrs] = await Promise.all([
          listProjectHistory(project.id, user.uid),
          listProjectDecisionHistory(project.id, user.uid),
          listProjectScopeVersions(project.id, user.uid).catch(() => []),
          listProjectChangeRequests(project.id, user.uid).catch(() => []),
        ]);
      } catch {
        history = [];
        decisionHistory = [];
      }
    }

    const clarity = calculateClarityScore({
      projectType: project.projectType,
      requirements: project.requirements,
      questions: project.questions,
      naDecisions: project.naDecisions,
    });
    const risks = buildActiveRisks(project.requirements, project.questions);

    const hydratedVersions =
      project.scopeVersions && project.scopeVersions.length > 0
        ? project.scopeVersions
        : subVersions;
    const hydratedCrs =
      project.changeRequests && project.changeRequests.length > 0
        ? project.changeRequests
        : subCrs;

    const reopenedAnalysis: AnalysisState = {
      originalText: project.originalText,
      projectType: project.projectType,
      sourceLanguage: project.sourceLanguage,
      outputLanguage: project.outputLanguage,
      requirements: project.requirements,
      questions: project.questions,
      contradictions: project.contradictions,
      risks,
      naDecisions: project.naDecisions,
      clarity,
      clarityHistory: project.clarityHistory,
      changeLog: history,
      decisionEvents: decisionHistory,
      scopeChanges: project.scopeChanges ?? [],
      approvalSnapshots: project.approvalSnapshots ?? [],
      reviewRequests: project.reviewRequests ?? [],
      scopeVersions: hydratedVersions,
      changeRequests: hydratedCrs,
      activeApprovedVersion:
        project.activeApprovedVersion ?? getLatestScopeVersion(hydratedVersions)?.version ?? null,
      conversationThread: project.conversationThread ?? null,
      manualBriefOverrides: project.manualBriefOverrides ?? {},
      deliverableChecks: project.deliverableChecks ?? {},
      aiUsed: project.aiUsed,
      aiNotice: null,
      analysedAt: project.updatedAt,
      analysisDurationMs: project.lastAnalysisDurationMs ?? null,
      manualEstimateMinutes: project.manualEstimateMinutes ?? null,
    };

    setRawText(project.originalText);
    setProjectType(project.projectType);
    setSourceLanguage(project.sourceLanguage);
    setOutputLanguage(project.outputLanguage);
    setIsExampleLoaded(false);
    setIsEditingOriginal(false);
    setEnhanceWithAi(false);
    setActiveProjectId(project.id);
    setActiveProjectTitle(project.title);
    setActiveProjectStatus(project.status);
    setActiveProjectVersion(project.version);
    setPersistedHistoryEvents(decisionHistory);
    setPendingDecisionEvents([]);
    setScopeDriftMessage('');
    setSelectedRequirementId(null);
    setProjectUrlError(null);
    setAnalysis(reopenedAnalysis);
    setLastSyncedFingerprint(
      buildProjectSyncFingerprint({
        rawText: project.originalText,
        projectType: project.projectType,
        sourceLanguage: project.sourceLanguage,
        outputLanguage: project.outputLanguage,
        analysis: reopenedAnalysis,
      })
    );
    syncProjectUrlParam(project.id);
    setReviewTabRequest({ tab: targetTab, nonce: Date.now() });
    setActiveView('analyse');
    setMobilePane('review');
  };

  // Restore saved project cleanly on browser refresh when ?project=<id> is in URL
  useEffect(() => {
    const requestedId = initialRequestedProjectRef.current;
    if (!authReady || !requestedId) return;

    const handleKey = `${user?.uid ?? 'anon'}:${requestedId}`;
    if (handledUrlProjectKeyRef.current === handleKey) return;
    handledUrlProjectKeyRef.current = handleKey;

    if (!user) {
      setProjectUrlError(
        'Sign in to reopen the saved project linked in this URL. Temporary analysis mode remains available.'
      );
      return;
    }

    let cancelled = false;
    setProjectUrlLoading(true);
    setProjectUrlError(null);
    void (async () => {
      try {
        const loaded = await loadSavedProjectById(requestedId, user.uid);
        if (cancelled) return;
        if (!loaded) {
          setProjectUrlError('The requested saved project could not be found or was deleted.');
          syncProjectUrlParam(null);
          return;
        }
        await handleReopenProject(loaded);
      } catch (err) {
        if (!cancelled) {
          const rawMsg = err instanceof Error ? err.message : '';
          let friendly = 'Could not load the requested saved project.';
          if (rawMsg.startsWith('PERMISSION_DENIED:')) {
            friendly = rawMsg;
          } else if (rawMsg.startsWith('{')) {
            try {
              const parsedErr = JSON.parse(rawMsg) as { error?: string };
              if (
                typeof parsedErr?.error === 'string' &&
                (parsedErr.error.toLowerCase().includes('permission') ||
                  parsedErr.error.includes('PERMISSION_DENIED'))
              ) {
                friendly = 'PERMISSION_DENIED: You do not have permission to open this project.';
              }
            } catch {
              // Keep generic friendly message
            }
          } else if (rawMsg && rawMsg.length <= 200) {
            friendly = rawMsg;
          }
          setProjectUrlError(friendly);
          syncProjectUrlParam(null);
        }
      } finally {
        if (!cancelled) {
          setProjectUrlLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user?.uid]);

  const handleImportPortableProject = (data: PortableProjectData) => {
    const importedAnalysis = portableProjectToAnalysisState(data);
    setRawText(data.originalText);
    setProjectType(data.projectType);
    setSourceLanguage(data.sourceLanguage);
    setOutputLanguage(data.outputLanguage);
    setIsExampleLoaded(false);
    setIsEditingOriginal(false);
    setEnhanceWithAi(false);
    setActiveProjectId(null);
    setActiveProjectTitle(data.title);
    setActiveProjectStatus(data.status);
    setActiveProjectVersion(1);
    setPersistedHistoryEvents([]);
    setPendingDecisionEvents([]);
    setLastSyncedFingerprint(null);
    setScopeDriftMessage('');
    setSelectedRequirementId(null);
    syncProjectUrlParam(null);
    setAnalysis(importedAnalysis);
    setReviewTabRequest({ tab: 'review', nonce: Date.now() });
    setActiveView('analyse');
    setMobilePane('review');
    showToast(
      `Imported “${data.title}” into your workspace. Review or click Save to store in your account.`
    );
  };

  const handleNavigate = (page: WorkspacePageId, anchor?: PrivacyAnchorSection) => {
    const resolved = resolveNavigationTarget(page);
    setActiveView(resolved.activePage);
    if (resolved.activePage === 'privacy' && anchor) {
      setPrivacyAnchor({ section: anchor, nonce: Date.now() });
    }
  };

  const handleJumpToRequirement = (reqId: string) => {
    setSelectedRequirementId(reqId);
    setReviewTabRequest({ tab: 'review', nonce: Date.now() });
    setActiveView('analyse');
    setMobilePane('review');
  };

  // Real notifications computed solely from genuine workspace conditions
  const notifications = useMemo(
    () => buildWorkspaceNotifications(user, analysis),
    [user, analysis]
  );

  const isDarkActive =
    themeMode === 'dark' ||
    (themeMode === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const effectiveDisplayName = user
    ? profile?.displayName?.trim() || user.displayName?.trim() || ''
    : '';

  const currentSyncFingerprint = useMemo(
    () =>
      buildProjectSyncFingerprint({
        rawText,
        projectType,
        sourceLanguage,
        outputLanguage,
        analysis,
      }),
    [rawText, projectType, sourceLanguage, outputLanguage, analysis]
  );

  const cloudSyncInfo = useMemo(
    () =>
      resolveCloudSyncInfo({
        activeProjectId,
        activeProjectVersion,
        rawText,
        analysis,
        currentFingerprint: currentSyncFingerprint,
        lastSyncedFingerprint,
        savingProject,
        saveError,
      }),
    [
      activeProjectId,
      activeProjectVersion,
      rawText,
      analysis,
      currentSyncFingerprint,
      lastSyncedFingerprint,
      savingProject,
      saveError,
    ]
  );

  // Warn before closing or refreshing a tab when there are unsaved changes
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (cloudSyncInfo.status !== 'unsaved') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [cloudSyncInfo.status]);

  const hasBlockingModal =
    showIntro ||
    showAuthModal ||
    showOnboarding ||
    showAiConsent ||
    showSaveModal ||
    showHelpDocs ||
    showShortcutsModal ||
    readinessModalOpen;

  useGlobalHotkeys({
    hasBlockingModal,
    onSearch: () => {
      setSearchFocusNonce((n) => n + 1);
    },
    onAnalyse: () => {
      if (hasBlockingModal) return;
      if (activeView !== 'analyse') {
        setActiveView('analyse');
      }
      if (!rawText.trim()) {
        setMobilePane('input');
        setInputFocusNonce((n) => n + 1);
        showToast('Paste a client request, then press Cmd/Ctrl+Enter to analyse.');
        return;
      }
      handleAnalyseClick();
    },
    onSave: () => {
      if (showSaveModal || showAuthModal || showAiConsent || showOnboarding) return;
      if (!analysis) {
        showToast('Run an analysis before saving a project.');
        return;
      }
      handleOpenSaveDialog();
    },
    onExportPdf: () => {
      if (hasBlockingModal) return;
      if (!analysis) {
        showToast('Analyse a request first to download a PDF brief.');
        return;
      }
      const title =
        activeProjectTitle || `${projectType.replace('_', ' ')} Scope Brief`;
      void import('./engine/pdfExport').then(({ downloadBriefAsPdf }) => {
        downloadBriefAsPdf({ title, analysis });
        showToast(`PDF downloaded for “${title}”.`);
      });
    },
    onToggleSidebar: () => {
      setSidebarCollapsed((c) => !c);
    },
    onToggleShortcuts: () => {
      setShowHelpDocs(false);
      setShowShortcutsModal((v) => !v);
    },
    onEscape: () => {
      if (readinessModalOpen) {
        setReadinessModalOpen(false);
        return;
      }
      if (showShortcutsModal) {
        setShowShortcutsModal(false);
        return;
      }
      if (showHelpDocs) {
        setShowHelpDocs(false);
        return;
      }
      if (showAiConsent && !aiLoading) {
        setShowAiConsent(false);
        return;
      }
      if (showSaveModal && !savingProject) {
        setShowSaveModal(false);
        return;
      }
      if (showAuthModal) {
        setShowAuthModal(false);
        return;
      }
      setEscapeNonce((n) => n + 1);
    },
    onNavigate: (page) => {
      handleNavigate(page);
    },
    onGoChordStateChange: setGoChordActive,
  });

  const handleEnterWorkspaceFromIntro = useCallback(
    (options?: { openAuthIfSignedOut?: boolean; openExploreTab?: boolean }) => {
      safeSetStorageItem(INTRO_SKIPPED_STORAGE_KEY, '1');
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      setShowIntro(false);
      setActiveView('overview');
      if (options?.openExploreTab) {
        setBannerMessage('Welcome to Explore BriefReady — start a new project brief or inspect the interactive lifecycle below.');
      }
      if (options?.openAuthIfSignedOut && !user) {
        setShowAuthModal(true);
      }
    },
    [user]
  );

  const handleReplayIntro = useCallback(() => {
    setIntroReplayReveal(true);
    setShowIntro(true);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  if (!authReady) {
    return (
      <MotionConfig reducedMotion="user">
        <BrandLoadingScreen />
      </MotionConfig>
    );
  }

  if (showIntro) {
    return (
      <MotionConfig reducedMotion="user">
        <Suspense fallback={<BrandLoadingScreen />}>
          <CinematicIntroExperience
            isSignedIn={Boolean(user)}
            userDisplayName={effectiveDisplayName}
            playRevealCurtain={introReplayReveal}
            onSkipIntro={() => handleEnterWorkspaceFromIntro({ openExploreTab: true })}
            onGetStarted={() => handleEnterWorkspaceFromIntro({ openAuthIfSignedOut: true })}
            onExploreWorkspace={() => handleEnterWorkspaceFromIntro({ openExploreTab: true })}
            onSignIn={() => setShowAuthModal(true)}
          />
        </Suspense>
        <AuthModal
          open={showAuthModal}
          onClose={() => setShowAuthModal(false)}
          onAuthenticated={() => {
            safeSetStorageItem(INTRO_SKIPPED_STORAGE_KEY, '1');
            setShowIntro(false);
            setActiveView('overview');
            showToast('Signed in to BriefReady.');
          }}
        />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <AppShell
        dict={dict}
        activePage={activeView}
        onNavigate={handleNavigate}
        user={user}
        authReady={authReady}
        profile={profile}
        avatarUrl={avatarUrl}
        uiLanguage={uiLanguage}
        onUiLanguageChange={setUiLanguage}
        isDarkActive={isDarkActive}
        onToggleTheme={() => setThemeMode(isDarkActive ? 'light' : 'dark')}
        sidebarTheme={sidebarTheme}
        projects={projects}
        activeAnalysis={analysis}
        activeProjectTitle={activeProjectTitle}
        onReopenProject={(project) => void handleReopenProject(project)}
        onJumpToRequirement={handleJumpToRequirement}
        onOpenAuth={() => setShowAuthModal(true)}
        onSignOut={async () => {
          resetAllWorkspaceState(true);
          handledUrlProjectKeyRef.current = null;
          initialRequestedProjectRef.current = null;
          await signOut(auth);
          showToast('Signed out.');
        }}
        onOpenHelpDocs={() => setShowHelpDocs(true)}
        onExploreBriefReady={handleReplayIntro}
        onOpenShortcuts={() => setShowShortcutsModal(true)}
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={() => setSidebarCollapsed((c) => !c)}
        searchFocusNonce={searchFocusNonce}
        escapeNonce={escapeNonce}
        goChordActive={goChordActive}
        syncInfo={cloudSyncInfo}
        onSyncStatusClick={() => {
          if (analysis) {
            handleOpenSaveDialog();
          } else {
            setActiveView('analyse');
            setInputFocusNonce((n) => n + 1);
          }
        }}
        notifications={notifications}
      >
        <div className="space-y-4">
          {projectUrlLoading && (
            <div
              role="status"
              className="px-4 py-2.5 rounded-xl bg-[#2563EB]/10 dark:bg-[#2563EB]/20 border border-[#2563EB]/30 text-xs text-[#14243A] dark:text-slate-100"
            >
              Restoring saved project from link...
            </div>
          )}

          {projectUrlError && (
            <div
              role="alert"
              className="px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3"
            >
              <span>{projectUrlError}</span>
              <div className="flex items-center gap-2 shrink-0">
                {!user && (
                  <button
                    type="button"
                    onClick={() => setShowAuthModal(true)}
                    className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white font-semibold"
                  >
                    Sign in
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setProjectUrlError(null)}
                  className="underline"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Global transient banner */}
          {bannerMessage && (
            <div
              role="status"
              className="px-4 py-2.5 rounded-xl bg-[#2563EB]/10 dark:bg-[#2563EB]/20 border border-[#2563EB]/30 text-xs text-[#14243A] dark:text-slate-100 flex items-center justify-between gap-3"
            >
              <span>{bannerMessage}</span>
              <button
                type="button"
                onClick={() => setBannerMessage(null)}
                className="text-xs font-medium text-[#2563EB] dark:text-[#22D3EE] hover:underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* AI Error Banner (honest error while preserving deterministic rule results) */}
          {aiError && activeView === 'analyse' && (
            <div
              role="alert"
              className="px-4 py-3 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-200 flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{aiError}</span>
              </div>
              <button
                type="button"
                onClick={() => setAiError(null)}
                className="underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          <WorkspacePageRenderer
            activeView={activeView}
            setActiveView={setActiveView}
            mobilePane={mobilePane}
            setMobilePane={setMobilePane}
            dict={dict}
            user={user}
            profile={profile}
            setProfile={setProfile}
            avatarUrl={avatarUrl}
            setAvatarUrl={setAvatarUrl}
            effectiveDisplayName={effectiveDisplayName}
            projects={projects}
            setProjects={setProjects}
            projectsLoading={projectsLoading}
            refreshProjects={refreshProjects}
            analysis={analysis}
            rawText={rawText}
            setRawText={setRawText}
            projectType={projectType}
            setProjectType={setProjectType}
            sourceLanguage={sourceLanguage}
            setSourceLanguage={setSourceLanguage}
            outputLanguage={outputLanguage}
            setOutputLanguage={setOutputLanguage}
            enhanceWithAi={enhanceWithAi}
            setEnhanceWithAi={setEnhanceWithAi}
            isExampleLoaded={isExampleLoaded}
            isEditingOriginal={isEditingOriginal}
            setIsEditingOriginal={setIsEditingOriginal}
            validationError={validationError}
            setValidationError={setValidationError}
            aiLoading={aiLoading || localAnalysing}
            aiAssistInFlight={aiLoading}
            aiBudgetNotice={aiBudgetNotice}
            aiUnavailableNotice={aiError}
            onCancelAi={handleCancelAiAssist}
            inputFocusNonce={inputFocusNonce}
            selectedRequirementId={selectedRequirementId}
            setSelectedRequirementId={setSelectedRequirementId}
            reviewTabRequest={reviewTabRequest}
            setReviewTabRequest={setReviewTabRequest}
            reviewReplySeed={reviewReplySeed}
            setReviewReplySeed={setReviewReplySeed}
            activeProjectId={activeProjectId}
            setActiveProjectId={setActiveProjectId}
            activeProjectTitle={activeProjectTitle}
            setActiveProjectTitle={setActiveProjectTitle}
            activeProjectStatus={activeProjectStatus}
            setActiveProjectStatus={setActiveProjectStatus}
            activeProjectVersion={activeProjectVersion}
            setLastSyncedFingerprint={setLastSyncedFingerprint}
            persistedHistoryEvents={persistedHistoryEvents}
            scopeDriftMessage={scopeDriftMessage}
            setScopeDriftMessage={setScopeDriftMessage}
            scopeDriftAiLoading={scopeDriftAiLoading}
            scopeDriftAiUnavailableNotice={scopeDriftAiNotice}
            onCancelScopeDriftAi={handleCancelScopeDriftAi}
            themeMode={themeMode}
            setThemeMode={setThemeMode}
            sidebarTheme={sidebarTheme}
            onSidebarThemeChange={setSidebarTheme}
            uiLanguage={uiLanguage}
            setUiLanguage={setUiLanguage}
            privacyAnchor={privacyAnchor}
            showToast={showToast}
            onOpenAuth={() => setShowAuthModal(true)}
            onOpenSaveDialog={handleOpenSaveDialog}
            onOpenReadinessReport={() => setReadinessModalOpen(true)}
            onReplayIntro={handleReplayIntro}
            executeLocalAnalysis={executeLocalAnalysis}
            handleAnalyseClick={handleAnalyseClick}
            handleClear={handleClear}
            handleLoadExample={handleLoadExample}
            handleLoadSampleAndOpen={handleLoadSampleAndOpen}
            handleReopenProject={handleReopenProject}
            handleImportPortableProject={handleImportPortableProject}
            handleJumpToRequirement={handleJumpToRequirement}
            handleManualEstimateChange={handleManualEstimateChange}
            handleApproveNeedsReview={handleApproveNeedsReview}
            handleUpdateRequirement={handleUpdateRequirement}
            handleDeleteRequirement={handleDeleteRequirement}
            handleAddManualRequirement={handleAddManualRequirement}
            handleAnswerQuestion={handleAnswerQuestion}
            handleUpdateQuestion={handleUpdateQuestion}
            handleRegenerateQuestion={handleRegenerateQuestion}
            handleDismissOrDeleteQuestion={handleDismissOrDeleteQuestion}
            handleAddCustomQuestion={handleAddCustomQuestion}
            handleToggleNaDecision={handleToggleNaDecision}
            handleDismissContradiction={handleDismissContradiction}
            handleUpdateBriefOverride={handleUpdateBriefOverride}
            handleToggleDeliverableCheck={handleToggleDeliverableCheck}
            handleResetBriefOverrides={handleResetBriefOverrides}
            handleCompareScopeDrift={handleCompareScopeDrift}
            handleDecideScopeChange={handleDecideScopeChange}
            handleCreateChangeRequest={createChangeRequestInternal}
            handleUpdateConversationThread={handleUpdateConversationThread}
            handleApplyConversationToBrief={handleApplyConversationToBrief}
            handleLockInitialScopeVersion={handleLockInitialScopeVersion}
            handleGenerateChangeRequestReviewLink={handleGenerateChangeRequestReviewLink}
            handleApproveChangeRequestDirect={handleApproveChangeRequestDirect}
            handleRejectChangeRequest={handleRejectChangeRequest}
            handlePrepareClientApproval={handlePrepareClientApproval}
            handleRevokeClientReviewLink={handleRevokeClientReviewLink}
            handleSyncClientReviewStatuses={handleSyncClientReviewStatuses}
          />
        </div>
      </AppShell>

      {/* Modals */}
      <AuthModal
        open={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onAuthenticated={() => {
          showToast('Signed in to BriefReady.');
        }}
      />

      {profile && (
        <OnboardingModal
          open={showOnboarding}
          initialProfile={profile}
          onComplete={async (updated) => {
            try {
              await saveUserProfile(updated, !profile.createdAt);
              setProfile({ ...updated, createdAt: new Date().toISOString() });
              setUiLanguage(updated.preferredLanguage);
              setProjectType(updated.defaultProjectType);
            } finally {
              setShowOnboarding(false);
            }
          }}
          onSkip={() => setShowOnboarding(false)}
        />
      )}

      <AiConsentModal
        open={showAiConsent}
        textToSend={rawText}
        projectType={projectType}
        loading={aiLoading}
        onConfirmSend={handleConfirmSendToAi}
        onSkipAi={() => {
          setShowAiConsent(false);
          setEnhanceWithAi(false);
        }}
        onCancelAi={handleCancelAiAssist}
        onClose={() => {
          if (aiLoading) {
            handleCancelAiAssist();
          } else {
            setShowAiConsent(false);
          }
        }}
      />

      <SaveProjectModal
        open={showSaveModal}
        isUpdating={Boolean(activeProjectId)}
        initialTitle={
          activeProjectTitle ||
          (analysis
            ? `${projectType.replace('_', ' ')} scope (${new Date().toLocaleDateString()})`
            : '')
        }
        initialStatus={activeProjectStatus}
        originalLength={analysis?.originalText.length ?? 0}
        requirementsCount={analysis?.requirements.length ?? 0}
        questionsCount={analysis?.questions.length ?? 0}
        saving={savingProject}
        error={saveError}
        onConfirmSave={handleConfirmSaveProject}
        onClose={() => setShowSaveModal(false)}
      />

      {showHelpDocs && (
        <Suspense fallback={null}>
          <HelpDocsModal
            open={showHelpDocs}
            onClose={() => setShowHelpDocs(false)}
            onExploreBriefReady={handleReplayIntro}
          />
        </Suspense>
      )}

      <KeyboardShortcutsModal
        open={showShortcutsModal}
        onClose={() => setShowShortcutsModal(false)}
      />

      {analysis && readinessModalOpen && (
        <Suspense fallback={null}>
          <ReadinessReportModal
            open={readinessModalOpen}
            onClose={() => setReadinessModalOpen(false)}
            projectTitle={activeProjectTitle || `${projectType.replace('_', ' ')} Scope Brief`}
            projectStatus={activeProjectStatus}
            projectVersion={activeProjectVersion}
            ownerName={effectiveDisplayName}
            analysis={analysis}
            onNotify={showToast}
          />
        </Suspense>
      )}
    </MotionConfig>
  );
}
