import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  getSearchableNavigationEntries,
  getStoredSidebarTheme,
  PRIMARY_NAV_ITEMS,
  PROJECT_TABS,
  resolveNavigationTarget,
  setStoredSidebarTheme,
  type WorkspacePageId,
} from '../src/config/navigation';
import { getDictionary } from '../src/i18n';
import { runLocalAnalysisPipeline } from '../src/engine/core';
import { AppShell } from '../src/components/AppShell';
import { WorkspacePageRenderer } from '../src/components/WorkspacePageRenderer';
import { TraceabilityPageView } from '../src/components/TraceabilityPageView';
import { ScopeGapRadarView } from '../src/components/ScopeGapRadarView';
import { TimelinePageView } from '../src/components/TimelinePageView';

const ALL_14_LEGACY_PAGES: WorkspacePageId[] = [
  'overview',
  'analyse',
  'projects',
  'briefs',
  'radar',
  'scope_drift',
  'scope_versions',
  'multilingual',
  'traceability',
  'conversation',
  'communication',
  'approvals',
  'timeline',
  'privacy',
];

function createWorkspaceRendererProps(activeView: WorkspacePageId, withAnalysis: boolean) {
  const analysis = withAnalysis
    ? runLocalAnalysisPipeline({
        originalText: 'Build a 5 page clinic website for $2000 by 2026-12-01.',
        projectType: 'website',
        sourceLanguage: 'en',
        outputLanguage: 'en',
      })
    : null;

  return {
    activeView,
    setActiveView: () => {},
    mobilePane: 'input' as const,
    setMobilePane: () => {},
    dict: getDictionary('en'),
    user: null,
    profile: null,
    setProfile: () => {},
    avatarUrl: null,
    setAvatarUrl: () => {},
    effectiveDisplayName: '',
    projects: [],
    setProjects: () => {},
    projectsLoading: false,
    refreshProjects: async () => {},
    analysis,
    rawText: '',
    setRawText: () => {},
    projectType: 'website' as const,
    setProjectType: () => {},
    sourceLanguage: 'en' as const,
    setSourceLanguage: () => {},
    outputLanguage: 'en' as const,
    setOutputLanguage: () => {},
    enhanceWithAi: false,
    setEnhanceWithAi: () => {},
    isExampleLoaded: false,
    isEditingOriginal: false,
    setIsEditingOriginal: () => {},
    validationError: null,
    setValidationError: () => {},
    aiLoading: false,
    aiBudgetNotice: null,
    inputFocusNonce: 0,
    selectedRequirementId: null,
    setSelectedRequirementId: () => {},
    reviewTabRequest: null,
    setReviewTabRequest: () => {},
    reviewReplySeed: null,
    setReviewReplySeed: () => {},
    activeProjectId: null,
    setActiveProjectId: () => {},
    activeProjectTitle: 'Clinic Site',
    setActiveProjectTitle: () => {},
    activeProjectStatus: 'draft' as const,
    setActiveProjectStatus: () => {},
    activeProjectVersion: 1,
    setLastSyncedFingerprint: () => {},
    persistedHistoryEvents: [],
    scopeDriftMessage: '',
    setScopeDriftMessage: () => {},
    scopeDriftAiLoading: false,
    themeMode: 'light' as const,
    setThemeMode: () => {},
    sidebarTheme: 'light' as const,
    onSidebarThemeChange: () => {},
    uiLanguage: 'en' as const,
    setUiLanguage: () => {},
    privacyAnchor: null,
    showToast: () => {},
    onOpenAuth: () => {},
    onOpenSaveDialog: () => {},
    onOpenReadinessReport: () => {},
    onReplayIntro: () => {},
    executeLocalAnalysis: () => null,
    handleAnalyseClick: () => {},
    handleClear: () => {},
    handleLoadExample: () => {},
    handleLoadSampleAndOpen: () => {},
    handleReopenProject: async () => {},
    handleJumpToRequirement: () => {},
    handleManualEstimateChange: () => {},
    handleApproveNeedsReview: () => {},
    handleUpdateRequirement: () => {},
    handleDeleteRequirement: () => {},
    handleAddManualRequirement: () => {},
    handleAnswerQuestion: () => {},
    handleUpdateQuestion: () => {},
    handleRegenerateQuestion: () => {},
    handleDismissOrDeleteQuestion: () => {},
    handleAddCustomQuestion: () => {},
    handleToggleNaDecision: () => {},
    handleDismissContradiction: () => {},
    handleUpdateBriefOverride: () => {},
    handleToggleDeliverableCheck: () => {},
    handleResetBriefOverrides: () => {},
    handleCompareScopeDrift: async () => {},
    handleDecideScopeChange: () => {},
    handleCreateChangeRequest: async () => {},
    handleUpdateConversationThread: () => {},
    handleApplyConversationToBrief: () => {},
    handleLockInitialScopeVersion: async () => {},
    handleGenerateChangeRequestReviewLink: async () => {},
    handleApproveChangeRequestDirect: async () => {},
    handleRejectChangeRequest: async () => {},
    handlePrepareClientApproval: async () => {},
    handleRevokeClientReviewLink: async () => {},
    handleSyncClientReviewStatuses: async () => {},
  };
}

describe('Navigation architecture & consolidated 6-item sidebar', () => {
  it('defines the exact 6 top-level menu items in strict order', () => {
    expect(PRIMARY_NAV_ITEMS.map((item) => item.defaultLabel)).toEqual([
      'Home',
      'New Brief',
      'Projects',
      'Scope Control',
      'Client',
      'Settings & Privacy',
    ]);
    expect(PRIMARY_NAV_ITEMS.map((item) => item.targetPage)).toEqual([
      'overview',
      'analyse',
      'projects',
      'scope_drift',
      'communication',
      'privacy',
    ]);
  });

  it('defines the exact 6 project workspace tabs in strict order', () => {
    expect(PROJECT_TABS.map((tab) => tab.label)).toEqual([
      'Review',
      'Evidence',
      'Readiness',
      'Scope',
      'Client',
      'History',
    ]);
  });

  it('resolves all 14 legacy page IDs with zero dead ends', () => {
    for (const page of ALL_14_LEGACY_PAGES) {
      const resolved = resolveNavigationTarget(page);
      expect(resolved.activePage).toBe(page);
      expect(resolved.primaryNav).toBeTruthy();
      expect(resolved.title.length).toBeGreaterThan(0);
    }

    expect(resolveNavigationTarget('conversation')).toMatchObject({
      primaryNav: 'analyse',
      newBriefMode: 'conversation',
    });
    expect(resolveNavigationTarget('multilingual')).toMatchObject({
      primaryNav: 'analyse',
      newBriefMode: 'multilingual',
    });
    expect(resolveNavigationTarget('briefs')).toMatchObject({
      primaryNav: 'projects',
      projectsTab: 'briefs',
    });
    expect(resolveNavigationTarget('scope_versions')).toMatchObject({
      primaryNav: 'scope',
      scopeTab: 'scope_versions',
    });
    expect(resolveNavigationTarget('approvals')).toMatchObject({
      primaryNav: 'client',
      clientTab: 'approvals',
    });
  });

  it('indexes both new and legacy titles in global search navigation entries', () => {
    const entries = getSearchableNavigationEntries();
    const allKeywords = entries.flatMap((e) => e.keywords);
    expect(allKeywords).toContain('Home');
    expect(allKeywords).toContain('New Brief');
    expect(allKeywords).toContain('Scope Gap Radar');
    expect(allKeywords).toContain('Conversation Intelligence');
    expect(allKeywords).toContain('Saved briefs');
    expect(allKeywords).toContain('Scope Drift');
    expect(allKeywords).toContain('Client Approvals');
  });

  it('renders 6 sidebar nav items and supports light sidebar theme + collapsed labels without BriefReady User', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        AppShell,
        {
          dict: getDictionary('en'),
          activePage: 'overview',
          onNavigate: () => {},
          user: null,
          authReady: true,
          profile: null,
          avatarUrl: null,
          uiLanguage: 'en',
          onUiLanguageChange: () => {},
          isDarkActive: false,
          onToggleTheme: () => {},
          sidebarTheme: 'light',
          projects: [],
          activeAnalysis: null,
          activeProjectTitle: '',
          onReopenProject: () => {},
          onJumpToRequirement: () => {},
          onOpenAuth: () => {},
          onSignOut: async () => {},
          onOpenHelpDocs: () => {},
          onExploreBriefReady: () => {},
          sidebarCollapsed: true,
          notifications: [],
          children: React.createElement('div', null, 'Body'),
        }
      )
    );

    expect(html).toContain('data-sidebar-theme="light"');
    expect(html).toContain('Home');
    expect(html).toContain('New Brief');
    expect(html).toContain('Projects');
    expect(html).toContain('Scope Control');
    expect(html).toContain('Client');
    expect(html).toContain('Settings &amp; Privacy');
    expect(html).not.toContain('BriefReady User');
    expect(html).toContain('aria-label="Home"');
    expect(html).toContain('aria-label="New Brief"');
  });

  it('renders persistent project tabs when an analysis is open and section mode switches for New Brief', () => {
    const htmlWithAnalysis = renderToStaticMarkup(
      React.createElement(
        WorkspacePageRenderer,
        createWorkspaceRendererProps('analyse', true)
      )
    );
    expect(htmlWithAnalysis).toContain('Open project workspace tabs');
    expect(htmlWithAnalysis).toContain('Review');
    expect(htmlWithAnalysis).toContain('Evidence');
    expect(htmlWithAnalysis).toContain('Readiness');
    expect(htmlWithAnalysis).toContain('Scope');
    expect(htmlWithAnalysis).toContain('Client');
    expect(htmlWithAnalysis).toContain('History');
    expect(htmlWithAnalysis).toContain('Paste an email or brief');
    expect(htmlWithAnalysis).toContain('Paste a chat thread');
    expect(htmlWithAnalysis).toContain('Languages');
  });

  it('renders friendly Create a brief and Open a project empty states on sub-pages when no analysis is active', () => {
    const dict = getDictionary('en');
    const traceHtml = renderToStaticMarkup(
      React.createElement(TraceabilityPageView, {
        dict,
        analysis: null,
        projectTitle: '',
        projects: [],
        selectedRequirementId: null,
        onSelectRequirement: () => {},
        onStartNewAnalysis: () => {},
        onReopenProject: () => {},
        onOpenProjects: () => {},
        onOpenAnalyseWorkspace: () => {},
      })
    );
    expect(traceHtml).toContain('Create a brief');
    expect(traceHtml).toContain('Open a project');

    const radarHtml = renderToStaticMarkup(
      React.createElement(ScopeGapRadarView, {
        analysis: null,
        projectTitle: '',
        projects: [],
        onStartNewAnalysis: () => {},
        onReopenProject: () => {},
        onAnswerQuestion: () => {},
        onDismissOrDeleteQuestion: () => {},
        onDismissContradiction: () => {},
        onOpenReplyForQuestion: () => {},
        onOpenProjects: () => {},
        onOpenAnalyseWorkspace: () => {},
      })
    );
    expect(radarHtml).toContain('Create a brief');
    expect(radarHtml).toContain('Open a project');

    const timelineHtml = renderToStaticMarkup(
      React.createElement(TimelinePageView, {
        analysis: null,
        projectTitle: '',
        projects: [],
        selectedRequirementId: null,
        onSelectRequirement: () => {},
        onStartNewAnalysis: () => {},
        onReopenProject: () => {},
        onOpenProjects: () => {},
        onOpenAnalyseWorkspace: () => {},
      })
    );
    expect(timelineHtml).toContain('Create a brief');
    expect(timelineHtml).toContain('Open a project');
  });

  it('falls back safely for sidebar theme storage helpers when localStorage is unavailable', () => {
    expect(getStoredSidebarTheme()).toBe('dark');
    expect(() => setStoredSidebarTheme('light')).not.toThrow();
  });
});
