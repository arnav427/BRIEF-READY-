import React, { useState } from 'react';
import { ArrowRight, Compass, ShieldCheck, X } from 'lucide-react';
import { BRAND_NAME, BRAND_TAGLINE, BrandLockup } from '../BrandMark';

type InfoDialogKey = 'about' | 'privacy' | 'terms' | 'contact' | null;

interface IntroFinalCtaFooterProps {
  isSignedIn: boolean;
  pagedMode?: boolean;
  onStartWithBriefReady: () => void;
  onExploreWorkspace: () => void;
  onJumpToSection: (sectionId: string) => void;
}

const INFO_DIALOGS: Record<
  Exclude<InfoDialogKey, null>,
  { title: string; paragraphs: string[] }
> = {
  about: {
    title: `About ${BRAND_NAME}`,
    paragraphs: [
      `${BRAND_NAME} (“${BRAND_TAGLINE}”) is an AI-powered Project Scope Intelligence Platform built for freelancers, digital agencies, consultants, and software teams.`,
      'Its purpose is to transform ambiguous client requests into verifiable, quote-linked requirements, expose missing project decisions early, monitor scope changes against agreed baselines, and help teams secure transparent client sign-off.',
    ],
  },
  privacy: {
    title: 'Privacy & Data Architecture',
    paragraphs: [
      'BriefReady runs deterministic scope extraction and readiness analysis directly inside your browser—no login or external AI call is required to inspect a client request.',
      'Optional AI scope enhancement is strictly consent-gated before text leaves your device. Saved projects, profiles, and versioned client review links are stored privately in your authenticated Firebase workspace with per-user security rules.',
    ],
  },
  terms: {
    title: 'Platform Terms & Responsibility',
    paragraphs: [
      'BriefReady assists project teams in structuring requirements, tracking source quotes, and organizing readiness decisions.',
      'Confirmed requirements, exclusions, and shared Client Sign-off snapshots reflect the decisions reviewed and approved by workspace authors and stakeholders before delivery begins.',
    ],
  },
  contact: {
    title: 'Workspace Support & Documentation',
    paragraphs: [
      'Need guidance on evidence verification, Client Sign-off links, or scope change tracking? Open the workspace and select Help & Documentation inside Settings & Privacy or the top toolbar.',
      'Authenticated users can also manage exports, data deletion, or account security directly from Settings & Privacy.',
    ],
  },
};

export const IntroFinalCtaFooter: React.FC<IntroFinalCtaFooterProps> = ({
  isSignedIn,
  pagedMode = false,
  onStartWithBriefReady,
  onExploreWorkspace,
  onJumpToSection,
}) => {
  const [activeDialog, setActiveDialog] = useState<InfoDialogKey>(null);

  const dialogData = activeDialog ? INFO_DIALOGS[activeDialog] : null;

  return (
    <div id="intro-footer" className={`relative z-10 ${pagedMode ? '' : 'border-t border-white/10'}`}>
      {/* Stage 7: Final Call To Action */}
      <section className={`max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center ${pagedMode ? 'py-8 sm:py-12' : 'py-20 sm:py-28'}`}>
        <div className="rounded-3xl bg-gradient-to-b from-[#0B2545] to-[#071A33] border border-[#3B82F6]/30 p-8 sm:p-14 shadow-[0_28px_80px_rgba(2,12,27,0.75)] relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-28 left-1/2 -translate-x-1/2 w-[520px] h-[260px] rounded-full blur-3xl opacity-35"
            style={{
              background:
                'radial-gradient(ellipse at center, rgba(59,130,246,0.55) 0%, rgba(6,182,212,0.18) 55%, rgba(7,26,51,0) 75%)',
            }}
          />

          <div className="relative space-y-6 max-w-2xl mx-auto">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-[#06B6D4]">
              <ShieldCheck className="w-4 h-4" />
              <span>{BRAND_TAGLINE}</span>
            </div>

            <h2 className="text-3xl sm:text-4xl lg:text-[44px] font-extrabold tracking-tight text-white leading-tight font-display">
              Don’t Just Start Projects. Start Them With Clarity.
            </h2>

            <p className="text-base sm:text-lg text-slate-300 leading-relaxed">
              Give every project a stronger foundation with structured requirements, verified evidence and transparent expectations.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3.5 pt-2">
              <button
                type="button"
                onClick={onStartWithBriefReady}
                className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] hover:from-[#1D4ED8] hover:to-[#0891B2] text-white text-sm font-semibold shadow-[0_14px_34px_rgba(37,99,235,0.45)] transition-all cursor-pointer whitespace-nowrap"
              >
                <span>{isSignedIn ? 'Open BriefReady Workspace' : 'Start With BriefReady'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onExploreWorkspace}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#071A33] hover:bg-[#0D2B52] border border-white/15 text-slate-100 text-sm font-semibold transition-all cursor-pointer whitespace-nowrap"
              >
                <Compass className="w-4 h-4 text-[#06B6D4]" />
                <span>Explore BriefReady</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Minimal Enterprise Footer */}
      <footer className="border-t border-white/10 bg-[#051326]/90">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <BrandLockup
            tone="dark"
            showTagline
            iconSizeClass="w-8 h-8"
            titleClassName="text-sm font-bold"
            taglineClassName="text-[11px] font-medium"
          />

          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-slate-400"
          >
            <button
              type="button"
              onClick={() => setActiveDialog('about')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              About BriefReady
            </button>
            <button
              type="button"
              onClick={() => onJumpToSection('intro-features')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Features
            </button>
            <button
              type="button"
              onClick={() => setActiveDialog('privacy')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => setActiveDialog('terms')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => setActiveDialog('contact')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Contact
            </button>
          </nav>
        </div>
      </footer>

      {/* Grounded Footer Info Modal */}
      {dialogData && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="intro-footer-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#020A16]/75 backdrop-blur-sm"
          onClick={() => setActiveDialog(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#0B2545] border border-white/15 p-6 shadow-2xl space-y-4 text-left"
          >
            <div className="flex items-start justify-between gap-4">
              <h3
                id="intro-footer-dialog-title"
                className="text-lg font-bold text-white font-display"
              >
                {dialogData.title}
              </h3>
              <button
                type="button"
                onClick={() => setActiveDialog(null)}
                aria-label="Close dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-sm text-slate-300 leading-relaxed">
              {dialogData.paragraphs.map((text) => (
                <p key={text}>{text}</p>
              ))}
            </div>
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setActiveDialog(null)}
                className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
