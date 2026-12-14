import React, { Suspense, lazy } from 'react';
import { signOut, type User } from 'firebase/auth';
import type {
  AnalysisLanguage,
  AnalysisState,
  BriefSections,
  BriefSectionItem,
  Category,
  Classification,
  ConversationDecisionItem,
  ConversationThread,
  CoreDecision,
  PortableProjectData,
  Priority,
  ProjectDecisionEvent,
  ProjectStatus,
  ProjectType,
  Requirement,
  ReviewRequestRecord,
  SavedProject,
  ScopeChangeRecord,
  ScopeDriftClassification,
  ScopeDriftDecision,
  SupportedUiLanguage,
  UserProfile,
} from '../engine/core';
import type { Dictionary } from '../i18n';
import { auth } from '../firebase/firebase';
import {
  deleteAccountAndAllData,
  deleteAllUserProjects,
  deleteProjectRecursively,
  duplicateSavedProject,
  exportAllUserData,
  renameOrUpdateProjectStatus,
  saveUserProfile,
} from '../firebase/projectStore';
import {
  PROJECT_TABS,
  resolveNavigationTarget,
  type SidebarThemeMode,
} from '../config/navigation';
import type { PrivacyAnchorSection, WorkspacePageId } from './AppShell';
import { ClarityBar } from './ClarityBar';
import { CreateProjectBriefHeader } from './CreateProjectBriefHeader';
import { EvidenceIntelligencePanel } from './EvidenceIntelligencePanel';
import { type ReplyFocusSeed } from './OfficialReplyComposer';
import { EXAMPLE_REQUESTS, OriginalRequestPanel } from './OriginalRequestPanel';
import { OverviewView } from './OverviewView';
import { type ThemeMode } from './PrivacySettingsView';
import { ReviewPanel, type ReviewTabId } from './ReviewPanel';

const ProjectsView = lazy(() =>
  import('./ProjectsView').then((m) => ({ default: m.ProjectsView }))
);
const SavedBriefsView = lazy(() =>
  import('./SavedBriefsView').then((m) => ({ default: m.SavedBriefsView }))
);
const ScopeGapRadarView = lazy(() =>
  import('./ScopeGapRadarView').then((m) => ({ default: m.ScopeGapRadarView }))
);
const ScopeDriftView = lazy(() =>
  import('./ScopeDriftView').then((m) => ({ default: m.ScopeDriftView }))
);
const ScopeVersionsView = lazy(() =>
  import('./ScopeVersionsView').then((m) => ({ default: m.ScopeVersionsView }))
);
const MultilingualAnalysisView = lazy(() =>
  import('./MultilingualAnalysisView').then((m) => ({ default: m.MultilingualAnalysisView }))
);
const ConversationIntelligenceView = lazy(() =>
  import('./ConversationIntelligenceView').then((m) => ({
    default: m.ConversationIntelligenceView,
  }))
);
const ClientCommunicationPageView = lazy(() =>
  import('./ClientCommunicationPageView').then((m) => ({
    default: m.ClientCommunicationPageView,
  }))
);
const TimelinePageView = lazy(() =>
  import('./TimelinePageView').then((m) => ({ default: m.TimelinePageView }))
);
const TraceabilityPageView = lazy(() =>
  import('./TraceabilityPageView').then((m) => ({ default: m.TraceabilityPageView }))
);
const ClientApprovalsView = lazy(() =>
  import('./ClientApprovalsView').then((m) => ({ default: m.ClientApprovalsView }))
);
const PrivacySettingsView = lazy(() =>
  import('./PrivacySettingsView').then((m) => ({ default: m.PrivacySettingsView }))
);
const ScopeCraft3DGame = lazy(() =>
  import('./ScopeCraft3DGame').then((m) => ({ default: m.ScopeCraft3DGame }))
);

const LazyViewFallback: React.FC = () => (
  <div
    role="status"
    aria-live="polite"
    className="rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] p-8 flex items-center justify-center gap-3 text-xs font-medium text-[#475569] dark:text-slate-300"
  >
    <span className="w-4 h-4 rounded-full border-2 border-[#2563EB]/30 border-t-[#2563EB] animate-spin" />
    <span>Loading workspace view...</span>
  </div>
);

export interface WorkspacePageRendererProps {
  activeView: WorkspacePageId;
  setActiveView: (page: WorkspacePageId) => void;
  mobilePane: 'input' | 'review';
  setMobilePane: (pane: 'input' | 'review') => void;
  dict: Dictionary;
  user: User | null;
  profile: UserProfile | null;
  setProfile: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  avatarUrl: string | null;
  setAvatarUrl: (url: string | null) => void;
  effectiveDisplayName: string;
  projects: SavedProject[];
  setProjects: React.Dispatch<React.SetStateAction<SavedProject[]>>;
  projectsLoading: boolean;
  refreshProjects: (uid: string) => Promise<void>;
  analysis: AnalysisState | null;
  rawText: string;
  setRawText: (text: string) => void;
  projectType: ProjectType;
  setProjectType: (type: ProjectType) => void;
  sourceLanguage: AnalysisLanguage;
  setSourceLanguage: (lang: AnalysisLanguage) => void;
  outputLanguage: SupportedUiLanguage;
  setOutputLanguage: (lang: SupportedUiLanguage) => void;
  enhanceWithAi: boolean;
  setEnhanceWithAi: (v: boolean) => void;
  isExampleLoaded: boolean;
  isEditingOriginal: boolean;
  setIsEditingOriginal: (v: boolean) => void;
  validationError: string | null;
  setValidationError: (err: string | null) => void;
  aiLoading: boolean;
  aiAssistInFlight?: boolean;
  aiBudgetNotice: string | null;
  aiUnavailableNotice?: string | null;
  onCancelAi?: () => void;
  inputFocusNonce: number;
  selectedRequirementId: string | null;
  setSelectedRequirementId: (id: string | null) => void;
  reviewTabRequest: { tab: ReviewTabId; nonce: number } | null;
  setReviewTabRequest: (req: { tab: ReviewTabId; nonce: number } | null) => void;
  reviewReplySeed: ReplyFocusSeed | null;
  setReviewReplySeed: (seed: ReplyFocusSeed | null) => void;
  activeProjectId: string | null;
  setActiveProjectId: (id: string | null) => void;
  activeProjectTitle: string;
  setActiveProjectTitle: (title: string) => void;
  activeProjectStatus: ProjectStatus;
  setActiveProjectStatus: (status: ProjectStatus) => void;
  activeProjectVersion: number;
  setLastSyncedFingerprint: (fp: string | null) => void;
  persistedHistoryEvents: ProjectDecisionEvent[];
  scopeDriftMessage: string;
  setScopeDriftMessage: (msg: string) => void;
  scopeDriftAiLoading: boolean;
  scopeDriftAiUnavailableNotice?: string | null;
  onCancelScopeDriftAi?: () => void;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  sidebarTheme?: SidebarThemeMode;
  onSidebarThemeChange?: (theme: SidebarThemeMode) => void;
  uiLanguage: SupportedUiLanguage;
  setUiLanguage: (lang: SupportedUiLanguage) => void;
  privacyAnchor: { section: PrivacyAnchorSection; nonce: number } | null;
  showToast: (msg: string) => void;
  onOpenAuth: () => void;
  onOpenSaveDialog: () => void;
  onOpenReadinessReport: () => void;
  onReplayIntro: () => void;
  executeLocalAnalysis: (
    manualLanguageOverride?: boolean
  ) => Promise<AnalysisState | null> | AnalysisState | null;
  handleAnalyseClick: () => void | Promise<void>;
  handleClear: () => void;
  handleLoadExample: (key: keyof typeof EXAMPLE_REQUESTS) => void;
  handleLoadSampleAndOpen: () => void;
  handleReopenProject: (project: SavedProject, targetTab?: ReviewTabId) => Promise<void>;
  handleImportPortableProject?: (data: PortableProjectData) => Promise<void> | void;
  handleJumpToRequirement: (reqId: string) => void;
  handleManualEstimateChange: (minutes: number | null) => void;
  handleApproveNeedsReview: (reqId: string) => void;
  handleUpdateRequirement: (
    reqId: string,
    updates: Partial<Pick<Requirement, 'description' | 'classification' | 'dismissed'>>
  ) => void;
  handleDeleteRequirement: (reqId: string) => void;
  handleAddManualRequirement: (params: {
    description: string;
    category: Category;
    classification: Classification;
  }) => void;
  handleAnswerQuestion: (questionId: string, answer: string) => void;
  handleUpdateQuestion: (questionId: string, text: string) => void;
  handleRegenerateQuestion: (questionId: string) => void;
  handleDismissOrDeleteQuestion: (
    questionId: string,
    mode: 'dismiss' | 'delete' | 'reopen',
    reason?: string
  ) => void;
  handleAddCustomQuestion: (params: { text: string; priority: Priority; reason: string }) => void;
  handleToggleNaDecision: (decision: CoreDecision) => void;
  handleDismissContradiction: (contradictionId: string) => void;
  handleUpdateBriefOverride: (
    field: keyof BriefSections,
    value: BriefSectionItem[] | string
  ) => void;
  handleToggleDeliverableCheck: (itemId: string) => void;
  handleResetBriefOverrides: () => void;
  handleCompareScopeDrift: (newMessage: string, useAiAssist: boolean) => Promise<void>;
  handleDecideScopeChange: (
    changeId: string,
    decision: ScopeDriftDecision,
    dismissReason?: string
  ) => void;
  handleCreateChangeRequest: (params: {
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
  }) => Promise<void>;
  handleUpdateConversationThread: (nextThread: ConversationThread) => void;
  handleApplyConversationToBrief: (thread: ConversationThread) => void;
  handleLockInitialScopeVersion: (approvedBy: string) => Promise<void>;
  handleGenerateChangeRequestReviewLink: (
    crId: string,
    recipientLabel: string,
    expiresInDays: number
  ) => Promise<void>;
  handleApproveChangeRequestDirect: (
    crId: string,
    approvedBy: string,
    feedback?: string
  ) => Promise<void>;
  handleRejectChangeRequest: (
    crId: string,
    rejectedBy: string,
    feedback?: string
  ) => Promise<void>;
  handlePrepareClientApproval: (params: {
    recipientLabel: string;
    expiresInDays: number;
  }) => Promise<void>;
  handleRevokeClientReviewLink: (request: ReviewRequestRecord) => Promise<void>;
  handleSyncClientReviewStatuses: () => Promise<void>;
}

export const WorkspacePageRenderer: React.FC<WorkspacePageRendererProps> = (props) => {
  const {
    activeView,
    setActiveView,
    mobilePane,
    setMobilePane,
    dict,
    user,
    profile,
    setProfile,
    avatarUrl,
    setAvatarUrl,
    effectiveDisplayName,
    projects,
    setProjects,
    projectsLoading,
    refreshProjects,
    analysis,
    rawText,
    setRawText,
    projectType,
    setProjectType,
    sourceLanguage,
    setSourceLanguage,
    outputLanguage,
    setOutputLanguage,
    enhanceWithAi,
    setEnhanceWithAi,
    isExampleLoaded,
    isEditingOriginal,
    setIsEditingOriginal,
    validationError,
    setValidationError,
    aiLoading,
    aiAssistInFlight = false,
    aiBudgetNotice,
    aiUnavailableNotice = null,
    onCancelAi,
    inputFocusNonce,
    selectedRequirementId,
    setSelectedRequirementId,
    reviewTabRequest,
    setReviewTabRequest,
    reviewReplySeed,
    setReviewReplySeed,
    activeProjectId,
    setActiveProjectId,
    activeProjectTitle,
    setActiveProjectTitle,
    activeProjectStatus,
    setActiveProjectStatus,
    activeProjectVersion,
    setLastSyncedFingerprint,
    persistedHistoryEvents,
    scopeDriftMessage,
    setScopeDriftMessage,
    scopeDriftAiLoading,
    scopeDriftAiUnavailableNotice = null,
    onCancelScopeDriftAi,
    themeMode,
    setThemeMode,
    sidebarTheme = 'dark',
    onSidebarThemeChange,
    uiLanguage,
    setUiLanguage,
    privacyAnchor,
    showToast,
    onOpenAuth,
    onOpenSaveDialog,
    onOpenReadinessReport,
    onReplayIntro,
    executeLocalAnalysis,
    handleAnalyseClick,
    handleClear,
    handleLoadExample,
    handleLoadSampleAndOpen,
    handleReopenProject,
    handleImportPortableProject,
    handleJumpToRequirement,
    handleManualEstimateChange,
    handleApproveNeedsReview,
    handleUpdateRequirement,
    handleDeleteRequirement,
    handleAddManualRequirement,
    handleAnswerQuestion,
    handleUpdateQuestion,
    handleRegenerateQuestion,
    handleDismissOrDeleteQuestion,
    handleAddCustomQuestion,
    handleToggleNaDecision,
    handleDismissContradiction,
    handleUpdateBriefOverride,
    handleToggleDeliverableCheck,
    handleResetBriefOverrides,
    handleCompareScopeDrift,
    handleDecideScopeChange,
    handleCreateChangeRequest,
    handleUpdateConversationThread,
    handleApplyConversationToBrief,
    handleLockInitialScopeVersion,
    handleGenerateChangeRequestReviewLink,
    handleApproveChangeRequestDirect,
    handleRejectChangeRequest,
    handlePrepareClientApproval,
    handleRevokeClientReviewLink,
    handleSyncClientReviewStatuses,
  } = props;

  const navMeta = resolveNavigationTarget(activeView);
  const showProjectTabs =
    Boolean(analysis) &&
    activeView !== 'overview' &&
    activeView !== 'projects' &&
    activeView !== 'briefs' &&
    activeView !== 'privacy';

  const isNewBriefSection =
    activeView === 'analyse' || activeView === 'conversation' || activeView === 'multilingual';
  const isProjectsSection = activeView === 'projects' || activeView === 'briefs';
  const isScopeSection = activeView === 'scope_drift' || activeView === 'scope_versions';
  const isClientSection = activeView === 'communication' || activeView === 'approvals';

  const renderProjectTabsBar = () => {
    if (!showProjectTabs) return null;
    return (
      <nav
        aria-label="Open project workspace tabs"
        className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-2xl bg-white dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] shadow-[0_1px_2px_rgba(16,33,61,0.04),0_6px_18px_-8px_rgba(16,33,61,0.08)]"
      >
        <span className="text-[11px] font-bold uppercase tracking-wider text-[#475569] dark:text-slate-300 px-2 shrink-0 max-w-[220px] truncate">
          {activeProjectTitle || 'Current analysis'}
        </span>
        <div className="flex flex-wrap items-center gap-1">
          {PROJECT_TABS.map((tab) => {
            const active = navMeta.projectTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveView(tab.targetPage)}
                className={`px-3 py-1.5 min-h-[34px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-[#2563EB] to-[#3B82F6] text-white shadow-[0_4px_12px_-3px_rgba(37,99,235,0.5)]'
                    : 'text-[#475569] dark:text-slate-300 hover:bg-[#F5F8FD] dark:hover:bg-[#13325C] hover:text-[#10213D] dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </nav>
    );
  };

  const renderSectionTabs = () => {
    if (isNewBriefSection) {
      const modes: Array<{ id: WorkspacePageId; label: string }> = [
        { id: 'analyse', label: 'Paste an email or brief' },
        { id: 'conversation', label: 'Paste a chat thread' },
        { id: 'multilingual', label: 'Languages' },
      ];
      return (
        <div
          role="tablist"
          aria-label="New Brief input mode"
          className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-xl bg-[#F1F5F9] dark:bg-[#071A33] border border-[#E2E8F0] dark:border-[#1E3A5F]"
        >
          {modes.map((m) => {
            const active = activeView === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveView(m.id)}
                className={`px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-white dark:bg-[#0B2545] text-[#071A33] dark:text-white shadow-xs border border-[#E2E8F0] dark:border-[#2B4C7E]'
                    : 'text-[#475569] dark:text-slate-300 hover:text-[#071A33] dark:hover:text-white'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      );
    }

    if (isProjectsSection) {
      const tabs: Array<{ id: WorkspacePageId; label: string }> = [
        { id: 'projects', label: 'All projects' },
        { id: 'briefs', label: 'Saved briefs' },
      ];
      return (
        <div
          role="tablist"
          aria-label="Projects sections"
          className="inline-flex flex-wrap items-center gap-1.5 p-1.5 rounded-xl bg-[#F1F5F9] dark:bg-[#071A33] border border-[#E2E8F0] dark:border-[#1E3A5F]"
        >
          {tabs.map((t) => {
            const active = activeView === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveView(t.id)}
                className={`px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-white dark:bg-[#0B2545] text-[#071A33] dark:text-white shadow-xs border border-[#E2E8F0] dark:border-[#2B4C7E]'
                    : 'text-[#475569] dark:text-slate-300 hover:text-[#071A33] dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      );
    }

    if (isScopeSection) {
      const tabs: Array<{ id: WorkspacePageId; label: string }> = [
        { id: 'scope_drift', label: 'Scope changes' },
        { id: 'scope_versions', label: 'Versions and change requests' },
      ];
      return (
        <div
          role="tablist"
          aria-label="Scope control sections"
          className="inline-flex flex-wrap items-center gap-1.5 p-1.5 rounded-xl bg-[#F1F5F9] dark:bg-[#071A33] border border-[#E2E8F0] dark:border-[#1E3A5F]"
        >
          {tabs.map((t) => {
            const active = activeView === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveView(t.id)}
                className={`px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-white dark:bg-[#0B2545] text-[#071A33] dark:text-white shadow-xs border border-[#E2E8F0] dark:border-[#2B4C7E]'
                    : 'text-[#475569] dark:text-slate-300 hover:text-[#071A33] dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      );
    }

    if (isClientSection) {
      const tabs: Array<{ id: WorkspacePageId; label: string }> = [
        { id: 'communication', label: 'Messages' },
        { id: 'approvals', label: 'Sign-off' },
      ];
      return (
        <div
          role="tablist"
          aria-label="Client collaboration sections"
          className="inline-flex flex-wrap items-center gap-1.5 p-1.5 rounded-xl bg-[#F1F5F9] dark:bg-[#071A33] border border-[#E2E8F0] dark:border-[#1E3A5F]"
        >
          {tabs.map((t) => {
            const active = activeView === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveView(t.id)}
                className={`px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-white dark:bg-[#0B2545] text-[#071A33] dark:text-white shadow-xs border border-[#E2E8F0] dark:border-[#2B4C7E]'
                    : 'text-[#475569] dark:text-slate-300 hover:text-[#071A33] dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      );
    }

    return null;
  };

  if (activeView === 'overview') {
    return (
      <OverviewView
        isSignedIn={Boolean(user)}
        displayName={effectiveDisplayName}
        profile={profile}
        projects={projects}
        activeAnalysis={analysis}
        activeProjectTitle={activeProjectTitle}
        onNavigate={(page) => setActiveView(page)}
        onStartNewAnalysis={() => {
          handleClear();
          setActiveView('analyse');
        }}
        onLoadSampleAndOpen={handleLoadSampleAndOpen}
        onReopenProject={(project) => void handleReopenProject(project)}
        onOpenAuth={onOpenAuth}
      />
    );
  }

  if (activeView === 'analyse') {
    return (
      <div className="space-y-4">
        {renderProjectTabsBar()}
        {renderSectionTabs()}
        <CreateProjectBriefHeader
          tagline={dict.tagline}
          isSavedProject={Boolean(activeProjectId)}
          projectTitle={activeProjectTitle || null}
          hasAnalysis={Boolean(analysis)}
          analysisDurationMs={analysis?.analysisDurationMs ?? null}
          manualEstimateMinutes={analysis?.manualEstimateMinutes ?? null}
          onManualEstimateChange={handleManualEstimateChange}
        />

        {analysis && (
          <ClarityBar
            dict={dict}
            clarity={analysis.clarity}
            history={analysis.clarityHistory}
            onToggleNa={handleToggleNaDecision}
            onViewUnsettled={() => {
              setReviewTabRequest({ tab: 'questions', nonce: Date.now() });
              setMobilePane('review');
            }}
          />
        )}

        {analysis && (
          <div className="flex lg:hidden items-center gap-1 p-1 bg-[#F5F8FD] dark:bg-[#0B2545] border border-[#E2E8F0] dark:border-[#1E3A5F] rounded-xl">
            <button
              type="button"
              onClick={() => setMobilePane('input')}
              className={`flex-1 py-2 min-h-[44px] text-xs font-medium rounded-lg transition-colors ${
                mobilePane === 'input'
                  ? 'bg-white dark:bg-[#13325C] text-[#10243A] dark:text-white shadow-xs'
                  : 'text-[#475569] dark:text-slate-300'
              }`}
            >
              {dict.input.heading}
            </button>
            <button
              type="button"
              onClick={() => setMobilePane('review')}
              className={`flex-1 py-2 min-h-[44px] text-xs font-medium rounded-lg transition-colors ${
                mobilePane === 'review'
                  ? 'bg-white dark:bg-[#13325C] text-[#10243A] dark:text-white shadow-xs'
                  : 'text-[#475569] dark:text-slate-300'
              }`}
            >
              {dict.tabs.review} &amp; {dict.tabs.brief}
            </button>
          </div>
        )}

        <div
          className={`grid grid-cols-1 lg:grid-cols-12 gap-5 ${
            analysis ? 'items-start' : 'items-stretch'
          }`}
        >
          <div
            className={`lg:col-span-5 ${
              analysis && mobilePane === 'review' ? 'hidden lg:block' : 'block'
            }`}
          >
            <OriginalRequestPanel
              dict={dict}
              rawText={rawText}
              onRawTextChange={(val) => {
                setRawText(val);
                if (validationError) setValidationError(null);
              }}
              projectType={projectType}
              onProjectTypeChange={setProjectType}
              sourceLanguage={sourceLanguage}
              onSourceLanguageChange={setSourceLanguage}
              outputLanguage={outputLanguage}
              onOutputLanguageChange={setOutputLanguage}
              enhanceWithAi={enhanceWithAi}
              onEnhanceWithAiChange={setEnhanceWithAi}
              isAnalysed={Boolean(analysis)}
              isEditingOriginal={isEditingOriginal}
              onToggleEditOriginal={setIsEditingOriginal}
              isExampleLoaded={isExampleLoaded}
              onLoadExample={handleLoadExample}
              requirements={analysis?.requirements ?? []}
              selectedRequirementId={selectedRequirementId}
              onSelectRequirement={(id) => {
                setSelectedRequirementId(id);
                setMobilePane('review');
              }}
              validationError={validationError}
              aiLoading={aiLoading}
              onAnalyse={handleAnalyseClick}
              onClear={handleClear}
              onOpenSave={onOpenSaveDialog}
              savedProjectTitle={activeProjectTitle || null}
              focusInputNonce={inputFocusNonce}
              isSignedIn={Boolean(user)}
              onOpenAuth={onOpenAuth}
              aiBudgetNotice={aiBudgetNotice}
              aiAssistInFlight={aiAssistInFlight}
              onCancelAi={onCancelAi}
            />
          </div>

          <div
            className={`lg:col-span-7 ${
              analysis && mobilePane === 'input' ? 'hidden lg:block' : 'block'
            }`}
          >
            {analysis ? (
              <ReviewPanel
                dict={dict}
                analysis={analysis}
                projectTitle={activeProjectTitle}
                defaultPersonName={profile?.displayName || user?.displayName || ''}
                selectedRequirementId={selectedRequirementId}
                externalTabRequest={reviewTabRequest}
                externalReplySeed={reviewReplySeed}
                onSelectRequirement={setSelectedRequirementId}
                onApproveNeedsReview={handleApproveNeedsReview}
                onUpdateRequirement={handleUpdateRequirement}
                onDeleteRequirement={handleDeleteRequirement}
                onAddManualRequirement={handleAddManualRequirement}
                onAnswerQuestion={handleAnswerQuestion}
                onUpdateQuestion={handleUpdateQuestion}
                onRegenerateQuestion={handleRegenerateQuestion}
                onDismissOrDeleteQuestion={handleDismissOrDeleteQuestion}
                onAddCustomQuestion={handleAddCustomQuestion}
                onDismissContradiction={handleDismissContradiction}
                onUpdateBriefOverride={handleUpdateBriefOverride}
                onToggleDeliverableCheck={handleToggleDeliverableCheck}
                onResetBriefOverrides={handleResetBriefOverrides}
                onOpenReadinessReport={onOpenReadinessReport}
                aiUnavailableNotice={aiUnavailableNotice}
              />
            ) : (
              <EvidenceIntelligencePanel />
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {renderProjectTabsBar()}
      {renderSectionTabs()}
      <Suspense fallback={<LazyViewFallback />}>
        {activeView === 'projects' && (
        <ProjectsView
          dict={dict}
          isSignedIn={Boolean(user)}
          loading={projectsLoading}
          projects={projects}
          onSignInClick={onOpenAuth}
          onStartNewAnalysis={() => {
            handleClear();
            setActiveView('analyse');
          }}
          onReopenProject={(project) => void handleReopenProject(project)}
          onRenameOrStatus={async (id, title, status) => {
            await renameOrUpdateProjectStatus(id, title, status);
            if (id === activeProjectId) {
              setActiveProjectTitle(title);
              setActiveProjectStatus(status);
            }
            if (user) await refreshProjects(user.uid);
            showToast('Project updated.');
          }}
          onDuplicateProject={async (project) => {
            await duplicateSavedProject(project);
            if (user) await refreshProjects(user.uid);
            showToast(`Duplicated “${project.title}”.`);
          }}
          onDeleteProject={async (project) => {
            if (!user) return;
            await deleteProjectRecursively(project.id, user.uid, project.reviewRequests);
            if (activeProjectId === project.id) {
              setActiveProjectId(null);
              setActiveProjectTitle('');
              setLastSyncedFingerprint(null);
            }
            await refreshProjects(user.uid);
            showToast(`Deleted “${project.title}” and its audit history.`);
          }}
          onImportProject={handleImportPortableProject}
        />
      )}

      {activeView === 'briefs' && (
        <SavedBriefsView
          isSignedIn={Boolean(user)}
          projects={projects}
          activeAnalysis={analysis}
          activeProjectId={activeProjectId}
          activeProjectTitle={activeProjectTitle}
          onReopenProjectToBrief={(project) => void handleReopenProject(project, 'brief')}
          onOpenActiveBrief={() => {
            setReviewTabRequest({ tab: 'brief', nonce: Date.now() });
            setActiveView('analyse');
            setMobilePane('review');
          }}
          onStartNewAnalysis={() => {
            handleClear();
            setActiveView('analyse');
          }}
          onSignInClick={onOpenAuth}
          onNotify={showToast}
        />
      )}

      {activeView === 'radar' && (
        <ScopeGapRadarView
          analysis={analysis}
          projectTitle={activeProjectTitle}
          projects={projects}
          onStartNewAnalysis={() => {
            handleClear();
            setActiveView('analyse');
          }}
          onReopenProject={(project) => void handleReopenProject(project)}
          onAnswerQuestion={handleAnswerQuestion}
          onDismissOrDeleteQuestion={handleDismissOrDeleteQuestion}
          onDismissContradiction={handleDismissContradiction}
          onToggleNaDecision={handleToggleNaDecision}
          onNavigateToRequirement={handleJumpToRequirement}
          onOpenReplyForQuestion={(q) => {
            setReviewReplySeed({
              itemId: q.id,
              quoteExcerpt: q.text,
              nonce: Date.now(),
              templateId: 'initial_clarification',
            });
            setActiveView('communication');
          }}
          onOpenProjects={() => setActiveView('projects')}
          onOpenAnalyseWorkspace={() => setActiveView('analyse')}
        />
      )}

      {activeView === 'scope_drift' && (
        <ScopeDriftView
          analysis={analysis}
          projectTitle={activeProjectTitle}
          projects={projects}
          newMessageText={scopeDriftMessage}
          onNewMessageTextChange={setScopeDriftMessage}
          onCompareMessage={handleCompareScopeDrift}
          comparingAi={scopeDriftAiLoading}
          onCancelAi={onCancelScopeDriftAi}
          aiUnavailableNotice={scopeDriftAiUnavailableNotice}
          onDecideScopeChange={handleDecideScopeChange}
          onCreateChangeRequest={(change: ScopeChangeRecord) =>
            void handleCreateChangeRequest({
              title: change.title,
              proposedChange: change.description,
              classification: change.classification,
              originalQuote: change.newQuote,
              baselineQuote: change.baselineQuote,
              baselineDescription: change.baselineDescription,
              supportingExplanation: `${change.reason} ${change.impactSummary}`.trim(),
              sourceScopeChangeId: change.id,
            })
          }
          onSendToCommunication={(changes) => {
            setReviewReplySeed({
              itemId: null,
              quoteExcerpt: changes.map((c) => c.newQuote || c.description).join('\n'),
              nonce: Date.now(),
              templateId: 'scope_change_notification',
              scopeChangeIds: changes.map((c) => c.id),
            });
            setActiveView('communication');
          }}
          onStartNewAnalysis={() => {
            handleClear();
            setActiveView('analyse');
          }}
          onReopenProject={(project) => void handleReopenProject(project)}
          onOpenAnalyseWorkspace={() => setActiveView('analyse')}
          isSignedIn={Boolean(user)}
          onOpenAuth={onOpenAuth}
          aiBudgetNotice={aiBudgetNotice}
        />
      )}

      {activeView === 'scope_versions' && (
        <ScopeVersionsView
          analysis={analysis}
          projectId={activeProjectId}
          projectTitle={activeProjectTitle}
          projects={projects}
          isSignedIn={Boolean(user && user.emailVerified)}
          onReopenProject={(project) => void handleReopenProject(project)}
          onStartNewAnalysis={() => {
            handleClear();
            setActiveView('analyse');
          }}
          onOpenSaveProject={onOpenSaveDialog}
          onLockInitialVersion={handleLockInitialScopeVersion}
          onCreateManualChangeRequest={async (p) =>
            handleCreateChangeRequest({
              title: p.title,
              proposedChange: p.proposedChange,
              classification: p.classification,
              originalQuote: p.originalQuote,
              supportingExplanation: p.supportingExplanation,
              extraHours: p.extraHours,
              hourlyRate: p.hourlyRate,
              rateCurrency: p.rateCurrency,
            })
          }
          onGenerateChangeRequestReviewLink={handleGenerateChangeRequestReviewLink}
          onApproveChangeRequestDirect={handleApproveChangeRequestDirect}
          onRejectChangeRequest={handleRejectChangeRequest}
          onSyncClientResponses={handleSyncClientReviewStatuses}
          onGoToDrift={() => setActiveView('scope_drift')}
          onNotify={showToast}
        />
      )}

      {activeView === 'multilingual' && (
        <MultilingualAnalysisView
          rawText={rawText}
          sourceLanguage={sourceLanguage}
          outputLanguage={outputLanguage}
          projectType={projectType}
          analysis={analysis}
          onRawTextChange={(val) => {
            setRawText(val);
            if (validationError) setValidationError(null);
          }}
          onSourceLanguageChange={setSourceLanguage}
          onOutputLanguageChange={setOutputLanguage}
          onRunMultilingualAnalysis={async (manualOverride) => {
            const res = await executeLocalAnalysis(manualOverride);
            if (res) {
              showToast(
                `Multilingual analysis complete (${res.detectedLanguage?.detectedLanguage.toUpperCase() ?? sourceLanguage.toUpperCase()}).`
              );
            }
          }}
          onApplyAndOpenBrief={() => {
            setActiveView('analyse');
            setMobilePane('review');
          }}
          onLoadPreset={(text, lang) => {
            setRawText(text);
            setSourceLanguage(lang);
            showToast(`Loaded ${lang.toUpperCase()} sample request.`);
          }}
        />
      )}

      {activeView === 'conversation' && (
        <ConversationIntelligenceView
          analysis={analysis}
          projectType={projectType}
          sourceLanguage={sourceLanguage}
          projectTitle={activeProjectTitle}
          projects={projects}
          onReopenProject={(project) => void handleReopenProject(project)}
          onStartNewAnalysis={() => {
            handleClear();
            setActiveView('analyse');
          }}
          onUpdateThread={handleUpdateConversationThread}
          onApplyThreadToBrief={handleApplyConversationToBrief}
          onCreateChangeRequestFromDecision={(decision: ConversationDecisionItem) =>
            void handleCreateChangeRequest({
              title: decision.description,
              proposedChange: decision.description,
              classification:
                decision.evolutionStatus === 'modification' ? 'modified' : 'new',
              originalQuote: decision.quote,
              supportingExplanation: `Raised in conversation message by ${decision.sender} on ${new Date(decision.timestamp).toLocaleDateString()}.`,
            })
          }
          onNotify={showToast}
        />
      )}

      {activeView === 'communication' && (
        <ClientCommunicationPageView
          analysis={analysis}
          projectTitle={activeProjectTitle}
          defaultPersonName={profile?.displayName || user?.displayName || ''}
          focusSeed={reviewReplySeed}
          onGoToAnalyse={() => setActiveView('analyse')}
          onLoadSample={handleLoadSampleAndOpen}
        />
      )}

      {activeView === 'timeline' && (
        <TimelinePageView
          analysis={analysis}
          projectId={activeProjectId}
          projectTitle={activeProjectTitle}
          projects={projects}
          persistedHistory={persistedHistoryEvents}
          selectedRequirementId={selectedRequirementId}
          onSelectRequirement={setSelectedRequirementId}
          onStartNewAnalysis={() => {
            handleClear();
            setActiveView('analyse');
          }}
          onReopenProject={(project) => void handleReopenProject(project)}
          onOpenProjects={() => setActiveView('projects')}
          onOpenAnalyseWorkspace={() => setActiveView('analyse')}
        />
      )}

      {activeView === 'traceability' && (
        <TraceabilityPageView
          dict={dict}
          analysis={analysis}
          projectTitle={activeProjectTitle}
          projects={projects}
          selectedRequirementId={selectedRequirementId}
          onSelectRequirement={setSelectedRequirementId}
          onStartNewAnalysis={() => {
            handleClear();
            setActiveView('analyse');
          }}
          onReopenProject={(project) => void handleReopenProject(project)}
          onOpenProjects={() => setActiveView('projects')}
          onOpenAnalyseWorkspace={() => setActiveView('analyse')}
        />
      )}

      {activeView === 'approvals' && (
        <ClientApprovalsView
          analysis={analysis}
          projectTitle={activeProjectTitle}
          projectId={activeProjectId}
          projectStatus={activeProjectStatus}
          projectVersion={activeProjectVersion}
          projects={projects}
          isSignedIn={Boolean(user && user.emailVerified)}
          onStartNewAnalysis={() => {
            handleClear();
            setActiveView('analyse');
          }}
          onReopenProject={(project) => void handleReopenProject(project)}
          onOpenSaveProject={onOpenSaveDialog}
          onOpenRadar={() => setActiveView('radar')}
          onOpenReadinessReport={onOpenReadinessReport}
          onPrepareApproval={handlePrepareClientApproval}
          onRevokeReviewLink={handleRevokeClientReviewLink}
          onSyncReviewStatuses={handleSyncClientReviewStatuses}
          onNotify={showToast}
        />
      )}

      {activeView === 'privacy' && (
        <PrivacySettingsView
          dict={dict}
          user={user}
          profile={profile}
          avatarUrl={avatarUrl}
          projects={projects}
          activeAnalysis={analysis}
          activeProjectTitle={activeProjectTitle}
          themeMode={themeMode}
          onThemeModeChange={setThemeMode}
          sidebarTheme={sidebarTheme}
          onSidebarThemeChange={onSidebarThemeChange}
          uiLanguage={uiLanguage}
          onUiLanguageChange={setUiLanguage}
          anchorRequest={privacyAnchor}
          onImportProject={handleImportPortableProject}
          onAvatarUpdated={(nextUrl) => {
            setAvatarUrl(nextUrl);
            setProfile((prev) =>
              prev
                ? {
                    ...prev,
                    photoUrl: nextUrl && nextUrl.startsWith('https://') ? nextUrl : null,
                  }
                : prev
            );
          }}
          onSaveProfile={async (updated) => {
            const isNew = !profile?.createdAt;
            await saveUserProfile(updated, isNew);
            setProfile({ ...updated, createdAt: profile?.createdAt ?? new Date().toISOString() });
          }}
          onExportPersonalData={async () => {
            if (!user) return;
            const data = await exportAllUserData(user.uid);
            const blob = new Blob([JSON.stringify(data, null, 2)], {
              type: 'application/json;charset=utf-8',
            });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `briefready-personal-data-${new Date().toISOString().slice(0, 10)}.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
          }}
          onDeleteAllProjects={async () => {
            if (!user) return;
            await deleteAllUserProjects(user.uid);
            setProjects([]);
            setActiveProjectId(null);
            setActiveProjectTitle('');
            setLastSyncedFingerprint(null);
          }}
          onDeleteAccount={async () => {
            if (!user) return;
            await deleteAccountAndAllData(user);
            setProjects([]);
            setProfile(null);
            setAvatarUrl(null);
            handleClear();
          }}
          onSignInClick={onOpenAuth}
          onSignOut={async () => {
            await signOut(auth);
            showToast('Signed out.');
          }}
          onReplayIntro={onReplayIntro}
        />
      )}

      {activeView === 'game' && (
        <ScopeCraft3DGame
          dict={dict}
          onBackToOverview={() => setActiveView('overview')}
        />
      )}
    </Suspense>
    </div>
  );
};
