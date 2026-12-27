import React, { Suspense, lazy, useEffect } from 'react';
import { getBrowserTheme, isBrowserThemeDark } from '@shared/themes';
import { useLavrayStore } from './store/useLavrayStore';
import { TabBar } from './components/TabBar';
import { AddressBar } from './components/AddressBar';
import { SidebarRail } from './components/SidebarRail';
import { AgentPanel } from './components/AgentPanel';
import { NewTabView } from './components/NewTabView';
import { HitlBanner } from './components/HitlBanner';
import { FindBar } from './components/FindBar';
import { TabSearchModal } from './components/TabSearchModal';
import { ConfirmationDialog } from './components/ConfirmationDialog';
import { SelectionOverlay } from './components/SelectionOverlay';
import { ReaderView } from './components/ReaderView';
const SettingsView = lazy(() => import('./components/views/SettingsView').then((m) => ({ default: m.SettingsView })));
const IntelligenceView = lazy(() =>
  import('./components/views/IntelligenceView').then((m) => ({ default: m.IntelligenceView }))
);
const SearchView = lazy(() => import('./components/views/SearchView').then((m) => ({ default: m.SearchView })));
const AccountView = lazy(() => import('./components/views/AccountView').then((m) => ({ default: m.AccountView })));
const DevWorkbenchView = lazy(() =>
  import('./components/views/DevWorkbenchView').then((m) => ({ default: m.DevWorkbenchView }))
);
import { BookmarksView, DownloadsView, HistoryView } from './components/views/BrowserDataViews';
import { ExtensionsView } from './components/views/ExtensionsView';
import { SignInMigrationBanner } from './components/SignInMigrationBanner';
import { ExtractionView, MemoryView, SkillsView } from './components/views/SkillsAndMemoryViews';
import { AuditAndRulesView, DashboardView, McpServerView, RunsAndReplayView, SchedulerView } from './components/views/OperationsViews';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { QrCodeModal } from './components/QrCodeModal';
import { WebSearchView } from './components/WebSearchView';
import { applyLiquidGlassTokens } from './utils/liquid-glass';

export const App: React.FC = () => {
  const [qrModalUrl, setQrModalUrl] = React.useState<string | null>(null);
  const {
    tabs,
    activeTabId,
    verticalTabs,
    sidebarOpen,
    setSidebarOpen,
    agentPanelOpen,
    agentPanelWidth,
    activeOverlayView,
    setOverlayView,
    tabSearchOpen,
    adBlockPopoverOpen,
    setAdBlockPopoverOpen,
    vpnPopoverOpen,
    setVpnPopoverOpen,
    profilePopoverOpen,
    floatingMenuOpen,
    commandPaletteOpen,
    setCommandPaletteOpen,
    hitlPause,
    settings,
    toasts,
    dismissToast,
    setTabsState,
    setConversations,
    setActiveConversationId,
    setMessages,
    setActiveRun,
    appendStreamDelta,
    clearStreamBuffer,
    upsertSubAgent,
    pushConfirmation,
    setHitlPause,
    setSelectionOverlay,
    upsertDownload,
    setAdBlockStats,
    setSettings,
    setProviderStatus,
    setVpnStatus,
    setVpnServers,
    setProfileContext,
    setPendingMigration,
    setExtensions,
    setSkillSuggestion,
    setProactiveSuggestions,
    setFindBarOpen,
    setTabSearchOpen,
    setAgentPanelOpen,
    pushToast
  } = useLavrayStore();

  // Bootstrap initial state and IPC event listeners
  useEffect(() => {
    void (async () => {
      const [tabData, convs, appSettings, adStats, dls, provStatus, vpnSt, vpnSrvs, profCtx, migStatus, exts] =
        await Promise.all([
          window.lavray.listTabs(),
          window.lavray.listConversations(),
          window.lavray.getSettings(),
          window.lavray.getAdBlockStats(),
          window.lavray.listDownloads(),
          window.lavray.getProviderStatus(),
          window.lavray.getVpnStatus().catch(() => null),
          window.lavray.listVpnServers().catch(() => []),
          window.lavray.getProfileContext().catch(() => null),
          window.lavray.checkPendingMigration().catch(() => null),
          window.lavray.listExtensions().catch(() => [])
        ]);

      setTabsState(tabData);
      setSettings(appSettings);
      setProviderStatus(provStatus);
      setAdBlockStats(adStats);
      if (vpnSt) setVpnStatus(vpnSt);
      setVpnServers(vpnSrvs);
      if (profCtx) setProfileContext(profCtx);
      if (migStatus) setPendingMigration(migStatus);
      setExtensions(exts);
      useLavrayStore.getState().setDownloads(dls);
      if (appSettings.proactiveAssistanceEnabled && tabData.activeTabId) {
        void window.lavray.checkProactiveSuggestions(tabData.activeTabId).then(setProactiveSuggestions);
      }

      setConversations(convs);
      if (convs[0]) {
        setActiveConversationId(convs[0].id);
        useLavrayStore.getState().setAgentMode(convs[0].mode === 'agent' ? 'agent' : 'ask');
        const [msgs, atts] = await Promise.all([
          window.lavray.getMessages(convs[0].id),
          window.lavray.listAttachments(convs[0].id)
        ]);
        setMessages(msgs);
        useLavrayStore.getState().setAttachments(atts);
      }
    })();

    const unsubTabs = window.lavray.onTabsChanged((data) => {
      setTabsState(data);
    });

    const unsubDownloads = window.lavray.onDownloadUpdated((item) => {
      upsertDownload(item);
    });

    const unsubConfirm = window.lavray.onConfirmationRequest((req) => {
      pushConfirmation(req);
    });

    const unsubHitl = window.lavray.onHitlPause((pause) => {
      setHitlPause(pause);
    });

    const unsubSelection = window.lavray.onContentSelection((data) => {
      setSelectionOverlay(data.text ? data : null);
    });

    const unsubContextAction = window.lavray.onContentContextAction(async (data) => {
      const state = useLavrayStore.getState();
      if (data.action === 'open_reading_mode') {
        setOverlayView('reader');
        return;
      }
      if (data.action === 'search_selection') {
        state.openLavraySearch(data.selectedText || '');
        return;
      }
      if (data.action === 'find_in_page') {
        state.setFindBarOpen(true);
        return;
      }
      if (data.action === 'create_qr_code') {
        setQrModalUrl(data.url);
        return;
      }
      if (!state.activeConversationId) return;
      setAgentPanelOpen(true);
      const goalMap: Record<string, string> = {
        ask_page: 'Analyze the current page and explain its key purpose and details.',
        summarize_page: '/summarize',
        translate_page: 'Translate the main content of the current page clearly into English.',
        explain_selection: `Explain this selected text in detail:\n\n"${data.selectedText || ''}"`,
        translate_selection: `Translate this selected text clearly:\n\n"${data.selectedText || ''}"`,
        extract_info: '/extract'
      };
      await window.lavray.startAgentRun({
        conversationId: state.activeConversationId,
        tabId: data.tabId,
        goal: goalMap[data.action] || 'Analyze this page.',
        mode: 'ask',
        selectedText: data.selectedText
      });
    });

    const unsubAgent = window.lavray.onAgentEvent((ev) => {
      const state = useLavrayStore.getState();
      if (ev.type === 'conversation_updated') {
        state.upsertConversation(ev.conversation);
      } else if (ev.type === 'run_updated') {
        if (ev.run.conversationId !== state.activeConversationId) return;
        setActiveRun(ev.run);
        if (['completed', 'failed', 'cancelled', 'budget_exceeded'].includes(ev.run.status)) {
          clearStreamBuffer();
          if (state.activeConversationId) {
            void window.lavray.getMessages(state.activeConversationId).then(setMessages);
          }
        }
      } else if (ev.type === 'step_added') {
        const cur = state.activeRun;
        if (cur && cur.id === ev.runId) {
          const exists = cur.steps.some((s) => s.id === ev.step.id);
          if (!exists) {
            setActiveRun({ ...cur, steps: [...cur.steps, ev.step] });
          }
        }
      } else if (ev.type === 'stream_delta') {
        if (state.activeRun && state.activeRun.id === ev.runId) {
          appendStreamDelta(ev.delta);
        }
      } else if (ev.type === 'subagent_updated') {
        upsertSubAgent(ev.progress);
      } else if (ev.type === 'hitl_resumed') {
        setHitlPause(null);
      } else if (ev.type === 'budget_warning') {
        pushToast(ev.message, 'warning');
      } else if (ev.type === 'skill_suggestion') {
        setSkillSuggestion(ev.suggestion);
      }
    });

    const unsubVpn = window.lavray.onVpnStatusChanged((st) => {
      const prev = useLavrayStore.getState().vpnStatus;
      setVpnStatus(st);
      if (st.settings.notificationsEnabled && prev && prev.state !== st.state) {
        if (st.state === 'error' && st.errorCode === 'UNEXPECTED_DISCONNECT') {
          pushToast(st.lastError || 'VPN disconnected unexpectedly', 'danger');
        } else if (st.state === 'reconnecting') {
          pushToast('VPN tunnel dropped — reconnecting with Kill Switch active', 'warning');
        }
      }
    });

    const unsubSettings = window.lavray.onSettingsChanged((nextSettings) => {
      setSettings(nextSettings);
      useLavrayStore.getState().setVerticalTabs(nextSettings.verticalTabs);
    });

    const unsubProfile = window.lavray.onProfileContextChanged((ctx) => {
      setProfileContext(ctx);
      if (ctx.authenticated) {
        void window.lavray.checkPendingMigration().then(setPendingMigration).catch(() => {});
      } else {
        setPendingMigration(null);
      }
    });

    return () => {
      unsubTabs();
      unsubDownloads();
      unsubConfirm();
      unsubHitl();
      unsubSelection();
      unsubContextAction();
      unsubAgent();
      unsubVpn();
      unsubSettings();
      unsubProfile();
    };
  }, []);

  // Liquid Glass intensity application (Extreme default)
  useEffect(() => {
    applyLiquidGlassTokens(settings?.liquidGlassPreset, settings?.liquidGlassIntensity);
  }, [settings?.liquidGlassPreset, settings?.liquidGlassIntensity]);

  // Theme application (light default + browser-wide studio color themes + image-adaptive theme)
  useEffect(() => {
    const theme = settings?.theme ?? 'light';
    const root = document.documentElement;
    const customTheme = getBrowserTheme(theme);
    const adaptivePalette = theme === 'adaptive' ? settings?.adaptiveThemePalette ?? null : null;
    const activePalette = customTheme ?? adaptivePalette;
    const themeVarKeys = [
      '--lavray-bg',
      '--lavray-shell',
      '--lavray-surface',
      '--lavray-elevated',
      '--lavray-hover',
      '--lavray-border',
      '--lavray-border-strong',
      '--lavray-text',
      '--lavray-secondary',
      '--lavray-muted',
      '--lavray-accent',
      '--lavray-accent-fg',
      '--lavray-periwinkle',
      '--lavray-cyan',
      '--lavray-lavender',
      '--lavray-glass-tint',
      '--lavray-glass-tint-secondary',
      '--lavray-glass-tint-subtle',
      '--lavray-glass-rim',
      '--lavray-theme-ambient'
    ];

    const applyTheme = (dark: boolean) => {
      root.classList.toggle('dark', dark);
      root.setAttribute('data-lavray-theme', theme);
      for (const k of themeVarKeys) {
        root.style.removeProperty(k);
      }
      if (activePalette) {
        for (const [k, v] of Object.entries(activePalette.cssVars)) {
          root.style.setProperty(k, v);
        }
        root.style.setProperty('--lavray-theme-ambient', activePalette.ambientGradient);
      }
    };

    if (theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      applyTheme(mq.matches);
      const handler = (e: MediaQueryListEvent) => applyTheme(e.matches);
      mq.addEventListener('change', handler);
      return () => mq.removeEventListener('change', handler);
    }
    applyTheme(isBrowserThemeDark(theme, false, adaptivePalette?.isDark));
    return undefined;
  }, [settings?.theme, settings?.adaptiveThemePalette]);

  // Keep provider status fresh whenever self-hosted model settings change
  useEffect(() => {
    void window.lavray.getProviderStatus().then(setProviderStatus);
  }, [settings?.selfHostedModel, settings?.selfHostedEndpointUrl, settings?.defaultModel]);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  const isNewTab = Boolean(
    activeTab && (activeTab.url === 'lavray://newtab' || activeTab.url === 'about:blank')
  );
  const isSearchTab = Boolean(activeTab?.url?.startsWith('lavray://search'));
  const tabSearchQuery = (() => {
    if (!isSearchTab || !activeTab?.url) return '';
    try {
      return new URL(activeTab.url).searchParams.get('q') || '';
    } catch {
      return '';
    }
  })();

  // Sync Electron WebContentsView insets whenever UI panels change
  useEffect(() => {
    const topInset = (verticalTabs ? 44 : 82) + (hitlPause ? 40 : 0);
    const leftInset = (sidebarOpen ? 44 : 0) + (verticalTabs ? 224 : 0);
    const rightInset = agentPanelOpen ? agentPanelWidth : 0;
    void window.lavray.setLayout({
      topInset,
      leftInset,
      rightInset,
      hideBrowserView:
        Boolean(activeOverlayView) ||
        isNewTab ||
        isSearchTab ||
        adBlockPopoverOpen ||
        vpnPopoverOpen ||
        profilePopoverOpen ||
        floatingMenuOpen ||
        commandPaletteOpen ||
        tabSearchOpen
    });
  }, [verticalTabs, sidebarOpen, agentPanelOpen, agentPanelWidth, activeOverlayView, isNewTab, isSearchTab, hitlPause, adBlockPopoverOpen, vpnPopoverOpen, profilePopoverOpen, floatingMenuOpen, commandPaletteOpen, tabSearchOpen]);

  // Global browser keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'b') {
        e.preventDefault();
        setSidebarOpen(!useLavrayStore.getState().sidebarOpen);
      } else if (mod && key === 't' && !e.shiftKey) {
        e.preventDefault();
        void window.lavray.createTab({ url: 'lavray://newtab', activate: true });
      } else if (mod && e.shiftKey && key === 't') {
        e.preventDefault();
        void window.lavray.restoreClosedTab();
      } else if (mod && key === 'w') {
        e.preventDefault();
        const tid = useLavrayStore.getState().activeTabId;
        if (tid) void window.lavray.closeTab(tid);
      } else if (mod && key === 'r') {
        e.preventDefault();
        const tid = useLavrayStore.getState().activeTabId;
        if (tid) void window.lavray.reload(tid);
      } else if (mod && key === 'f') {
        e.preventDefault();
        setFindBarOpen(true);
      } else if (mod && key === 'k' && !e.shiftKey) {
        e.preventDefault();
        setCommandPaletteOpen(!useLavrayStore.getState().commandPaletteOpen);
      } else if (mod && e.shiftKey && key === 'd') {
        e.preventDefault();
        setOverlayView(useLavrayStore.getState().activeOverlayView === 'devworkbench' ? null : 'devworkbench');
      } else if (mod && e.shiftKey && key === 'a') {
        e.preventDefault();
        setTabSearchOpen(true);
      } else if (mod && e.shiftKey && key === 'n') {
        e.preventDefault();
        void window.lavray.newPrivateWindow();
      } else if (e.key === 'Escape') {
        setFindBarOpen(false);
        setTabSearchOpen(false);
        setAdBlockPopoverOpen(false);
        setVpnPopoverOpen(false);
        setOverlayView(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const renderOverlay = () => {
    switch (activeOverlayView) {
      case 'reader':
        return <ReaderView />;
      case 'settings':
        return <SettingsView />;
      case 'history':
        return <HistoryView />;
      case 'bookmarks':
        return <BookmarksView />;
      case 'extensions':
        return <ExtensionsView />;
      case 'downloads':
        return <DownloadsView />;
      case 'skills':
        return <SkillsView />;
      case 'runs':
        return <RunsAndReplayView />;
      case 'memory':
        return <MemoryView />;
      case 'dashboard':
        return <DashboardView />;
      case 'extract':
        return <ExtractionView />;
      case 'scheduler':
        return <SchedulerView />;
      case 'mcp':
        return <McpServerView />;
      case 'audit':
        return <AuditAndRulesView />;
      case 'intelligence':
        return <IntelligenceView />;
      case 'search':
        return <SearchView />;
      case 'account':
        return <AccountView />;
      case 'devworkbench':
        return <DevWorkbenchView />;
      default:
        return null;
    }
  };

  return (
    <div className="lavray-app-shell flex h-screen w-screen flex-col text-lavray-text overflow-hidden">
      {!verticalTabs && <TabBar vertical={false} />}
      <AddressBar />
      <SignInMigrationBanner />
      <HitlBanner />

      <div className="relative flex flex-1 min-h-0">
        <SidebarRail />
        {verticalTabs && <TabBar vertical={true} />}

        <main className="relative flex-1 min-w-0">
          {activeOverlayView ? (
            <div className="absolute inset-0 z-20">
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center bg-lavray-bg text-xs text-lavray-muted">
                    Loading developer view...
                  </div>
                }
              >
                {renderOverlay()}
              </Suspense>
            </div>
          ) : isNewTab ? (
            <NewTabView />
          ) : isSearchTab ? (
            <WebSearchView tabQuery={tabSearchQuery} />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-lavray-muted">
              Loading page...
            </div>
          )}
        </main>

        <AgentPanel />
      </div>

      <FindBar />
      <TabSearchModal />
      <CommandPaletteModal />
      <ConfirmationDialog />
      <SelectionOverlay />
      {qrModalUrl && <QrCodeModal url={qrModalUrl} onClose={() => setQrModalUrl(null)} />}

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className={`fixed bottom-4 z-50 space-y-1.5 ${sidebarOpen ? 'left-14' : 'left-4'}`}>
          {toasts.map((t) => (
            <div
              key={t.id}
              onClick={() => dismissToast(t.id)}
              className={`lavray-glass cursor-pointer rounded-xl border px-3.5 py-2 text-xs font-medium shadow-lavray-float transition-opacity ${
                t.tone === 'danger'
                  ? 'border-lavray-danger/40 text-lavray-danger'
                  : t.tone === 'warning'
                  ? 'border-lavray-warning/40 text-lavray-warning'
                  : t.tone === 'success'
                  ? 'border-lavray-success/40 text-lavray-success'
                  : 'border-lavray-border text-lavray-text'
              }`}
            >
              {t.title}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
