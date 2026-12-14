import http from 'http';
import type { AddressInfo } from 'net';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createApp } from '../server';
import { OverviewView } from '../src/components/OverviewView';
import { PrivacySettingsView } from '../src/components/PrivacySettingsView';
import { runLocalAnalysisPipeline, type SavedProject } from '../src/engine/core';
import { runSelfTestSuite } from '../src/engine/selfTestCases';
import { getDictionary } from '../src/i18n';
import { TransactionalRateLimiter } from '../src/server/rateLimiter';

function buildSavedProject(id: string, title: string, updatedAt: string, rawText: string): SavedProject {
  const analysis = runLocalAnalysisPipeline({
    originalText: rawText,
    projectType: 'website',
    sourceLanguage: 'en',
    outputLanguage: 'en',
  });
  return {
    id,
    ownerUid: 'u_test',
    title,
    status: 'awaiting_clarification',
    projectType: 'website',
    sourceLanguage: 'en',
    outputLanguage: 'en',
    originalText: rawText,
    requirements: analysis.requirements,
    questions: analysis.questions,
    contradictions: analysis.contradictions,
    naDecisions: [],
    clarityScore: analysis.clarity.score,
    clarityHistory: analysis.clarityHistory,
    scopeChanges: [],
    approvalSnapshots: [],
    reviewRequests: [],
    manualBriefOverrides: {},
    deliverableChecks: {},
    aiUsed: false,
    version: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
  };
}

describe('Home (OverviewView) & Settings UI + Backend Verification Deployment', () => {
  it('renders enterprise hero, 3-step workflow, honest empty state, truthful Verification & Privacy panel, lifecycle, and 5 metric cards', () => {
    const html = renderToStaticMarkup(
      React.createElement(OverviewView, {
        isSignedIn: false,
        displayName: '',
        profile: null,
        projects: [],
        activeAnalysis: null,
        activeProjectTitle: '',
        onNavigate: () => {},
        onStartNewAnalysis: () => {},
        onLoadSampleAndOpen: () => {},
        onReopenProject: () => {},
        onOpenAuth: () => {},
      })
    );

    // Hero copy & primary/secondary CTAs
    expect(html).toContain('Make every project start with');
    expect(html).toContain('clarity.');
    expect(html).toContain('Create project brief');
    expect(html).toContain('Try a sample request');
    expect(html).toContain('(example text)');
    expect(html).toContain('Local browser engine');
    expect(html).toContain('No account required');
    expect(html).toContain('Sign in to sync projects');

    // 3-step workflow
    expect(html).toContain('Paste the request');
    expect(html).toContain('Review what is confirmed, unclear and missing');
    expect(html).toContain('Send questions and agree the scope');

    // Honest empty state
    expect(html).toContain('Your workspace is ready. Analyse your first request.');

    // Truthful Verification & Privacy status card (NEVER claims checks passed before running)
    expect(html).toContain('data-testid="home-verification-privacy"');
    expect(html).toContain('Verification &amp; privacy');
    expect(html).toContain('Local engine');
    expect(html).toContain('Cloud sync');
    expect(html).toContain('AI assistance');
    expect(html).toContain('Evidence verification');
    expect(html).toContain('Run self-test');
    expect(html).toContain('Not run yet');
    expect(html).not.toContain('checks passed');
    expect(html).not.toContain('home-assumptions-avoided');

    // 5 real Workspace Metric cards
    expect(html).toContain('data-testid="home-workspace-metrics"');
    expect(html).toContain('Projects');
    expect(html).toContain('Clarity Score');
    expect(html).toContain('Scope Gaps');
    expect(html).toContain('Client Reviews');
    expect(html).toContain('History Entries');

    // Anti-fabrication & clean UX rules
    expect(html).not.toContain('Guest User');
    expect(html).not.toContain('BriefReady User');
    expect(html).not.toContain('Website Redesign Project');
    expect(html).not.toContain('Add your name');
  });

  it('shows Add your name CTA when signed in without a profile displayName', () => {
    const html = renderToStaticMarkup(
      React.createElement(OverviewView, {
        isSignedIn: true,
        displayName: '',
        profile: null,
        projects: [],
        activeAnalysis: null,
        activeProjectTitle: '',
        onNavigate: () => {},
        onStartNewAnalysis: () => {},
        onLoadSampleAndOpen: () => {},
        onReopenProject: () => {},
        onOpenAuth: () => {},
      })
    );
    expect(html).toContain('Add your name');
    expect(html).toContain('Cloud sync active');
  });

  it('shows up to 3 most recently updated projects with ClarityRing, StatusBadge, Continue CTA, and real assumptions summary', () => {
    const projects = [
      buildSavedProject('p1', 'Alpha Site', '2026-01-02T10:00:00.000Z', 'Build a 3 page site.'),
      buildSavedProject('p2', 'Beta Portal', '2026-03-10T10:00:00.000Z', 'Build a booking portal with $3000 budget.'),
      buildSavedProject('p3', 'Gamma Store', '2026-02-15T10:00:00.000Z', 'Build an online store.'),
      buildSavedProject('p4', 'Delta Blog', '2026-04-20T10:00:00.000Z', 'Build a portfolio website by 2026-12-01.'),
    ];

    const html = renderToStaticMarkup(
      React.createElement(OverviewView, {
        isSignedIn: true,
        displayName: 'Asha Rao',
        profile: null,
        projects,
        activeAnalysis: null,
        activeProjectTitle: '',
        onNavigate: () => {},
        onStartNewAnalysis: () => {},
        onLoadSampleAndOpen: () => {},
        onReopenProject: () => {},
        onOpenAuth: () => {},
      })
    );

    const continueStart = html.indexOf('data-testid="home-continue-strip"');
    const privacyStart = html.indexOf('data-testid="home-verification-privacy"');
    const continueSlice = html.slice(continueStart, privacyStart);

    // Top 3 newest: Delta Blog, Beta Portal, Gamma Store; Alpha Site (oldest) excluded
    expect(continueSlice).toContain('Delta Blog');
    expect(continueSlice).toContain('Beta Portal');
    expect(continueSlice).toContain('Gamma Store');
    expect(continueSlice).not.toContain('Alpha Site');

    expect(continueSlice).toContain('data-status-badge="unclear"');
    expect(continueSlice).toContain('Continue');
    expect(continueSlice).toContain('View all projects');

    // Truthful real workspace assumptions summary when projects exist
    expect(html).toContain('data-testid="home-assumptions-avoided"');
  });

  it('runs the real self-test suite cleanly when requested', () => {
    const suite = runSelfTestSuite();
    expect(suite.totalCount).toBeGreaterThan(0);
    expect(suite.passedCount).toBe(suite.totalCount);
  });

  it('preserves accessible 6-stage lifecycle timeline and clean Settings diagnostics section', () => {
    const signedOutHtml = renderToStaticMarkup(
      React.createElement(OverviewView, {
        isSignedIn: false,
        displayName: '',
        profile: null,
        projects: [],
        activeAnalysis: null,
        activeProjectTitle: '',
        onNavigate: () => {},
        onStartNewAnalysis: () => {},
        onLoadSampleAndOpen: () => {},
        onReopenProject: () => {},
        onOpenAuth: () => {},
      })
    );

    // No unrelated 3D game banner on Home
    expect(signedOutHtml).not.toContain('ScopeCraft 3D');
    expect(signedOutHtml).not.toContain('Launch 3D Game');
    expect(signedOutHtml).not.toContain('Three.js PBR Engine');

    // Accessible 6-stage lifecycle timeline with reference stage titles and keyboard navigation labels
    expect(signedOutHtml).toContain('aria-current="step"');
    expect(signedOutHtml).toContain('Stage 1: Ingest &amp; Analyse');
    expect(signedOutHtml).toContain('Stage 2: Discover &amp; Extract');
    expect(signedOutHtml).toContain('Stage 3: Clarify &amp; Validate');
    expect(signedOutHtml).toContain('Stage 4: Scope &amp; Baseline');
    expect(signedOutHtml).toContain('Stage 5: Approve &amp; Share');
    expect(signedOutHtml).toContain('Stage 6: Track &amp; Control');
    expect(signedOutHtml).toContain('Previous lifecycle stage');
    expect(signedOutHtml).toContain('Next lifecycle stage');

    // Settings view includes profile, section quick-jump nav, honest unauthenticated label, and diagnostics section
    const settingsHtml = renderToStaticMarkup(
      React.createElement(PrivacySettingsView, {
        dict: getDictionary('en'),
        user: null,
        profile: null,
        avatarUrl: null,
        projects: [],
        themeMode: 'light',
        onThemeModeChange: () => {},
        uiLanguage: 'en',
        onUiLanguageChange: () => {},
        onAvatarUpdated: () => {},
        onSaveProfile: async () => {},
        onExportPersonalData: async () => {},
        onDeleteAllProjects: async () => {},
        onDeleteAccount: async () => {},
        onSignInClick: () => {},
        onSignOut: async () => {},
      })
    );
    expect(settingsHtml).toContain('Profile Identity &amp; Avatar');
    expect(settingsHtml).toContain('Local Session (Not signed in)');
    expect(settingsHtml).not.toContain('Temporary Guest Session');
    expect(settingsHtml).toContain('data-testid="settings-diagnostics-section"');
    expect(settingsHtml).toContain('Live Engine Trust Self-Test');
  });

  it('safely truncates long project titles and resumes active unsaved sessions on Home', () => {
    const longTitle =
      'Enterprise Multi-Region E-Commerce Replatforming & Payment Gateway Integration Phase 2 Specification';
    const projects = [
      buildSavedProject(
        'p-long',
        longTitle,
        '2026-05-01T12:00:00.000Z',
        'We need an e-commerce store with Stripe checkout by 2026-10-01 and budget $12,000.'
      ),
    ];

    const signedInHtml = renderToStaticMarkup(
      React.createElement(OverviewView, {
        isSignedIn: true,
        displayName: 'Priya Mehta',
        profile: null,
        projects,
        activeAnalysis: null,
        activeProjectTitle: '',
        onNavigate: () => {},
        onStartNewAnalysis: () => {},
        onLoadSampleAndOpen: () => {},
        onReopenProject: () => {},
        onOpenAuth: () => {},
      })
    );

    const escapedLongTitle = longTitle.replace(/&/g, '&amp;');
    expect(signedInHtml).toContain('Priya Mehta');
    expect(signedInHtml).toContain(`title="${escapedLongTitle}"`);
    expect(signedInHtml).toContain(`aria-label="Continue ${escapedLongTitle}"`);
    expect(signedInHtml).toContain('truncate');
    expect(signedInHtml).toContain('View all projects');

    // Unsaved active session resume card
    const activeSession = runLocalAnalysisPipeline({
      originalText: 'We need a 5-page marketing website by 20 March for $2,500.',
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });
    const sessionHtml = renderToStaticMarkup(
      React.createElement(OverviewView, {
        isSignedIn: false,
        displayName: '',
        profile: null,
        projects: [],
        activeAnalysis: activeSession,
        activeProjectTitle: 'Acme Marketing Refresh',
        onNavigate: () => {},
        onStartNewAnalysis: () => {},
        onLoadSampleAndOpen: () => {},
        onReopenProject: () => {},
        onOpenAuth: () => {},
      })
    );
    expect(sessionHtml).toContain('Active unsaved session');
    expect(sessionHtml).toContain('Acme Marketing Refresh');
    expect(sessionHtml).toContain('Continue');
  });

  it('serves Verification & Privacy posture and authenticated, rate-limited Self-Test suite from the backend', async () => {
    const app = createApp({
      appCheckEnforced: false,
      verificationRateLimiter: new TransactionalRateLimiter(60_000, 2, 10),
      verifyToken: async (token) =>
        token === 'valid-test-token'
          ? { uid: 'uid_verifier_1', email: 'verifier@example.com', emailVerified: true }
          : null,
    });

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // 1. Health endpoint advertises backend verification endpoints
      const healthRes = await fetch(`${baseUrl}/api/health`);
      expect(healthRes.status).toBe(200);
      const healthJson = await healthRes.json();
      expect(healthJson.verificationEndpoints).toEqual({
        privacyStatus: '/api/verification/privacy-status',
        selfTest: '/api/verification/self-test',
      });

      // 2. Backend privacy-status endpoint returns non-sensitive verification & privacy guarantees
      const statusRes = await fetch(`${baseUrl}/api/verification/privacy-status`);
      expect(statusRes.status).toBe(200);
      const statusJson = await statusRes.json();
      expect(statusJson.ok).toBe(true);
      expect(statusJson.deployedIn).toBe('backend');
      expect(statusJson.guarantees.localDeterministicEngine.enabled).toBe(true);
      expect(statusJson.guarantees.cloudSync.requiresSignIn).toBe(true);
      expect(statusJson.guarantees.optionalAiAssistance.offByDefault).toBe(true);
      expect(statusJson.guarantees.evidenceVerification.enabled).toBe(true);
      expect(statusJson.selfTest.requiresAuth).toBe(true);
      expect(statusJson.selfTest.totalCases).toBeGreaterThan(0);

      // 3. Unauthenticated self-test call is rejected with 401
      const unauthRes = await fetch(`${baseUrl}/api/verification/self-test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ group: 'core' }),
      });
      expect(unauthRes.status).toBe(401);
      const unauthJson = await unauthRes.json();
      expect(unauthJson.code).toBe('SIGN_IN_REQUIRED');

      // 4. Authenticated invalid group is rejected with 400
      const invalidRes = await fetch(`${baseUrl}/api/verification/self-test`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-test-token',
        },
        body: JSON.stringify({ group: 'not_a_group' }),
      });
      expect(invalidRes.status).toBe(400);
      const invalidJson = await invalidRes.json();
      expect(invalidJson.code).toBe('INVALID_TEST_GROUP');

      // 5. Authenticated valid group executes real deterministic checks in backend
      const coreRes = await fetch(`${baseUrl}/api/verification/self-test`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-test-token',
        },
        body: JSON.stringify({ group: 'core' }),
      });
      expect(coreRes.status).toBe(200);
      const coreJson = await coreRes.json();
      expect(coreJson.ok).toBe(true);
      expect(coreJson.executedOn).toBe('backend');
      expect(coreJson.group).toBe('core');
      expect(coreJson.report.totalCount).toBeGreaterThan(0);
      expect(coreJson.report.failedCount).toBe(0);

      // 6. Second authenticated full run succeeds, third hits rate limiter (429)
      const fullRes = await fetch(`${baseUrl}/api/verification/self-test`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-test-token',
        },
        body: JSON.stringify({ group: 'all' }),
      });
      expect(fullRes.status).toBe(200);
      const fullJson = await fullRes.json();
      expect(fullJson.report.passedCount).toBe(fullJson.report.totalCount);

      const rateLimitedRes = await fetch(`${baseUrl}/api/verification/self-test`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-test-token',
        },
        body: JSON.stringify({ group: 'core' }),
      });
      expect(rateLimitedRes.status).toBe(429);
      const rateLimitedJson = await rateLimitedRes.json();
      expect(rateLimitedJson.code).toBe('RATE_LIMITED');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
