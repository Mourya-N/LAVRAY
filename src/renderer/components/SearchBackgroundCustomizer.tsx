import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Image as ImageIcon,
  RotateCcw,
  Sliders,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import type {
  AppSettings,
  NewTabWidgetSettings,
  SearchBackgroundPosition,
  SearchBackgroundPreview,
  ThemeMode
} from '@shared/types';
import { BROWSER_THEMES } from '@shared/themes';
import { DEFAULT_NEW_TAB_WIDGETS, DEFAULT_SEARCH_BACKGROUND_SETTINGS } from '@shared/types';
import { useLavrayStore } from '../store/useLavrayStore';

export interface SearchBackgroundCustomizerProps {
  /** Compact dialog layout vs full inline Settings layout */
  compact?: boolean;
  /** Optional callback to sync live page preview while a staged file hasn't been applied yet */
  onPreviewChange?: (preview: {
    url: string;
    position: SearchBackgroundPosition;
    dimming: number;
    blurPx: number;
  } | null) => void;
  /** Called right after changes are applied or reset cleanly in modal mode */
  onClose?: () => void;
}

function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SearchBackgroundCustomizer: React.FC<SearchBackgroundCustomizerProps> = ({
  compact = false,
  onPreviewChange,
  onClose
}) => {
  const { settings, setSettings, pushToast } = useLavrayStore();
  const bg = settings?.searchBackground ?? DEFAULT_SEARCH_BACKGROUND_SETTINGS;
  const activeUrl = settings?.searchBackgroundUrl ?? null;
  const assetMissing = Boolean(settings?.searchBackgroundMissing);

  const [staged, setStaged] = useState<SearchBackgroundPreview | null>(null);
  const stagedRef = useRef<SearchBackgroundPreview | null>(null);
  stagedRef.current = staged;
  const onPreviewChangeRef = useRef(onPreviewChange);
  onPreviewChangeRef.current = onPreviewChange;

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const [positionDraft, setPositionDraft] = useState<SearchBackgroundPosition>(bg.position);
  const [dimmingDraft, setDimmingDraft] = useState<number>(bg.dimming);
  const [blurDraft, setBlurDraft] = useState<number>(bg.blurPx);

  useEffect(() => {
    setPositionDraft(bg.position);
    setDimmingDraft(bg.dimming);
    setBlurDraft(bg.blurPx);
  }, [bg.position, bg.dimming, bg.blurPx]);

  useEffect(() => {
    if (staged) {
      onPreviewChangeRef.current?.({
        url: staged.previewUrl,
        position: positionDraft,
        dimming: dimmingDraft,
        blurPx: blurDraft
      });
    } else {
      onPreviewChangeRef.current?.(null);
    }
  }, [staged, positionDraft, dimmingDraft, blurDraft]);

  // Discard unapplied staged file only when this component genuinely unmounts
  useEffect(() => {
    return () => {
      if (stagedRef.current) {
        void window.lavray.discardStagedSearchBackground(stagedRef.current.stageId).catch(() => {});
      }
      onPreviewChangeRef.current?.(null);
    };
  }, []);

  const applyUpdatedSettings = (next: AppSettings) => {
    setSettings(next);
  };

  const activeTheme: ThemeMode = settings?.theme ?? 'light';
  const widgets: NewTabWidgetSettings = settings?.newTabWidgets ?? DEFAULT_NEW_TAB_WIDGETS;

  const handleToggleWidget = async (
    key: 'showFrequentlyVisited' | 'showWorkspaces' | 'showAdTrackerStats' | 'showShortcuts'
  ) => {
    try {
      const updated = await window.lavray.updateSettings({
        newTabWidgets: {
          ...widgets,
          [key]: !widgets[key]
        }
      });
      applyUpdatedSettings(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update search page cards.');
    }
  };

  const handleSelectTheme = async (theme: ThemeMode) => {
    try {
      const updated = await window.lavray.updateSettings({ theme });
      applyUpdatedSettings(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update browser theme.');
    }
  };

  const handleUploadFromDevice = async () => {
    setErrorMsg(null);
    setConfirmReset(false);
    setBusy(true);
    try {
      const prevStage = staged;
      const picked = await window.lavray.pickSearchBackgroundImage();
      if (!picked) {
        // User canceled native file dialog: preserve current background cleanly
        return;
      }
      if (prevStage) {
        void window.lavray.discardStagedSearchBackground(prevStage.stageId).catch(() => {});
      }
      setStaged(picked);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load the selected image.');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyStaged = async () => {
    if (!staged) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const updated = await window.lavray.applyStagedSearchBackground({
        stageId: staged.stageId,
        position: positionDraft,
        dimming: dimmingDraft,
        blurPx: blurDraft,
        enabled: true
      });
      setStaged(null);
      applyUpdatedSettings(updated);
      pushToast(
        updated.theme === 'adaptive'
          ? 'Search background & matching browser theme applied'
          : 'Search background applied',
        'success'
      );
      if (compact && onClose) {
        onClose();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to apply background image.');
    } finally {
      setBusy(false);
    }
  };

  const handleDiscardStaged = async () => {
    if (!staged) return;
    const sid = staged.stageId;
    setStaged(null);
    setErrorMsg(null);
    await window.lavray.discardStagedSearchBackground(sid).catch(() => {});
  };

  const handleUpdateOption = async (
    patch: Partial<{ enabled: boolean; position: SearchBackgroundPosition; dimming: number; blurPx: number }>,
    toastMsg?: string
  ) => {
    setErrorMsg(null);
    try {
      const updated = await window.lavray.updateSearchBackgroundOptions(patch);
      applyUpdatedSettings(updated);
      if (toastMsg) pushToast(toastMsg, 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save background preference.');
    }
  };

  const handleReset = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      if (staged) {
        await window.lavray.discardStagedSearchBackground(staged.stageId).catch(() => {});
        setStaged(null);
      }
      const updated = await window.lavray.resetSearchBackground();
      applyUpdatedSettings(updated);
      setConfirmReset(false);
      pushToast('Restored default LAVRAY background', 'info');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset background.');
    } finally {
      setBusy(false);
    }
  };

  const hasSavedImage = Boolean(bg.assetId && activeUrl);
  const previewSrc = staged?.previewUrl ?? (bg.enabled && activeUrl ? activeUrl : null);

  return (
    <div data-testid="search-bg-customizer" className="space-y-4">
      {compact && (
        <div
          data-testid="browser-theme-picker"
          className="space-y-2.5 rounded-xl border border-lavray-border/80 bg-lavray-surface/65 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold text-lavray-text">Browser Color Theme</span>
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'light', label: 'Light' },
                  { id: 'dark', label: 'Dark' },
                  { id: 'system', label: 'System' }
                ] as const
              ).map((base) => {
                const isSelected = activeTheme === base.id;
                return (
                  <button
                    key={base.id}
                    type="button"
                    data-theme-pill={base.id}
                    aria-pressed={isSelected}
                    onClick={() => void handleSelectTheme(base.id)}
                    className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                      isSelected
                        ? 'border-lavray-accent bg-lavray-accent/15 text-lavray-accent'
                        : 'border-lavray-border bg-lavray-bg/70 text-lavray-secondary hover:text-lavray-text'
                    }`}
                  >
                    {base.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {BROWSER_THEMES.map((theme) => {
              const isSelected = activeTheme === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  data-theme-pill={theme.id}
                  aria-pressed={isSelected}
                  onClick={() => void handleSelectTheme(theme.id)}
                  className={`group flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-all ${
                    isSelected
                      ? 'border-lavray-accent bg-lavray-accent/12 ring-1 ring-lavray-accent/35'
                      : 'border-lavray-border/80 bg-lavray-bg/60 hover:border-lavray-border-strong'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="h-5 w-5 shrink-0 rounded-full border border-white/25 shadow-sm"
                    style={{
                      background: `linear-gradient(135deg, ${theme.swatch[1]} 0%, ${theme.swatch[0]} 55%, ${theme.swatch[2]} 100%)`
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-semibold text-lavray-text">{theme.name}</div>
                  </div>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-lavray-accent" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {compact && (
        <div
          data-testid="newtab-widgets-picker"
          className="space-y-2 rounded-xl border border-lavray-border/80 bg-lavray-surface/65 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold text-lavray-text">Search Page Cards</span>
            <span className="text-[10.5px] text-lavray-muted">Adjusts layout dynamically</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                {
                  key: 'showFrequentlyVisited',
                  label: 'Frequently Visited',
                  desc: 'Top visited sites'
                },
                {
                  key: 'showWorkspaces',
                  label: 'Workspaces',
                  desc: 'Quick tools & reading'
                },
                {
                  key: 'showAdTrackerStats',
                  label: 'Ads & Tracker Stats',
                  desc: 'Brave-style shield stats'
                },
                {
                  key: 'showShortcuts',
                  label: 'Quick Shortcuts',
                  desc: 'Chrome-style site tiles'
                }
              ] as const
            ).map((item) => {
              const enabled = widgets[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  data-widget-toggle={item.key}
                  aria-pressed={enabled}
                  onClick={() => void handleToggleWidget(item.key)}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-all ${
                    enabled
                      ? 'border-lavray-accent bg-lavray-accent/12 ring-1 ring-lavray-accent/30'
                      : 'border-lavray-border/80 bg-lavray-bg/60 hover:border-lavray-border-strong'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-semibold text-lavray-text">{item.label}</div>
                    <div className="truncate text-[9.5px] text-lavray-muted">{item.desc}</div>
                  </div>
                  <span
                    className={`inline-flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                      enabled ? 'bg-lavray-accent justify-end' : 'bg-lavray-border-strong/60 justify-start'
                    }`}
                  >
                    <span className="h-3 w-3 rounded-full bg-white shadow-sm" />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Error / Missing stored file banner */}
      {(errorMsg || assetMissing) && (
        <div
          role="alert"
          data-testid="search-bg-error"
          className="flex items-start gap-2 rounded-xl border border-lavray-danger/40 bg-lavray-danger/10 px-3 py-2 text-[11.5px] text-lavray-danger"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            {errorMsg ||
              'The previously stored background image file is missing or inaccessible. Upload a new image or reset to default.'}
          </span>
        </div>
      )}

      {/* Preview Canvas */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11.5px]">
          <span className="font-semibold text-lavray-text">
            {staged ? 'Preview Before Applying' : hasSavedImage ? 'Current Background' : 'Default LAVRAY Canvas'}
          </span>
          {staged && (
            <span className="rounded-full border border-lavray-accent/40 bg-lavray-accent/12 px-2 py-0.5 text-[10px] font-semibold text-lavray-accent">
              Unapplied Preview
            </span>
          )}
        </div>

        <div
          data-testid="search-bg-preview-box"
          className={`relative overflow-hidden rounded-xl border border-lavray-border/80 lavray-view-canvas glass-ambient-canvas ${
            compact ? 'h-36' : 'h-44'
          }`}
        >
          {previewSrc && (
            <img
              src={previewSrc}
              alt={staged?.originalName || bg.originalName || 'Background preview'}
              className={
                positionDraft === 'contain'
                  ? 'h-full w-full object-contain'
                  : positionDraft === 'center'
                  ? 'h-full w-full object-none'
                  : 'h-full w-full object-cover'
              }
              style={{
                filter: blurDraft > 0 ? `blur(${blurDraft}px)` : undefined,
                transform: blurDraft > 0 && positionDraft === 'cover' ? 'scale(1.06)' : undefined
              }}
            />
          )}
          {previewSrc && (
            <div
              className="absolute inset-0"
              style={{ backgroundColor: `rgba(10, 12, 22, ${(dimmingDraft / 100).toFixed(2)})` }}
            />
          )}

          {/* Mini mockup of LAVRAY search capsule to preview legibility */}
          <div className="absolute inset-0 flex flex-col items-center justify-center px-5 pointer-events-none">
            <div
              className={`rounded-full px-3 py-0.5 text-[11px] font-semibold tracking-tight mb-2 ${
                previewSrc ? 'bg-black/35 text-white backdrop-blur-sm' : 'text-lavray-text'
              }`}
            >
              LAVRAY
            </div>
            <div className="glass-capsule w-full max-w-[230px] rounded-full border px-3 py-1.5 text-[10.5px] text-lavray-muted">
              Search with LAVRAY...
            </div>
          </div>
        </div>

        {/* Metadata bar */}
        {(staged || hasSavedImage) && (
          <div
            data-testid="search-bg-metadata"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-lavray-border/70 bg-lavray-bg/80 px-3 py-1.5 text-[11px] text-lavray-muted"
          >
            <span className="truncate font-medium text-lavray-text max-w-[220px]">
              {staged?.originalName || bg.originalName}
            </span>
            <span className="font-mono text-[10.5px]">
              {(staged?.mimeType || bg.mimeType || '').replace('image/', '').toUpperCase()} ·{' '}
              {formatFileSize(staged?.fileSizeBytes ?? bg.fileSizeBytes)}
              {(staged?.width ?? bg.width) ? ` · ${staged?.width ?? bg.width}×${staged?.height ?? bg.height}` : ''}
            </span>
          </div>
        )}
      </div>

      {/* Primary Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="search-bg-upload-btn"
          disabled={busy}
          onClick={() => void handleUploadFromDevice()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-lavray-accent px-3 py-1.5 text-[12px] font-semibold text-lavray-accent-fg hover:opacity-92 disabled:opacity-50 transition-opacity"
        >
          <Upload className="h-3.5 w-3.5" />
          {hasSavedImage || staged ? 'Change background' : 'Upload from device'}
        </button>

        {staged && (
          <>
            <button
              type="button"
              data-testid="search-bg-apply-btn"
              disabled={busy}
              onClick={() => void handleApplyStaged()}
              className="inline-flex items-center gap-1 rounded-xl border border-lavray-success/40 bg-lavray-success/15 px-3 py-1.5 text-[12px] font-semibold text-lavray-success hover:bg-lavray-success/25 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              Apply background
            </button>
            <button
              type="button"
              data-testid="search-bg-discard-btn"
              disabled={busy}
              onClick={() => void handleDiscardStaged()}
              className="inline-flex items-center gap-1 rounded-xl border border-lavray-border bg-lavray-surface px-2.5 py-1.5 text-[11.5px] font-medium text-lavray-secondary hover:text-lavray-text"
            >
              <X className="h-3.5 w-3.5" />
              Discard
            </button>
          </>
        )}

        {(hasSavedImage || assetMissing) && !confirmReset && (
          <button
            type="button"
            data-testid="search-bg-reset-btn"
            disabled={busy}
            onClick={() => setConfirmReset(true)}
            className="inline-flex items-center gap-1 rounded-xl border border-lavray-border bg-lavray-surface px-2.5 py-1.5 text-[11.5px] font-medium text-lavray-secondary hover:text-lavray-danger hover:border-lavray-danger/40 ml-auto transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Remove background
          </button>
        )}

        {confirmReset && (
          <div className="flex items-center gap-1.5 ml-auto">
            <button
              type="button"
              data-testid="search-bg-confirm-reset-btn"
              disabled={busy}
              onClick={() => void handleReset()}
              className="inline-flex items-center gap-1 rounded-xl bg-lavray-danger px-2.5 py-1.5 text-[11.5px] font-semibold text-white hover:opacity-90"
            >
              <RotateCcw className="h-3 w-3" />
              Reset to default
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="rounded-xl border border-lavray-border px-2.5 py-1.5 text-[11.5px] text-lavray-muted hover:text-lavray-text"
            >
              Cancel
            </button>
          </div>
        )}
      </div>

      {/* Rendering Preferences */}
      <div className="rounded-xl border border-lavray-border/80 bg-lavray-surface/70 p-3 space-y-3">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-lavray-text">
            <Sliders className="h-3.5 w-3.5 text-lavray-accent" />
            Appearance Controls
          </span>
          <label className="flex items-center gap-2 text-[11.5px] font-medium text-lavray-secondary cursor-pointer">
            <span>Show custom image</span>
            <input
              type="checkbox"
              data-testid="search-bg-visibility-switch"
              {...({ switch: '' } as Record<string, string>)}
              disabled={!hasSavedImage && !staged}
              checked={staged ? true : bg.enabled && hasSavedImage}
              onChange={(e) => {
                if (!staged) {
                  void handleUpdateOption({ enabled: e.target.checked });
                }
              }}
              className="h-3.5 w-3.5 accent-lavray-accent cursor-pointer disabled:opacity-40"
            />
          </label>
        </div>

        {/* Position selector */}
        <div className="space-y-1">
          <div className="text-[11px] font-medium text-lavray-muted">Image Positioning</div>
          <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Image positioning">
            {(
              [
                { id: 'cover', label: 'Cover (Fill)' },
                { id: 'contain', label: 'Contain (Fit)' },
                { id: 'center', label: 'Center' }
              ] as const
            ).map((opt) => {
              const active = positionDraft === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    setPositionDraft(opt.id);
                    if (!staged) {
                      void handleUpdateOption({ position: opt.id });
                    }
                  }}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'border-lavray-accent bg-lavray-accent/12 text-lavray-accent'
                      : 'border-lavray-border bg-lavray-bg text-lavray-secondary hover:text-lavray-text'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Dimming + Subtle Blur Sliders */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="lavray-bg-dimming" className="font-medium text-lavray-muted">
                Readability Dimming
              </label>
              <span className="font-mono text-lavray-text">{dimmingDraft}%</span>
            </div>
            <input
              id="lavray-bg-dimming"
              type="range"
              min={0}
              max={70}
              step={2}
              value={dimmingDraft}
              onChange={(e) => setDimmingDraft(Number(e.target.value))}
              onMouseUp={(e) => {
                const v = Number((e.target as HTMLInputElement).value);
                if (!staged) void handleUpdateOption({ dimming: v });
              }}
              onKeyUp={(e) => {
                const v = Number((e.target as HTMLInputElement).value);
                if (!staged) void handleUpdateOption({ dimming: v });
              }}
              className="w-full accent-lavray-accent cursor-pointer"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="lavray-bg-blur" className="font-medium text-lavray-muted">
                Subtle Blur
              </label>
              <span className="font-mono text-lavray-text">{blurDraft}px</span>
            </div>
            <input
              id="lavray-bg-blur"
              type="range"
              min={0}
              max={16}
              step={1}
              value={blurDraft}
              onChange={(e) => setBlurDraft(Number(e.target.value))}
              onMouseUp={(e) => {
                const v = Number((e.target as HTMLInputElement).value);
                if (!staged) void handleUpdateOption({ blurPx: v });
              }}
              onKeyUp={(e) => {
                const v = Number((e.target as HTMLInputElement).value);
                if (!staged) void handleUpdateOption({ blurPx: v });
              }}
              className="w-full accent-lavray-accent cursor-pointer"
            />
          </div>
        </div>

        <p className="flex items-center gap-1.5 text-[10.5px] text-lavray-muted">
          <ImageIcon className="h-3 w-3 shrink-0" />
          Supports PNG, JPG/JPEG, WebP, GIF, and AVIF up to 20 MB. Stored locally in your profile and applied only to LAVRAY Search / New Tab.
        </p>
      </div>
    </div>
  );
};
