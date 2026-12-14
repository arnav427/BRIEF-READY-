import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OverviewView } from '../src/components/OverviewView';
import { calculateClarityScore, runLocalAnalysisPipeline, type SavedProject } from '../src/engine/core';
import { runSelfTestSuite } from '../src/engine/selfTestCases';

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

describe('Home (OverviewView) compact first-screen redesign', () => {
  it('renders honest empty state, 3-step strip, no logo/Explore BriefReady in hero, and no pre-run self-test count', () => {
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

    expect(html).toContain('Make every project start with clarity.');
    expect(html).toContain('Create project brief');
    expect(html).toContain('Try a sample request');
    expect(html).toContain('(example text)');
    expect(html).toContain('Paste the request');
    expect(html).toContain('Review what is confirmed, unclear and missing');
    expect(html).toContain('Send questions and agree the scope');
    expect(html).toContain('Your workspace is ready. Analyse your first request.');
    expect(html).toContain('Run self-test');
    expect(html).toContain('No data yet');

    // Removed elements & anti-fabrication rules
    expect(html).not.toContain('Explore BriefReady');
    expect(html).not.toContain('Quick Actions');
    expect(html).not.toContain('home-assumptions-avoided');
    expect(html).not.toContain('checks passed');
    expect(html).not.toContain('BriefReady User');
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
  });

  it('shows up to 3 most recently updated projects with StatusBadge, Continue CTA, and real assumptionsAvoided sum', () => {
    const projects = [
      buildSavedProject('p1', 'Alpha Site', '2026-01-02T10:00:00.000Z', 'Build a 3 page site.'),
      buildSavedProject('p2', 'Beta Portal', '2026-03-10T10:00:00.000Z', 'Build a booking portal with $3000 budget.'),
      buildSavedProject('p3', 'Gamma Store', '2026-02-15T10:00:00.000Z', 'Build an online store.'),
      buildSavedProject('p4', 'Delta Blog', '2026-04-20T10:00:00.000Z', 'Build a portfolio website by 2026-12-01.'),
    ];

    const expectedAvoided = projects.reduce((sum, p) => {
      const c = calculateClarityScore({
        projectType: p.projectType,
        requirements: p.requirements,
        questions: p.questions,
        naDecisions: p.naDecisions,
      });
      return sum + (c.assumptionsAvoided ?? Math.max(0, c.applicableCount - c.settledCount));
    }, 0);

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

    const continueSlice = html.slice(
      html.indexOf('data-testid="home-continue-strip"'),
      html.indexOf('Verification &amp; privacy')
    );

    // Top 3 newest: Delta Blog, Beta Portal, Gamma Store; Alpha Site (oldest) excluded
    expect(continueSlice).toContain('Delta Blog');
    expect(continueSlice).toContain('Beta Portal');
    expect(continueSlice).toContain('Gamma Store');
    expect(continueSlice).not.toContain('Alpha Site');

    expect(continueSlice).toContain('data-status-badge="unclear"');
    expect(continueSlice).toContain('Continue');
    expect(html).toContain(`${expectedAvoided} `);
    expect(html).toContain('across 4 saved projects');
  });

  it('runs the real self-test suite cleanly when requested', () => {
    const suite = runSelfTestSuite();
    expect(suite.totalCount).toBeGreaterThan(0);
    expect(suite.passedCount).toBe(suite.totalCount);
  });

  it('removes unrelated ScopeCraft 3D promotional banner from Home while preserving truthful privacy and lifecycle accessibility', () => {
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

    // No unrelated 3D game banner or off-brand pink/purple promo on Home
    expect(signedOutHtml).not.toContain('ScopeCraft 3D');
    expect(signedOutHtml).not.toContain('Launch 3D Game');
    expect(signedOutHtml).not.toContain('Three.js PBR Engine');

    // Truthful privacy & verification guarantees (signed-out never claims cloud sync active)
    expect(signedOutHtml).toContain('Local deterministic engine');
    expect(signedOutHtml).toContain('Requires signing in to save and sync projects across devices.');
    expect(signedOutHtml).not.toContain('Active on your signed-in account');
    expect(signedOutHtml).toContain('Optional AI assistance');
    expect(signedOutHtml).toContain('Evidence verification');
    expect(signedOutHtml).toContain('Sign in to sync');

    // Accessible lifecycle timeline stages with aria-current and keyboard navigation labels
    expect(signedOutHtml).toContain('aria-current="step"');
    expect(signedOutHtml).toContain('Stage 01: Initial Analysis');
    expect(signedOutHtml).toContain('Stage 06: Scope Guard');
    expect(signedOutHtml).toContain('Previous lifecycle stage');
    expect(signedOutHtml).toContain('Next lifecycle stage');
  });

  it('shows active cloud sync messaging when signed in, safely truncates long project titles, and resumes active unsaved sessions', () => {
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
    expect(signedInHtml).toContain('Active on your signed-in account for saved projects.');
    expect(signedInHtml).toContain(`title="${escapedLongTitle}"`);
    expect(signedInHtml).toContain(`aria-label="Continue ${escapedLongTitle}"`);
    expect(signedInHtml).toContain('truncate');
    expect(signedInHtml).toContain('All projects');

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
});
