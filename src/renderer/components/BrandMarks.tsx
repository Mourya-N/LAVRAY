import React, { useEffect, useState } from 'react';
import lavrayEmblem from '../assets/lavray-emblem.png';

interface MarkProps {
  className?: string;
}

/**
 * LAVRAY Browser primary circular emblem (transparent-background PNG).
 */
export const LavrayMark: React.FC<MarkProps> = ({ className = 'h-5 w-5' }) => (
  <img
    src={lavrayEmblem}
    alt=""
    aria-hidden="true"
    draggable={false}
    className={`rounded-full object-contain select-none ${className}`}
  />
);

/**
 * LAVRAY gradient wordmark matching the top-left Search header style.
 * Inherits parent font size unless overridden via className.
 */
export const LavrayWordmark: React.FC<MarkProps> = ({ className = '' }) => (
  <span
    className={`font-black uppercase tracking-[-0.03em] bg-gradient-to-r from-[#A78BFA] via-[#C084FC] to-[#F472B6] bg-clip-text text-transparent ${className}`}
  >
    LAVRAY
  </span>
);

/**
 * HAYAGRIVA (HAYA) AI Agent geometric emblem:
 * Precision 4-point prismatic intelligence star nestled inside a minimal orbital arc.
 */
export const HayaMark: React.FC<MarkProps> = ({ className = 'h-4 w-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <circle
      cx="12"
      cy="12"
      r="9"
      stroke="currentColor"
      strokeOpacity="0.32"
      strokeWidth="1.4"
      strokeDasharray="36 12"
    />
    <path
      d="M12 4.25L13.9 10.1L19.75 12L13.9 13.9L12 19.75L10.1 13.9L4.25 12L10.1 10.1L12 4.25Z"
      fill="currentColor"
    />
  </svg>
);

/**
 * Alternates cleanly between "Ask HAYA" and "Ask AI" every 1.5 seconds
 * without causing button width jitter.
 */
export const AskHayaLoopLabel: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [showAskAi, setShowAskAi] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      setShowAskAi((prev) => !prev);
    }, 1500);
    return () => window.clearInterval(id);
  }, []);

  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap ${className}`}>
      <span>Ask</span>
      <span className="inline-grid h-[1.25em] items-center overflow-hidden">
        <span
          aria-hidden={showAskAi}
          className={`col-start-1 row-start-1 transition-all duration-300 ease-out ${
            showAskAi ? 'opacity-0 -translate-y-1.5' : 'opacity-100 translate-y-0'
          }`}
        >
          HAYA
        </span>
        <span
          aria-hidden={!showAskAi}
          className={`col-start-1 row-start-1 text-center transition-all duration-300 ease-out ${
            showAskAi ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1.5'
          }`}
        >
          AI
        </span>
      </span>
    </span>
  );
};
