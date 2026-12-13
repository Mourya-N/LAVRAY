import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bookmark,
  Bot,
  Code2,
  Download,
  History,
  Home,
  Lock,
  Menu,
  OctagonAlert,
  PanelLeft,
  Puzzle,
  RotateCw,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Star,
  Unlock,
  User,
  X
} from 'lucide-react';
import type { OmniboxSuggestion } from '@shared/types';
import { useLavrayStore } from '../store/useLavrayStore';
import { AdBlockerPopover } from './AdBlockerPopover';
import { ProfilePopover } from './ProfilePopover';
import { VpnPopover } from './VpnPopover';
import { AskHayaLoopLabel, HayaMark, LavrayMark } from './BrandMarks';
import { AnchoredPopoverPortal } from './GlassPrimitives';
import { VoiceMicButton } from './VoiceMicButton';
import { useVoiceInput } from '../hooks/useVoiceInput';

export const AddressBar: React.FC = () => {
  const {
    tabs,
    activeTabId,
    sidebarOpen,
    setSidebarOpen,
    verticalTabs,
    agentPanelOpen,
    setAgentPanelOpen,
    activeRun,
    activeOverlayView,
    setOverlayView,
    openLavraySearch,
    adBlockStats,
    adBlockPopoverOpen,
    setAdBlockPopoverOpen,
    vpnPopoverOpen,
    setVpnPopoverOpen,
    vpnStatus,
    profilePopoverOpen,
    setProfilePopoverOpen,
    setFloatingMenuOpen,
    setCommandPaletteOpen,
    setSettingsSection,
    activeConversationId,
    settings,
    profileContext,
    extensions,
    pushToast
  } = useLavrayStore();

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  const isNewTab = !activeTab?.url || activeTab.url === 'about:blank' || activeTab.url === 'lavray://newtab';
  const [inputValue, setInputValue] = useState(isNewTab ? '' : activeTab.url);
  const [focused, setFocused] = useState(false);
  const [suggestions, setSuggestions] = useState<OmniboxSuggestion[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);

  const omniboxVoice = useVoiceInput({
    resetKey: activeTabId,
    onInterim: (txt) => setInputValue(txt),
    onTranscript: (txt) => {
      setInputValue(txt);
      inputRef.current?.focus();
    }
  });
  const inputRef = useRef<HTMLInputElement>(null);
  const omniboxWrapRef = useRef<HTMLDivElement>(null);
  const adBlockBtnRef = useRef<HTMLButtonElement>(null);
  const vpnBtnRef = useRef<HTMLButtonElement>(null);
  const profileBtnRef = useRef<HTMLButtonElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);

  const agentBusy = Boolean(
    activeRun && ['planning', 'executing', 'verifying', 'paused', 'awaiting_hitl'].includes(activeRun.status)
  );

  useEffect(() => {
    if (!focused && activeTab) {
      const blank = !activeTab.url || activeTab.url === 'about:blank' || activeTab.url === 'lavray://newtab';
      setInputValue(blank ? '' : activeTab.url);
    }
  }, [activeTab?.url, activeTab?.id, focused]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      } else if (e.key === 'Escape') {
        if (adBlockPopoverOpen) setAdBlockPopoverOpen(false);
        if (vpnPopoverOpen) setVpnPopoverOpen(false);
        if (profilePopoverOpen) setProfilePopoverOpen(false);
        if (menuOpen) setMenuOpen(false);
        if (focused) {
          setFocused(false);
          inputRef.current?.blur();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [adBlockPopoverOpen, vpnPopoverOpen, profilePopoverOpen, menuOpen, focused, setAdBlockPopoverOpen, setVpnPopoverOpen, setProfilePopoverOpen]);

  useEffect(() => {
    setFloatingMenuOpen(menuOpen || (focused && (suggestions.length > 0 || inputValue.trim().length > 0)));
  }, [menuOpen, focused, suggestions.length, inputValue, setFloatingMenuOpen]);

  const suggestTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setSuggestions([]);
    if (focused && inputValue.trim().length > 0) {
      void window.lavray.getSuggestions(inputValue).then(setSuggestions).catch(() => {});
    }
  }, [profileContext?.scope, profileContext?.includeLocalInSuggestions]);

  const handleInputChange = (val: string) => {
    setInputValue(val);
    if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current);
    if (val.trim().length > 0) {
      suggestTimerRef.current = setTimeout(() => {
        void window.lavray.getSuggestions(val).then(setSuggestions).catch(() => {});
      }, 80);
    } else {
      setSuggestions([]);
    }
  };

  const navigateTo = async (target: string) => {
    if (!activeTab) return;
    setSuggestions([]);
    setFocused(false);
    setOverlayView(null);
    await window.lavray.navigate(activeTab.id, target);
  };

  const handleBookmarkCurrent = async () => {
    if (!activeTab || isNewTab) return;
    await window.lavray.addBookmark(activeTab.url, activeTab.title || activeTab.url);
    pushToast('Bookmarked page', 'success');
  };

  const handleKillSwitch = async () => {
    await window.lavray.triggerKillSwitch();
    pushToast('Emergency stop activated — active runs halted', 'danger');
  };

  const currentDomain = (() => {
    if (isNewTab || !activeTab?.url) return '';
    try {
      return new URL(activeTab.url).hostname;
    } catch {
      return '';
    }
  })();

  const isAllowlisted = Boolean(
    currentDomain && adBlockStats?.allowlistedDomains.includes(currentDomain)
  );

  return (
    <header
      className={`glass-liquid relative z-40 flex h-11 items-center justify-between gap-2.5 border-b px-3 select-none ${
        verticalTabs ? 'pl-20 app-drag-region' : ''
      }`}
    >
      {/* Left Navigation Controls */}
      <div className="app-no-drag flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          title="Toggle Workspace Sidebar (Cmd/Ctrl+B)"
          aria-label="Toggle Workspace Sidebar"
          className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
            sidebarOpen
              ? 'bg-lavray-elevated text-lavray-text'
              : 'text-lavray-secondary hover:bg-lavray-elevated hover:text-lavray-text'
          }`}
        >
          <PanelLeft className="h-[15px] w-[15px]" strokeWidth={1.75} />
        </button>

        <button
          type="button"
          disabled={!activeTab?.canGoBack}
          onClick={() => activeTab && window.lavray.goBack(activeTab.id)}
          title="Back"
          aria-label="Back"
          className="flex h-7 w-7 items-center justify-center rounded-full text-lavray-secondary hover:bg-lavray-elevated hover:text-lavray-text disabled:opacity-30 disabled:pointer-events-none transition-colors"
        >
          <ArrowLeft className="h-[15px] w-[15px]" strokeWidth={1.75} />
        </button>

        <button
          type="button"
          disabled={!activeTab?.canGoForward}
          onClick={() => activeTab && window.lavray.goForward(activeTab.id)}
          title="Forward"
          aria-label="Forward"
          className="flex h-7 w-7 items-center justify-center rounded-full text-lavray-secondary hover:bg-lavray-elevated hover:text-lavray-text disabled:opacity-30 disabled:pointer-events-none transition-colors"
        >
          <ArrowRight className="h-[15px] w-[15px]" strokeWidth={1.75} />
        </button>

        <button
          type="button"
          onClick={() =>
            activeTab &&
            (activeTab.isLoading
              ? window.lavray.stopLoading(activeTab.id)
              : window.lavray.reload(activeTab.id))
          }
          title={activeTab?.isLoading ? 'Stop Loading' : 'Reload'}
          aria-label={activeTab?.isLoading ? 'Stop Loading' : 'Reload'}
          className="flex h-7 w-7 items-center justify-center rounded-full text-lavray-secondary hover:bg-lavray-elevated hover:text-lavray-text transition-colors"
        >
          {activeTab?.isLoading ? (
            <Square className="h-3.5 w-3.5" strokeWidth={1.75} />
          ) : (
            <RotateCw className="h-[14px] w-[14px]" strokeWidth={1.75} />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setOverlayView(null);
            if (activeTab) void window.lavray.goHome(activeTab.id);
          }}
          title="Home / Start Page"
          aria-label="Home"
          className="flex h-7 w-7 items-center justify-center rounded-full text-lavray-secondary hover:bg-lavray-elevated hover:text-lavray-text transition-colors"
        >
          <Home className="h-[15px] w-[15px]" strokeWidth={1.75} />
        </button>
      </div>

      {/* Centered Precision Omnibox */}
      <div ref={omniboxWrapRef} className="app-no-drag relative flex-1 max-w-2xl mx-auto">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void navigateTo(inputValue);
          }}
          className="glass-capsule relative flex items-center gap-2 rounded-full border px-3.5 h-[32px]"
        >
          {/* Connection Status */}
          <span
            title={
              isNewTab
                ? 'LAVRAY Start Page'
                : activeTab?.securityState === 'secure'
                ? 'Connection is secure (HTTPS)'
                : activeTab?.securityState === 'insecure'
                ? 'Not secure (HTTP)'
                : 'LAVRAY Internal'
            }
            className="flex items-center shrink-0"
          >
            {isNewTab ? (
              <LavrayMark className="h-5 w-5" />
            ) : activeTab?.securityState === 'secure' ? (
              <Lock className="h-3.5 w-3.5 text-lavray-success" strokeWidth={1.75} aria-label="HTTPS Secure" />
            ) : activeTab?.securityState === 'insecure' ? (
              <Unlock className="h-3.5 w-3.5 text-lavray-warning" strokeWidth={1.75} aria-label="Not Secure" />
            ) : (
              <Shield className="h-3.5 w-3.5 text-lavray-muted" strokeWidth={1.75} />
            )}
          </span>

          <input
            ref={inputRef}
            value={inputValue}
            onFocus={() => setFocused(true)}
            onBlur={() => setTimeout(() => setFocused(false), 180)}
            onChange={(e) => void handleInputChange(e.target.value)}
            placeholder="Search or enter website URL..."
            className="flex-1 min-w-0 bg-transparent text-[13px] text-lavray-text placeholder:text-lavray-muted outline-none select-text"
          />

          {/* Contextual Clear Button (visible only when focused with text) */}
          {focused && inputValue.length > 0 && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setInputValue('');
                setSuggestions([]);
                inputRef.current?.focus();
              }}
              title="Clear address or search"
              aria-label="Clear address or search"
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text transition-colors"
            >
              <X className="h-3 w-3" strokeWidth={2} />
            </button>
          )}

          {/* Compact Inline Page Controls */}
          <div className="flex items-center gap-0.5 shrink-0">
            <VoiceMicButton
              status={omniboxVoice.status}
              supported={omniboxVoice.supported}
              permission={omniboxVoice.permission}
              error={omniboxVoice.error}
              onClick={() => void omniboxVoice.toggle()}
              label="Voice search in address bar"
            />
            <div className="relative">
              <button
                ref={adBlockBtnRef}
                type="button"
                data-testid="adblock-shield-btn"
                onClick={() => {
                  setProfilePopoverOpen(false);
                  setMenuOpen(false);
                  setAdBlockPopoverOpen(!adBlockPopoverOpen);
                }}
                title={`LAVRAY Shield: ${activeTab?.blockedCount ?? 0} blocked on this tab`}
                className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  isAllowlisted || !adBlockStats?.globalEnabled
                    ? 'text-lavray-warning hover:bg-lavray-elevated'
                    : (activeTab?.blockedCount ?? 0) > 0
                    ? 'text-lavray-accent hover:bg-lavray-elevated'
                    : 'text-lavray-muted hover:text-lavray-text hover:bg-lavray-elevated'
                }`}
              >
                {isAllowlisted ? (
                  <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.75} />
                ) : (
                  <Shield className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                {(activeTab?.blockedCount ?? 0) > 0 && <span>{activeTab?.blockedCount}</span>}
              </button>
              {adBlockPopoverOpen && (
                <AnchoredPopoverPortal
                  anchorRef={adBlockBtnRef}
                  align="right"
                  onDismiss={() => setAdBlockPopoverOpen(false)}
                >
                  <AdBlockerPopover
                    activeTab={activeTab}
                    currentDomain={currentDomain}
                    onClose={() => setAdBlockPopoverOpen(false)}
                  />
                </AnchoredPopoverPortal>
              )}
            </div>

            {!isNewTab && (
              <>
                <button
                  type="button"
                  onClick={() => void handleBookmarkCurrent()}
                  title="Bookmark this page"
                  aria-label="Bookmark this page"
                  className="flex h-6 w-6 items-center justify-center rounded-full text-lavray-muted hover:text-lavray-warning hover:bg-lavray-elevated transition-colors"
                >
                  <Star className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>

                <button
                  type="button"
                  onClick={() => setOverlayView(activeOverlayView === 'reader' ? null : 'reader')}
                  title="Reading Mode"
                  aria-label="Reading Mode"
                  className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors ${
                    activeOverlayView === 'reader'
                      ? 'bg-lavray-accent/12 text-lavray-accent'
                      : 'text-lavray-muted hover:text-lavray-text hover:bg-lavray-elevated'
                  }`}
                >
                  <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </>
            )}
          </div>

          {/* Hairline Page Loading Indicator */}
          {activeTab?.isLoading && (
            <div className="pointer-events-none absolute bottom-0 left-4 right-4 h-[1.5px] overflow-hidden rounded-full bg-lavray-accent/15">
              <div className="lavray-loading-bar h-full w-1/3 rounded-full bg-lavray-accent" />
            </div>
          )}
        </form>

        {/* Liquid Glass Omnibox Contextual Controls & Suggestions (portaled outside header backdrop-filter) */}
        {focused && (suggestions.length > 0 || inputValue.trim().length > 0) && (
          <AnchoredPopoverPortal
            anchorRef={omniboxWrapRef}
            align="stretch"
            withScrim={false}
            onDismiss={() => setFocused(false)}
          >
            <div className="glass-popover lavray-popover-enter rounded-2xl border p-2">
              {inputValue.trim().length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 px-1.5 pb-1.5 mb-1 border-b border-lavray-border/70">
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      void navigateTo(`lavray://search?q=${encodeURIComponent(inputValue.trim())}`);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-lavray-accent/12 px-3 py-1 text-[11px] font-medium text-lavray-accent hover:bg-lavray-accent/20 transition-colors"
                  >
                    <Search className="h-3 w-3" />
                    <span>Web Search</span>
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      openLavraySearch(inputValue.trim());
                      setFocused(false);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-lavray-elevated/80 px-3 py-1 text-[11px] font-medium text-lavray-text hover:bg-lavray-hover transition-colors"
                  >
                    <Sparkles className="h-3 w-3 text-lavray-accent" />
                    <span>Research</span>
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      const q = inputValue.trim();
                      setFocused(false);
                      setAgentPanelOpen(true);
                      if (activeConversationId && activeTabId) {
                        void window.lavray.startAgentRun({
                          conversationId: activeConversationId,
                          tabId: activeTabId,
                          goal: q,
                          mode: 'ask'
                        });
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-lavray-elevated/80 px-3 py-1 text-[11px] font-medium text-lavray-text hover:bg-lavray-hover transition-colors"
                  >
                    <HayaMark className="h-3 w-3 text-lavray-accent" />
                    <span>Ask HAYA</span>
                  </button>
                </div>
              )}

              {suggestions.length > 0 && (
                <div className="space-y-0.5">
                  {suggestions.map((s, idx) => (
                    <button
                      key={`${s.url}-${idx}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        void navigateTo(s.url);
                      }}
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-1.5 text-left text-xs hover:bg-lavray-elevated/80 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-lavray-text">{s.title}</div>
                        <div className="truncate text-[11px] text-lavray-muted">{s.url}</div>
                      </div>
                      <span className="shrink-0 text-[10.5px] text-lavray-muted">{s.subtitle || s.type}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </AnchoredPopoverPortal>
        )}
      </div>

      {/* Right Utility Cluster */}
      <div className="app-no-drag flex items-center gap-1 shrink-0">
        {agentBusy && (
          <button
            type="button"
            onClick={() => void handleKillSwitch()}
            title="Emergency Stop HAYA (Cmd/Ctrl+Shift+Esc)"
            className="flex h-7 items-center gap-1.5 rounded-full border border-lavray-danger/35 bg-lavray-danger/10 px-2.5 text-[11.5px] font-medium text-lavray-danger hover:bg-lavray-danger/15 transition-colors"
          >
            <OctagonAlert className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Stop</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => (activeOverlayView === 'search' ? setOverlayView(null) : openLavraySearch(''))}
          title="LAVRAY Intelligent Search"
          aria-label="LAVRAY Intelligent Search"
          className={`flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium transition-colors ${
            activeOverlayView === 'search'
              ? 'bg-lavray-accent/12 text-lavray-accent'
              : 'text-lavray-secondary hover:bg-lavray-elevated hover:text-lavray-text'
          }`}
        >
          <Search className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span className="hidden xl:inline">Search</span>
        </button>

        <button
          type="button"
          onClick={() => setAgentPanelOpen(!agentPanelOpen)}
          title="Toggle HAYA (HAYAGRIVA) AI Panel"
          aria-label="Toggle HAYA (HAYAGRIVA) AI Panel"
          className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold tracking-wide text-lavray-accent shadow-lavray-sm ring-1 transition-all ${
            agentPanelOpen
              ? 'border-lavray-accent bg-lavray-accent/22 ring-lavray-accent/35'
              : 'border-lavray-accent/55 bg-lavray-accent/14 ring-lavray-accent/20 hover:bg-lavray-accent/22 hover:border-lavray-accent'
          }`}
        >
          <HayaMark className="h-3.5 w-3.5 text-lavray-accent" />
          <AskHayaLoopLabel />
        </button>

        {/* VPN Status Pill & Control Popover */}
        <div className="relative">
          <button
            ref={vpnBtnRef}
            type="button"
            data-testid="vpn-toolbar-btn"
            onClick={() => {
              setAdBlockPopoverOpen(false);
              setProfilePopoverOpen(false);
              setMenuOpen(false);
              setVpnPopoverOpen(!vpnPopoverOpen);
            }}
            title={`LAVRAY VPN (${vpnStatus?.state ?? 'disconnected'})`}
            aria-label="LAVRAY VPN"
            className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors ${
              vpnStatus?.state === 'connected'
                ? 'border-lavray-success/40 bg-lavray-success/12 text-lavray-success hover:bg-lavray-success/18'
                : vpnStatus?.trafficBlocked || vpnStatus?.state === 'error'
                ? 'border-lavray-danger/40 bg-lavray-danger/12 text-lavray-danger hover:bg-lavray-danger/18'
                : vpnStatus?.state === 'connecting' ||
                  vpnStatus?.state === 'reconnecting' ||
                  vpnStatus?.state === 'permission_required'
                ? 'border-lavray-warning/40 bg-lavray-warning/12 text-lavray-warning'
                : vpnPopoverOpen
                ? 'border-lavray-border-strong bg-lavray-elevated text-lavray-text'
                : 'border-lavray-border bg-lavray-surface/65 text-lavray-secondary hover:bg-lavray-elevated hover:text-lavray-text'
            }`}
          >
            {vpnStatus?.state === 'connected' ? (
              <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.9} />
            ) : vpnStatus?.trafficBlocked ? (
              <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.9} />
            ) : (
              <Lock className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
            <span className="hidden md:inline">
              {vpnStatus?.state === 'connected'
                ? vpnStatus.activeServer?.countryCode || 'VPN'
                : vpnStatus?.trafficBlocked
                ? 'Blocked'
                : vpnStatus?.state === 'connecting'
                ? 'Connecting'
                : vpnStatus?.state === 'reconnecting'
                ? 'Reconnecting'
                : 'VPN'}
            </span>
          </button>

          {vpnPopoverOpen && (
            <AnchoredPopoverPortal
              anchorRef={vpnBtnRef}
              align="right"
              onDismiss={() => setVpnPopoverOpen(false)}
            >
              <VpnPopover onClose={() => setVpnPopoverOpen(false)} />
            </AnchoredPopoverPortal>
          )}
        </div>

        {/* Profile Icon & Dropdown between Ask HAYA and Hamburger Menu */}
        <div className="relative">
          <button
            ref={profileBtnRef}
            type="button"
            data-testid="profile-menu-btn"
            onClick={() => {
              setAdBlockPopoverOpen(false);
              setMenuOpen(false);
              setProfilePopoverOpen(!profilePopoverOpen);
            }}
            title="LAVRAY Profile & Account"
            aria-label="LAVRAY Profile & Account"
            className={`flex h-7 w-7 items-center justify-center rounded-full p-[1.5px] transition-all ${
              profilePopoverOpen
                ? 'bg-gradient-to-tr from-blue-500 via-indigo-500 to-purple-500 ring-2 ring-lavray-accent/25'
                : 'bg-gradient-to-tr from-blue-500/75 via-indigo-500/75 to-purple-500/75 hover:from-blue-500 hover:to-purple-500'
            }`}
          >
            <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-lavray-surface text-[11px] font-semibold text-lavray-text">
              {settings?.localProfileAvatarUrl ? (
                <img
                  src={settings.localProfileAvatarUrl}
                  alt="Profile"
                  className="h-full w-full object-cover"
                />
              ) : (
                <User className="h-3.5 w-3.5" strokeWidth={1.85} />
              )}
            </span>
          </button>

          {profilePopoverOpen && (
            <AnchoredPopoverPortal
              anchorRef={profileBtnRef}
              align="right"
              onDismiss={() => setProfilePopoverOpen(false)}
            >
              <ProfilePopover onClose={() => setProfilePopoverOpen(false)} />
            </AnchoredPopoverPortal>
          )}
        </div>

        <div className="relative">
          <button
            ref={menuBtnRef}
            type="button"
            onClick={() => {
              setAdBlockPopoverOpen(false);
              setProfilePopoverOpen(false);
              setMenuOpen((o) => !o);
            }}
            title="Browser & Workspace Menu"
            aria-label="Browser Menu"
            className={`flex h-7 w-7 items-center justify-center rounded-[7px] transition-colors ${
              menuOpen
                ? 'bg-lavray-elevated text-lavray-text'
                : 'text-lavray-secondary hover:bg-lavray-elevated hover:text-lavray-text'
            }`}
          >
            {menuOpen ? <X className="h-4 w-4" strokeWidth={1.75} /> : <Menu className="h-4 w-4" strokeWidth={1.75} />}
          </button>

          {menuOpen && (
            <AnchoredPopoverPortal
              anchorRef={menuBtnRef}
              align="right"
              onDismiss={() => setMenuOpen(false)}
            >
              <div className="glass-popover lavray-popover-enter w-60 rounded-xl border p-1.5 text-xs">
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-lavray-muted">
                Library
              </div>
              <MenuBtn icon={<History className="h-3.5 w-3.5" />} label="History" onClick={() => { setOverlayView('history'); setMenuOpen(false); }} />
              <MenuBtn icon={<Bookmark className="h-3.5 w-3.5" />} label="Bookmarks" onClick={() => { setOverlayView('bookmarks'); setMenuOpen(false); }} />
              <MenuBtn icon={<Puzzle className="h-3.5 w-3.5" />} label={`Extensions (${extensions.filter((e) => e.enabled).length})`} onClick={() => { setOverlayView('extensions'); setMenuOpen(false); }} />
              <MenuBtn icon={<Download className="h-3.5 w-3.5" />} label="Downloads" onClick={() => { setOverlayView('downloads'); setMenuOpen(false); }} />

              <div className="my-1 border-t border-lavray-border" />
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-lavray-muted">
                Research & Automation
              </div>
              <MenuBtn icon={<Search className="h-3.5 w-3.5" />} label="LAVRAY Intelligent Search" onClick={() => { openLavraySearch(''); setMenuOpen(false); }} />
              <MenuBtn icon={<Sparkles className="h-3.5 w-3.5" />} label="Research Workspace" onClick={() => { setOverlayView('intelligence'); setMenuOpen(false); }} />
              <MenuBtn icon={<Code2 className="h-3.5 w-3.5" />} label="Structured Extraction" onClick={() => { setOverlayView('extract'); setMenuOpen(false); }} />
              <MenuBtn icon={<Bot className="h-3.5 w-3.5" />} label="Skills Library" onClick={() => { setOverlayView('skills'); setMenuOpen(false); }} />
              <MenuBtn icon={<BookOpen className="h-3.5 w-3.5" />} label="Local Memory" onClick={() => { setOverlayView('memory'); setMenuOpen(false); }} />
              <MenuBtn icon={<RotateCw className="h-3.5 w-3.5" />} label="Run History & Replay" onClick={() => { setOverlayView('runs'); setMenuOpen(false); }} />
              <MenuBtn icon={<Shield className="h-3.5 w-3.5" />} label="Scheduled Tasks" onClick={() => { setOverlayView('scheduler'); setMenuOpen(false); }} />

              <div className="my-1 border-t border-lavray-border" />
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-lavray-muted">
                Privacy & System
              </div>
              <MenuBtn icon={<Lock className="h-3.5 w-3.5" />} label="New Private Window" onClick={() => { void window.lavray.newPrivateWindow(); setMenuOpen(false); }} />
              <MenuBtn icon={<ShieldCheck className="h-3.5 w-3.5" />} label="VPN & Encrypted Tunnel" onClick={() => { setSettingsSection('vpn'); setOverlayView('settings'); setMenuOpen(false); }} />
              <MenuBtn icon={<ShieldAlert className="h-3.5 w-3.5" />} label="Privacy, Rules & Audit" onClick={() => { setOverlayView('audit'); setMenuOpen(false); }} />
              <MenuBtn icon={<Code2 className="h-3.5 w-3.5" />} label="Observability & Costs" onClick={() => { setOverlayView('dashboard'); setMenuOpen(false); }} />
              <MenuBtn icon={<Code2 className="h-3.5 w-3.5" />} label="Local MCP Server" onClick={() => { setOverlayView('mcp'); setMenuOpen(false); }} />
              <MenuBtn icon={<OctagonAlert className="h-3.5 w-3.5" />} label="Emergency Stop HAYA" danger onClick={() => { void handleKillSwitch(); setMenuOpen(false); }} />
              <div className="my-1 border-t border-lavray-border" />
              <MenuBtn icon={<Code2 className="h-3.5 w-3.5" />} label="Developer Tools" onClick={() => { if (activeTab && !isNewTab) void window.lavray.openDevTools(activeTab.id); setMenuOpen(false); }} />
              <MenuBtn icon={<Code2 className="h-3.5 w-3.5" />} label="Developer Workbench (JSON / JWT / Regex)" onClick={() => { setOverlayView('devworkbench'); setMenuOpen(false); }} />
              <MenuBtn icon={<Search className="h-3.5 w-3.5" />} label="Command Palette (Cmd/Ctrl+K)" onClick={() => { setCommandPaletteOpen(true); setMenuOpen(false); }} />
              <MenuBtn icon={<Settings className="h-3.5 w-3.5" />} label="Settings" onClick={() => { setOverlayView('settings'); setMenuOpen(false); }} />
              </div>
            </AnchoredPopoverPortal>
          )}
        </div>
      </div>
    </header>
  );
};

const MenuBtn: React.FC<{ icon: React.ReactNode; label: string; danger?: boolean; onClick: () => void }> = ({
  icon,
  label,
  danger,
  onClick
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
      danger ? 'text-lavray-danger hover:bg-lavray-danger/10' : 'text-lavray-text hover:bg-lavray-elevated/80'
    }`}
  >
    <span className={danger ? 'text-lavray-danger' : 'text-lavray-muted'}>{icon}</span>
    <span>{label}</span>
  </button>
);
