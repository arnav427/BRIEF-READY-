import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Compass,
  Menu,
  X,
} from 'lucide-react';
import { BrandLockup } from '../BrandMark';
import { IntroAmbientCanvas } from './IntroAmbientCanvas';
import { IntroLogoCurtain } from './IntroLogoCurtain';
import { IntroHeroSection } from './IntroHeroSection';
import { IntroProblemStory } from './IntroProblemStory';
import { IntroTransformation } from './IntroTransformation';
import { IntroFeatureCarousel } from './IntroFeatureCarousel';
import { IntroWorkflowSection } from './IntroWorkflowSection';
import { IntroFinalCtaFooter } from './IntroFinalCtaFooter';

export interface IntroPageMeta {
  index: number;
  id: string;
  sectionId: string;
  label: string;
  navLabel: string;
}

export const INTRO_PAGES: IntroPageMeta[] = [
  {
    index: 0,
    id: 'hero',
    sectionId: 'intro-hero',
    label: 'Overview',
    navLabel: 'Home',
  },
  {
    index: 1,
    id: 'problem',
    sectionId: 'intro-problem',
    label: 'Why Scope Fails',
    navLabel: 'Why Scope Fails',
  },
  {
    index: 2,
    id: 'transformation',
    sectionId: 'intro-transformation',
    label: 'The Transformation',
    navLabel: 'Transformation',
  },
  {
    index: 3,
    id: 'features',
    sectionId: 'intro-features',
    label: 'Capabilities Showcase',
    navLabel: 'Features',
  },
  {
    index: 4,
    id: 'workflow',
    sectionId: 'intro-workflow',
    label: '8-Step Lifecycle',
    navLabel: 'How It Works',
  },
  {
    index: 5,
    id: 'get-started',
    sectionId: 'intro-footer',
    label: 'Start With Clarity',
    navLabel: 'About',
  },
];

const SECTION_ID_TO_PAGE_INDEX: Record<string, number> = INTRO_PAGES.reduce(
  (acc, page) => {
    acc[page.sectionId] = page.index;
    return acc;
  },
  {} as Record<string, number>
);

export interface CinematicIntroExperienceProps {
  isSignedIn: boolean;
  userDisplayName?: string | null;
  playRevealCurtain?: boolean;
  initialPageIndex?: number;
  onSkipIntro: () => void;
  onGetStarted: () => void;
  onExploreWorkspace: () => void;
  onSignIn: () => void;
}

export const CinematicIntroExperience: React.FC<CinematicIntroExperienceProps> = ({
  isSignedIn,
  userDisplayName,
  playRevealCurtain = true,
  initialPageIndex = 0,
  onSkipIntro,
  onGetStarted,
  onExploreWorkspace,
  onSignIn,
}) => {
  const prefersReduced = useReducedMotion();
  const [showCurtain, setShowCurtain] = useState(playRevealCurtain);
  const [pageIndex, setPageIndex] = useState(() =>
    Math.min(Math.max(0, initialPageIndex), INTRO_PAGES.length - 1)
  );
  const [direction, setDirection] = useState<1 | -1>(1);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const totalPages = INTRO_PAGES.length;
  const isFirstPage = pageIndex === 0;
  const isLastPage = pageIndex === totalPages - 1;
  const currentPage = INTRO_PAGES[pageIndex];

  const goToPage = useCallback(
    (targetIndex: number) => {
      const clamped = Math.min(Math.max(0, targetIndex), totalPages - 1);
      setDirection(clamped >= pageIndex ? 1 : -1);
      setPageIndex(clamped);
      setMobileMenuOpen(false);
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
      }
    },
    [pageIndex, prefersReduced, totalPages]
  );

  const handlePreviousPage = useCallback(() => {
    if (isFirstPage) return;
    goToPage(pageIndex - 1);
  }, [goToPage, isFirstPage, pageIndex]);

  const handleNextOrFinish = useCallback(() => {
    if (isLastPage) {
      onExploreWorkspace();
      return;
    }
    goToPage(pageIndex + 1);
  }, [goToPage, isLastPage, onExploreWorkspace, pageIndex]);

  const handleJumpToSection = useCallback(
    (sectionId: string) => {
      const mapped = SECTION_ID_TO_PAGE_INDEX[sectionId];
      if (typeof mapped === 'number') {
        goToPage(mapped);
      }
    },
    [goToPage]
  );

  useEffect(() => {
    if (showCurtain) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"]')) return;

      if (e.key === 'ArrowRight' && !isLastPage) {
        e.preventDefault();
        goToPage(pageIndex + 1);
      } else if (e.key === 'ArrowLeft' && !isFirstPage) {
        e.preventDefault();
        goToPage(pageIndex - 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [goToPage, isFirstPage, isLastPage, pageIndex, showCurtain]);

  return (
    <div className="relative min-h-screen w-full bg-[#071A33] text-slate-100 overflow-x-clip flex flex-col justify-between">
      <IntroAmbientCanvas />

      <AnimatePresence>
        {showCurtain && (
          <IntroLogoCurtain onComplete={() => setShowCurtain(false)} />
        )}
      </AnimatePresence>

      {/* Persistent 3-Zone Top Header Bar */}
      <header className="sticky top-0 z-40 h-16 border-b border-white/10 bg-[#071A33]/85 backdrop-blur-xl shrink-0">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => goToPage(0)}
            className="text-left focus-visible:outline-2 focus-visible:outline-[#06B6D4] rounded-lg shrink-0 cursor-pointer"
          >
            <BrandLockup
              tone="dark"
              iconSizeClass="w-8 h-8"
              titleClassName="text-base font-extrabold tracking-tight"
            />
          </button>

          {/* Desktop Page Navigation Links */}
          <nav
            aria-label="Introduction pages"
            className="hidden lg:flex items-center gap-1.5 text-xs xl:text-sm font-medium text-slate-300"
          >
            {INTRO_PAGES.map((page) => {
              const active = page.index === pageIndex;
              return (
                <button
                  key={page.id}
                  type="button"
                  onClick={() => goToPage(page.index)}
                  aria-current={active ? 'step' : undefined}
                  className={`px-3 py-1.5 rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#2563EB]/25 text-[#38BDF8] border border-[#3B82F6]/40 font-semibold'
                      : 'text-slate-300 hover:text-white hover:bg-white/5 border border-transparent'
                  }`}
                >
                  {page.navLabel}
                </button>
              );
            })}
          </nav>

          {/* Right Action Zone */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={onSkipIntro}
              className="hidden sm:inline-flex items-center px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white rounded-lg hover:bg-white/5 transition-colors whitespace-nowrap cursor-pointer"
            >
              Skip Introduction
            </button>
            <button
              type="button"
              onClick={isSignedIn ? onGetStarted : onSignIn}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#3B82F6] hover:from-[#1D4ED8] hover:to-[#2563EB] text-white text-xs sm:text-sm font-semibold shadow-[0_8px_24px_rgba(37,99,235,0.35)] transition-all whitespace-nowrap cursor-pointer"
            >
              <span>
                {isSignedIn
                  ? userDisplayName
                    ? 'Open Workspace'
                    : 'Enter App'
                  : 'Sign In'}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="lg:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Page Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden bg-[#0B2545]/95 backdrop-blur-xl border-b border-white/10 px-4 py-3 space-y-1">
            {INTRO_PAGES.map((page) => {
              const active = page.index === pageIndex;
              return (
                <button
                  key={page.id}
                  type="button"
                  onClick={() => goToPage(page.index)}
                  className={`flex items-center justify-between w-full text-left px-3 py-2 rounded-lg text-sm font-medium ${
                    active
                      ? 'bg-[#2563EB]/25 text-[#38BDF8]'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <span>{page.label}</span>
                  <span className="text-xs font-mono opacity-75 tabular-nums">
                    0{page.index + 1}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onSkipIntro();
              }}
              className="block w-full text-left px-3 py-2 rounded-lg text-sm font-semibold text-[#06B6D4] hover:bg-white/10"
            >
              Skip Introduction → Explore BriefReady
            </button>
          </div>
        )}
      </header>

      {/* Active Intro Page Stage (One Page At A Time) */}
      <main
        aria-label={`Launch introduction page ${pageIndex + 1} of ${totalPages}: ${currentPage.label}`}
        className="relative z-10 flex-1 flex flex-col justify-center pb-24 sm:pb-28"
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={currentPage.id}
            initial={
              prefersReduced
                ? { opacity: 1 }
                : { opacity: 0, x: direction * 20 }
            }
            animate={{ opacity: 1, x: 0 }}
            exit={
              prefersReduced
                ? { opacity: 0 }
                : { opacity: 0, x: direction * -20 }
            }
            transition={{ duration: prefersReduced ? 0.08 : 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="w-full"
          >
            {pageIndex === 0 && (
              <IntroHeroSection
                hideHeader
                isSignedIn={isSignedIn}
                userDisplayName={userDisplayName}
                onExplore={() => goToPage(1)}
                onGetStarted={onGetStarted}
                onSignIn={onSignIn}
                onSkipIntro={onSkipIntro}
                onJumpToSection={handleJumpToSection}
              />
            )}

            {pageIndex === 1 && <IntroProblemStory pagedMode />}

            {pageIndex === 2 && <IntroTransformation pagedMode />}

            {pageIndex === 3 && <IntroFeatureCarousel pagedMode />}

            {pageIndex === 4 && (
              <IntroWorkflowSection
                pagedMode
                onTryWorkspace={onExploreWorkspace}
              />
            )}

            {pageIndex === 5 && (
              <IntroFinalCtaFooter
                pagedMode
                isSignedIn={isSignedIn}
                onStartWithBriefReady={onGetStarted}
                onExploreWorkspace={onExploreWorkspace}
                onJumpToSection={handleJumpToSection}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Persistent Page-by-Page Bottom Control Bar */}
      <nav
        aria-label="Introduction page controls"
        className="fixed bottom-0 inset-x-0 z-40 border-t border-white/10 bg-[#071A33]/92 backdrop-blur-xl"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-3">
          {/* Previous Button */}
          <button
            type="button"
            data-testid="intro-prev-button"
            onClick={handlePreviousPage}
            disabled={isFirstPage}
            aria-label="Previous introduction page"
            className={`inline-flex items-center justify-center gap-1.5 min-h-10 px-4 py-2 rounded-xl border text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-all ${
              isFirstPage
                ? 'border-white/10 bg-white/[0.03] text-slate-500 cursor-not-allowed'
                : 'border-white/15 bg-[#0B2545] hover:bg-[#12345E] hover:border-[#3B82F6]/50 text-slate-100 cursor-pointer'
            }`}
          >
            <ChevronLeft className="w-4 h-4 shrink-0" />
            <span>Previous</span>
          </button>

          {/* Center Step Indicators & Page Counter */}
          <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-4 min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300 whitespace-nowrap tabular-nums">
              <span className="font-mono font-bold text-[#38BDF8]">
                {String(pageIndex + 1).padStart(2, '0')} / {String(totalPages).padStart(2, '0')}
              </span>
              <span aria-hidden="true" className="hidden sm:inline text-slate-500">
                ·
              </span>
              <span className="hidden sm:inline text-slate-200 truncate max-w-[180px]">
                {currentPage.label}
              </span>
            </div>

            <div className="flex items-center gap-1.5" role="tablist" aria-label="Intro page progress">
              {INTRO_PAGES.map((page) => {
                const active = page.index === pageIndex;
                const visited = page.index < pageIndex;
                return (
                  <button
                    key={page.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-label={`Page ${page.index + 1}: ${page.label}`}
                    onClick={() => goToPage(page.index)}
                    className={`h-2 rounded-full transition-all cursor-pointer ${
                      active
                        ? 'w-8 bg-gradient-to-r from-[#2563EB] to-[#06B6D4]'
                        : visited
                          ? 'w-3 bg-[#3B82F6]/60 hover:bg-[#3B82F6]'
                          : 'w-2.5 bg-white/20 hover:bg-white/40'
                    }`}
                  />
                );
              })}
            </div>
          </div>

          {/* Next / Final Close -> Explore BriefReady Button */}
          <button
            type="button"
            data-testid="intro-next-button"
            onClick={handleNextOrFinish}
            aria-label={
              isLastPage
                ? 'Close launch screen and open Explore BriefReady tab'
                : 'Next introduction page'
            }
            className="inline-flex items-center justify-center gap-1.5 min-h-10 px-4 sm:px-5 py-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] hover:from-[#1D4ED8] hover:to-[#0891B2] text-white text-xs sm:text-sm font-semibold shadow-[0_8px_24px_rgba(37,99,235,0.38)] transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isLastPage ? (
              <>
                <Compass className="w-4 h-4 shrink-0" />
                <span>Explore BriefReady</span>
              </>
            ) : (
              <>
                <span>Next</span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </>
            )}
          </button>
        </div>
      </nav>
    </div>
  );
};
