import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  GitCompareArrows,
  History,
  MailCheck,
  Pause,
  Play,
  Radar,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

interface FeatureSlide {
  id: string;
  chapter: string;
  title: string;
  headline: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  visualLeftTitle: string;
  visualLeftLines: string[];
  visualRightTitle: string;
  visualRightItems: { label: string; tag: string; tone: 'emerald' | 'cyan' | 'amber' }[];
}

const FEATURE_SLIDES: FeatureSlide[] = [
  {
    id: 'evidence',
    chapter: 'Evidence-First AI',
    title: 'Traceability & Grounding',
    headline: 'Every Requirement Has a Source.',
    description:
      'Extracted requirements are never detached guesswork. BriefReady anchors each confirmed point to its exact verbatim excerpt and character offset inside the immutable request.',
    icon: ShieldCheck,
    visualLeftTitle: 'Immutable Client Request',
    visualLeftLines: [
      '“Clients should log in securely with Google or email, view milestone status, and download signed PDF briefs.”',
      'Offsets verified across original UTF-16 character bounds.',
    ],
    visualRightTitle: 'Verified Scope Items',
    visualRightItems: [
      { label: 'Google & email sign-in authentication', tag: 'Quote Verified', tone: 'emerald' },
      { label: 'Milestone progress visibility view', tag: 'Quote Verified', tone: 'emerald' },
      { label: 'Exportable PDF project brief download', tag: 'Quote Verified', tone: 'emerald' },
    ],
  },
  {
    id: 'readiness',
    chapter: 'Project Readiness',
    title: 'Readiness Check',
    headline: 'Know What’s Missing Before You Begin.',
    description:
      'BriefReady checks your scope against tailored project-type readiness dimensions so critical decisions around access, hosting, budget, and handover are settled early.',
    icon: Radar,
    visualLeftTitle: 'Readiness Dimensions',
    visualLeftLines: [
      'Goals & Outcomes · Clarified',
      'Authentication & Roles · Missing Detail',
      'Hosting & Maintenance · Unresolved',
    ],
    visualRightTitle: 'Priority Questions Generated',
    visualRightItems: [
      { label: 'Confirm external API credentials & sandbox access', tag: 'High Priority', tone: 'amber' },
      { label: 'Define post-launch maintenance & SLA expectation', tag: 'Decision Open', tone: 'cyan' },
      { label: 'Identify final reviewer before sign-off', tag: 'Ready to Ask', tone: 'emerald' },
    ],
  },
  {
    id: 'scope-changes',
    chapter: 'Scope Change Monitoring',
    title: 'Scope Changes & Baseline Diff',
    headline: 'Stay Ahead of Scope Changes.',
    description:
      'Paste any new client email or chat message alongside your approved scope. BriefReady classifies additions, refinements, and timeline shifts with decision tracking.',
    icon: GitCompareArrows,
    visualLeftTitle: 'New Follow-up Message',
    visualLeftLines: [
      '“Before we launch Friday, can the admin portal also sync invoices automatically with Xero?”',
    ],
    visualRightTitle: 'Scope Change Evaluation',
    visualRightItems: [
      { label: 'Xero accounting integration not in v1 baseline', tag: 'New Scope', tone: 'amber' },
      { label: 'Friday launch target flagged for timeline impact', tag: 'Schedule Impact', tone: 'cyan' },
      { label: 'Option to include in Phase 2 or issue change note', tag: 'Trackable', tone: 'emerald' },
    ],
  },
  {
    id: 'communication',
    chapter: 'Client Communication',
    title: 'Client Messages Studio',
    headline: 'Turn Uncertainty Into Clear Conversations.',
    description:
      'Generate respectful, well-structured clarification messages tailored for Email, WhatsApp, or Slack / Teams, pre-populated with exact questions and source context.',
    icon: MailCheck,
    visualLeftTitle: 'Multi-Channel Draft Studio',
    visualLeftLines: [
      'Channel: Client Email · Formal & Collaborative',
      '“Hi Sam — to keep our kickoff on schedule, could you confirm two quick details below?”',
    ],
    visualRightTitle: 'Included Context',
    visualRightItems: [
      { label: 'Verbatim reference quote attached cleanly', tag: 'Transparent', tone: 'emerald' },
      { label: 'Grouped unanswered readiness questions', tag: 'Structured', tone: 'cyan' },
      { label: 'Editable before copy or direct send', tag: 'Full Control', tone: 'emerald' },
    ],
  },
  {
    id: 'signoff',
    chapter: 'Client Sign-off',
    title: 'Client Review Portal',
    headline: 'Make Expectations Visible to Everyone.',
    description:
      'Publish a read-only, versioned review snapshot with shareable link controls. Clients can review verified requirements, comment clearly, or approve with confidence.',
    icon: Sparkles,
    visualLeftTitle: 'Versioned Approval Snapshot',
    visualLeftLines: [
      'Snapshot: Scope v1.0 · Immutable Review Link',
      'Includes confirmed requirements, exclusions, and resolved decisions.',
    ],
    visualRightTitle: 'Sign-off Visibility',
    visualRightItems: [
      { label: 'Confirmed deliverables & out-of-scope boundaries', tag: 'Visible', tone: 'emerald' },
      { label: 'Client approval or change-request feedback', tag: 'Recorded', tone: 'cyan' },
      { label: 'Instant link revocation & re-versioning', tag: 'Protected', tone: 'emerald' },
    ],
  },
  {
    id: 'history',
    chapter: 'Project History',
    title: 'Decision Audit Timeline',
    headline: 'Every Important Decision. Clearly Recorded.',
    description:
      'Follow every project’s journey from initial request analysis through verified evidence updates, answered clarifications, and approved baseline snapshots.',
    icon: History,
    visualLeftTitle: 'Chronological Decision Trail',
    visualLeftLines: [
      '1. Original client brief captured & hashed',
      '2. Readiness questions answered with client input',
      '3. Version 1.0 approved for execution',
    ],
    visualRightTitle: 'Shared Institutional Memory',
    visualRightItems: [
      { label: 'Timestamped decision & approval events', tag: 'Auditable', tone: 'emerald' },
      { label: 'Linked scope revisions and resolution notes', tag: 'Connected', tone: 'cyan' },
      { label: 'Exportable documentation anytime', tag: 'Portable', tone: 'emerald' },
    ],
  },
];

const TAG_TONE_CLASS = {
  emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
  cyan: 'bg-[#06B6D4]/15 text-[#38BDF8] border-[#06B6D4]/30',
  amber: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
};

interface IntroFeatureCarouselProps {
  pagedMode?: boolean;
}

export const IntroFeatureCarousel: React.FC<IntroFeatureCarouselProps> = ({ pagedMode = false }) => {
  const prefersReduced = useReducedMotion();
  const [activeSlide, setActiveSlide] = useState(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState(false);
  const [isHovering, setIsHovering] = useState(false);
  const touchStartXRef = useRef<number | null>(null);

  const goNext = useCallback(() => {
    setActiveSlide((prev) => (prev + 1) % FEATURE_SLIDES.length);
  }, []);

  const goPrev = useCallback(() => {
    setActiveSlide((prev) => (prev - 1 + FEATURE_SLIDES.length) % FEATURE_SLIDES.length);
  }, []);

  useEffect(() => {
    if (prefersReduced || !isAutoPlaying || isHovering) return;
    const timer = window.setInterval(goNext, 6500);
    return () => window.clearInterval(timer);
  }, [prefersReduced, isAutoPlaying, isHovering, goNext]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      goNext();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      goPrev();
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartXRef.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const deltaX = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(deltaX) > 48) {
      if (deltaX < 0) goNext();
      else goPrev();
    }
  };

  const slide = FEATURE_SLIDES[activeSlide];
  const Icon = slide.icon;

  return (
    <section
      id="intro-features"
      className={`relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${
        pagedMode ? 'py-8 sm:py-12' : 'py-20 sm:py-28 border-t border-white/10'
      }`}
    >
      {/* Header & Carousel Controls */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
        <div className="max-w-2xl space-y-3">
          <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[#06B6D4]">
            Platform Capabilities Showcase
          </div>
          <h2 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-white leading-tight font-display">
            Six Interconnected Capabilities. One Cohesive Scope System.
          </h2>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsAutoPlaying((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0B2545] border border-white/12 text-xs font-medium text-slate-200 hover:text-white hover:border-[#3B82F6]/50 transition-colors cursor-pointer"
          >
            {isAutoPlaying ? (
              <Pause className="w-3.5 h-3.5 text-[#06B6D4]" />
            ) : (
              <Play className="w-3.5 h-3.5 text-[#06B6D4]" />
            )}
            <span>{isAutoPlaying ? 'Pause' : 'Autoplay'}</span>
          </button>

          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous feature slide"
            className="p-2.5 rounded-xl bg-[#0B2545] border border-white/12 text-slate-200 hover:text-white hover:border-[#3B82F6]/60 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={goNext}
            aria-label="Next feature slide"
            className="p-2.5 rounded-xl bg-[#0B2545] border border-white/12 text-slate-200 hover:text-white hover:border-[#3B82F6]/60 transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Horizontal Chapter Selector Strip */}
      <div
        role="tablist"
        aria-label="BriefReady feature slides"
        className="flex items-center gap-2 overflow-x-auto pb-3 mb-6"
      >
        {FEATURE_SLIDES.map((item, idx) => {
          const active = idx === activeSlide;
          return (
            <button
              key={item.id}
              role="tab"
              aria-selected={active}
              type="button"
              onClick={() => setActiveSlide(idx)}
              className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer border shrink-0 ${
                active
                  ? 'bg-gradient-to-r from-[#2563EB] to-[#3B82F6] text-white border-transparent shadow-[0_8px_22px_rgba(37,99,235,0.35)]'
                  : 'bg-[#0B2545]/75 text-slate-300 border-white/10 hover:text-white hover:border-white/25'
              }`}
            >
              {item.chapter}
            </button>
          );
        })}
      </div>

      {/* Main Spotlight Carousel Stage */}
      <div
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onMouseEnter={() => setIsHovering(true)}
        onMouseLeave={() => setIsHovering(false)}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        aria-roledescription="carousel"
        aria-label="BriefReady Feature Showcase"
        className="rounded-3xl bg-gradient-to-br from-[#0B2545] via-[#091F3C] to-[#071A33] border border-white/12 shadow-[0_28px_80px_rgba(2,12,27,0.75)] p-6 sm:p-10 focus-visible:outline-2 focus-visible:outline-[#06B6D4]"
      >
        <motion.div
          key={slide.id}
          initial={prefersReduced ? { opacity: 1 } : { opacity: 0, x: 14 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
          className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center"
        >
          {/* Left Narrative */}
          <div className="lg:col-span-5 space-y-5">
            <div className="inline-flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.14em] text-[#06B6D4]">
              <Icon className="w-4 h-4" />
              <span>{slide.chapter}</span>
            </div>

            <h3 className="text-2xl sm:text-3xl font-bold text-white leading-tight font-display">
              {slide.headline}
            </h3>

            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              {slide.description}
            </p>

            <div className="pt-2 flex items-center gap-3 text-xs text-slate-400">
              <span className="font-mono text-[#38BDF8]">
                {String(activeSlide + 1).padStart(2, '0')} / {String(FEATURE_SLIDES.length).padStart(2, '0')}
              </span>
              <span>·</span>
              <span>{slide.title}</span>
            </div>
          </div>

          {/* Right Simulated Workspace Preview */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-[#071A33]/90 border border-white/10 p-5 space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                {slide.visualLeftTitle}
              </div>
              <div className="space-y-2.5">
                {slide.visualLeftLines.map((line) => (
                  <p
                    key={line}
                    className="text-xs sm:text-sm text-slate-200 leading-relaxed bg-[#0B2545]/60 rounded-xl p-3 border border-white/5"
                  >
                    {line}
                  </p>
                ))}
              </div>
            </div>

            <div className="rounded-2xl bg-[#071A33]/90 border border-[#3B82F6]/30 p-5 space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#38BDF8]">
                {slide.visualRightTitle}
              </div>
              <div className="space-y-2.5">
                {slide.visualRightItems.map((item) => (
                  <div
                    key={item.label}
                    className="rounded-xl bg-[#0B2545]/80 border border-white/10 p-3 flex items-start justify-between gap-2.5"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <CheckCircle2 className="w-4 h-4 text-[#06B6D4] shrink-0 mt-0.5" />
                      <span className="text-xs text-white leading-snug">{item.label}</span>
                    </div>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border shrink-0 ${TAG_TONE_CLASS[item.tone]}`}
                    >
                      {item.tag}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </motion.div>

        {/* Bottom Progress Indicators */}
        <div className="mt-8 pt-5 border-t border-white/10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            {FEATURE_SLIDES.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveSlide(idx)}
                aria-label={`Select slide ${idx + 1}: ${s.chapter}`}
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  idx === activeSlide
                    ? 'w-10 bg-gradient-to-r from-[#3B82F6] to-[#06B6D4]'
                    : 'w-2.5 bg-white/20 hover:bg-white/40'
                }`}
              />
            ))}
          </div>
          <span className="text-xs text-slate-400">
            Use arrow keys or swipe to explore each capability
          </span>
        </div>
      </div>
    </section>
  );
};
