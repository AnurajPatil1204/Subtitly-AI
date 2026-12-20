import React, { useEffect, useState } from 'react';

interface IntroSplashProps {
  onComplete: () => void;
}

const INTRO_HOLD_MS = 1850;
const INTRO_EXIT_MS = 450;

export const IntroSplash: React.FC<IntroSplashProps> = ({ onComplete }) => {
  const [exiting, setExiting] = useState(false);
  const [reducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (reducedMotion) {
      onComplete();
      return;
    }

    const exitTimer = window.setTimeout(() => {
      setExiting(true);
    }, INTRO_HOLD_MS);

    const completeTimer = window.setTimeout(() => {
      onComplete();
    }, INTRO_HOLD_MS + INTRO_EXIT_MS);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        setExiting(true);
        window.clearTimeout(exitTimer);
        window.clearTimeout(completeTimer);
        window.setTimeout(onComplete, 220);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(completeTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onComplete, reducedMotion]);

  if (reducedMotion) {
    return null;
  }

  const handleSkip = () => {
    if (exiting) return;
    setExiting(true);
    window.setTimeout(onComplete, 220);
  };

  return (
    <div
      className={`intro-splash ${exiting ? 'is-exiting' : ''}`}
      onClick={handleSkip}
      role="presentation"
      aria-hidden={exiting}
    >
      <div className="intro-glow" aria-hidden="true" />

      <div className="intro-content">
        <div className="intro-logo-wrap">
          <svg
            viewBox="0 0 64 64"
            className="intro-logo-svg"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="intro-bg" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#8b5cf6" />
                <stop offset="55%" stopColor="#6366f1" />
                <stop offset="100%" stopColor="#38bdf8" />
              </linearGradient>
              <linearGradient id="intro-gloss" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
              </linearGradient>
            </defs>
            <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#intro-bg)" />
            <rect x="2" y="2" width="60" height="30" rx="15" fill="url(#intro-gloss)" />
            <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="14.25" fill="none" stroke="#ffffff" strokeOpacity="0.24" strokeWidth="1.5" />
            <rect x="12" y="15" width="40" height="34" rx="7" fill="#0a0d16" fillOpacity="0.26" stroke="#ffffff" strokeWidth="3.5" />
            <path d="M27.5 23.5 L38 29.5 L27.5 35.5 Z" fill="#ffffff" />
            <rect x="19" y="39.5" width="16" height="3.6" rx="1.8" fill="#ffffff" />
            <rect x="37.5" y="39.5" width="7.5" height="3.6" rx="1.8" fill="#bae6fd" />
          </svg>
        </div>

        <div className="intro-brand">
          Subtitly<span className="text-gradient">.AI</span>
        </div>

        {/* Subtle animated subtitle caption bars */}
        <div className="intro-caption-preview" aria-hidden="true">
          <div className="intro-caption-row">
            <span className="intro-caption-line intro-caption-line-1" />
            <span className="intro-caption-line intro-caption-line-2" />
          </div>
          <p className="intro-tagline">Every word, perfectly timed.</p>
        </div>
      </div>
    </div>
  );
};
