import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Bookmark,
  ExternalLink,
  History,
  Lock,
  Search,
  Settings,
  Sparkles
} from 'lucide-react';
import type { HistoryEntry, ReadingListItem } from '@shared/types';
import { useLavrayStore } from '../store/useLavrayStore';
import { AskHayaLoopLabel, HayaMark, LavrayMark, LavrayWordmark } from './BrandMarks';
import { GlassSearchCapsule } from './GlassPrimitives';
import { VoiceMicButton } from './VoiceMicButton';
import { useVoiceInput } from '../hooks/useVoiceInput';

export const NewTabView: React.FC = () => {
  const { activeTabId, isPrivateWindow, setOverlayView, openLavraySearch, setAgentPanelOpen } = useLavrayStore();
  const [query, setQuery] = useState('');
  const [topSites, setTopSites] = useState<HistoryEntry[]>([]);
  const [readingList, setReadingList] = useState<ReadingListItem[]>([]);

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
    <div className="flex h-full w-full flex-col overflow-y-auto lavray-view-canvas glass-ambient-canvas text-lavray-text select-text">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-8 py-12">
        {/* Identity Header */}
        <div className="mb-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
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
                    ? 'text-[20px] font-semibold tracking-[-0.02em] text-lavray-text'
                    : 'text-[32px] leading-none font-semibold tracking-[-0.02em] text-lavray-text'
                }
              >
                {isPrivateWindow ? 'Private Window' : <LavrayWordmark />}
              </h1>
              {isPrivateWindow && (
                <p className="text-[12px] text-lavray-muted">
                  History, cookies, and form data stay isolated and are cleared when closed.
                </p>
              )}
            </div>
          </div>

          {!isPrivateWindow && (
            <button
              type="button"
              onClick={() => setAgentPanelOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-lavray-accent/55 bg-lavray-accent/14 px-3 py-1 text-[12px] font-semibold tracking-wide text-lavray-accent shadow-lavray-sm ring-1 ring-lavray-accent/20 hover:bg-lavray-accent/22 hover:border-lavray-accent transition-all"
              title="Open HAYAGRIVA (HAYA) AI Assistant"
            >
              <HayaMark className="h-3.5 w-3.5 text-lavray-accent" />
              <AskHayaLoopLabel />
            </button>
          )}
        </div>

        {/* Focused Search & URL Entry */}
        <form onSubmit={(e) => void handleSearchSubmit(e)} className="mb-8">
          <GlassSearchCapsule rounded="2xl" size="lg">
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
                className="rounded-lg border border-lavray-border bg-lavray-shell px-2.5 py-1 text-[11.5px] font-medium text-lavray-secondary hover:text-lavray-text transition-colors"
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
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-lavray-accent text-lavray-accent-fg hover:opacity-90 transition-opacity"
            >
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          </GlassSearchCapsule>
        </form>

        {/* Purposeful Asymmetric Bento: Top Sites + Reading / Workspace */}
        {!isPrivateWindow && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            {/* Primary Left Bento Panel (8 cols): Frequently Visited */}
            <div className="glass-frosted md:col-span-8 rounded-2xl border p-4">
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
                        className="group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-lavray-shell transition-colors"
                      >
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-lavray-border bg-lavray-bg text-[11px] font-semibold text-lavray-secondary">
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
            <div className="glass-frosted md:col-span-4 flex flex-col justify-between rounded-2xl border p-4">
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
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-lavray-shell transition-colors"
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
                  onClick={() => setOverlayView('settings')}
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
    className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[12.5px] font-medium text-lavray-secondary hover:bg-lavray-shell hover:text-lavray-text transition-colors"
  >
    <span className="text-lavray-muted">{icon}</span>
    <span>{label}</span>
  </button>
);
