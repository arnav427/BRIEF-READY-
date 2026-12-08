import React from 'react';
import { useReducedMotion } from 'motion/react';

interface ParticleSpec {
  id: number;
  left: string;
  top: string;
  size: number;
  delay: string;
  duration: string;
  tone: 'blue' | 'cyan' | 'ice';
}

const PARTICLES: ParticleSpec[] = [
  { id: 1, left: '8%', top: '16%', size: 3, delay: '0s', duration: '14s', tone: 'cyan' },
  { id: 2, left: '19%', top: '34%', size: 2, delay: '2s', duration: '18s', tone: 'blue' },
  { id: 3, left: '28%', top: '72%', size: 4, delay: '1.2s', duration: '16s', tone: 'cyan' },
  { id: 4, left: '36%', top: '22%', size: 2, delay: '4s', duration: '19s', tone: 'ice' },
  { id: 5, left: '44%', top: '58%', size: 3, delay: '0.5s', duration: '15s', tone: 'blue' },
  { id: 6, left: '53%', top: '14%', size: 2, delay: '3.2s', duration: '20s', tone: 'cyan' },
  { id: 7, left: '62%', top: '42%', size: 4, delay: '1.8s', duration: '17s', tone: 'blue' },
  { id: 8, left: '71%', top: '79%', size: 3, delay: '5s', duration: '16s', tone: 'cyan' },
  { id: 9, left: '79%', top: '24%', size: 2, delay: '2.5s', duration: '21s', tone: 'ice' },
  { id: 10, left: '88%', top: '52%', size: 3, delay: '0.8s', duration: '15s', tone: 'cyan' },
  { id: 11, left: '14%', top: '86%', size: 2, delay: '3.7s', duration: '18s', tone: 'blue' },
  { id: 12, left: '92%', top: '18%', size: 3, delay: '1.5s', duration: '17s', tone: 'blue' },
  { id: 13, left: '48%', top: '88%', size: 2, delay: '4.4s', duration: '19s', tone: 'ice' },
  { id: 14, left: '67%', top: '12%', size: 2, delay: '2.9s', duration: '16s', tone: 'cyan' },
  { id: 15, left: '24%', top: '50%', size: 3, delay: '5.5s', duration: '20s', tone: 'blue' },
  { id: 16, left: '84%', top: '84%', size: 2, delay: '0.4s', duration: '17s', tone: 'cyan' },
];

const TONE_CLASS: Record<ParticleSpec['tone'], string> = {
  blue: 'bg-[#3B82F6]/65 shadow-[0_0_12px_rgba(59,130,246,0.55)]',
  cyan: 'bg-[#06B6D4]/70 shadow-[0_0_12px_rgba(6,182,212,0.55)]',
  ice: 'bg-sky-200/50 shadow-[0_0_10px_rgba(186,230,253,0.4)]',
};

export const IntroAmbientCanvas: React.FC = () => {
  const prefersReduced = useReducedMotion();

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden z-0 select-none"
    >
      {/* Base midnight navy atmospheric depth */}
      <div className="absolute inset-0 bg-[#071A33]" />

      {/* Top electric-blue & cyan theatrical lighting field */}
      <div
        className="absolute -top-48 left-1/2 -translate-x-1/2 w-[960px] h-[540px] rounded-full opacity-45 blur-3xl"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(37,99,235,0.42) 0%, rgba(6,182,212,0.18) 42%, rgba(7,26,51,0) 74%)',
        }}
      />

      {/* Secondary lower ambient glow */}
      <div
        className="absolute -bottom-52 -right-32 w-[680px] h-[520px] rounded-full opacity-35 blur-3xl"
        style={{
          background:
            'radial-gradient(circle at center, rgba(6,182,212,0.32) 0%, rgba(11,37,69,0.12) 55%, rgba(7,26,51,0) 75%)',
        }}
      />

      {/* Subtle architectural perspective grid */}
      <div
        className="absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(148,163,184,0.45) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.45) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
          maskImage: 'radial-gradient(ellipse 85% 65% at 50% 30%, black 35%, transparent 100%)',
        }}
      />

      {/* Drifting ambient particles */}
      {PARTICLES.map((p) => (
        <span
          key={p.id}
          className={`absolute rounded-full ${TONE_CLASS[p.tone]} ${
            prefersReduced ? '' : 'br-intro-float-particle'
          }`}
          style={{
            left: p.left,
            top: p.top,
            width: `${p.size}px`,
            height: `${p.size}px`,
            animationDelay: prefersReduced ? undefined : p.delay,
            animationDuration: prefersReduced ? undefined : p.duration,
          }}
        />
      ))}
    </div>
  );
};
