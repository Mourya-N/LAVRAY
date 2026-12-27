import { Menu, WebContentsView, clipboard, dialog, session, type BrowserWindow, type MenuItemConstructorOptions, type WebContents } from 'electron';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type {
  ClosedTabRecord,
  ReaderArticle,
  SearchEngineId,
  TabGroup,
  TabInfo
} from '@shared/types';
import type { BrowserRepository } from '@main/db/repositories/browser-repo';
import type { PlatformRepository } from '@main/db/repositories/platform-repo';
import { getSecurityState, resolveNavigationInput } from './navigation';
import { extractReadableArticle } from './reader-extractor';
import type { AdBlocker } from './ad-blocker';
import type { DownloadManager } from './download-manager';
import type { PrivateSessionManager } from './private-session';
import type { SessionRestoreService } from './session-restore';
import type { VpnLeakShield } from '@main/vpn/leak-shield';

export interface ManagedTab {
  info: TabInfo;
  view: WebContentsView;
  partitionId?: string;
}

export interface WindowLayoutInsets {
  topInset: number;
  leftInset: number;
  rightInset: number;
  hideBrowserView: boolean;
}

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'about:', 'data:', 'file:']);

export function isAllowedPageInitiatedUrl(sourceUrl: string, targetUrl: string): boolean {
  if (!isAllowedNavigationUrl(targetUrl)) return false;
  const sourceIsRemote = /^https?:\/\//i.test(sourceUrl || '');
  if (!sourceIsRemote) return true;
  const lower = targetUrl.trim().toLowerCase();
  // Security fix (IND-04): remote web pages must never navigate or open local file:// or data: popups
  if (lower.startsWith('file:') || lower.startsWith('data:') || lower.startsWith('view-source:file:')) {
    return false;
  }
  return true;
}

export function isAllowedNavigationUrl(url: string): boolean {
  if (!url) return false;
  if (url === 'about:blank' || url.startsWith('lavray://')) return true;
  if (url.startsWith('view-source:')) {
    const inner = url.slice('view-source:'.length);
    return /^https?:\/\//i.test(inner) || /^file:\/\//i.test(inner);
  }
  try {
    const parsed = new URL(url);
    return ALLOWED_PROTOCOLS.has(parsed.protocol);
  } catch {
    return false;
  }
}

function isInternalLavrayUrl(url: string): boolean {
  return url === 'lavray://newtab' || url.startsWith('lavray://search');
}

function getInternalLavrayTitle(url: string): string {
  if (url === 'lavray://newtab') return 'New Tab';
  if (url.startsWith('lavray://search')) {
    try {
      const q = new URL(url).searchParams.get('q')?.trim();
      return q ? `${q} — LAVRAY Search` : 'LAVRAY Search';
    } catch {
      return 'LAVRAY Search';
    }
  }
  return url;
}

export class TabManager {
  private tabs = new Map<string, ManagedTab>();
  private tabOrder: string[] = [];
  private groups = new Map<string, TabGroup>();
  private activeTabByWindow = new Map<number, string>();
  private closedStack: ClosedTabRecord[] = [];
  private closedGroupStack: Array<{ group: TabGroup; tabs: ClosedTabRecord[] }> = [];
  private profileScopeResolver: () => string = () => 'local';
  private deviceIdResolver: () => string | null = () => null;
  private layoutByWindow = new Map<number, WindowLayoutInsets>();
  private windows = new Map<number, { win: BrowserWindow; isPrivate: boolean; partitionId?: string }>();
  private htmlFullscreenByWindow = new Map<number, string>();
  private nativeFullscreenTransitioning = new Set<number>();
  private pendingExitFullscreen = new Set<number>();
  private stateListeners = new Set<(windowId: number) => void>();
  private contextActionListeners = new Set<
    (action: string, payload: { tabId: string; url: string; selectedText?: string }) => void
  >();
  private pageLoadedListeners = new Set<
    (payload: { tabId: string; url: string; title: string; webContents: WebContents }) => void
  >();

  constructor(
    private readonly browserRepo: BrowserRepository,
    private readonly platformRepo: PlatformRepository,
    private readonly adBlocker: AdBlocker,
    private readonly downloadManager: DownloadManager,
    private readonly privateSessionManager: PrivateSessionManager,
    private readonly sessionRestore: SessionRestoreService,
    private readonly contentPreloadPath: string,
    private readonly vpnLeakShield?: VpnLeakShield
  ) {
    this.adBlocker.onBlocked((wcId) => {
      for (const tab of this.tabs.values()) {
        if (!tab.view.webContents.isDestroyed() && tab.view.webContents.id === wcId) {
          tab.info.blockedCount += 1;
          this.emitState(tab.info.windowId);
          break;
        }
      }
    });
  }

  public registerWindow(win: BrowserWindow, isPrivate: boolean, partitionId?: string): void {
    this.windows.set(win.id, { win, isPrivate, partitionId });
    this.layoutByWindow.set(win.id, {
      topInset: 88,
      leftInset: 0,
      rightInset: 380,
      hideBrowserView: false
    });

    win.on('resize', () => this.relayoutWindow(win.id));
    win.on('enter-full-screen', () => {
      this.nativeFullscreenTransitioning.delete(win.id);
      if (this.pendingExitFullscreen.delete(win.id)) {
        this.exitHtmlFullscreenForWindow(win.id, true);
        return;
      }
      this.relayoutWindow(win.id);
    });
    win.on('leave-full-screen', () => {
      this.nativeFullscreenTransitioning.delete(win.id);
      this.pendingExitFullscreen.delete(win.id);
      if (this.htmlFullscreenByWindow.has(win.id)) {
        this.exitHtmlFullscreenForWindow(win.id, true);
        return;
      }
      this.relayoutWindow(win.id);
    });
    win.on('closed', () => {
      this.htmlFullscreenByWindow.delete(win.id);
      this.nativeFullscreenTransitioning.delete(win.id);
      this.pendingExitFullscreen.delete(win.id);
      const tabIds = this.getTabsForWindow(win.id).map((t) => t.id);
      for (const id of tabIds) {
        this.destroyTabView(id);
      }
      this.windows.delete(win.id);
      this.layoutByWindow.delete(win.id);
      this.activeTabByWindow.delete(win.id);
      if (isPrivate && partitionId) {
        void this.privateSessionManager.destroyEphemeralSession(partitionId);
      }
    });
  }

  public onStateChanged(cb: (windowId: number) => void): () => void {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  }

  public onContextAction(
    cb: (action: string, payload: { tabId: string; url: string; selectedText?: string }) => void
  ): () => void {
    this.contextActionListeners.add(cb);
    return () => this.contextActionListeners.delete(cb);
  }

  public onPageLoaded(
    cb: (payload: { tabId: string; url: string; title: string; webContents: WebContents }) => void
  ): () => void {
    this.pageLoadedListeners.add(cb);
    return () => this.pageLoadedListeners.delete(cb);
  }

  private emitState(windowId: number): void {
    for (const cb of this.stateListeners) {
      cb(windowId);
    }
    const winMeta = this.windows.get(windowId);
    if (winMeta && !winMeta.isPrivate) {
      this.sessionRestore.scheduleSave(() => ({
        tabs: this.getAllNonPrivateTabs(),
        activeTabId: this.activeTabByWindow.get(windowId) ?? null,
        groups: Array.from(this.groups.values())
      }));
    }
  }

  public setLayout(windowId: number, insets: WindowLayoutInsets): void {
    this.layoutByWindow.set(windowId, insets);
    this.relayoutWindow(windowId);
  }

  public relayoutWindow(windowId: number): void {
    const winMeta = this.windows.get(windowId);
    if (!winMeta || winMeta.win.isDestroyed()) return;

    const insets = this.layoutByWindow.get(windowId) ?? {
      topInset: 88,
      leftInset: 0,
      rightInset: 0,
      hideBrowserView: false
    };

    const [contentW, contentH] = winMeta.win.getContentSize();
    const activeId = this.activeTabByWindow.get(windowId);
    const fsTabId = this.htmlFullscreenByWindow.get(windowId);
    const isHtmlFullscreen = Boolean(fsTabId && fsTabId === activeId);

    for (const tab of this.tabs.values()) {
      if (tab.info.windowId !== windowId) continue;
      const isVisible = isHtmlFullscreen
        ? tab.info.id === activeId
        : !insets.hideBrowserView && tab.info.id === activeId;
      tab.view.setVisible(isVisible);
      if (isVisible) {
        if (isHtmlFullscreen) {
          tab.view.setBounds({
            x: 0,
            y: 0,
            width: Math.max(100, Math.round(contentW)),
            height: Math.max(100, Math.round(contentH))
          });
        } else {
          const x = Math.max(0, Math.round(insets.leftInset));
          const y = Math.max(0, Math.round(insets.topInset));
          const width = Math.max(100, Math.round(contentW - insets.leftInset - insets.rightInset));
          const height = Math.max(100, Math.round(contentH - insets.topInset));
          tab.view.setBounds({ x, y, width, height });
        }
      }
    }
  }

  public isTabInHtmlFullscreen(windowId: number, tabId?: string): boolean {
    const fsTabId = this.htmlFullscreenByWindow.get(windowId);
    if (!fsTabId) return false;
    return tabId ? fsTabId === tabId : true;
  }

  public getTabBounds(tabId: string): Electron.Rectangle | null {
    const managed = this.tabs.get(tabId);
    if (!managed) return null;
    return managed.view.getBounds();
  }

  private exitHtmlFullscreenForWindow(windowId: number, notifyPage: boolean): void {
    if (process.platform === 'darwin' && this.nativeFullscreenTransitioning.has(windowId)) {
      if (notifyPage) this.pendingExitFullscreen.add(windowId);
      return;
    }
    const fsTabId = this.htmlFullscreenByWindow.get(windowId);
    if (!fsTabId) return;
    this.htmlFullscreenByWindow.delete(windowId);

    const managed = this.tabs.get(fsTabId);
    if (notifyPage && managed && !managed.view.webContents.isDestroyed()) {
      void managed.view.webContents
        .executeJavaScript('document.fullscreenElement ? document.exitFullscreen() : Promise.resolve()', true)
        .catch(() => undefined);
    }
    this.relayoutWindow(windowId);
  }

  public createTab(
    windowId: number,
    options: {
      url?: string;
      activate?: boolean;
      isPinned?: boolean;
      isMuted?: boolean;
      customTitle?: string | null;
      groupId?: string | null;
      zoomFactor?: number;
      id?: string;
    } = {}
  ): TabInfo {
    const winMeta = this.windows.get(windowId);
    if (!winMeta) throw new Error(`Window ${windowId} not registered`);

    const id = options.id ?? randomUUID();
    const homeUrl = this.platformRepo.getSetting<string>('browser.homeUrl', 'lavray://newtab');
    const searchEngine = this.platformRepo.getSetting<SearchEngineId>('browser.searchEngine', 'lavray');
    const targetUrl = options.url ? resolveNavigationInput(options.url, searchEngine) : homeUrl;
    const isInternalPage = isInternalLavrayUrl(targetUrl);

    const tabSession = winMeta.isPrivate && winMeta.partitionId
      ? session.fromPartition(winMeta.partitionId, { cache: false })
      : session.defaultSession;

    this.adBlocker.attachToSession(tabSession);
    this.downloadManager.attachToSession(tabSession, winMeta.isPrivate);
    this.vpnLeakShield?.registerSession(tabSession);

    const view = new WebContentsView({
      webPreferences: {
        preload: this.contentPreloadPath,
        session: tabSession,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        spellcheck: true
      }
    });
    this.vpnLeakShield?.applyWebRtcToWebContents(view.webContents);

    const info: TabInfo = {
      id,
      windowId,
      url: targetUrl,
      title: isInternalPage ? getInternalLavrayTitle(targetUrl) : targetUrl,
      customTitle: options.customTitle ?? null,
      favicon: null,
      isLoading: !isInternalPage,
      canGoBack: false,
      canGoForward: false,
      isPinned: Boolean(options.isPinned),
      isMuted: Boolean(options.isMuted),
      isPrivate: winMeta.isPrivate,
      groupId: options.groupId ?? null,
      orderIndex: this.getTabsForWindow(windowId).length,
      zoomFactor: options.zoomFactor ?? 1.0,
      crashed: false,
      securityState: getSecurityState(targetUrl),
      blockedCount: 0,
      agentActive: false,
      lastActiveAt: Date.now()
    };

    const managed: ManagedTab = { info, view, partitionId: winMeta.partitionId };
    this.tabs.set(id, managed);
    this.tabOrder.push(id);

    winMeta.win.contentView.addChildView(view);
    if (info.isMuted) {
      view.webContents.setAudioMuted(true);
    }

    this.wireWebContentsEvents(managed);

    if (options.activate !== false || !this.activeTabByWindow.has(windowId)) {
      this.activateTab(id);
    } else {
      view.setVisible(false);
    }

    const loadTarget = isInternalPage ? 'about:blank' : targetUrl;
    if (isAllowedNavigationUrl(loadTarget)) {
      void view.webContents.loadURL(loadTarget).catch((err) => {
        console.warn('[TabManager] Initial load error:', loadTarget, err?.message || err);
      });
    }

    this.emitState(windowId);
    return { ...info };
  }

  private wireWebContentsEvents(managed: ManagedTab): void {
    const wc = managed.view.webContents;
    const { info } = managed;

    const syncNavFlags = () => {
      if (wc.isDestroyed()) return;
      info.canGoBack = wc.navigationHistory?.canGoBack() ?? wc.canGoBack();
      info.canGoForward = wc.navigationHistory?.canGoForward() ?? wc.canGoForward();
      const rawUrl = wc.getURL();
      if (rawUrl === 'about:blank' && isInternalLavrayUrl(info.url)) {
        info.title = getInternalLavrayTitle(info.url);
        info.securityState = 'internal';
      } else {
        info.url = rawUrl || info.url;
        info.securityState = getSecurityState(info.url);
      }
    };

    const applyAdBlockPageProtections = () => {
      if (wc.isDestroyed()) return;
      const pageUrl = wc.getURL();
      const css = this.adBlocker.getCosmeticCssForUrl(pageUrl);
      if (css) {
        void wc.insertCSS(css, { cssOrigin: 'user' }).catch(() => {
          // ignore stylesheet injection failures on restricted pages
        });
      }
      if (this.adBlocker.shouldRunYouTubeAdHelper(pageUrl)) {
        void wc
          .executeJavaScript(
            `(() => {
              if (window.__lavrayYtAdGuardInstalled) return;
              window.__lavrayYtAdGuardInstalled = true;
              const tick = () => {
                const player = document.querySelector('#movie_player');
                if (!player) return;
                const skipBtn = document.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button-slot button');
                if (skipBtn && skipBtn.offsetParent !== null) {
                  skipBtn.click();
                }
                if (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting')) {
                  const vid = player.querySelector('video');
                  if (
                    vid &&
                    vid.readyState >= 2 &&
                    Number.isFinite(vid.duration) &&
                    vid.duration > 1 &&
                    vid.duration < 600 &&
                    vid.currentTime < vid.duration - 0.3
                  ) {
                    vid.muted = true;
                    vid.currentTime = vid.duration - 0.1;
                  }
                }
              };
              const mo = new MutationObserver(tick);
              if (document.body) mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
              window.setInterval(tick, 450);
              tick();
            })()`,
            true
          )
          .catch(() => {});
      }
    };

    wc.setWindowOpenHandler(({ url }) => {
      if (this.adBlocker.shouldBlockPopup(url, info.url).block) {
        info.blockedCount += 1;
        this.emitState(info.windowId);
        return { action: 'deny' };
      }
      if (isAllowedPageInitiatedUrl(info.url, url)) {
        this.createTab(info.windowId, { url, activate: true, groupId: info.groupId });
      }
      return { action: 'deny' };
    });

    wc.on('will-navigate', (event, url) => {
      if (!isAllowedPageInitiatedUrl(info.url, url)) {
        event.preventDefault();
      } else {
        this.adBlocker.trackNavigation(wc.id, url);
      }
    });

    wc.on('did-start-loading', () => {
      info.isLoading = true;
      info.crashed = false;
      this.emitState(info.windowId);
    });

    wc.on('dom-ready', () => {
      applyAdBlockPageProtections();
    });

    wc.on('did-stop-loading', () => {
      info.isLoading = false;
      syncNavFlags();
      if (info.zoomFactor !== 1.0 && !wc.isDestroyed()) {
        wc.setZoomFactor(info.zoomFactor);
      }
      if (
        !info.isPrivate &&
        !wc.isDestroyed() &&
        (info.url.startsWith('https://') || info.url.startsWith('http://'))
      ) {
        for (const cb of this.pageLoadedListeners) {
          cb({ tabId: info.id, url: info.url, title: info.title, webContents: wc });
        }
      }
      this.emitState(info.windowId);
    });

    wc.on('did-navigate', (_ev, url) => {
      if (!(url === 'about:blank' && isInternalLavrayUrl(info.url))) {
        info.url = url;
        this.adBlocker.trackNavigation(wc.id, url);
      }
      syncNavFlags();
      if (!info.isPrivate && !url.startsWith('data:') && url !== 'about:blank' && !url.startsWith('lavray://')) {
        this.browserRepo.recordVisit(url, info.title, info.favicon, this.profileScopeResolver(), {
          sourceDeviceId: this.deviceIdResolver()
        });
      }
      this.emitState(info.windowId);
    });

    wc.on('did-navigate-in-page', (_ev, url, isMainFrame) => {
      const prevUrl = info.url;
      if (!(url === 'about:blank' && isInternalLavrayUrl(info.url))) {
        info.url = url;
        this.adBlocker.trackNavigation(wc.id, url);
      }
      applyAdBlockPageProtections();
      syncNavFlags();
      if (
        isMainFrame &&
        !info.isPrivate &&
        url !== prevUrl &&
        !url.startsWith('data:') &&
        url !== 'about:blank' &&
        !url.startsWith('lavray://')
      ) {
        this.browserRepo.recordVisit(url, info.title, info.favicon, this.profileScopeResolver(), {
          sourceDeviceId: this.deviceIdResolver()
        });
      }
      this.emitState(info.windowId);
    });

    wc.on('page-title-updated', (_ev, title) => {
      if (isInternalLavrayUrl(info.url)) {
        info.title = getInternalLavrayTitle(info.url);
        this.emitState(info.windowId);
        return;
      }
      info.title = title || info.url;
      if (!info.isPrivate && info.url && !info.url.startsWith('data:') && info.url !== 'about:blank' && !info.url.startsWith('lavray://')) {
        this.browserRepo.updateHistoryMetadata(info.url, info.title, info.favicon, this.profileScopeResolver());
      }
      this.emitState(info.windowId);
    });

    wc.on('page-favicon-updated', (_ev, favicons) => {
      if (favicons && favicons.length > 0) {
        const rawUrl = favicons[0];
        if (rawUrl.startsWith('http://')) {
          // Safely convert http:// favicons (including localhost) into bounded data: URIs so production CSP never allows broad http: images
          void fetch(rawUrl, { signal: AbortSignal.timeout(2000) })
            .then(async (res) => {
              if (!res.ok) return;
              const ct = res.headers.get('content-type') || '';
              if (!ct.startsWith('image/')) return;
              const buf = Buffer.from(await res.arrayBuffer());
              if (buf.length > 0 && buf.length <= 65_536) {
                info.favicon = `data:${ct.split(';')[0]};base64,${buf.toString('base64')}`;
                this.emitState(info.windowId);
              }
            })
            .catch(() => {
              // Ignore missing/unreachable http favicon gracefully without violating CSP
            });
        } else if (rawUrl.startsWith('https://') || rawUrl.startsWith('data:image/')) {
          info.favicon = rawUrl;
          this.emitState(info.windowId);
        }
      }
    });

    wc.on('did-fail-load', (_ev, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return; // Ignore ERR_ABORTED
      info.isLoading = false;
      const safeMsg = `${errorDescription} (${errorCode})`.replace(/[<>&"]/g, '');
      const safeUrl = (validatedURL || info.url).replace(/[<>&"]/g, '');
      const errorHtml = `<!doctype html><html><head><title>Navigation Error</title><style>body{font-family:-apple-system,sans-serif;background:#0f172a;color:#e2e8f0;display:flex;align-items:center;justify-content:center;height:100vh;margin:0}main{max-width:520px;padding:32px;border:1px solid #334155;border-radius:14px;background:#1e293b}h1{margin:0 0 10px;font-size:20px}p{color:#94a3b8;line-height:1.5;word-break:break-word}code{background:#0f172a;padding:2px 6px;border-radius:4px}</style></head><body><main><h1>Unable to load page</h1><p>LAVRAY Browser could not load <code>${safeUrl}</code>.</p><p>Error: <strong>${safeMsg}</strong></p></main></body></html>`;
      void wc.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(errorHtml)}`);
      this.emitState(info.windowId);
    });

    wc.on('enter-html-full-screen', () => {
      const windowId = info.windowId;
      const winMeta = this.windows.get(windowId);
      if (process.platform === 'darwin' && winMeta && !winMeta.win.isDestroyed()) {
        this.nativeFullscreenTransitioning.add(windowId);
      }
      if (this.activeTabByWindow.get(windowId) !== info.id) {
        if (process.platform === 'darwin' && this.nativeFullscreenTransitioning.has(windowId)) {
          this.pendingExitFullscreen.add(windowId);
          return;
        }
        void wc
          .executeJavaScript('document.fullscreenElement ? document.exitFullscreen() : Promise.resolve()', true)
          .catch(() => undefined);
        return;
      }
      this.htmlFullscreenByWindow.set(windowId, info.id);
      this.relayoutWindow(windowId);
    });

    wc.on('leave-html-full-screen', () => {
      if (this.htmlFullscreenByWindow.get(info.windowId) === info.id) {
        this.exitHtmlFullscreenForWindow(info.windowId, false);
      }
    });

    wc.on('render-process-gone', (_ev, details) => {
      if (this.htmlFullscreenByWindow.get(info.windowId) === info.id) {
        this.exitHtmlFullscreenForWindow(info.windowId, false);
      }
      info.crashed = true;
      info.isLoading = false;
      console.error(`[TabManager] Tab ${info.id} renderer crashed:`, details.reason);
      this.emitState(info.windowId);
    });

    wc.on('context-menu', (_ev, params) => {
      const selected = (params.selectionText || '').trim();
      const winMeta = this.windows.get(info.windowId);
      const template: MenuItemConstructorOptions[] = [];

      if (winMeta && !winMeta.win.isDestroyed() && winMeta.win.isFullScreen()) {
        template.push(
          {
            label: 'Exit Full Screen',
            click: () => {
              if (!winMeta.win.isDestroyed()) winMeta.win.setFullScreen(false);
            }
          },
          { type: 'separator' }
        );
      }

      if (params.linkURL) {
        template.push(
          {
            label: 'Open link in new tab',
            click: () =>
              this.createTab(info.windowId, {
                url: params.linkURL,
                activate: true
              })
          },
          {
            label: 'Copy link address',
            click: () => clipboard.writeText(params.linkURL)
          },
          { type: 'separator' }
        );
      }

      if (params.mediaType === 'image' && params.srcURL) {
        template.push(
          {
            label: 'Open image in new tab',
            click: () =>
              this.createTab(info.windowId, {
                url: params.srcURL,
                activate: true
              })
          },
          {
            label: 'Save image as...',
            click: () => {
              if (!wc.isDestroyed()) wc.downloadURL(params.srcURL);
            }
          },
          {
            label: 'Copy image',
            click: () => {
              if (!wc.isDestroyed()) wc.copyImageAt(params.x, params.y);
            }
          },
          {
            label: 'Copy image address',
            click: () => clipboard.writeText(params.srcURL)
          },
          { type: 'separator' }
        );
      }

      if (params.isEditable) {
        template.push(
          { role: 'undo', enabled: params.editFlags.canUndo },
          { role: 'redo', enabled: params.editFlags.canRedo },
          { type: 'separator' },
          { role: 'cut', enabled: params.editFlags.canCut },
          { role: 'copy', enabled: params.editFlags.canCopy },
          { role: 'paste', enabled: params.editFlags.canPaste },
          { role: 'delete', enabled: params.editFlags.canDelete },
          { type: 'separator' },
          { role: 'selectAll', enabled: params.editFlags.canSelectAll },
          { type: 'separator' }
        );
      } else if (selected) {
        const shortSel = selected.length > 32 ? `${selected.slice(0, 32)}…` : selected;
        template.push(
          { role: 'copy', enabled: params.editFlags.canCopy },
          {
            label: `Search LAVRAY for "${shortSel}"`,
            click: () => this.emitContextAction('search_selection', info.id, info.url, selected)
          },
          {
            label: 'Explain selected text',
            click: () => this.emitContextAction('explain_selection', info.id, info.url, selected)
          },
          {
            label: 'Translate selected text',
            click: () => this.emitContextAction('translate_selection', info.id, info.url, selected)
          },
          { type: 'separator' }
        );
      }

      template.push(
        {
          label: 'Back',
          enabled: wc.navigationHistory.canGoBack(),
          click: () => {
            if (!wc.isDestroyed() && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
          }
        },
        {
          label: 'Forward',
          enabled: wc.navigationHistory.canGoForward(),
          click: () => {
            if (!wc.isDestroyed() && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
          }
        },
        {
          label: 'Reload',
          click: () => {
            if (!wc.isDestroyed()) wc.reload();
          }
        },
        { type: 'separator' },
        {
          label: 'Ask HAYA',
          submenu: [
            {
              label: 'Ask HAYA about this page',
              click: () => this.emitContextAction('ask_page', info.id, info.url, selected)
            },
            {
              label: 'Summarize this page',
              click: () => this.emitContextAction('summarize_page', info.id, info.url, selected)
            },
            {
              label: 'Extract information',
              click: () => this.emitContextAction('extract_info', info.id, info.url, selected)
            }
          ]
        },
        { type: 'separator' },
        {
          label: 'Save As...',
          enabled:
            info.url.startsWith('http://') ||
            info.url.startsWith('https://') ||
            info.url.startsWith('file://'),
          click: async () => {
            if (wc.isDestroyed() || !winMeta || winMeta.win.isDestroyed()) return;
            const safeBase = (info.title || 'page').replace(/[^a-z0-9._-]+/gi, '_').slice(0, 60) || 'page';
            const res = await dialog.showSaveDialog(winMeta.win, {
              title: 'Save Page As',
              defaultPath: `${safeBase}.html`,
              filters: [{ name: 'Webpage, Complete', extensions: ['html', 'htm'] }]
            });
            if (!res.canceled && res.filePath && !wc.isDestroyed()) {
              await wc.savePage(res.filePath, 'HTMLComplete').catch(() => {});
            }
          }
        },
        {
          label: 'Save Single-File (.mhtml)...',
          enabled:
            info.url.startsWith('http://') ||
            info.url.startsWith('https://') ||
            info.url.startsWith('file://'),
          click: async () => {
            if (wc.isDestroyed() || !winMeta || winMeta.win.isDestroyed()) return;
            const safeBase = (info.title || 'page').replace(/[^a-z0-9._-]+/gi, '_').slice(0, 60) || 'page';
            const res = await dialog.showSaveDialog(winMeta.win, {
              title: 'Save Single-File Snapshot',
              defaultPath: `${safeBase}.mhtml`,
              filters: [{ name: 'Web Archive, Single File', extensions: ['mhtml'] }]
            });
            if (!res.canceled && res.filePath && !wc.isDestroyed()) {
              await wc.savePage(res.filePath, 'MHTML').catch(() => {});
            }
          }
        },
        {
          label: 'Print...',
          click: () => {
            if (!wc.isDestroyed()) wc.print();
          }
        },
        {
          label: 'Find in Page...',
          click: () => this.emitContextAction('find_in_page', info.id, info.url)
        },
        {
          label: 'Open in Reading Mode',
          enabled: info.url.startsWith('http://') || info.url.startsWith('https://'),
          click: () => this.emitContextAction('open_reading_mode', info.id, info.url)
        },
        { type: 'separator' },
        {
          label: 'Copy Page Link',
          enabled: Boolean(info.url) && !info.url.startsWith('about:'),
          click: () => clipboard.writeText(info.url)
        },
        {
          label: 'Create QR Code for this Page',
          enabled: info.url.startsWith('http://') || info.url.startsWith('https://'),
          click: () => this.emitContextAction('create_qr_code', info.id, info.url)
        },
        {
          label: 'Translate to English',
          enabled: info.url.startsWith('http://') || info.url.startsWith('https://'),
          click: () => this.emitContextAction('translate_page', info.id, info.url, selected)
        },
        { type: 'separator' },
        {
          label: 'View Page Source',
          enabled: Boolean(info.url) && !info.url.startsWith('view-source:'),
          click: () => {
            if (info.url && !info.url.startsWith('view-source:')) {
              this.createTab(info.windowId, {
                url: `view-source:${info.url}`,
                activate: true
              });
            }
          }
        },
        {
          label: 'Inspect',
          click: () => {
            if (!wc.isDestroyed()) wc.inspectElement(params.x, params.y);
          }
        }
      );

      const menu = Menu.buildFromTemplate(template);
      if (winMeta && !winMeta.win.isDestroyed()) {
        menu.popup({ window: winMeta.win });
      }
    });
  }

  private emitContextAction(action: string, tabId: string, url: string, selectedText?: string): void {
    for (const cb of this.contextActionListeners) {
      cb(action, { tabId, url, selectedText });
    }
  }

  public activateTab(tabId: string): boolean {
    const managed = this.tabs.get(tabId);
    if (!managed) return false;
    const fsTabId = this.htmlFullscreenByWindow.get(managed.info.windowId);
    if (fsTabId && fsTabId !== tabId) {
      this.exitHtmlFullscreenForWindow(managed.info.windowId, true);
    }
    managed.info.lastActiveAt = Date.now();
    this.activeTabByWindow.set(managed.info.windowId, tabId);
    this.relayoutWindow(managed.info.windowId);
    this.emitState(managed.info.windowId);
    return true;
  }

  public closeTab(tabId: string): boolean {
    const managed = this.tabs.get(tabId);
    if (!managed) return false;
    const { windowId } = managed.info;
    if (this.htmlFullscreenByWindow.get(windowId) === tabId) {
      this.exitHtmlFullscreenForWindow(windowId, true);
    }

    if (!managed.info.isPrivate) {
      this.closedStack.push({
        id: managed.info.id,
        url: managed.info.url,
        title: managed.info.title,
        favicon: managed.info.favicon,
        isPinned: managed.info.isPinned,
        groupId: managed.info.groupId,
        closedAt: Date.now()
      });
      if (this.closedStack.length > 30) {
        this.closedStack.shift();
      }
    }

    const windowTabs = this.getTabsForWindow(windowId);
    const closingIdx = windowTabs.findIndex((t) => t.id === tabId);

    this.destroyTabView(tabId);

    const remaining = this.getTabsForWindow(windowId);
    if (remaining.length === 0) {
      this.createTab(windowId, { url: 'lavray://newtab', activate: true });
      return true;
    }

    if (this.activeTabByWindow.get(windowId) === tabId) {
      const next = remaining[Math.min(closingIdx, remaining.length - 1)];
      this.activateTab(next.id);
    } else {
      this.reindexWindowTabs(windowId);
      this.emitState(windowId);
    }
    return true;
  }

  private destroyTabView(tabId: string): void {
    const managed = this.tabs.get(tabId);
    if (!managed) return;
    const winMeta = this.windows.get(managed.info.windowId);
    try {
      if (winMeta && !winMeta.win.isDestroyed()) {
        winMeta.win.contentView.removeChildView(managed.view);
      }
      if (!managed.view.webContents.isDestroyed()) {
        managed.view.webContents.close({ waitForBeforeUnload: false });
      }
    } catch {
      // ignore teardown errors
    }
    this.tabs.delete(tabId);
    this.tabOrder = this.tabOrder.filter((id) => id !== tabId);
  }

  public restoreClosedTab(windowId: number): TabInfo | null {
    const last = this.closedStack.pop();
    if (!last) return null;
    return this.createTab(windowId, {
      url: last.url,
      isPinned: last.isPinned,
      groupId: last.groupId,
      activate: true
    });
  }

  public duplicateTab(tabId: string): TabInfo | null {
    const managed = this.tabs.get(tabId);
    if (!managed) return null;
    return this.createTab(managed.info.windowId, {
      url: managed.info.url,
      groupId: managed.info.groupId,
      activate: true
    });
  }

  public reorderTab(tabId: string, newIndex: number): boolean {
    const managed = this.tabs.get(tabId);
    if (!managed) return false;
    const windowTabs = this.getTabsForWindow(managed.info.windowId).map((t) => t.id);
    const oldIdx = windowTabs.indexOf(tabId);
    if (oldIdx === -1) return false;
    windowTabs.splice(oldIdx, 1);
    const clamped = Math.max(0, Math.min(newIndex, windowTabs.length));
    windowTabs.splice(clamped, 0, tabId);

    // Rebuild global tabOrder preserving other windows
    const otherIds = this.tabOrder.filter((id) => !windowTabs.includes(id));
    this.tabOrder = [...otherIds, ...windowTabs];
    this.reindexWindowTabs(managed.info.windowId);
    this.emitState(managed.info.windowId);
    return true;
  }

  private reindexWindowTabs(windowId: number): void {
    const list = this.getTabsForWindow(windowId);
    list.forEach((t, idx) => {
      const m = this.tabs.get(t.id);
      if (m) m.info.orderIndex = idx;
    });
  }

  public togglePin(tabId: string): TabInfo | null {
    const m = this.tabs.get(tabId);
    if (!m) return null;
    m.info.isPinned = !m.info.isPinned;
    this.emitState(m.info.windowId);
    return { ...m.info };
  }

  public toggleMute(tabId: string): TabInfo | null {
    const m = this.tabs.get(tabId);
    if (!m) return null;
    m.info.isMuted = !m.info.isMuted;
    if (!m.view.webContents.isDestroyed()) {
      m.view.webContents.setAudioMuted(m.info.isMuted);
    }
    this.emitState(m.info.windowId);
    return { ...m.info };
  }

  public renameTab(tabId: string, customTitle: string | null): TabInfo | null {
    const m = this.tabs.get(tabId);
    if (!m) return null;
    m.info.customTitle = customTitle?.trim() || null;
    this.emitState(m.info.windowId);
    return { ...m.info };
  }

  public setAgentActive(tabId: string, active: boolean): void {
    const m = this.tabs.get(tabId);
    if (!m) return;
    m.info.agentActive = active;
    this.emitState(m.info.windowId);
  }

  public setProfileScopeResolver(
    scopeResolver: () => string,
    deviceIdResolver?: () => string | null
  ): void {
    this.profileScopeResolver = scopeResolver;
    if (deviceIdResolver) this.deviceIdResolver = deviceIdResolver;
  }

  public getClosedTabsCount(): number {
    return this.closedStack.length;
  }

  public getClosedTabsSnapshot(): ClosedTabRecord[] {
    return [...this.closedStack];
  }

  public createGroup(title: string, color = '#6366f1', windowId?: number): TabGroup {
    const now = Date.now();
    const group: TabGroup = {
      id: randomUUID(),
      title: title.trim() || 'Group',
      color,
      collapsed: false,
      windowId: windowId ?? Array.from(this.windows.keys())[0] ?? 1,
      orderIndex: this.groups.size,
      createdAt: now,
      updatedAt: now
    };
    this.groups.set(group.id, group);
    for (const wId of this.windows.keys()) {
      this.emitState(wId);
    }
    return group;
  }

  public updateGroup(
    groupId: string,
    patch: Partial<Pick<TabGroup, 'title' | 'color' | 'collapsed' | 'orderIndex'>>
  ): TabGroup | null {
    const g = this.groups.get(groupId);
    if (!g) return null;
    Object.assign(g, patch, { updatedAt: Date.now() });
    for (const windowId of this.windows.keys()) {
      this.emitState(windowId);
    }
    return { ...g };
  }

  public deleteGroup(groupId: string): boolean {
    const g = this.groups.get(groupId);
    if (!g) return false;
    for (const tab of this.tabs.values()) {
      if (tab.info.groupId === groupId) {
        tab.info.groupId = null;
      }
    }
    this.groups.delete(groupId);
    for (const windowId of this.windows.keys()) {
      this.emitState(windowId);
    }
    return true;
  }

  public closeGroup(groupId: string): boolean {
    const g = this.groups.get(groupId);
    if (!g) return false;
    const groupTabs = this.tabOrder
      .map((id) => this.tabs.get(id))
      .filter((t): t is ManagedTab => Boolean(t && t.info.groupId === groupId));

    const closedRecords: ClosedTabRecord[] = groupTabs
      .filter((t) => !t.info.isPrivate)
      .map((t) => ({
        id: t.info.id,
        url: t.info.url,
        title: t.info.title,
        favicon: t.info.favicon,
        isPinned: t.info.isPinned,
        groupId: g.id,
        closedAt: Date.now()
      }));

    if (closedRecords.length > 0) {
      this.closedGroupStack.push({ group: { ...g }, tabs: closedRecords });
      if (this.closedGroupStack.length > 10) this.closedGroupStack.shift();
    }

    for (const t of groupTabs) {
      this.closeTab(t.info.id);
    }
    this.groups.delete(groupId);
    for (const windowId of this.windows.keys()) {
      this.emitState(windowId);
    }
    return true;
  }

  public reopenClosedGroup(windowId: number): TabGroup | null {
    const item = this.closedGroupStack.pop();
    if (!item) return null;
    const restoredGroup: TabGroup = {
      ...item.group,
      windowId,
      collapsed: false,
      updatedAt: Date.now()
    };
    this.groups.set(restoredGroup.id, restoredGroup);
    item.tabs.forEach((rec, idx) => {
      this.createTab(windowId, {
        url: rec.url,
        activate: idx === 0,
        groupId: restoredGroup.id,
        isPinned: rec.isPinned
      });
    });
    this.emitState(windowId);
    return restoredGroup;
  }

  public reorderGroup(groupId: string, newOrderIndex: number): TabGroup[] {
    const ordered = this.listGroups();
    const idx = ordered.findIndex((g) => g.id === groupId);
    if (idx === -1) return ordered;
    const [moved] = ordered.splice(idx, 1);
    const bounded = Math.max(0, Math.min(ordered.length, newOrderIndex));
    ordered.splice(bounded, 0, moved);
    ordered.forEach((g, i) => {
      const stored = this.groups.get(g.id);
      if (stored) {
        stored.orderIndex = i;
        stored.updatedAt = Date.now();
      }
    });
    for (const windowId of this.windows.keys()) {
      this.emitState(windowId);
    }
    return this.listGroups();
  }

  public moveTabToWindow(tabId: string, targetWindowId: number): boolean {
    const managed = this.tabs.get(tabId);
    const targetWin = this.windows.get(targetWindowId);
    if (!managed || !targetWin || managed.info.windowId === targetWindowId) return false;
    const oldWindowId = managed.info.windowId;
    const oldWin = this.windows.get(oldWindowId);
    try {
      oldWin?.win.contentView.removeChildView(managed.view);
    } catch {
      // ignore if already detached
    }
    managed.info.windowId = targetWindowId;
    managed.info.groupId = null;
    targetWin.win.contentView.addChildView(managed.view);
    this.activeTabByWindow.set(targetWindowId, tabId);
    const remainingOld = this.getTabsForWindow(oldWindowId);
    if (this.activeTabByWindow.get(oldWindowId) === tabId) {
      if (remainingOld[0]) {
        this.activeTabByWindow.set(oldWindowId, remainingOld[0].id);
      } else {
        this.activeTabByWindow.delete(oldWindowId);
      }
    }
    this.relayoutWindow(oldWindowId);
    this.relayoutWindow(targetWindowId);
    this.emitState(oldWindowId);
    this.emitState(targetWindowId);
    return true;
  }

  public assignTabToGroup(tabId: string, groupId: string | null): boolean {
    const m = this.tabs.get(tabId);
    if (!m) return false;
    m.info.groupId = groupId;
    if (groupId) {
      // Move tab next to existing tabs in the same group so group rendering is contiguous
      const currentIdx = this.tabOrder.indexOf(tabId);
      const siblingIndices = this.tabOrder
        .map((id, i) => ({ id, i, tab: this.tabs.get(id) }))
        .filter((x) => x.id !== tabId && x.tab?.info.groupId === groupId && x.tab?.info.windowId === m.info.windowId)
        .map((x) => x.i);
      if (currentIdx !== -1 && siblingIndices.length > 0) {
        const targetIdx = siblingIndices[siblingIndices.length - 1];
        this.tabOrder.splice(currentIdx, 1);
        const insertAt = currentIdx < targetIdx ? targetIdx : targetIdx + 1;
        this.tabOrder.splice(insertAt, 0, tabId);
        this.tabOrder.forEach((id, idx) => {
          const tabItem = this.tabs.get(id);
          if (tabItem) tabItem.info.orderIndex = idx;
        });
      }
    }
    this.emitState(m.info.windowId);
    return true;
  }

  public listGroups(): TabGroup[] {
    return Array.from(this.groups.values()).sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
  }

  public restoreGroups(groups: TabGroup[]): void {
    for (const g of groups) {
      this.groups.set(g.id, g);
    }
  }

  public async navigate(tabId: string, input: string): Promise<string> {
    const m = this.tabs.get(tabId);
    if (!m) throw new Error(`Tab not found: ${tabId}`);
    const searchEngine = this.platformRepo.getSetting<SearchEngineId>('browser.searchEngine', 'lavray');
    const targetUrl = resolveNavigationInput(input, searchEngine);
    if (!isAllowedNavigationUrl(targetUrl)) {
      throw new Error(`Blocked unsafe URL protocol: ${targetUrl}`);
    }
    if (m.info.crashed) {
      m.view.webContents.reload();
    }
    if (isInternalLavrayUrl(targetUrl)) {
      m.info.url = targetUrl;
      m.info.title = getInternalLavrayTitle(targetUrl);
      m.info.favicon = null;
      m.info.securityState = 'internal';
      m.info.isLoading = false;
      await m.view.webContents.loadURL('about:blank');
      this.emitState(m.info.windowId);
      return targetUrl;
    }
    if (isInternalLavrayUrl(m.info.url)) {
      m.info.url = targetUrl;
    }
    await m.view.webContents.loadURL(targetUrl);
    return m.view.webContents.getURL() || targetUrl;
  }

  public goBack(tabId: string): boolean {
    const wc = this.getWebContents(tabId);
    if (!wc) return false;
    if (wc.navigationHistory?.canGoBack() ?? wc.canGoBack()) {
      wc.navigationHistory ? wc.navigationHistory.goBack() : wc.goBack();
      return true;
    }
    return false;
  }

  public goForward(tabId: string): boolean {
    const wc = this.getWebContents(tabId);
    if (!wc) return false;
    if (wc.navigationHistory?.canGoForward() ?? wc.canGoForward()) {
      wc.navigationHistory ? wc.navigationHistory.goForward() : wc.goForward();
      return true;
    }
    return false;
  }

  public reload(tabId: string): void {
    const m = this.tabs.get(tabId);
    if (!m || m.view.webContents.isDestroyed()) return;
    m.info.crashed = false;
    m.view.webContents.reload();
  }

  public stop(tabId: string): void {
    const wc = this.getWebContents(tabId);
    wc?.stop();
  }

  public setZoom(tabId: string, mode: 'in' | 'out' | 'reset'): number {
    const m = this.tabs.get(tabId);
    if (!m || m.view.webContents.isDestroyed()) return 1;
    let next = m.info.zoomFactor;
    if (mode === 'in') next = Math.min(3.0, Number((next + 0.1).toFixed(2)));
    else if (mode === 'out') next = Math.max(0.3, Number((next - 0.1).toFixed(2)));
    else next = 1.0;
    m.info.zoomFactor = next;
    m.view.webContents.setZoomFactor(next);
    this.emitState(m.info.windowId);
    return next;
  }

  public findInPage(tabId: string, text: string, forward = true, findNext = false): void {
    const wc = this.getWebContents(tabId);
    if (!wc || !text) return;
    wc.findInPage(text, { forward, findNext });
  }

  public stopFindInPage(tabId: string): void {
    const wc = this.getWebContents(tabId);
    wc?.stopFindInPage('clearSelection');
  }

  public openDevTools(tabId: string): void {
    const wc = this.getWebContents(tabId);
    if (!wc) return;
    if (wc.isDevToolsOpened()) wc.closeDevTools();
    else wc.openDevTools({ mode: 'detach' });
  }

  public printPage(tabId: string): void {
    const wc = this.getWebContents(tabId);
    wc?.print();
  }

  public async viewPageSource(tabId: string): Promise<TabInfo | null> {
    const m = this.tabs.get(tabId);
    if (!m || m.view.webContents.isDestroyed()) return null;
    const url = m.view.webContents.getURL();
    if (!url || !isAllowedNavigationUrl(url)) return null;
    const html = await m.view.webContents.executeJavaScript('document.documentElement.outerHTML', false);
    const escaped = String(html).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const sourceDoc = `<!doctype html><html><head><title>Source: ${url.replace(/</g, '')}</title><style>body{margin:0;padding:16px;background:#0f172a;color:#cbd5e1;font-family:monospace;font-size:12px;white-space:pre-wrap;word-break:break-all}</style></head><body>${escaped}</body></html>`;
    return this.createTab(m.info.windowId, {
      url: `data:text/html;charset=utf-8,${encodeURIComponent(sourceDoc)}`,
      activate: true
    });
  }

  public async extractReaderArticle(tabId: string): Promise<ReaderArticle | null> {
    const m = this.tabs.get(tabId);
    if (!m || m.view.webContents.isDestroyed()) return null;
    const url = m.view.webContents.getURL();
    const html = await m.view.webContents.executeJavaScript('document.documentElement.outerHTML', false);
    return extractReadableArticle(String(html), url);
  }

  public getTab(tabId: string): ManagedTab | undefined {
    return this.tabs.get(tabId);
  }

  public getWebContents(tabId: string): WebContents | null {
    const m = this.tabs.get(tabId);
    if (!m || m.view.webContents.isDestroyed()) return null;
    return m.view.webContents;
  }

  public getAllWebContents(): WebContents[] {
    const list: WebContents[] = [];
    for (const m of this.tabs.values()) {
      if (!m.view.webContents.isDestroyed()) {
        list.push(m.view.webContents);
      }
    }
    return list;
  }

  public getActiveTabId(windowId: number): string | null {
    return this.activeTabByWindow.get(windowId) ?? null;
  }

  public getTabsForWindow(windowId: number): TabInfo[] {
    return this.tabOrder
      .map((id) => this.tabs.get(id))
      .filter((t): t is ManagedTab => Boolean(t && t.info.windowId === windowId))
      .sort((a, b) => Number(b.info.isPinned) - Number(a.info.isPinned))
      .map((t) => ({ ...t.info }));
  }

  public getAllTabs(): TabInfo[] {
    return this.tabOrder
      .map((id) => this.tabs.get(id))
      .filter((t): t is ManagedTab => Boolean(t))
      .map((t) => ({ ...t.info }));
  }

  public getAllNonPrivateTabs(): TabInfo[] {
    return this.getAllTabs().filter((t) => !t.isPrivate);
  }

  public getDefaultWindowId(): number | null {
    for (const [id, meta] of this.windows.entries()) {
      if (!meta.isPrivate && !meta.win.isDestroyed()) return id;
    }
    const first = this.windows.keys().next();
    return first.done ? null : first.value;
  }
}

export function resolveContentPreloadPath(): string {
  const candidates = [
    path.join(__dirname, '../preload/content-preload.js'),
    path.join(process.cwd(), 'dist/preload/content-preload.js')
  ];
  for (const c of candidates) {
    if (require('node:fs').existsSync(c)) return c;
  }
  return candidates[0];
}
