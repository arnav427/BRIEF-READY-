import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  ANALYSIS_TIMEOUT_MESSAGE,
  MAX_ANALYSIS_ITEMS,
  TRUNCATION_NOTICE,
  buildTimelineModel,
  runLocalAnalysisAsync,
  runLocalAnalysisPipeline,
  runRuleBasedAnalysis,
  runScopeGapRadar,
} from '../src/engine/core';
import { ReviewPanel } from '../src/components/ReviewPanel';
import { getDictionary } from '../src/i18n';

describe('Engine & UI Fixes: Performance, Polite Requests, Anaphora, Categories, Non-Null Guards', () => {
  it('1) finishes 8,000 chars of repeated "by 20 Jan " under 500 ms and realistic 8,000-char email under 300 ms', () => {
    const repeatedText = 'by 20 Jan '.repeat(800);
    expect(repeatedText.length).toBe(8000);
    const t0 = performance.now();
    const repeatedOut = runRuleBasedAnalysis(repeatedText, 'website', 'en');
    const repeatedMs = performance.now() - t0;
    expect(repeatedMs).toBeLessThan(500);
    expect(repeatedOut.requirements.length).toBeGreaterThanOrEqual(1);
    expect(repeatedOut.requirements.length).toBeLessThanOrEqual(MAX_ANALYSIS_ITEMS);

    const emailUnit =
      'We need a 5-page website for our cafe with online ordering, booking system, user login, payment gateway via Stripe, and a newsletter signup. Our budget is $3,500 and the target launch date is 2026-11-15 with 2 rounds of revisions. ';
    const realisticEmail = emailUnit
      .repeat(Math.ceil(8000 / emailUnit.length))
      .slice(0, 8000);
    expect(realisticEmail.length).toBe(8000);
    const t1 = performance.now();
    const emailOut = runRuleBasedAnalysis(realisticEmail, 'website', 'en');
    const emailMs = performance.now() - t1;
    expect(emailMs).toBeLessThan(300);
    expect(emailOut.requirements.length).toBeLessThanOrEqual(MAX_ANALYSIS_ITEMS);
  });

  it('1b) caps results at 150 items with truncation notice and renders it in ReviewPanel', () => {
    const lines = Array.from({ length: 180 }, (_, idx) => {
      const day = (idx % 28) + 1;
      return `Deliver phase ${idx + 1} by ${day} Jan.`;
    }).join(' ');

    const ruleOut = runRuleBasedAnalysis(lines, 'website', 'en');
    expect(ruleOut.requirements.length).toBe(150);
    expect(ruleOut.truncated).toBe(true);
    expect(ruleOut.truncationNotice).toBe(
      'Showing the first 150 items; split a very long request into parts'
    );

    const pipelineState = runLocalAnalysisPipeline({
      originalText: lines,
      projectType: 'website',
      sourceLanguage: 'en',
      outputLanguage: 'en',
    });
    expect(pipelineState.requirements.length).toBe(150);
    expect(pipelineState.truncated).toBe(true);
    expect(pipelineState.truncationNotice).toBe(TRUNCATION_NOTICE);

    const html = renderToStaticMarkup(
      React.createElement(ReviewPanel, {
        dict: getDictionary('en'),
        analysis: pipelineState,
        projectTitle: 'Long Brief',
        defaultPersonName: '',
        selectedRequirementId: null,
        onSelectRequirement: () => {},
        onApproveNeedsReview: () => {},
        onUpdateRequirement: () => {},
        onDeleteRequirement: () => {},
        onAddManualRequirement: () => {},
        onAnswerQuestion: () => {},
        onUpdateQuestion: () => {},
        onRegenerateQuestion: () => {},
        onDismissOrDeleteQuestion: () => {},
        onAddCustomQuestion: () => {},
        onDismissContradiction: () => {},
        onUpdateBriefOverride: () => {},
        onToggleDeliverableCheck: () => {},
        onResetBriefOverrides: () => {},
      })
    );
    expect(html).toContain('Showing the first 150 items; split a very long request into parts');
  });

  it('1c) runLocalAnalysisAsync runs off-blocking and stops with friendly message when timeout is exceeded', async () => {
    const okState = await runLocalAnalysisAsync(
      {
        originalText: 'Build a 5-page bakery website with contact form. Budget $2,000.',
        projectType: 'website',
        sourceLanguage: 'en',
        outputLanguage: 'en',
      },
      { forceYieldFallback: true }
    );
    expect(okState.requirements.some((r) => r.classification === 'confirmed')).toBe(true);

    await expect(
      runLocalAnalysisAsync(
        {
          originalText: 'Build a website.',
          projectType: 'website',
          sourceLanguage: 'en',
          outputLanguage: 'en',
        },
        {
          timeoutMs: 15,
          pipelineRunner: () => {
            const busyUntil = Date.now() + 40;
            while (Date.now() < busyUntil) {
              // Intentional delay in test runner to trigger timeout path
            }
            return okState;
          },
        }
      )
    ).rejects.toThrow(ANALYSIS_TIMEOUT_MESSAGE);
  });

  it('2) treats polite action requests as deliverables while keeping uncertain/possible questions as questions or unclear', () => {
    const postsRes = runRuleBasedAnalysis('Can you write 10 blog posts about fitness?', 'general', 'en');
    const postsReq = postsRes.requirements.find(
      (r) =>
        r.category === 'deliverable' &&
        r.classification === 'confirmed' &&
        /10\s+blog\s+posts/i.test(r.description)
    );
    expect(postsReq).toBeDefined();
    expect(postsRes.questions.filter((q) => q.source === 'client_question')).toHaveLength(0);

    const logoRes = runRuleBasedAnalysis('Could you design a logo for my gym?', 'design_branding', 'en');
    const logoReq = logoRes.requirements.find(
      (r) =>
        r.category === 'deliverable' &&
        r.classification === 'confirmed' &&
        /logo/i.test(r.description)
    );
    expect(logoReq).toBeDefined();
    expect(logoRes.questions.filter((q) => q.source === 'client_question')).toHaveLength(0);

    const unsureRes = runRuleBasedAnalysis('Can you also add a blog? Not sure yet.', 'website', 'en');
    expect(
      unsureRes.questions.some(
        (q) => q.source === 'client_question' && /add a blog/i.test(q.text)
      )
    ).toBe(true);
    expect(
      unsureRes.requirements.some(
        (r) => r.classification === 'confirmed' && /blog/i.test(r.description)
      )
    ).toBe(false);

    const possibleQ = runRuleBasedAnalysis('Is it possible to add a blog?', 'website', 'en');
    expect(
      possibleQ.questions.some(
        (q) => q.source === 'client_question' && /Is it possible to add a blog/i.test(q.text)
      )
    ).toBe(true);
    expect(possibleQ.requirements).toHaveLength(0);

    const hedgedPolite = runRuleBasedAnalysis('Could you build a blog if possible?', 'website', 'en');
    expect(
      hedgedPolite.requirements.some(
        (r) => /blog/i.test(r.description) && r.classification === 'unclear'
      )
    ).toBe(true);
    expect(
      hedgedPolite.requirements.some(
        (r) => /blog/i.test(r.description) && r.classification === 'confirmed'
      )
    ).toBe(false);
  });

  it('3) resolves existing-site mentions and "it" anaphora conservatively', () => {
    const removeIt = runRuleBasedAnalysis(
      'The old site had a blog but we want to remove it.',
      'website',
      'en'
    );
    const excludedBlog = removeIt.requirements.find(
      (r) => /blog/i.test(r.description) && r.polarity === 'exclude'
    );
    expect(excludedBlog).toBeDefined();
    expect(
      removeIt.requirements.some(
        (r) =>
          /blog/i.test(r.description) &&
          r.polarity !== 'exclude' &&
          r.classification === 'confirmed'
      )
    ).toBe(false);

    const keepIt = runRuleBasedAnalysis(
      'Our current site has a blog and we want to keep it.',
      'website',
      'en'
    );
    const keptBlog = keepIt.requirements.find(
      (r) =>
        /blog/i.test(r.description) &&
        r.polarity === 'include' &&
        r.classification === 'confirmed'
    );
    expect(keptBlog).toBeDefined();

    const unresolvedCases = [
      'We want to remove it, and our current site has a blog.',
      'Our current site has a blog and we might keep it.',
      'Our current site has a blog. Please review it.',
    ];
    for (const text of unresolvedCases) {
      const res = runRuleBasedAnalysis(text, 'website', 'en');
      const blogReqs = res.requirements.filter((r) => /blog/i.test(r.description));
      expect(blogReqs.some((r) => r.classification === 'unclear')).toBe(true);
      expect(
        blogReqs.some((r) => r.polarity === 'include' && r.classification === 'confirmed')
      ).toBe(false);
    }
  });

  it('4) classifies cafe menu design & posters as deliverables, suppresses spurious negated site deliverables, and avoids duplicate dashboard items', () => {
    const cafe = runRuleBasedAnalysis(
      'Our cafe needs a menu design and 2 posters for the grand opening on 15 March.',
      'design_branding',
      'en'
    );
    expect(
      cafe.requirements.some(
        (r) => r.category === 'deliverable' && /menu design/i.test(r.description)
      )
    ).toBe(true);
    expect(
      cafe.requirements.some(
        (r) => r.category === 'deliverable' && /2 posters/i.test(r.description)
      )
    ).toBe(true);
    expect(
      cafe.requirements.some(
        (r) => r.category === 'deadline' && /15 March/i.test(r.description)
      )
    ).toBe(true);
    expect(cafe.requirements.some((r) => r.category === 'feature' && /menu/i.test(r.description))).toBe(false);

    const noLogin = runRuleBasedAnalysis('No login is required for this site.', 'website', 'en');
    expect(
      noLogin.requirements.some((r) => r.polarity === 'exclude' && /login/i.test(r.description))
    ).toBe(true);
    expect(noLogin.requirements.some((r) => r.category === 'deliverable')).toBe(false);

    const reactDash = runRuleBasedAnalysis(
      'Need a React dashboard with login, charts and admin panel.',
      'software',
      'en'
    );
    const dashboardReqs = reactDash.requirements.filter((r) =>
      /dashboard/i.test(r.description)
    );
    expect(dashboardReqs).toHaveLength(1);
    expect(dashboardReqs[0].category).toBe('deliverable');
  });

  it('5) removes non-null assertions in radar.ts and timeline.ts while handling missing/null dates safely', () => {
    const radarSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/engine/radar.ts'), 'utf8');
    const timelineSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/engine/timeline.ts'),
      'utf8'
    );
    expect(radarSrc).not.toContain('satisfiedCategories!');
    expect(timelineSrc).not.toContain('date!');

    const radarRes = runScopeGapRadar('website', [], [], '');
    expect(radarRes.missingRequirements.length).toBeGreaterThan(0);

    const timeline = buildTimelineModel(
      [
        {
          id: 'r_rel',
          description: 'Relative deadline: before Diwali',
          category: 'deadline',
          classification: 'unclear',
          polarity: 'include',
          quote: 'before Diwali',
          start: 0,
          end: 13,
          verification: 'verified',
          userApproved: false,
          source: 'rules',
        },
        {
          id: 'r_deliv',
          description: 'Deliverable: landing page',
          category: 'deliverable',
          classification: 'confirmed',
          polarity: 'include',
          quote: 'landing page',
          start: 14,
          end: 26,
          verification: 'verified',
          userApproved: false,
          source: 'rules',
        },
      ],
      '2026-10-01T00:00:00.000Z'
    );
    expect(timeline.unscheduled.length).toBeGreaterThan(0);
    expect(timeline.scheduled).toHaveLength(0);
  });
});
