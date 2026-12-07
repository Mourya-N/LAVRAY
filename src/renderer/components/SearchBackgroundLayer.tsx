import React, { useEffect, useState } from 'react';
import type { SearchBackgroundPosition, SearchBackgroundSettings } from '@shared/types';

export interface SearchBackgroundLayerProps {
  background?: SearchBackgroundSettings;
  assetUrl?: string | null;
  previewOverride?: {
    url: string;
    position: SearchBackgroundPosition;
    dimming: number;
    blurPx: number;
  } | null;
}

export const SearchBackgroundLayer: React.FC<SearchBackgroundLayerProps> = ({
  background,
  assetUrl,
  previewOverride
}) => {
  const effectiveUrl = previewOverride?.url ?? (background?.enabled && assetUrl ? assetUrl : null);
  const position = previewOverride?.position ?? background?.position ?? 'cover';
  const dimming = previewOverride?.dimming ?? background?.dimming ?? 24;
  const blurPx = previewOverride?.blurPx ?? background?.blurPx ?? 0;

  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    setFailedUrl(null);
  }, [effectiveUrl]);

  if (!effectiveUrl || failedUrl === effectiveUrl) {
    return null;
  }

  const objectClass =
    position === 'contain'
      ? 'h-full w-full object-contain'
      : position === 'center'
      ? 'h-full w-full object-none'
      : 'h-full w-full object-cover';

  const isLoaded = loadedUrl === effectiveUrl;
  const scrimAlpha = Math.max(0, Math.min(0.7, dimming / 100));

  return (
    <div
      data-testid="search-background-layer"
      data-position={position}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden select-none"
    >
      <img
        data-testid="search-background-image"
        src={effectiveUrl}
        alt=""
        decoding="async"
        onLoad={() => setLoadedUrl(effectiveUrl)}
        onError={() => setFailedUrl(effectiveUrl)}
        className={`${objectClass} transition-opacity duration-300 motion-reduce:transition-none ${
          isLoaded ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          filter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
          transform: blurPx > 0 && position === 'cover' ? 'scale(1.06)' : undefined
        }}
      />

      {/* Tasteful readability scrim + gentle top/center vignette to keep search bar & wordmark legible */}
      <div
        className="absolute inset-0 transition-colors duration-200 motion-reduce:transition-none"
        style={{
          backgroundColor: `rgba(10, 12, 22, ${scrimAlpha.toFixed(3)})`,
          backgroundImage:
            'radial-gradient(75% 65% at 50% 42%, rgba(10, 12, 22, 0.14) 0%, rgba(10, 12, 22, 0.34) 100%)'
        }}
      />
    </div>
  );
};
