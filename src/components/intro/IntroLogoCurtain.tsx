import React, { useEffect } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { BRAND_NAME, BRAND_TAGLINE, BrandMark } from '../BrandMark';

interface IntroLogoCurtainProps {
  onComplete: () => void;
}

export const IntroLogoCurtain: React.FC<IntroLogoCurtainProps> = ({ onComplete }) => {
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    const duration = prefersReduced ? 450 : 1750;
    const timer = window.setTimeout(onComplete, duration);
    return () => window.clearTimeout(timer);
  }, [onComplete, prefersReduced]);

  return (
    <motion.div
      initial={{ opacity: 1 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.45, ease: 'easeOut' } }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#071A33] px-6 overflow-hidden"
      role="region"
      aria-label="BriefReady introduction reveal"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[520px] h-[520px] rounded-full blur-3xl opacity-45"
        style={{
          background:
            'radial-gradient(circle, rgba(59,130,246,0.45) 0%, rgba(6,182,212,0.18) 45%, rgba(7,26,51,0) 75%)',
        }}
      />

      <motion.div
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0, scale: 0.92, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
        className="relative flex flex-col items-center text-center max-w-md"
      >
        <div className="p-4 rounded-3xl bg-[#0B2545]/90 border border-[#3B82F6]/35 shadow-[0_20px_60px_rgba(37,99,235,0.32)]">
          <BrandMark className="w-16 h-16 sm:w-20 sm:h-20" decorative={false} />
        </div>

        <motion.h1
          initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, delay: 0.2 }}
          className="mt-6 text-3xl sm:text-4xl font-extrabold tracking-tight text-white font-display"
        >
          {BRAND_NAME}
        </motion.h1>

        <motion.p
          initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, delay: 0.42 }}
          className="mt-2 text-sm sm:text-base font-medium tracking-wide text-[#06B6D4]"
        >
          {BRAND_TAGLINE}
        </motion.p>

        <div className="mt-7 w-44 h-0.5 rounded-full bg-white/10 overflow-hidden">
          <motion.div
            initial={{ x: '-100%' }}
            animate={{ x: '0%' }}
            transition={{ duration: prefersReduced ? 0.35 : 1.4, ease: 'easeInOut' }}
            className="h-full w-full bg-gradient-to-r from-[#2563EB] via-[#3B82F6] to-[#06B6D4]"
          />
        </div>
      </motion.div>

      <button
        type="button"
        onClick={onComplete}
        className="mt-10 relative text-xs font-medium text-slate-400 hover:text-white transition-colors px-3 py-1.5 rounded-lg focus-visible:outline-2 focus-visible:outline-[#06B6D4]"
      >
        Skip reveal
      </button>
    </motion.div>
  );
};
