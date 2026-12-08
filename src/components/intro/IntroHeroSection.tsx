import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Compass,
  FileSearch,
  Menu,
  Quote,
  ShieldCheck,
  X,
} from 'lucide-react';
import { BrandLockup } from '../BrandMark';

interface IntroHeroSectionProps {
  isSignedIn: boolean;
  userDisplayName?: string | null;
  hideHeader?: boolean;
  onExplore: () => void;
  onGetStarted: () => void;
  onSignIn: () => void;
  onSkipIntro: () => void;
  onJumpToSection: (sectionId: string) => void;
}

const PREVIEW_STEPS = [
  {
    id: 'extract',
    label: 'Source Quote Extraction',
    excerpt: '“We need a client portal with SSO login and role permissions, plus a modern dashboard.”',
    confirmed: 'Client portal with SSO login and role-based permissions',
    unclear: '“modern dashboard” lacks visual or component specification',
    missing: 'Identity provider (Google / SAML / Okta) & user roles matrix',
  },
  {
    id: 'readiness',
    label: 'Readiness & Scope Guard',
    excerpt: '“Target launch is in 6 weeks and we might add billing invoices later if time allows.”',
    confirmed: 'Target launch window noted as 6 weeks from kickoff',
    unclear: '“add billing invoices later” leaves Phase 1 vs. Phase 2 undefined',
    missing: 'Payment gateway choice, invoice currency, and post-launch support',
  },
] as const;

export const IntroHeroSection: React.FC<IntroHeroSectionProps> = ({
  isSignedIn,
  userDisplayName,
  hideHeader = false,
  onExplore,
  onGetStarted,
  onSignIn,
  onSkipIntro,
  onJumpToSection,
}) => {
  const prefersReduced = useReducedMotion();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [previewIdx, setPreviewIdx] = useState(0);

  useEffect(() => {
    if (prefersReduced) return;
    const interval = window.setInterval(() => {
      setPreviewIdx((prev) => (prev + 1) % PREVIEW_STEPS.length);
    }, 5200);
    return () => window.clearInterval(interval);
  }, [prefersReduced]);

  const activePreview = PREVIEW_STEPS[previewIdx];

  const handleNavClick = (sectionId: string) => {
    setMobileMenuOpen(false);
    onJumpToSection(sectionId);
  };

  return (
    <div id="intro-hero" className="relative z-10">
      {/* Top 3-Zone Navigation Bar (rendered standalone only when not hosted by paged shell) */}
      {!hideHeader && (
        <header className="sticky top-0 z-40 h-16 border-b border-white/10 bg-[#071A33]/80 backdrop-blur-xl">
          <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
            {/* Brand Zone */}
            <button
              type="button"
              onClick={() => handleNavClick('intro-hero')}
              className="text-left focus-visible:outline-2 focus-visible:outline-[#06B6D4] rounded-lg shrink-0"
            >
              <BrandLockup tone="dark" iconSizeClass="w-8 h-8" titleClassName="text-base font-extrabold tracking-tight" />
            </button>

            {/* Center Navigation Links */}
            <nav
              aria-label="Introduction sections"
              className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300"
            >
              <button
                type="button"
                onClick={() => handleNavClick('intro-hero')}
                className="whitespace-nowrap hover:text-white transition-colors"
              >
                Home
              </button>
              <button
                type="button"
                onClick={() => handleNavClick('intro-workflow')}
                className="whitespace-nowrap hover:text-white transition-colors"
              >
                How It Works
              </button>
              <button
                type="button"
                onClick={() => handleNavClick('intro-features')}
                className="whitespace-nowrap hover:text-white transition-colors"
              >
                Features
              </button>
              <button
                type="button"
                onClick={() => handleNavClick('intro-footer')}
                className="whitespace-nowrap hover:text-white transition-colors"
              >
                About
              </button>
            </nav>

            {/* Right Action Zone */}
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <button
                type="button"
                onClick={onSkipIntro}
                className="hidden sm:inline-flex items-center px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white rounded-lg hover:bg-white/5 transition-colors whitespace-nowrap"
              >
                Skip Introduction
              </button>
              <button
                type="button"
                onClick={isSignedIn ? onGetStarted : onSignIn}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#3B82F6] hover:from-[#1D4ED8] hover:to-[#2563EB] text-white text-xs sm:text-sm font-semibold shadow-[0_8px_24px_rgba(37,99,235,0.35)] transition-all whitespace-nowrap cursor-pointer"
              >
                <span>{isSignedIn ? (userDisplayName ? 'Open Workspace' : 'Enter App') : 'Sign In'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileMenuOpen}
                className="md:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {/* Mobile Drawer */}
          {mobileMenuOpen && (
            <div className="md:hidden bg-[#0B2545]/95 backdrop-blur-xl border-b border-white/10 px-4 py-3 space-y-1">
              {[
                { id: 'intro-hero', label: 'Home' },
                { id: 'intro-problem', label: 'Why Scope Fails' },
                { id: 'intro-features', label: 'Features' },
                { id: 'intro-workflow', label: 'How It Works' },
                { id: 'intro-footer', label: 'About' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className="block w-full text-left px-3 py-2 rounded-lg text-sm font-medium text-slate-200 hover:bg-white/10"
                >
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onSkipIntro();
                }}
                className="block w-full text-left px-3 py-2 rounded-lg text-sm font-semibold text-[#06B6D4] hover:bg-white/10"
              >
                Skip Introduction → Workspace
              </button>
            </div>
          )}
        </header>
      )}

      {/* Full-Screen Cinematic Hero Section */}
      <section
        className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center ${
          hideHeader
            ? 'py-8 sm:py-12 lg:min-h-[calc(100vh-10.5rem)]'
            : 'pt-12 pb-16 sm:pt-16 sm:pb-24 lg:min-h-[calc(100vh-4rem)]'
        }`}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center w-full">
          {/* Left Narrative Column */}
          <motion.div
            initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-6 space-y-6"
          >
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-[#06B6D4]">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>AI-Powered Scope Intelligence Platform</span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-[54px] font-extrabold tracking-tight text-white leading-[1.08] font-display">
              Every Great Project Starts With{' '}
              <span className="bg-gradient-to-r from-[#3B82F6] via-[#38BDF8] to-[#06B6D4] bg-clip-text text-transparent">
                Clarity.
              </span>
            </h1>

            <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl">
              Turn scattered client conversations into clear, structured and evidence-backed project scopes. Know what’s agreed, what’s missing and what’s changing — before committing.
            </p>

            <div className="flex flex-wrap items-center gap-3.5 pt-2">
              <button
                type="button"
                onClick={onExplore}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] hover:from-[#1D4ED8] hover:to-[#0891B2] text-white text-sm font-semibold shadow-[0_14px_34px_rgba(37,99,235,0.42)] transition-all cursor-pointer whitespace-nowrap"
              >
                <Compass className="w-4 h-4" />
                <span>Explore BriefReady</span>
              </button>

              <button
                type="button"
                onClick={onGetStarted}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#0B2545] hover:bg-[#12345E] border border-[#3B82F6]/40 text-white text-sm font-semibold transition-all cursor-pointer whitespace-nowrap"
              >
                <span>{isSignedIn ? 'Open Workspace' : 'Get Started'}</span>
                <ArrowRight className="w-4 h-4 text-[#06B6D4]" />
              </button>

              <button
                type="button"
                onClick={onSkipIntro}
                className="sm:hidden inline-flex items-center px-3 py-2 text-xs font-medium text-slate-300 hover:text-white underline underline-offset-4"
              >
                Skip Introduction
              </button>
            </div>

            <p className="text-xs text-slate-400 pt-1">
              Tagline: <span className="text-slate-200 font-medium">Clarity Before Commitment.</span>
            </p>
          </motion.div>

          {/* Right Animated Workspace Preview Card */}
          <motion.div
            initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.8, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-6"
          >
            <div className="relative rounded-2xl bg-[#0B2545]/85 border border-white/12 shadow-[0_28px_80px_rgba(2,12,27,0.75)] backdrop-blur-xl overflow-hidden">
              {/* Top window chrome */}
              <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-3 bg-[#071A33]/75">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileSearch className="w-4 h-4 text-[#06B6D4] shrink-0" />
                  <span className="text-xs font-semibold text-white truncate">
                    BriefReady Workspace · {activePreview.label}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {PREVIEW_STEPS.map((step, i) => (
                    <button
                      key={step.id}
                      type="button"
                      onClick={() => setPreviewIdx(i)}
                      aria-label={`Preview ${step.label}`}
                      className={`h-1.5 rounded-full transition-all ${
                        previewIdx === i
                          ? 'w-6 bg-[#06B6D4]'
                          : 'w-2 bg-white/20 hover:bg-white/40'
                      }`}
                    />
                  ))}
                </div>
              </div>

              {/* Body */}
              <div className="p-5 sm:p-6 space-y-4">
                {/* Original Client Message */}
                <div className="rounded-xl bg-[#071A33]/90 border border-white/10 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <Quote className="w-3.5 h-3.5 text-[#3B82F6]" />
                    <span>Original Client Request</span>
                  </div>
                  <p className="text-sm text-slate-200 leading-relaxed italic">
                    {activePreview.excerpt}
                  </p>
                </div>

                {/* Verified / Unclear / Missing Outputs */}
                <div className="space-y-2.5">
                  <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/25 p-3.5 flex items-start gap-3">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                        Confirmed · Evidence Verified
                      </div>
                      <p className="text-xs sm:text-sm text-white mt-0.5">
                        {activePreview.confirmed}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 p-3.5 flex items-start gap-3">
                    <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-200">
                        Needs Clarification
                      </div>
                      <p className="text-xs sm:text-sm text-slate-100 mt-0.5">
                        {activePreview.unclear}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#2563EB]/15 border border-[#3B82F6]/30 p-3.5 flex items-start gap-3">
                    <ShieldCheck className="w-4 h-4 text-[#38BDF8] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#38BDF8]">
                        Readiness Check · Missing Decision
                      </div>
                      <p className="text-xs sm:text-sm text-slate-100 mt-0.5">
                        {activePreview.missing}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </section>
    </div>
  );
};
