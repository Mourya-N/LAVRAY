import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Bookmark,
  ExternalLink,
  History,
  Lock,
  Palette,
  Search,
  Settings,
  Sparkles
} from 'lucide-react';
import type { HistoryEntry, ReadingListItem, SearchBackgroundPosition } from '@shared/types';
import { useLavrayStore } from '../store/useLavrayStore';
import { AskHayaLoopLabel, HayaMark, LavrayMark, LavrayWordmark } from './BrandMarks';
import { GlassSearchCapsule } from './GlassPrimitives';
import { SearchBackgroundLayer } from './SearchBackgroundLayer';
import { SearchBackgroundModal } from './SearchBackgroundModal';
import { VoiceMicButton } from './VoiceMicButton';
import { useVoiceInput } from '../hooks/useVoiceInput';

export const NewTabView: React.FC = () => {
  const {
    activeTabId,
    isPrivateWindow,
    settings,
    setOverlayView,
    setSettingsSection,
    openLavraySearch,
    agentPanelOpen,
    setAgentPanelOpen
  } = useLavrayStore();
  const [query, setQuery] = useState('');
  const [topSites, setTopSites] = useState<HistoryEntry[]>([]);
  const [readingList, setReadingList] = useState<ReadingListItem[]>([]);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [bgPreview, setBgPreview] = useState<{
    url: string;
    position: SearchBackgroundPosition;
    dimming: number;
    blurPx: number;
  } | null>(null);

  const hasCustomBg = Boolean(
    bgPreview || (settings?.searchBackground?.enabled && settings?.searchBackgroundUrl)
  );

  const newTabVoice = useVoiceInput({
    resetKey: activeTabId,
    onInterim: (txt) => setQuery(txt),
    onTranscript: (txt) => setQuery(txt)
  });

  useEffect(() => {
    if (isPrivateWindow) return;
    void window.lavray
      .getTopSites()
      .then((list) => setTopSites(list.slice(0, 8)))
      .catch(() => {});
    void window.lavray
      .listReadingList()
      .then((list) => setReadingList(list.slice(0, 4)))
      .catch(() => {});
  }, [isPrivateWindow]);

  const openUrl = async (url: string) => {
    setOverlayView(null);
    if (activeTabId) {
      await window.lavray.navigate(activeTabId, url);
    } else {
      await window.lavray.createTab({ url, activate: true });
    }
  };

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    await openUrl(trimmed);
  };

  const getHost = (raw: string) => {
    try {
      return new URL(raw).hostname.replace(/^www\./, '');
    } catch {
      return raw;
    }
  };

  return (
    <div
      data-testid="newtab-canvas"
      data-has-custom-bg={hasCustomBg ? 'true' : 'false'}
      className="relative flex h-full w-full flex-col overflow-hidden lavray-view-canvas glass-ambient-canvas text-lavray-text select-text"
    >
      <SearchBackgroundLayer
        background={settings?.searchBackground}
        assetUrl={settings?.searchBackgroundUrl}
        previewOverride={bgPreview}
      />

      <div className="relative z-10 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center px-8 py-12">
          {/* Identity Header */}
          <div className="mb-8 flex items-center justify-between gap-4">
            <div
              className={`flex items-center gap-3.5 transition-all ${
                hasCustomBg
                  ? 'rounded-2xl border border-white/25 bg-black/35 px-4 py-2 text-white backdrop-blur-md shadow-sm'
                  : ''
              }`}
            >
              {isPrivateWindow ? (
                <span className="flex h-10 w-10 items-center justify-center text-lavray-accent">
                  <Lock className="h-5 w-5" strokeWidth={1.75} />
                </span>
              ) : (
                <LavrayMark className="h-16 w-16 shrink-0" />
              )}
              <div>
                <h1
                  className={
                    isPrivateWindow
                      ? 'text-[20px] font-semibold tracking-[-0.02em]'
                      : 'text-[32px] leading-none font-semibold tracking-[-0.02em]'
                  }
                >
                  {isPrivateWindow ? 'Private Window' : <LavrayWordmark />}
                </h1>
                {isPrivateWindow && (
                  <p className={`text-[12px] ${hasCustomBg ? 'text-white/80' : 'text-lavray-muted'}`}>
                    History, cookies, and form data stay isolated and are cleared when closed.
                  </p>
                )}
              </div>
            </div>

            {!isPrivateWindow && (
              <button
                type="button"
                onClick={() => setAgentPanelOpen(true)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-semibold tracking-wide shadow-lavray-sm transition-all ${
                  hasCustomBg
                    ? 'border-white/30 bg-black/40 text-white backdrop-blur-md hover:bg-black/55'
                    : 'border-lavray-accent/55 bg-lavray-accent/14 text-lavray-accent ring-1 ring-lavray-accent/20 hover:bg-lavray-accent/22 hover:border-lavray-accent'
                }`}
                title="Open HAYAGRIVA (HAYA) AI Assistant"
              >
                <HayaMark className="h-3.5 w-3.5 text-lavray-accent" />
                <AskHayaLoopLabel />
              </button>
            )}
          </div>

        {/* Focused Search & URL Entry */}
        <form onSubmit={(e) => void handleSearchSubmit(e)} className="mb-8">
          <GlassSearchCapsule rounded="full" size="lg">
            <LavrayMark className="h-5 w-5 shrink-0" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search with LAVRAY or enter URL..."
              className="flex-1 bg-transparent text-[14px] text-lavray-text placeholder:text-lavray-muted outline-none"
            />
            {query.trim() && (
              <button
                type="button"
                onClick={() => openLavraySearch(query.trim())}
                className="rounded-full border border-lavray-border bg-lavray-shell px-3 py-1 text-[11.5px] font-medium text-lavray-secondary hover:text-lavray-text transition-colors"
                title="Open in LAVRAY Intelligent Search (Advanced Research)"
              >
                Deep Research
              </button>
            )}
            <VoiceMicButton
              status={newTabVoice.status}
              supported={newTabVoice.supported}
              permission={newTabVoice.permission}
              error={newTabVoice.error}
              onClick={() => void newTabVoice.toggle()}
              size="md"
              label="Voice search on New Tab"
            />
            <button
              type="submit"
              aria-label="Go"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-lavray-accent text-lavray-accent-fg hover:opacity-90 transition-opacity"
            >
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          </GlassSearchCapsule>
        </form>

        {/* Purposeful Asymmetric Bento: Top Sites + Reading / Workspace */}
        {!isPrivateWindow && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            {/* Primary Left Bento Panel (8 cols): Frequently Visited */}
            <div className="glass-frosted md:col-span-8 rounded-3xl border p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[11px] font-semibold uppercase tracking-wider text-lavray-muted">
                  Frequently Visited
                </h2>
                <button
                  type="button"
                  onClick={() => setOverlayView('history')}
                  className="text-[11.5px] font-medium text-lavray-secondary hover:text-lavray-accent transition-colors"
                >
                  Full history
                </button>
              </div>

              {topSites.length > 0 ? (
                <div className="grid grid-cols-2 gap-1.5">
                  {topSites.map((site) => {
                    const host = getHost(site.url);
                    const monogram = (
                      host.match(/[A-Za-z]/)?.[0] ||
                      site.title?.match(/[A-Za-z]/)?.[0] ||
                      'L'
                    ).toUpperCase();
                    return (
                      <button
                        key={site.id}
                        type="button"
                        onClick={() => void openUrl(site.url)}
                        className="group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-lavray-shell transition-colors"
                      >
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-lavray-border bg-lavray-bg text-[11px] font-semibold text-lavray-secondary">
                          {site.favicon ? (
                            <img src={site.favicon} alt="" className="h-4 w-4 rounded-sm object-contain" />
                          ) : (
                            monogram
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[12.5px] font-medium text-lavray-text group-hover:text-lavray-accent transition-colors">
                            {site.title || host}
                          </div>
                          <div className="truncate text-[11px] text-lavray-muted">{host}</div>
                        </div>
                        <ExternalLink className="h-3 w-3 shrink-0 text-lavray-muted opacity-0 group-hover:opacity-100 transition-opacity" />
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="py-7 text-center text-[12.5px] text-lavray-muted">
                  Sites you visit appear here automatically for quick access.
                </div>
              )}
            </div>

            {/* Secondary Right Bento Panel (4 cols): Saved Reading & Shortcuts */}
            <div className="glass-frosted md:col-span-4 flex flex-col justify-between rounded-3xl border p-4">
              <div>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-lavray-muted">
                    {readingList.length > 0 ? 'Reading List' : 'Workspaces'}
                  </h2>
                  {readingList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setOverlayView('reader')}
                      className="text-[11.5px] font-medium text-lavray-secondary hover:text-lavray-accent"
                    >
                      Open
                    </button>
                  )}
                </div>

                {readingList.length > 0 ? (
                  <div className="space-y-1">
                    {readingList.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => void openUrl(item.url)}
                        className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-lavray-shell transition-colors"
                      >
                        <span className="truncate text-[12px] font-medium text-lavray-text">
                          {item.title}
                        </span>
                        <span className="shrink-0 text-[10.5px] text-lavray-muted">{item.progress}%</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-1">
                    <QuickShortcut
                      icon={<Search className="h-3.5 w-3.5" />}
                      label="LAVRAY Intelligent Search"
                      onClick={() => openLavraySearch('')}
                    />
                    <QuickShortcut
                      icon={<Sparkles className="h-3.5 w-3.5" />}
                      label="Research Workspace"
                      onClick={() => setOverlayView('intelligence')}
                    />
                    <QuickShortcut
                      icon={<Bookmark className="h-3.5 w-3.5" />}
                      label="Bookmarks"
                      onClick={() => setOverlayView('bookmarks')}
                    />
                    <QuickShortcut
                      icon={<BookOpen className="h-3.5 w-3.5" />}
                      label="Reading List"
                      onClick={() => setOverlayView('reader')}
                    />
                  </div>
                )}
              </div>

              <div className="mt-4 pt-3 border-t border-lavray-border flex items-center justify-between text-[11.5px] text-lavray-muted">
                <button
                  type="button"
                  onClick={() => setOverlayView('history')}
                  className="inline-flex items-center gap-1 hover:text-lavray-text transition-colors"
                >
                  <History className="h-3 w-3" /> History
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSettingsSection('appearance');
                    setOverlayView('settings');
                  }}
                  className="inline-flex items-center gap-1 hover:text-lavray-text transition-colors"
                >
                  <Settings className="h-3 w-3" /> Appearance
                </button>
              </div>
            </div>
          </div>
        )}
        </div>
      </div>

      {/* Subtle Chrome/Brave/Edge-style Bottom-Right Customization Trigger */}
      {!isPrivateWindow && (
        <button
          type="button"
          data-testid="customize-newtab-bg-btn"
          onClick={() => setCustomizeOpen(true)}
          aria-label="Customize search and new tab background"
          title="Customize page background"
          className={`absolute bottom-4 right-5 z-20 inline-flex items-center justify-center rounded-full border shadow-sm transition-all ${
            agentPanelOpen ? 'h-8 w-8 p-0' : 'gap-1.5 px-3 py-1.5 text-[11.5px] font-medium'
          } ${
            hasCustomBg
              ? 'border-white/25 bg-black/45 text-white backdrop-blur-md hover:bg-black/60'
              : 'glass-clear border-lavray-border/80 text-lavray-secondary hover:text-lavray-text hover:border-lavray-border-strong'
          }`}
        >
          <Palette className="h-3.5 w-3.5 shrink-0 text-lavray-accent" />
          {!agentPanelOpen && <span>Customize</span>}
        </button>
      )}

      <SearchBackgroundModal
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        onPreviewChange={setBgPreview}
      />
    </div>
  );
};

const QuickShortcut: React.FC<{ icon: React.ReactNode; label: string; onClick: () => void }> = ({
  icon,
  label,
  onClick
}) => (
  <button
    type="button"
    onClick={onClick}
    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] font-medium text-lavray-secondary hover:bg-lavray-shell hover:text-lavray-text transition-colors"
  >
    <span className="text-lavray-muted">{icon}</span>
    <span>{label}</span>
  </button>
);
