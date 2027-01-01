import React, { useEffect, useId, useState } from 'react';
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

interface HayaMarkProps extends MarkProps {
  animated?: boolean;
}

/**
 * HAYAGRIVA (HAYA) AI Agent signature mark:
 * Upright tapered 3-point spark paired with a nestled companion glint
 * in the LAVRAY sky-cyan -> cobalt -> royal-violet -> lilac -> ivory palette.
 */
export const HayaMark: React.FC<HayaMarkProps> = ({ className = 'h-4 w-4', animated = false }) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const mainGradId = `${uid}-main`;
  const cyanId = `${uid}-cyan`;
  const violetId = `${uid}-violet`;
  const lilacId = `${uid}-lilac`;
  const coreId = `${uid}-core`;
  const glintGradId = `${uid}-glint`;
  const glintCoreId = `${uid}-glint-core`;
  const clipId = `${uid}-clip`;
  const sheenId = `${uid}-sheen`;
  const mainPath =
    'M123.5 64.5C125.1 60.2 130.9 60.2 132.5 64.5C141.6 89.8 156.4 134.8 190.4 166.3C193.6 169.3 191.5 174.9 187.0 174.9C186.1 174.9 185.2 174.7 184.4 174.3C159.4 161.4 142.8 157.8 128.0 157.8C113.2 157.8 96.6 161.4 71.6 174.3C67.4 176.5 62.6 172.9 63.7 168.4C64.0 167.5 64.5 166.8 65.2 166.2C99.6 134.8 114.4 89.8 123.5 64.5Z';
  const glintPath =
    'M167.5 72.8C168.3 71.2 170.6 71.5 171.0 73.2C173.4 84.5 179.9 96.1 198.2 98.7C200.1 99.0 200.0 101.8 198.0 102.0C181.2 103.8 172.2 108.6 165.4 118.2C164.2 119.9 161.6 118.7 162.1 116.7C165.8 102.2 167.8 89.5 167.5 72.8Z';

  return (
    <svg
      viewBox="56 54 152 132"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${animated ? 'haya-mark-animated ' : ''}${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={mainGradId} x1="56" y1="184" x2="178" y2="74" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7B4BFF" />
          <stop offset="32%" stopColor="#4A74FF" />
          <stop offset="56%" stopColor="#6AC8FF" />
          <stop offset="82%" stopColor="#B994FF" />
          <stop offset="100%" stopColor="#E2BFFF" />
        </linearGradient>
        <radialGradient id={cyanId} cx="49%" cy="29%" r="36%">
          <stop offset="0%" stopColor="#62CCFF" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#62CCFF" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={violetId} cx="25%" cy="69%" r="38%">
          <stop offset="0%" stopColor="#8B46FF" stopOpacity="0.96" />
          <stop offset="100%" stopColor="#8B46FF" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={lilacId} cx="72%" cy="68%" r="36%">
          <stop offset="0%" stopColor="#E4BFFF" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#E4BFFF" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={coreId} cx="53%" cy="54%" r="22%">
          <stop offset="0%" stopColor="#FFFDF5" stopOpacity="0.98" />
          <stop offset="48%" stopColor="#F5EEFF" stopOpacity="0.58" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={glintGradId} x1="164" y1="118" x2="206" y2="74" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7B4BFF" />
          <stop offset="48%" stopColor="#4AA8FF" />
          <stop offset="100%" stopColor="#E4BFFF" />
        </linearGradient>
        <radialGradient id={glintCoreId} cx="52%" cy="50%" r="34%">
          <stop offset="0%" stopColor="#FFFDF5" stopOpacity="0.72" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        {animated && (
          <>
            <clipPath id={clipId}>
              <path d={mainPath} />
            </clipPath>
            <linearGradient id={sheenId} x1="0" y1="0" x2="1" y2="0.2">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
              <stop offset="42%" stopColor="#EBF7FF" stopOpacity="0.32" />
              <stop offset="50%" stopColor="#FFFDF5" stopOpacity="0.92" />
              <stop offset="58%" stopColor="#F5EEFF" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
          </>
        )}
      </defs>
      <g className={animated ? 'haya-spark-main' : undefined}>
        <path d={mainPath} fill={`url(#${mainGradId})`} />
        <path d={mainPath} fill={`url(#${cyanId})`} />
        <path d={mainPath} fill={`url(#${violetId})`} />
        <path d={mainPath} fill={`url(#${lilacId})`} />
        <path d={mainPath} fill={`url(#${coreId})`} className={animated ? 'haya-spark-core' : undefined} />
        {animated && (
          <g clipPath={`url(#${clipId})`}>
            <g transform="rotate(24 128 118)">
              <rect
                x="104"
                y="24"
                width="48"
                height="188"
                fill={`url(#${sheenId})`}
                className="haya-spark-sheen"
              />
            </g>
          </g>
        )}
      </g>
      <g className={animated ? 'haya-spark-glint' : undefined}>
        <g transform="rotate(14 181 96)">
          <path d={glintPath} fill={`url(#${glintGradId})`} />
          <path d={glintPath} fill={`url(#${glintCoreId})`} />
        </g>
      </g>
    </svg>
  );
};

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
