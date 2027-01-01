import { BrowserWindow, dialog, ipcMain, nativeImage } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  AgentStartRunSchema,
  BookmarkAddSchema,
  BookmarkFolderCreateSchema,
  BookmarkFolderUpdateSchema,
  BookmarkUpdateSchema,
  CloudAuthSchema,
  CloudOAuthSchema,
  ConfirmationRespondSchema,
  ContentSelectionSchema,
  DevHttpRequestSchema,
  DevInspectorDomQuerySchema,
  DomainRuleSetSchema,
  ExtensionIdSchema,
  ExtensionStageIdSchema,
  HistoryClearRangeSchema,
  HistoryDeleteBatchSchema,
  HistoryListSchema,
  IPC_CHANNELS,
  LayoutSchema,
  NavGoSchema,
  ProfileMigrationExecuteSchema,
  SearchExecuteSchema,
  TabGroupAssignSchema,
  TabGroupCreateSchema,
  TabGroupUpdateSchema,
  SettingsSetApiKeySchema,
  SearchBackgroundApplySchema,
  SearchBackgroundOptionsSchema,
  SearchBackgroundStageSchema,
  ClearExternalKeySchema,
  FastFetchRequestSchema,
  McpClientConfigsRequestSchema,
  TabCreateSchema,
  TabIdSchema,
  TabRenameSchema,
  TabReorderSchema,
  VpnCloudServerIdSchema,
  VpnConnectSchema,
  VpnDedicatedIpIdSchema,
  VpnImportWireGuardSchema,
  VpnLeakAuditRequestSchema,
  VpnMacOsServiceSchema,
  VpnMultiHopConnectSchema,
  VpnServerIdSchema,
  VpnSettingsPatchSchema,
  VpnToggleFavoriteSchema
} from '@shared/ipc-channels';
import {
  DEFAULT_CLOUD_CONSENT,
  DEFAULT_NEW_TAB_WIDGETS,
  type AppSettings,
  type LiquidGlassPreset,
  type McpConfig,
  type MemoryCategory,
  type NewTabWidgetSettings,
  type ProviderStatusInfo,
  type Skill
} from '@shared/types';
import { buildAdaptiveThemeFromStats, type AdaptiveThemePalette } from '@shared/themes';
import { analyzePageTrust } from '@main/security/trust-analyzer';
import type { SelfHostedOpenAiProvider } from '@main/agent/providers/self-hosted-provider';
import type { ResearchEngine } from '@main/agent/research-engine';
import type { PageUnderstandingEngine } from '@main/agent/page-understanding';
import type { CrossTabIntelligence } from '@main/agent/cross-tab';
import type { ProactiveAssistant } from '@main/agent/proactive-assistant';
import type { CloudClientService } from '@main/cloud/cloud-client';
import { ApiWorkbenchService, type ApiCollection, type ApiHistoryEntry } from '@main/cloud/api-workbench-service';
import { validateIpcPayload, validateIpcSender, type TrustedSenderPolicy } from '@main/security/ipc-validator';
import type { WindowManager } from '@main/window-manager';
import type { TabManager } from '@main/browser/tab-manager';
import { getOmniboxSuggestions } from '@main/browser/navigation';
import type { BrowserRepository } from '@main/db/repositories/browser-repo';
import type { AgentRepository } from '@main/db/repositories/agent-repo';
import type { PlatformRepository } from '@main/db/repositories/platform-repo';
import type { DownloadManager } from '@main/browser/download-manager';
import type { SearchBackgroundService } from '@main/browser/search-background-service';
import type { ProfileDataService } from '@main/browser/profile-data-service';
import type { BrowserExtensionService } from '@main/browser/extension-service';
import type { AdBlocker } from '@main/browser/ad-blocker';
import { DEFAULT_BUDGETS, type AgentOrchestrator } from '@main/agent/orchestrator';
import { AttachmentService } from '@main/agent/attachment-service';
import type { PermissionGate } from '@main/security/permission-gate';
import type { KillSwitch } from '@main/security/kill-switch';
import type { AuditLogger } from '@main/security/audit-logger';
import type { SkillRecorder } from '@main/skills/skill-recorder';
import type { SkillRunner } from '@main/skills/skill-runner';
import type { MemoryService } from '@main/memory/memory-service';
import type { StructuredExtractionEngine } from '@main/agent/extraction-engine';
import type { JobScheduler } from '@main/scheduler/job-scheduler';
import { DEFAULT_MCP_CONFIG, type LocalMcpServer } from '@main/mcp/mcp-server';
import type { SecretVault } from '@main/security/secrets';
import type { CDPManager } from '@main/cdp/cdp-manager';
import type { DevInspectorService } from '@main/cdp/dev-inspector';
import type { ElementResolver } from '@main/cdp/element-resolver';
import type { PerceptionEngine } from '@main/cdp/perception';
import type { VpnService } from '@main/vpn/vpn-service';
import type { UpdaterService } from '@main/updater/updater-service';
import type { FastFetchEngine } from '@main/browser/fast-fetch';
import { buildMcpClientConfigs } from '@main/mcp/client-configs';
import { writeSecureFileNoFollow } from '@main/vpn/wireguard-adapter';

function extractAdaptivePaletteFromAsset(filePath: string | null): AdaptiveThemePalette | null {
  if (!filePath) return null;
  try {
    const img = nativeImage.createFromPath(filePath);
    if (img.isEmpty()) return null;
    const bitmap = img.resize({ width: 32, height: 32 }).toBitmap();
    if (!bitmap || bitmap.length < 4) return null;

    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let count = 0;
    let bestScore = 0;
    let accentR = 0;
    let accentG = 0;
    let accentB = 0;

    for (let i = 0; i + 3 < bitmap.length; i += 4) {
      // Electron nativeImage.toBitmap() uses BGRA byte order
      const b = bitmap[i];
      const g = bitmap[i + 1];
      const r = bitmap[i + 2];
      const a = bitmap[i + 3];
      if (a < 32) continue;

      sumR += r;
      sumG += g;
      sumB += b;
      count++;

      const max = Math.max(r, g, b) / 255;
      const min = Math.min(r, g, b) / 255;
      const d = max - min;
      const l = (max + min) / 2;
      const s = d === 0 ? 0 : l > 0.5 ? d / (2 - max - min) : d / (max + min);

      if (s > 0.22 && l > 0.14 && l < 0.88) {
        const score = s * (1 - Math.abs(l - 0.52));
        if (score > bestScore) {
          bestScore = score;
          accentR = r;
          accentG = g;
          accentB = b;
        }
      }
    }

    if (count === 0) {
      return buildAdaptiveThemeFromStats({
        avgR: 18,
        avgG: 22,
        avgB: 42,
        accentR: 152,
        accentG: 138,
        accentB: 255,
        hasAccent: true
      });
    }
    return buildAdaptiveThemeFromStats({
      avgR: sumR / count,
      avgG: sumG / count,
      avgB: sumB / count,
      accentR,
      accentG,
      accentB,
      hasAccent: bestScore > 0
    });
  } catch {
    return null;
  }
}

export interface MainServices {
  windowManager: WindowManager;
  tabManager: TabManager;
  browserRepo: BrowserRepository;
  agentRepo: AgentRepository;
  platformRepo: PlatformRepository;
  downloadManager: DownloadManager;
  adBlocker: AdBlocker;
  orchestrator: AgentOrchestrator;
  permissionGate: PermissionGate;
  killSwitch: KillSwitch;
  auditLogger: AuditLogger;
  skillRecorder: SkillRecorder;
  skillRunner: SkillRunner;
  memoryService: MemoryService;
  extractionEngine: StructuredExtractionEngine;
  researchEngine?: ResearchEngine;
  pageUnderstanding?: PageUnderstandingEngine;
  crossTab?: CrossTabIntelligence;
  proactiveAssistant?: ProactiveAssistant;
  selfHostedProvider?: SelfHostedOpenAiProvider;
  cloudClient?: CloudClientService;
  scheduler: JobScheduler;
  mcpServer: LocalMcpServer;
  vault: SecretVault;
  cdp: CDPManager;
  devInspector?: DevInspectorService;
  resolver: ElementResolver;
  perception: PerceptionEngine;
  screenshotsDir: string;
  vpnService?: VpnService;
  searchBackgroundService?: SearchBackgroundService;
  profileDataService?: ProfileDataService;
  extensionService?: BrowserExtensionService;
  updaterService?: UpdaterService;
  fastFetchEngine?: FastFetchEngine;
}

export function registerAllIpcHandlers(services: MainServices): void {
  const {
    windowManager,
    tabManager,
    browserRepo,
    agentRepo,
    platformRepo,
    downloadManager,
    adBlocker,
    orchestrator,
    permissionGate,
    killSwitch,
    auditLogger,
    skillRecorder,
    skillRunner,
    memoryService,
    extractionEngine,
    researchEngine,
    pageUnderstanding,
    crossTab,
    proactiveAssistant,
    selfHostedProvider,
    cloudClient,
    scheduler,
    mcpServer,
    vault,
    cdp,
    devInspector,
    resolver,
    perception,
    screenshotsDir,
    vpnService,
    searchBackgroundService,
    profileDataService,
    extensionService,
    updaterService,
    fastFetchEngine
  } = services;

  const getActiveScope = (): string => profileDataService?.getActiveScope() ?? cloudClient?.getActiveScope() ?? 'local';

  const devUrl = process.env.LAVRAY_DEV_SERVER_URL;
  const allowOrigins = ['file://', ...(devUrl ? [devUrl] : [])];

  function handleTrusted<T = unknown>(
    channel: string,
    handler: (
      event: Electron.IpcMainInvokeEvent,
      payload: T,
      senderWindow: Electron.BrowserWindow
    ) => unknown | Promise<unknown>
  ): void {
    ipcMain.handle(channel, async (event, payload) => {
      const senderWin = windowManager.getWindowByWebContentsId(event.sender.id);
      const policy: TrustedSenderPolicy = {
        trustedWebContentsId: () => senderWin?.webContents.id ?? null,
        allowOrigins
      };
      const check = validateIpcSender(event, policy);
      if (!check.valid || !senderWin) {
        throw new Error(check.reason || 'Unauthorized IPC caller');
      }
      return handler(event, payload as T, senderWin);
    });
  }

  const broadcastToUi = (channel: string, data: unknown) => {
    for (const id of windowManager.getTrustedWebContentsIds()) {
      const win = windowManager.getWindowByWebContentsId(id);
      if (win && !win.isDestroyed()) {
        win.webContents.send(channel, data);
      }
    }
  };

  // Push main-process events to renderer UI
  tabManager.onStateChanged((windowId) => {
    for (const id of windowManager.getTrustedWebContentsIds()) {
      const win = windowManager.getWindowByWebContentsId(id);
      if (win && win.id === windowId && !win.isDestroyed()) {
        win.webContents.send(IPC_CHANNELS.TAB_STATE_CHANGED, {
          tabs: tabManager.getTabsForWindow(windowId),
          activeTabId: tabManager.getActiveTabId(windowId),
          groups: tabManager.listGroups()
        });
      }
    }
  });

  tabManager.onContextAction((action, payload) => {
    broadcastToUi(IPC_CHANNELS.CONTENT_CONTEXT_ACTION, { action, ...payload });
  });

  downloadManager.onUpdate((item) => {
    broadcastToUi(IPC_CHANNELS.DOWNLOAD_UPDATED, item);
  });

  orchestrator.onEvent((ev) => {
    broadcastToUi(IPC_CHANNELS.AGENT_RUN_EVENT, ev);
    if (ev.type === 'hitl_paused') {
      broadcastToUi(IPC_CHANNELS.AGENT_HITL_PAUSE, ev.pause);
    }
  });

  permissionGate.setPrompter(async (req) => {
    broadcastToUi(IPC_CHANNELS.AGENT_CONFIRMATION_REQUEST, req);
    return new Promise((resolve) => {
      const checkInterval = setInterval(() => {
        if (killSwitch.isTriggered()) {
          clearInterval(checkInterval);
          resolve({ requestId: req.id, approved: false });
        }
      }, 250);
      // Resolved via IPC_CHANNELS.AGENT_CONFIRMATION_RESPOND inside PermissionGate
      const origResolve = permissionGate.resolveConfirmation.bind(permissionGate);
      void origResolve;
      // PermissionGate itself awaits the map entry; we just notify UI here and return a never-settling
      // placeholder? No — PermissionGate wraps prompter() in a Promise. So we wait on an internal event:
      confirmationBridges.set(req.id, (resp) => {
        clearInterval(checkInterval);
        resolve(resp);
      });
    });
  });

  const confirmationBridges = new Map<string, (resp: { requestId: string; approved: boolean; rememberForDomain?: boolean; domainRuleMode?: 'allow' | 'deny' | 'read_only' | 'interact' }) => void>();

  // Untrusted content preload only sends selection coords -> forwarded to trusted UI shell
  ipcMain.on('lavray:adblock:get-scriptlets', (event, pageUrl) => {
    event.returnValue = typeof pageUrl === 'string' ? adBlocker.getScriptletsForUrl(pageUrl) : null;
  });

  ipcMain.on(IPC_CHANNELS.CONTENT_SELECTION, (event, rawPayload) => {
    const parsed = ContentSelectionSchema.safeParse(rawPayload);
    if (!parsed.success) return;
    const allTabs = tabManager.getAllTabs();
    const matched = allTabs.find((t) => {
      const wc = tabManager.getWebContents(t.id);
      return wc && wc.id === event.sender.id;
    });
    if (!matched) return;
    const win = windowManager.getWindowByWebContentsId(
      windowManager.getTrustedWebContentsIds()[0] ?? -1
    );
    const targetWin = Array.from(windowManager.getTrustedWebContentsIds())
      .map((id) => windowManager.getWindowByWebContentsId(id))
      .find((w) => w && w.id === matched.windowId);
    (targetWin ?? win)?.webContents.send(IPC_CHANNELS.CONTENT_SELECTION, {
      tabId: matched.id,
      ...parsed.data
    });
  });

  // --- Tabs & Window ---
  handleTrusted(IPC_CHANNELS.TAB_LIST, (_e, _p, win) => ({
    tabs: tabManager.getTabsForWindow(win.id),
    activeTabId: tabManager.getActiveTabId(win.id),
    groups: tabManager.listGroups(),
    isPrivate: windowManager.isPrivateWindow(win.id)
  }));

  handleTrusted(IPC_CHANNELS.TAB_CREATE, (_e, p, win) => {
    const data = validateIpcPayload(TabCreateSchema, p ?? {});
    return tabManager.createTab(win.id, data);
  });

  handleTrusted(IPC_CHANNELS.TAB_CLOSE, (_e, p) => {
    const { tabId } = validateIpcPayload(TabIdSchema, p);
    return tabManager.closeTab(tabId);
  });

  handleTrusted(IPC_CHANNELS.TAB_ACTIVATE, (_e, p) => {
    const { tabId } = validateIpcPayload(TabIdSchema, p);
    return tabManager.activateTab(tabId);
  });

  handleTrusted(IPC_CHANNELS.TAB_REORDER, (_e, p) => {
    const { tabId, newIndex } = validateIpcPayload(TabReorderSchema, p);
    return tabManager.reorderTab(tabId, newIndex);
  });

  handleTrusted(IPC_CHANNELS.TAB_DUPLICATE, (_e, p) => {
    const { tabId } = validateIpcPayload(TabIdSchema, p);
    return tabManager.duplicateTab(tabId);
  });

  handleTrusted(IPC_CHANNELS.TAB_PIN, (_e, p) => {
    const { tabId } = validateIpcPayload(TabIdSchema, p);
    return tabManager.togglePin(tabId);
  });

  handleTrusted(IPC_CHANNELS.TAB_MUTE, (_e, p) => {
    const { tabId } = validateIpcPayload(TabIdSchema, p);
    return tabManager.toggleMute(tabId);
  });

  handleTrusted(IPC_CHANNELS.TAB_RENAME, (_e, p) => {
    const { tabId, customTitle } = validateIpcPayload(TabRenameSchema, p);
    return tabManager.renameTab(tabId, customTitle);
  });

  handleTrusted(IPC_CHANNELS.TAB_RESTORE_CLOSED, (_e, _p, win) => tabManager.restoreClosedTab(win.id));
  handleTrusted(IPC_CHANNELS.TAB_GROUPS_LIST, () => tabManager.listGroups());
  handleTrusted(IPC_CHANNELS.TAB_GROUP_CREATE, (_e, p, win) => {
    const data = validateIpcPayload(TabGroupCreateSchema, p ?? {});
    return tabManager.createGroup(data.title || 'Group', data.color, win.id);
  });
  handleTrusted(IPC_CHANNELS.TAB_GROUP_UPDATE, (_e, p) => {
    const data = validateIpcPayload(TabGroupUpdateSchema, p);
    return tabManager.updateGroup(data.groupId, {
      title: data.title,
      color: data.color,
      collapsed: data.collapsed
    });
  });
  handleTrusted(IPC_CHANNELS.TAB_GROUP_ASSIGN, (_e, p) => {
    const data = validateIpcPayload(TabGroupAssignSchema, p);
    return tabManager.assignTabToGroup(data.tabId, data.groupId);
  });
  handleTrusted(IPC_CHANNELS.TAB_GROUP_DELETE, (_e, p: { groupId: string }) => {
    const { groupId } = validateIpcPayload(TabGroupUpdateSchema.pick({ groupId: true }), p);
    return tabManager.deleteGroup(groupId);
  });
  handleTrusted(IPC_CHANNELS.TAB_GROUP_CLOSE, (_e, p: { groupId: string }) => {
    const { groupId } = validateIpcPayload(TabGroupUpdateSchema.pick({ groupId: true }), p);
    return tabManager.closeGroup(groupId);
  });
  handleTrusted(IPC_CHANNELS.TAB_GROUP_REOPEN_CLOSED, (_e, _p, win) =>
    tabManager.reopenClosedGroup(win.id)
  );
  handleTrusted(IPC_CHANNELS.TAB_GROUP_REORDER, (_e, p: { groupId: string; newIndex: number }) => {
    const { groupId } = validateIpcPayload(TabGroupUpdateSchema.pick({ groupId: true }), p);
    return tabManager.reorderGroup(groupId, Math.max(0, Number(p?.newIndex ?? 0)));
  });
  handleTrusted(IPC_CHANNELS.TAB_MOVE_TO_WINDOW, (_e, p: { tabId: string; targetWindowId?: number }) => {
    let targetId = p.targetWindowId;
    if (!targetId) {
      const newWin = windowManager.createWindow({ isPrivate: false });
      targetId = newWin.id;
    }
    return tabManager.moveTabToWindow(String(p.tabId), targetId);
  });
  handleTrusted(IPC_CHANNELS.WINDOW_NEW_PRIVATE, () => {
    const privWin = windowManager.createWindow({ isPrivate: true });
    return { windowId: privWin.id };
  });
  handleTrusted(IPC_CHANNELS.WINDOW_SET_LAYOUT, (_e, p, win) => {
    const layout = validateIpcPayload(LayoutSchema, p);
    tabManager.setLayout(win.id, layout);
    return true;
  });

  // --- Navigation & Controls ---
  handleTrusted(IPC_CHANNELS.NAV_GO, async (_e, p) => {
    const { tabId, input } = validateIpcPayload(NavGoSchema, p);
    return tabManager.navigate(tabId, input);
  });
  handleTrusted(IPC_CHANNELS.NAV_BACK, (_e, p) => tabManager.goBack(validateIpcPayload(TabIdSchema, p).tabId));
  handleTrusted(IPC_CHANNELS.NAV_FORWARD, (_e, p) => tabManager.goForward(validateIpcPayload(TabIdSchema, p).tabId));
  handleTrusted(IPC_CHANNELS.NAV_RELOAD, (_e, p) => tabManager.reload(validateIpcPayload(TabIdSchema, p).tabId));
  handleTrusted(IPC_CHANNELS.NAV_STOP, (_e, p) => tabManager.stop(validateIpcPayload(TabIdSchema, p).tabId));
  handleTrusted(IPC_CHANNELS.NAV_HOME, async (_e, p) => {
    const { tabId } = validateIpcPayload(TabIdSchema, p);
    const homeUrl = platformRepo.getSetting<string>('browser.homeUrl', 'lavray://newtab');
    return tabManager.navigate(tabId, homeUrl);
  });
  handleTrusted(IPC_CHANNELS.NAV_SUGGESTIONS, (_e, p: { query: string }) => {
    const engine = platformRepo.getSetting<import('@shared/types').SearchEngineId>(
      'browser.searchEngine',
      'lavray'
    );
    return getOmniboxSuggestions(browserRepo, String(p?.query || ''), engine, {
      scope: getActiveScope(),
      includeLocalInSuggestions: platformRepo.getSetting<boolean>('profile.includeLocalInSuggestions', false)
    });
  });
  handleTrusted(IPC_CHANNELS.BROWSER_ZOOM, (_e, p: { tabId: string; mode: 'in' | 'out' | 'reset' }) =>
    tabManager.setZoom(p.tabId, p.mode)
  );
  handleTrusted(
    IPC_CHANNELS.BROWSER_FIND,
    (_e, p: { tabId: string; text: string; forward?: boolean; findNext?: boolean }) =>
      tabManager.findInPage(p.tabId, p.text, p.forward ?? true, p.findNext ?? false)
  );
  handleTrusted(IPC_CHANNELS.BROWSER_FIND_STOP, (_e, p) =>
    tabManager.stopFindInPage(validateIpcPayload(TabIdSchema, p).tabId)
  );
  handleTrusted(IPC_CHANNELS.BROWSER_DEVTOOLS, (_e, p) =>
    tabManager.openDevTools(validateIpcPayload(TabIdSchema, p).tabId)
  );
  handleTrusted(IPC_CHANNELS.BROWSER_PRINT, (_e, p) =>
    tabManager.printPage(validateIpcPayload(TabIdSchema, p).tabId)
  );
  handleTrusted(IPC_CHANNELS.BROWSER_VIEW_SOURCE, (_e, p) =>
    tabManager.viewPageSource(validateIpcPayload(TabIdSchema, p).tabId)
  );
  handleTrusted(IPC_CHANNELS.BROWSER_FULLSCREEN, (_e, _p, win) => {
    win.setFullScreen(!win.isFullScreen());
    return win.isFullScreen();
  });
  handleTrusted(IPC_CHANNELS.BROWSER_READER_EXTRACT, (_e, p) =>
    tabManager.extractReaderArticle(validateIpcPayload(TabIdSchema, p).tabId)
  );

  // --- Developer Inspector & API Request Composer ---
  const apiWorkbench = new ApiWorkbenchService(platformRepo, vault);

  handleTrusted(IPC_CHANNELS.DEV_INSPECTOR_START, async (_e, p) => {
    if (!devInspector) return { started: false };
    const { tabId } = validateIpcPayload(TabIdSchema, p);
    const tab = tabManager.getTab(tabId);
    if (!tab || tab.info.isPrivate) return { started: false };
    await devInspector.startInspecting(tabId, tab.view.webContents);
    return { started: true };
  });
  handleTrusted(IPC_CHANNELS.DEV_INSPECTOR_STOP, (_e, p) => {
    const { tabId } = validateIpcPayload(TabIdSchema, p);
    devInspector?.stopInspecting(tabId);
    return { stopped: true };
  });
  handleTrusted(IPC_CHANNELS.DEV_INSPECTOR_GET, (_e, p) => {
    const { tabId } = validateIpcPayload(TabIdSchema, p);
    if (!devInspector) return { network: [], console: [] };
    return {
      network: devInspector.getNetworkEntries(tabId),
      console: devInspector.getConsoleEntries(tabId)
    };
  });
  handleTrusted(IPC_CHANNELS.DEV_INSPECTOR_CLEAR, (_e, p) => {
    const { tabId } = validateIpcPayload(TabIdSchema, p);
    devInspector?.clearTab(tabId);
    return { cleared: true };
  });
  handleTrusted(IPC_CHANNELS.DEV_INSPECTOR_HAR, (_e, p) => {
    const { tabId } = validateIpcPayload(TabIdSchema, p);
    return devInspector ? devInspector.exportSanitizedHar(tabId) : { log: { version: '1.2', entries: [] } };
  });
  handleTrusted(IPC_CHANNELS.DEV_INSPECTOR_DOM, async (_e, p) => {
    if (!devInspector) throw new Error('DevInspector unavailable');
    const q = validateIpcPayload(DevInspectorDomQuerySchema, p);
    const tab = tabManager.getTab(q.tabId);
    if (!tab || tab.info.isPrivate) throw new Error('Tab unavailable or private');
    if (q.searchQuery) {
      return { matches: await devInspector.searchDomNodes(q.tabId, tab.view.webContents, q.searchQuery) };
    }
    return {
      node: await devInspector.inspectDomNode(q.tabId, tab.view.webContents, {
        selector: q.selector,
        backendNodeId: q.backendNodeId
      })
    };
  });
  handleTrusted(IPC_CHANNELS.DEV_INSPECTOR_HIGHLIGHT, async (_e, p) => {
    if (!devInspector) return { ok: false };
    const q = validateIpcPayload(DevInspectorDomQuerySchema, p);
    const tab = tabManager.getTab(q.tabId);
    if (!tab || tab.info.isPrivate) return { ok: false };
    await devInspector.highlightNode(q.tabId, tab.view.webContents, q.backendNodeId);
    return { ok: true };
  });
  handleTrusted(IPC_CHANNELS.DEV_INSPECTOR_PICK_START, async (_e, p, win) => {
    if (!devInspector) throw new Error('DevInspector unavailable');
    const { tabId } = validateIpcPayload(TabIdSchema, p);
    const tab = tabManager.getTab(tabId);
    if (!tab || tab.info.isPrivate) throw new Error('Tab unavailable or private');
    await devInspector.startDomPicker(tabId, tab.view.webContents, (node) => {
      if (!win.isDestroyed()) {
        win.webContents.send(IPC_CHANNELS.DEV_INSPECTOR_PICKED, { tabId, node });
      }
    });
    return { picking: true };
  });
  handleTrusted(IPC_CHANNELS.DEV_INSPECTOR_PICK_STOP, (_e, p) => {
    const { tabId } = validateIpcPayload(TabIdSchema, p);
    devInspector?.stopDomPicker(tabId);
    return { picking: false };
  });
  handleTrusted(IPC_CHANNELS.DEV_HTTP_REQUEST, async (_e, p) => {
    const req = validateIpcPayload(DevHttpRequestSchema, p);
    return apiWorkbench.executeRequest(req);
  });
  handleTrusted(IPC_CHANNELS.DEV_API_STATE_GET, () => apiWorkbench.getState());
  handleTrusted(IPC_CHANNELS.DEV_API_STATE_SAVE, (_e, p: {
    collections?: ApiCollection[];
    environments?: Record<string, Record<string, string>>;
    history?: ApiHistoryEntry[];
  }) => apiWorkbench.saveState(p ?? {}));
  handleTrusted(IPC_CHANNELS.DEV_API_SECRET_SET, (_e, p: { secretId: string; value: string }) => {
    if (!p?.secretId || typeof p.secretId !== 'string') throw new Error('Invalid secretId');
    vault.setApiSecret(p.secretId, String(p.value ?? ''));
    return { secretIds: vault.listApiSecretIds() };
  });
  handleTrusted(IPC_CHANNELS.DEV_API_SECRET_DELETE, (_e, p: { secretId: string }) => {
    if (!p?.secretId || typeof p.secretId !== 'string') throw new Error('Invalid secretId');
    vault.deleteApiSecret(p.secretId);
    return { secretIds: vault.listApiSecretIds() };
  });

  // --- History & Bookmarks (Profile-Scoped) ---
  handleTrusted(IPC_CHANNELS.HISTORY_LIST, (_e, p) => {
    const data = validateIpcPayload(HistoryListSchema, p ?? {});
    return browserRepo.searchHistory(
      data.query ?? '',
      data.limit ?? 150,
      data.sinceMs,
      getActiveScope(),
      data.offset ?? 0,
      data.domain
    );
  });
  handleTrusted(IPC_CHANNELS.HISTORY_DELETE, (_e, p: { id: string }) => {
    const data = validateIpcPayload(BookmarkFolderUpdateSchema.pick({ id: true }), p);
    return browserRepo.deleteHistoryItem(data.id, getActiveScope());
  });
  handleTrusted(IPC_CHANNELS.HISTORY_DELETE_BATCH, (_e, p) => {
    const data = validateIpcPayload(HistoryDeleteBatchSchema, p);
    const scope = getActiveScope();
    for (const id of data.ids) {
      browserRepo.deleteHistoryItem(id, scope);
    }
    return true;
  });
  handleTrusted(IPC_CHANNELS.HISTORY_CLEAR, () => browserRepo.clearHistory(undefined, getActiveScope()));
  handleTrusted(IPC_CHANNELS.HISTORY_CLEAR_RANGE, (_e, p) => {
    const parsed = validateIpcPayload(HistoryClearRangeSchema, p ?? {});
    const activeScope = getActiveScope();
    if (parsed.scope === 'both') {
      browserRepo.clearHistory(parsed.sinceMs, 'local');
      if (activeScope !== 'local') browserRepo.clearHistory(parsed.sinceMs, activeScope);
    } else if (parsed.scope === 'local') {
      browserRepo.clearHistory(parsed.sinceMs, 'local');
    } else if (parsed.scope === 'account') {
      if (activeScope !== 'local') browserRepo.clearHistory(parsed.sinceMs, activeScope);
    } else {
      browserRepo.clearHistory(parsed.sinceMs, activeScope);
    }
    return true;
  });
  handleTrusted(IPC_CHANNELS.HISTORY_TOP_SITES, () => {
    const activeScope = getActiveScope();
    const primary = browserRepo.getTopSites(8, activeScope);
    if (
      activeScope !== 'local' &&
      primary.length < 8 &&
      platformRepo.getSetting<boolean>('profile.includeLocalInSuggestions', false)
    ) {
      const seen = new Set(primary.map((h) => h.url));
      for (const localItem of browserRepo.getTopSites(8, 'local')) {
        if (!seen.has(localItem.url) && primary.length < 8) {
          primary.push(localItem);
        }
      }
    }
    return primary;
  });
  handleTrusted(IPC_CHANNELS.SEARCH_HISTORY_LOCAL_LIST, (_e, p: { query?: string; limit?: number }) =>
    browserRepo.listSearchHistory(p?.query ?? '', Math.min(200, Number(p?.limit ?? 50)), getActiveScope())
  );
  handleTrusted(IPC_CHANNELS.SEARCH_HISTORY_LOCAL_CLEAR, () =>
    browserRepo.clearSearchHistory(getActiveScope())
  );

  handleTrusted(IPC_CHANNELS.BOOKMARK_LIST, (_e, p: { query?: string }) =>
    browserRepo.listBookmarks(p?.query ?? '', getActiveScope())
  );
  handleTrusted(IPC_CHANNELS.BOOKMARK_ADD, (_e, p) => {
    const data = validateIpcPayload(BookmarkAddSchema, p);
    return browserRepo.addBookmark(data.url, data.title, data.folderId, null, getActiveScope());
  });
  handleTrusted(IPC_CHANNELS.BOOKMARK_UPDATE, (_e, p) => {
    const data = validateIpcPayload(BookmarkUpdateSchema, p);
    return browserRepo.updateBookmark(data.id, data, getActiveScope());
  });
  handleTrusted(IPC_CHANNELS.BOOKMARK_DELETE, (_e, p: { id: string }) => {
    const data = validateIpcPayload(BookmarkFolderUpdateSchema.pick({ id: true }), p);
    return browserRepo.deleteBookmark(data.id, getActiveScope());
  });
  handleTrusted(IPC_CHANNELS.BOOKMARK_REORDER, (_e, p) => {
    const data = validateIpcPayload(HistoryDeleteBatchSchema, { ids: (p as { orderedIds?: string[] })?.orderedIds ?? [] });
    browserRepo.reorderBookmarks(data.ids, getActiveScope());
    return true;
  });
  handleTrusted(IPC_CHANNELS.BOOKMARK_FOLDER_CREATE, (_e, p) => {
    const data = validateIpcPayload(BookmarkFolderCreateSchema, p);
    return browserRepo.createBookmarkFolder(data.name, data.parentId ?? null, getActiveScope());
  });
  handleTrusted(IPC_CHANNELS.BOOKMARK_FOLDER_UPDATE, (_e, p) => {
    const data = validateIpcPayload(BookmarkFolderUpdateSchema, p);
    return browserRepo.updateBookmarkFolder(data.id, { name: data.name, parentId: data.parentId }, getActiveScope());
  });
  handleTrusted(IPC_CHANNELS.BOOKMARK_FOLDER_DELETE, (_e, p: { id: string }) => {
    browserRepo.deleteBookmarkFolder(p.id, getActiveScope());
    return true;
  });
  handleTrusted(IPC_CHANNELS.BOOKMARK_EXPORT_HTML, async (_e, _p, win) => {
    const { bookmarks, folders } = browserRepo.listBookmarks('', getActiveScope());
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const folderMap = new Map(folders.map((f) => [f.id, f]));
    const lines = [
      '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
      '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
      '<TITLE>LAVRAY Bookmarks</TITLE>',
      '<H1>LAVRAY Bookmarks</H1>',
      '<DL><p>'
    ];
    for (const f of folders) {
      lines.push(`  <DT><H3>${esc(f.name)}</H3>\n  <DL><p>`);
      for (const bm of bookmarks.filter((b) => b.folderId === f.id)) {
        lines.push(`    <DT><A HREF="${esc(bm.url)}">${esc(bm.title)}</A>`);
      }
      lines.push('  </DL><p>');
    }
    for (const bm of bookmarks.filter((b) => !b.folderId || !folderMap.has(b.folderId))) {
      lines.push(`  <DT><A HREF="${esc(bm.url)}">${esc(bm.title)}</A>`);
    }
    lines.push('</DL><p>');
    const res = await dialog.showSaveDialog(win, {
      title: 'Export LAVRAY Bookmarks',
      defaultPath: 'lavray-bookmarks.html',
      filters: [{ name: 'HTML Bookmarks', extensions: ['html', 'htm'] }]
    });
    if (res.canceled || !res.filePath) return { exported: false, count: 0 };
    fs.writeFileSync(res.filePath, lines.join('\n'), 'utf-8');
    return { exported: true, count: bookmarks.length, filePath: res.filePath };
  });
  handleTrusted(IPC_CHANNELS.BOOKMARK_IMPORT_HTML, async (_e, _p, win) => {
    const res = await dialog.showOpenDialog(win, {
      title: 'Import Bookmarks HTML',
      properties: ['openFile'],
      filters: [{ name: 'HTML Bookmarks', extensions: ['html', 'htm'] }]
    });
    if (res.canceled || !res.filePaths[0]) return { imported: 0 };
    const html = fs.readFileSync(res.filePaths[0], 'utf-8');
    const scope = getActiveScope();
    const linkRe = /<A\s+[^>]*HREF="([^"]+)"[^>]*>([^<]*)<\/A>/gi;
    let imported = 0;
    let match: RegExpExecArray | null;
    while ((match = linkRe.exec(html)) !== null && imported < 5000) {
      const url = match[1].trim();
      const title = match[2].trim() || url;
      if (/^https?:\/\//i.test(url)) {
        browserRepo.addBookmark(url, title, null, null, scope);
        imported += 1;
      }
    }
    return { imported };
  });
  handleTrusted(IPC_CHANNELS.READING_LIST_LIST, () => browserRepo.listReadingList());
  handleTrusted(
    IPC_CHANNELS.READING_LIST_SAVE,
    (_e, p: { tabId?: string; url: string; title: string; siteName?: string | null; excerpt?: string | null; progress?: number }) => {
      if (p.tabId) {
        const tab = tabManager.getTab(p.tabId);
        if (tab?.info.isPrivate) {
          throw new Error('Private browsing pages are not saved to the persistent Reading List');
        }
      }
      return browserRepo.saveReadingListItem(p);
    }
  );
  handleTrusted(
    IPC_CHANNELS.READING_LIST_UPDATE,
    (_e, p: { id: string; status?: 'unread' | 'reading' | 'read'; progress?: number }) =>
      browserRepo.updateReadingListStatus(p.id, p)
  );
  handleTrusted(IPC_CHANNELS.READING_LIST_DELETE, (_e, p: { id: string }) =>
    browserRepo.deleteReadingListItem(p.id)
  );

  // --- Downloads & AdBlocker ---
  handleTrusted(IPC_CHANNELS.DOWNLOAD_LIST, () => downloadManager.listDownloads());
  handleTrusted(
    IPC_CHANNELS.DOWNLOAD_ACTION,
    (_e, p: { id: string; action: 'pause' | 'resume' | 'cancel' | 'open' | 'reveal' }) =>
      downloadManager.performAction(p.id, p.action)
  );
  handleTrusted(IPC_CHANNELS.ADBLOCK_STATS, () => adBlocker.getStats());
  handleTrusted(IPC_CHANNELS.ADBLOCK_TOGGLE_GLOBAL, (_e, p: { enabled: boolean }) => {
    adBlocker.setGlobalEnabled(Boolean(p.enabled));
    return adBlocker.getStats();
  });
  handleTrusted(IPC_CHANNELS.ADBLOCK_TOGGLE_DOMAIN, (_e, p: { domain: string; allow: boolean }) => {
    adBlocker.toggleDomainAllowlist(p.domain, Boolean(p.allow));
    return adBlocker.getStats();
  });
  handleTrusted(IPC_CHANNELS.ADBLOCK_TOGGLE_TEMP_DOMAIN, (_e, p: { domain: string; disabled: boolean }) => {
    adBlocker.toggleTemporaryDisable(p.domain, Boolean(p.disabled));
    return adBlocker.getStats();
  });
  handleTrusted(IPC_CHANNELS.ADBLOCK_TOGGLE_COSMETIC, (_e, p: { enabled: boolean }) => {
    adBlocker.cosmetic.setEnabled(Boolean(p.enabled));
    return adBlocker.getStats();
  });
  handleTrusted(IPC_CHANNELS.ADBLOCK_TOGGLE_COSMETIC_DOMAIN, (_e, p: { domain: string; disabled: boolean }) => {
    adBlocker.cosmetic.toggleDomainDisabled(p.domain, Boolean(p.disabled));
    return adBlocker.getStats();
  });
  handleTrusted(IPC_CHANNELS.ADBLOCK_ADD_RULE, (_e, p: { rule: string }) => {
    const added = adBlocker.addUserFilterRule(p.rule);
    return { added, stats: adBlocker.getStats() };
  });
  handleTrusted(IPC_CHANNELS.ADBLOCK_REMOVE_RULE, (_e, p: { rule: string }) => {
    adBlocker.removeUserFilterRule(p.rule);
    return adBlocker.getStats();
  });
  handleTrusted(IPC_CHANNELS.ADBLOCK_UPDATE_LISTS, async () => {
    await adBlocker.updateFilterLists();
    return adBlocker.getStats();
  });
  handleTrusted(IPC_CHANNELS.ADBLOCK_TOGGLE_LIST, (_e, p: { listId: string; enabled: boolean }) => {
    adBlocker.toggleFilterList(p.listId, Boolean(p.enabled));
    return adBlocker.getStats();
  });
  handleTrusted(IPC_CHANNELS.ADBLOCK_REPORT_BROKEN, (_e, p: { url: string; reason?: string }) => {
    adBlocker.reportBrokenSite(p.url, p.reason);
    return adBlocker.getStats();
  });

  handleTrusted(IPC_CHANNELS.SECURITY_ANALYZE_TRUST, async (_e, p: { tabId: string }) => {
    const tab = tabManager.getTab(p.tabId);
    if (!tab) return analyzePageTrust('');
    const wc = tabManager.getWebContents(p.tabId);
    let pageSignals: {
      hasPasswordField?: boolean;
      hasExternalFormAction?: boolean;
      externalFormHost?: string;
    } = {};
    if (wc && !wc.isDestroyed() && tab.info.url.startsWith('http')) {
      try {
        pageSignals = await wc.executeJavaScript(`
          (() => {
            const pw = document.querySelector('input[type="password"]');
            let hasExternalFormAction = false;
            let externalFormHost = '';
            if (pw && pw.form && pw.form.action) {
              try {
                const actionHost = new URL(pw.form.action, location.href).hostname.toLowerCase();
                if (actionHost && actionHost !== location.hostname.toLowerCase()) {
                  hasExternalFormAction = true;
                  externalFormHost = actionHost;
                }
              } catch {}
            }
            return { hasPasswordField: Boolean(pw), hasExternalFormAction, externalFormHost };
          })()
        `);
      } catch {
        // non-fatal
      }
    }
    return analyzePageTrust(tab.info.url, pageSignals);
  });

  // --- Agent ---
  const attachmentService = new AttachmentService(agentRepo);

  handleTrusted(IPC_CHANNELS.AGENT_LIST_CONVERSATIONS, () => agentRepo.listConversations());
  handleTrusted(
    IPC_CHANNELS.AGENT_SEARCH_CONVERSATIONS,
    (_e, p: { query?: string; limit?: number; offset?: number }) =>
      agentRepo.searchConversations(p?.query || '', p?.limit ?? 20, p?.offset ?? 0)
  );
  handleTrusted(IPC_CHANNELS.AGENT_CREATE_CONVERSATION, (_e, p: { title?: string }) =>
    agentRepo.createConversation(p?.title || 'New Conversation')
  );
  handleTrusted(
    IPC_CHANNELS.AGENT_RENAME_CONVERSATION,
    (_e, p: { conversationId: string; title: string }) => {
      const ok = agentRepo.updateConversationTitle(p.conversationId, p.title, { lock: true, force: true });
      return ok ? agentRepo.getConversation(p.conversationId) : null;
    }
  );
  handleTrusted(
    IPC_CHANNELS.AGENT_SET_CONVERSATION_MODE,
    (_e, p: { conversationId: string; mode: 'ask' | 'agent' }) => {
      agentRepo.updateConversationMode(p.conversationId, p.mode);
      return true;
    }
  );
  handleTrusted(IPC_CHANNELS.AGENT_GET_MESSAGES, (_e, p: { conversationId: string }) =>
    agentRepo.getMessages(p.conversationId)
  );
  handleTrusted(IPC_CHANNELS.AGENT_CLEAR_CONVERSATION, (_e, p: { conversationId: string }) =>
    agentRepo.clearConversation(p.conversationId)
  );
  handleTrusted(IPC_CHANNELS.AGENT_ATTACHMENTS_LIST, (_e, p: { conversationId: string }) =>
    attachmentService.listForConversation(p.conversationId)
  );
  handleTrusted(
    IPC_CHANNELS.AGENT_ATTACHMENTS_PICK,
    async (e, p: { conversationId: string; kind: 'image' | 'file' | 'folder' }) => {
      const win = BrowserWindow.fromWebContents(e.sender) ?? undefined;
      const isFolder = p.kind === 'folder';
      const isImage = p.kind === 'image';
      const dialogOpts: Electron.OpenDialogOptions = {
        title: isFolder ? 'Select Folder for HAYA' : isImage ? 'Select Images for HAYA' : 'Select Files for HAYA',
        properties: isFolder ? ['openDirectory'] : ['openFile', 'multiSelections'],
        filters: isImage
          ? [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
          : isFolder
          ? undefined
          : [
              {
                name: 'Documents, Code & Data',
                extensions: [
                  'pdf', 'txt', 'md', 'json', 'csv', 'tsv', 'ts', 'tsx', 'js', 'jsx',
                  'py', 'go', 'rs', 'java', 'html', 'css', 'yaml', 'yml', 'sql', 'log'
                ]
              },
              { name: 'All Files', extensions: ['*'] }
            ]
      };
      const res = win
        ? await dialog.showOpenDialog(win, dialogOpts)
        : await dialog.showOpenDialog(dialogOpts);
      if (res.canceled || res.filePaths.length === 0) {
        return { added: [], errors: [] };
      }
      return attachmentService.ingestPaths(p.conversationId, res.filePaths);
    }
  );
  handleTrusted(
    IPC_CHANNELS.AGENT_ATTACHMENTS_INGEST_PATHS,
    (_e, p: { conversationId: string; paths: string[] }) =>
      attachmentService.ingestPaths(p.conversationId, Array.isArray(p?.paths) ? p.paths : [])
  );
  handleTrusted(
    IPC_CHANNELS.AGENT_ATTACHMENTS_INGEST_BUFFER,
    (_e, p: { conversationId: string; name: string; mimeType: string; dataBase64: string }) =>
      attachmentService.ingestBuffer(p.conversationId, p)
  );
  handleTrusted(
    IPC_CHANNELS.AGENT_ATTACHMENTS_REMOVE,
    (_e, p: { conversationId: string; attachmentId: string }) =>
      attachmentService.remove(p.attachmentId, p.conversationId)
  );
  handleTrusted(IPC_CHANNELS.AGENT_START_RUN, (_e, p) => {
    const data = validateIpcPayload(AgentStartRunSchema, p);
    return orchestrator.startRun(data);
  });
  handleTrusted(IPC_CHANNELS.AGENT_PAUSE_RUN, (_e, p: { runId: string }) => orchestrator.pauseRun(p.runId));
  handleTrusted(IPC_CHANNELS.AGENT_RESUME_RUN, (_e, p: { runId: string }) => orchestrator.resumeRun(p.runId));
  handleTrusted(IPC_CHANNELS.AGENT_STOP_RUN, (_e, p: { runId: string }) => orchestrator.stopRun(p.runId));
  handleTrusted(IPC_CHANNELS.AGENT_TAKEOVER, (_e, p: { runId: string }) => {
    return orchestrator.pauseRun(p.runId, 'user_takeover', 'User took manual control of browser.');
  });
  handleTrusted(IPC_CHANNELS.AGENT_SET_MODE, (_e, p: { runId: string; mode: 'ask' | 'agent' }) =>
    orchestrator.setMode(p.runId, p.mode)
  );
  handleTrusted(IPC_CHANNELS.AGENT_LIST_RUNS, () => agentRepo.listRuns(80));
  handleTrusted(IPC_CHANNELS.AGENT_GET_RUN, (_e, p: { runId: string }) => agentRepo.getRun(p.runId));
  handleTrusted(IPC_CHANNELS.AGENT_READ_SCREENSHOT, (_e, p: { filePath: string }) => {
    const resolved = path.resolve(String(p.filePath || ''));
    const root = path.resolve(screenshotsDir);
    if (!resolved.startsWith(root + path.sep) || !fs.existsSync(resolved)) return null;
    const b64 = fs.readFileSync(resolved).toString('base64');
    return `data:image/png;base64,${b64}`;
  });
  handleTrusted(IPC_CHANNELS.AGENT_CONFIRMATION_RESPOND, (_e, p) => {
    const resp = validateIpcPayload(ConfirmationRespondSchema, p);
    const bridge = confirmationBridges.get(resp.requestId);
    if (bridge) {
      confirmationBridges.delete(resp.requestId);
      bridge(resp);
    }
    permissionGate.resolveConfirmation(resp);
    return true;
  });
  handleTrusted(IPC_CHANNELS.AGENT_HITL_RESUME, (_e, p: { runId: string }) => orchestrator.resumeRun(p.runId));

  // --- Safety & Audit ---
  handleTrusted(IPC_CHANNELS.KILL_SWITCH_TRIGGER, async () => {
    await killSwitch.trigger('Emergency stop triggered from UI');
    auditLogger.log({
      category: 'kill_switch',
      action: 'emergency_stop',
      actor: 'user',
      details: {}
    });
    return true;
  });
  handleTrusted(IPC_CHANNELS.DOMAIN_RULES_LIST, () => permissionGate.listDomainRules());
  handleTrusted(IPC_CHANNELS.DOMAIN_RULES_SET, (_e, p) => {
    const data = validateIpcPayload(DomainRuleSetSchema, p);
    return permissionGate.setDomainRule(data.domain, data.mode, data.expiresAt);
  });
  handleTrusted(IPC_CHANNELS.DOMAIN_RULES_DELETE, (_e, p: { id: string }) =>
    permissionGate.deleteDomainRule(p.id)
  );
  handleTrusted(IPC_CHANNELS.AUDIT_LIST, (_e, p: { query?: string; category?: string }) =>
    auditLogger.list(p?.query ?? '', p?.category, 250)
  );
  handleTrusted(IPC_CHANNELS.AUDIT_DELETE, (_e, p: { id?: string }) => auditLogger.delete(p?.id));
  handleTrusted(IPC_CHANNELS.AUDIT_EXPORT, () => auditLogger.exportJson());

  // --- Skills, Memory, Extraction, Scheduler ---
  handleTrusted(IPC_CHANNELS.SKILL_LIST, () => platformRepo.listSkills());
  handleTrusted(
    IPC_CHANNELS.SKILL_RECORD_FROM_RUN,
    (_e, p: { runId: string; name?: string; description?: string }) => {
      const run = agentRepo.getRun(p.runId);
      if (!run) throw new Error('Run not found');
      return skillRecorder.recordFromRun(run, { name: p.name, description: p.description });
    }
  );
  handleTrusted(IPC_CHANNELS.SKILL_SAVE, (_e, p: { skill: Skill }) => platformRepo.saveSkill(p.skill));
  handleTrusted(IPC_CHANNELS.SKILL_DELETE, (_e, p: { id: string }) => platformRepo.deleteSkill(p.id));
  handleTrusted(IPC_CHANNELS.SKILL_DUPLICATE, (_e, p: { id: string }) => {
    const src = platformRepo.getSkill(p.id);
    if (!src) throw new Error('Skill not found');
    const now = Date.now();
    return platformRepo.saveSkill({
      ...src,
      id: randomUUID(),
      name: `${src.name} (Copy)`,
      version: 1,
      createdAt: now,
      updatedAt: now,
      executionCount: 0,
      successCount: 0,
      lastExecutedAt: null
    });
  });
  handleTrusted(
    IPC_CHANNELS.SKILL_RUN,
    async (_e, p: { skillId: string; params: Record<string, unknown>; tabId?: string | null }) => {
      const skill = platformRepo.getSkill(p.skillId);
      if (!skill) throw new Error('Skill not found');
      const targetTabId = p.tabId || tabManager.getAllTabs()[0]?.id || '';
      return skillRunner.runSkill({
        skill,
        args: p.params ?? {},
        mode: 'agent',
        createContext: (runId) => {
          const ctx = {
            runId,
            tabId: targetTabId,
            mode: 'agent' as const,
            isPrivate: Boolean(tabManager.getTab(targetTabId)?.info.isPrivate),
            experimentalScriptingEnabled: false,
            tabManager,
            browserRepo,
            cdp,
            resolver,
            perception,
            lastPerception: null as import('@shared/types').PagePerception | null,
            updateLastPerception: (next: import('@shared/types').PagePerception) => {
              ctx.lastPerception = next;
            },
            setActiveTabId: (id: string) => {
              ctx.tabId = id;
            }
          };
          return ctx;
        }
      });
    }
  );
  handleTrusted(IPC_CHANNELS.SKILL_IMPORT, (_e, p: { json: string }) => skillRecorder.importSkillJson(p.json));
  handleTrusted(IPC_CHANNELS.SKILL_EXPORT, (_e, p: { skillId: string }) => skillRecorder.exportSkillJson(p.skillId));
  handleTrusted(IPC_CHANNELS.SKILL_EXECUTIONS, (_e, p: { skillId: string }) =>
    platformRepo.listSkillExecutions(p.skillId)
  );

  handleTrusted(IPC_CHANNELS.MEMORY_LIST, (_e, p: { category?: MemoryCategory }) =>
    memoryService.list(p?.category)
  );
  handleTrusted(IPC_CHANNELS.MEMORY_SEARCH, (_e, p: { query: string }) =>
    memoryService.retrieveRelevant(p.query, null, 20)
  );
  handleTrusted(
    IPC_CHANNELS.MEMORY_SAVE,
    (_e, p: { id?: string; category: MemoryCategory; domain?: string | null; title: string; content: string; confidence?: number }) =>
      memoryService.save({ ...p, source: 'user' })
  );
  handleTrusted(IPC_CHANNELS.MEMORY_DELETE, (_e, p: { id: string }) => memoryService.delete(p.id));
  handleTrusted(IPC_CHANNELS.MEMORY_CLEAR, () => memoryService.clear());
  handleTrusted(IPC_CHANNELS.MEMORY_EXPORT, () => memoryService.exportJson());

  handleTrusted(
    IPC_CHANNELS.EXTRACT_STRUCTURED,
    async (_e, p: { tabId: string; schemaJson: string; instructions: string }) => {
      const wc = tabManager.getWebContents(p.tabId);
      if (!wc) throw new Error('No active tab found');
      const perc = await perception.capture(p.tabId, wc, { includeAxTree: false });
      const schema = JSON.parse(p.schemaJson) as Record<string, unknown>;
      const model = getConfiguredModel();
      return extractionEngine.extract({
        url: perc.url,
        pageTitle: perc.title,
        pageText: perc.mainText,
        tablesSummary: perc.tablesSummary,
        schema,
        instructions: p.instructions,
        model
      });
    }
  );
  handleTrusted(IPC_CHANNELS.EXTRACT_EXPORT_CSV, (_e, p: { records: Array<Record<string, unknown>> }) =>
    extractionEngine.toCsv(p.records || [])
  );

  handleTrusted(IPC_CHANNELS.SCHEDULER_LIST, () => scheduler.listJobs());
  handleTrusted(IPC_CHANNELS.SCHEDULER_SAVE, (_e, p) => scheduler.saveJob(p as Parameters<typeof scheduler.saveJob>[0]));
  handleTrusted(IPC_CHANNELS.SCHEDULER_DELETE, (_e, p: { id: string }) => scheduler.deleteJob(p.id));
  handleTrusted(IPC_CHANNELS.SCHEDULER_TOGGLE, (_e, p: { id: string; enabled?: boolean; paused?: boolean }) =>
    scheduler.toggleJob(p.id, p)
  );
  handleTrusted(IPC_CHANNELS.SCHEDULER_RUN_NOW, async (_e, p: { id: string }) => {
    const job = scheduler.listJobs().find((j) => j.id === p.id);
    if (!job) throw new Error('Scheduled job not found');
    return scheduler.executeJob(job);
  });

  // --- Stats, MCP, Settings ---
  handleTrusted(IPC_CHANNELS.STATS_SUMMARY, () => agentRepo.getCostSummary());
  handleTrusted(IPC_CHANNELS.MCP_STATUS, () => mcpServer.getStatus());
  handleTrusted(IPC_CHANNELS.MCP_CONFIGURE, (_e, p: Partial<McpConfig>) => mcpServer.configure(p));
  handleTrusted(IPC_CHANNELS.MCP_ROTATE_TOKEN, () => {
    vault.rotateMcpToken();
    auditLogger.log({ category: 'mcp', action: 'mcp_token_rotated', actor: 'user', details: {} });
    return mcpServer.getStatus();
  });
  handleTrusted(IPC_CHANNELS.MCP_GET_TOKEN, () => vault.getOrCreateMcpToken());

  const getConfiguredModel = (): string => {
    const raw =
      platformRepo.getSetting<string>('agent.selfHostedModel', 'qwen2.5:3b') ||
      platformRepo.getSetting<string>('agent.defaultModel', 'qwen2.5:3b');
    return /^(gemini|mock)/i.test(raw.trim()) ? 'qwen2.5:3b' : raw.trim();
  };

  const getSettings = (): AppSettings => {
    const model = getConfiguredModel();
    return {
      theme: platformRepo.getSetting('ui.theme', 'light'),
      adaptiveThemePalette: platformRepo.getSetting('ui.adaptiveThemePalette', null),
      liquidGlassPreset: platformRepo.getSetting<LiquidGlassPreset>('ui.liquidGlassPreset', 'extreme'),
      liquidGlassIntensity: platformRepo.getSetting<number>('ui.liquidGlassIntensity', 100),
      searchEngine: platformRepo.getSetting('browser.searchEngine', 'lavray'),
      autoIndexVisitedPages: platformRepo.getSetting('browser.autoIndexVisitedPages', true),
      searxngEndpointUrl: platformRepo.getSetting('search.searxngEndpointUrl', ''),
      homeUrl: platformRepo.getSetting('browser.homeUrl', 'lavray://newtab'),
      downloadDir: downloadManager.getDownloadDir(),
      verticalTabs: platformRepo.getSetting('ui.verticalTabs', false),
      adBlockEnabled: adBlocker.getStats().globalEnabled,
      restoreSessionOnStart: platformRepo.getSetting('browser.restoreSessionOnStart', true),
      retainScreenshots: platformRepo.getSetting('agent.retainScreenshots', true),
      screenshotRetentionDays: platformRepo.getSetting('agent.screenshotRetentionDays', 14),
      experimentalScriptingEnabled: platformRepo.getSetting('security.experimentalScriptingEnabled', false),
      proactiveAssistanceEnabled: platformRepo.getSetting('agent.proactiveAssistanceEnabled', false),
      voiceSpokenResponsesEnabled: platformRepo.getSetting('agent.voiceSpokenResponsesEnabled', false),
      telemetryEnabled: platformRepo.getSetting('privacy.telemetryEnabled', false),
      activeProfileId: platformRepo.getSetting('memory.activeProfileId', 'default'),
      defaultProvider: 'self_hosted',
      defaultModel: model,
      customEndpointUrl: platformRepo.getSetting('agent.customEndpointUrl', ''),
      selfHostedEndpointUrl: platformRepo.getSetting('agent.selfHostedEndpointUrl', 'http://127.0.0.1:11434/v1'),
      selfHostedModel: model,
      hasGeminiApiKey: Boolean(vault.getGeminiApiKey()),
      hasSelfHostedApiKey: Boolean(vault.getCustomApiKey()),
      hasBraveSearchApiKey: Boolean(vault.getBraveSearchApiKey()),
      cloudModeEnabled: platformRepo.getSetting('cloud.enabled', false),
      cloudEndpointUrl: platformRepo.getSetting('cloud.endpointUrl', 'http://127.0.0.1:48080'),
      cloudConsent: {
        ...DEFAULT_CLOUD_CONSENT,
        ...platformRepo.getSetting('cloud.consent', DEFAULT_CLOUD_CONSENT)
      },
      includeLocalInSuggestions: platformRepo.getSetting('profile.includeLocalInSuggestions', false),
      localProfileName: platformRepo.getSetting<string | null>('profile.localName', null),
      localProfileAvatarUrl: platformRepo.getSetting<string | null>('profile.localAvatarUrl', null),
      ...(searchBackgroundService
        ? (() => {
            const bgState = searchBackgroundService.getResolvedState();
            return {
              searchBackground: bgState.settings,
              searchBackgroundUrl: bgState.assetUrl,
              searchBackgroundMissing: bgState.missing
            };
          })()
        : {}),
      newTabWidgets: (() => {
        const saved = platformRepo.getSetting<Partial<NewTabWidgetSettings>>('ui.newTabWidgets', {});
        return {
          ...DEFAULT_NEW_TAB_WIDGETS,
          ...saved,
          shortcuts: Array.isArray(saved.shortcuts) ? saved.shortcuts : DEFAULT_NEW_TAB_WIDGETS.shortcuts
        };
      })(),
      budgets: platformRepo.getSetting('agent.budgets', DEFAULT_BUDGETS),
      mcp: platformRepo.getSetting('mcp.config', DEFAULT_MCP_CONFIG)
    };
  };

  handleTrusted(IPC_CHANNELS.SETTINGS_GET, () => getSettings());
  handleTrusted(IPC_CHANNELS.SETTINGS_UPDATE, async (_e, patch: Partial<AppSettings>) => {
    if (patch.theme !== undefined) platformRepo.setSetting('ui.theme', patch.theme);
    if (patch.adaptiveThemePalette !== undefined)
      platformRepo.setSetting('ui.adaptiveThemePalette', patch.adaptiveThemePalette);
    if (patch.liquidGlassPreset !== undefined)
      platformRepo.setSetting('ui.liquidGlassPreset', patch.liquidGlassPreset);
    if (patch.liquidGlassIntensity !== undefined)
      platformRepo.setSetting(
        'ui.liquidGlassIntensity',
        Math.max(0, Math.min(100, Math.round(patch.liquidGlassIntensity)))
      );
    if (patch.searchEngine !== undefined) platformRepo.setSetting('browser.searchEngine', patch.searchEngine);
    if (patch.autoIndexVisitedPages !== undefined)
      platformRepo.setSetting('browser.autoIndexVisitedPages', patch.autoIndexVisitedPages);
    if (patch.searxngEndpointUrl !== undefined)
      platformRepo.setSetting('search.searxngEndpointUrl', patch.searxngEndpointUrl);
    if (patch.homeUrl !== undefined) platformRepo.setSetting('browser.homeUrl', patch.homeUrl);
    if (patch.downloadDir !== undefined) platformRepo.setSetting('browser.downloadDir', patch.downloadDir);
    if (patch.verticalTabs !== undefined) platformRepo.setSetting('ui.verticalTabs', patch.verticalTabs);
    if (patch.newTabWidgets !== undefined) {
      const current = {
        ...DEFAULT_NEW_TAB_WIDGETS,
        ...platformRepo.getSetting<Partial<NewTabWidgetSettings>>('ui.newTabWidgets', {})
      };
      const nextShortcuts = Array.isArray(patch.newTabWidgets.shortcuts)
        ? patch.newTabWidgets.shortcuts
            .slice(0, 12)
            .filter(
              (s): s is { id: string; title: string; url: string } =>
                Boolean(
                  s &&
                    typeof s.id === 'string' &&
                    typeof s.title === 'string' &&
                    typeof s.url === 'string' &&
                    /^(https?:|lavray:)/i.test(s.url.trim())
                )
            )
            .map((s) => ({
              id: s.id.slice(0, 64),
              title: s.title.trim().slice(0, 48) || s.url.trim(),
              url: s.url.trim().slice(0, 512)
            }))
        : current.shortcuts;
      platformRepo.setSetting('ui.newTabWidgets', {
        showFrequentlyVisited:
          typeof patch.newTabWidgets.showFrequentlyVisited === 'boolean'
            ? patch.newTabWidgets.showFrequentlyVisited
            : current.showFrequentlyVisited,
        showWorkspaces:
          typeof patch.newTabWidgets.showWorkspaces === 'boolean'
            ? patch.newTabWidgets.showWorkspaces
            : current.showWorkspaces,
        showAdTrackerStats:
          typeof patch.newTabWidgets.showAdTrackerStats === 'boolean'
            ? patch.newTabWidgets.showAdTrackerStats
            : current.showAdTrackerStats,
        showShortcuts:
          typeof patch.newTabWidgets.showShortcuts === 'boolean'
            ? patch.newTabWidgets.showShortcuts
            : current.showShortcuts,
        shortcuts: nextShortcuts
      });
    }
    if (patch.adBlockEnabled !== undefined) adBlocker.setGlobalEnabled(patch.adBlockEnabled);
    if (patch.restoreSessionOnStart !== undefined)
      platformRepo.setSetting('browser.restoreSessionOnStart', patch.restoreSessionOnStart);
    if (patch.retainScreenshots !== undefined)
      platformRepo.setSetting('agent.retainScreenshots', patch.retainScreenshots);
    if (patch.screenshotRetentionDays !== undefined)
      platformRepo.setSetting('agent.screenshotRetentionDays', patch.screenshotRetentionDays);
    if (patch.experimentalScriptingEnabled !== undefined)
      platformRepo.setSetting('security.experimentalScriptingEnabled', patch.experimentalScriptingEnabled);
    if (patch.proactiveAssistanceEnabled !== undefined)
      platformRepo.setSetting('agent.proactiveAssistanceEnabled', patch.proactiveAssistanceEnabled);
    if (patch.voiceSpokenResponsesEnabled !== undefined)
      platformRepo.setSetting('agent.voiceSpokenResponsesEnabled', patch.voiceSpokenResponsesEnabled);
    if (patch.telemetryEnabled !== undefined)
      platformRepo.setSetting('privacy.telemetryEnabled', patch.telemetryEnabled);
    if (patch.localProfileName !== undefined)
      platformRepo.setSetting('profile.localName', patch.localProfileName);
    if (patch.localProfileAvatarUrl !== undefined)
      platformRepo.setSetting('profile.localAvatarUrl', patch.localProfileAvatarUrl);
    if (patch.activeProfileId !== undefined)
      platformRepo.setSetting('memory.activeProfileId', patch.activeProfileId);
    if (patch.theme !== undefined || patch.adaptiveThemePalette !== undefined || patch.newTabWidgets !== undefined) {
      void cloudClient?.syncPreferencesIfLoggedIn();
    }
    platformRepo.setSetting('agent.defaultProvider', 'self_hosted');
    if (patch.selfHostedModel !== undefined) {
      const m = patch.selfHostedModel.trim() || 'qwen2.5:3b';
      platformRepo.setSetting('agent.selfHostedModel', m);
      platformRepo.setSetting('agent.defaultModel', m);
    } else if (patch.defaultModel !== undefined && !/^(gemini|mock)/i.test(patch.defaultModel)) {
      platformRepo.setSetting('agent.defaultModel', patch.defaultModel.trim());
      platformRepo.setSetting('agent.selfHostedModel', patch.defaultModel.trim());
    }
    if (patch.customEndpointUrl !== undefined)
      platformRepo.setSetting('agent.customEndpointUrl', patch.customEndpointUrl);
    if (patch.selfHostedEndpointUrl !== undefined)
      platformRepo.setSetting('agent.selfHostedEndpointUrl', patch.selfHostedEndpointUrl);
    if (patch.cloudModeEnabled !== undefined)
      platformRepo.setSetting('cloud.enabled', patch.cloudModeEnabled);
    if (patch.includeLocalInSuggestions !== undefined) {
      platformRepo.setSetting('profile.includeLocalInSuggestions', Boolean(patch.includeLocalInSuggestions));
      void profileDataService?.notifyContextChanged();
    }
    if (patch.cloudEndpointUrl !== undefined)
      platformRepo.setSetting('cloud.endpointUrl', patch.cloudEndpointUrl);
    if (patch.cloudConsent !== undefined)
      platformRepo.setSetting('cloud.consent', patch.cloudConsent);
    if (patch.budgets !== undefined) platformRepo.setSetting('agent.budgets', patch.budgets);
    if (patch.mcp !== undefined) await mcpServer.configure(patch.mcp);
    const updated = getSettings();
    windowManager.broadcast(IPC_CHANNELS.SETTINGS_CHANGED, updated);
    return updated;
  });

  // --- Search / New Tab Background Customization ---
  handleTrusted(IPC_CHANNELS.SEARCH_BG_PICK, async (e) => {
    if (!searchBackgroundService) throw new Error('Search background service unavailable');
    const win = BrowserWindow.fromWebContents(e.sender) ?? BrowserWindow.getFocusedWindow();
    const res = await dialog.showOpenDialog(win!, {
      title: 'Choose Search Background Image',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'] }]
    });
    if (res.canceled || res.filePaths.length === 0) {
      return null;
    }
    return searchBackgroundService.validateAndStageFile(res.filePaths[0]);
  });

  handleTrusted(IPC_CHANNELS.SEARCH_BG_APPLY, (_e, payload) => {
    if (!searchBackgroundService) throw new Error('Search background service unavailable');
    const data = validateIpcPayload(SearchBackgroundApplySchema, payload);
    const bgState = searchBackgroundService.applyStagedImage(data.stageId, {
      position: data.position,
      dimming: data.dimming,
      blurPx: data.blurPx,
      enabled: data.enabled
    });
    const adaptivePalette = extractAdaptivePaletteFromAsset(
      bgState.settings.assetId
        ? searchBackgroundService.resolveSafeAssetPath('bg', bgState.settings.assetId)?.filePath ?? null
        : null
    );
    if (adaptivePalette) {
      platformRepo.setSetting('ui.theme', 'adaptive');
      platformRepo.setSetting('ui.adaptiveThemePalette', adaptivePalette);
    }
    const updated = getSettings();
    windowManager.broadcast(IPC_CHANNELS.SETTINGS_CHANGED, updated);
    void cloudClient?.syncPreferencesIfLoggedIn();
    return updated;
  });

  handleTrusted(IPC_CHANNELS.SEARCH_BG_DISCARD_STAGE, (_e, payload) => {
    if (!searchBackgroundService) return true;
    const data = validateIpcPayload(SearchBackgroundStageSchema, payload);
    searchBackgroundService.discardStagedFile(data.stageId);
    return true;
  });

  handleTrusted(IPC_CHANNELS.SEARCH_BG_UPDATE_OPTIONS, (_e, payload) => {
    if (!searchBackgroundService) throw new Error('Search background service unavailable');
    const data = validateIpcPayload(SearchBackgroundOptionsSchema, payload);
    searchBackgroundService.updateOptions(data);
    const updated = getSettings();
    windowManager.broadcast(IPC_CHANNELS.SETTINGS_CHANGED, updated);
    void cloudClient?.syncPreferencesIfLoggedIn();
    return updated;
  });

  handleTrusted(IPC_CHANNELS.SEARCH_BG_RESET, () => {
    if (!searchBackgroundService) throw new Error('Search background service unavailable');
    searchBackgroundService.resetToDefault();
    if (platformRepo.getSetting<string>('ui.theme', 'light') === 'adaptive') {
      platformRepo.setSetting('ui.theme', 'light');
      platformRepo.setSetting('ui.adaptiveThemePalette', null);
    }
    const updated = getSettings();
    windowManager.broadcast(IPC_CHANNELS.SETTINGS_CHANGED, updated);
    void cloudClient?.syncPreferencesIfLoggedIn();
    return updated;
  });

  handleTrusted(IPC_CHANNELS.SETTINGS_SET_API_KEY, (_e, p) => {
    const data = validateIpcPayload(SettingsSetApiKeySchema, p);
    if (data.provider === 'brave_search') {
      vault.setBraveSearchApiKey(data.apiKey);
    } else if (data.provider === 'gemini') {
      vault.setGeminiApiKey(data.apiKey);
    } else if (data.provider === 'claude') {
      vault.setAnthropicApiKey(data.apiKey);
    } else if (data.provider === 'codex') {
      vault.setOpenAiCodexApiKey(data.apiKey);
    } else {
      vault.setCustomApiKey(data.apiKey);
    }
    auditLogger.log({
      category: 'security',
      action: 'api_key_updated',
      actor: 'user',
      details: { provider: data.provider }
    });
    return getSettings();
  });

  handleTrusted(IPC_CHANNELS.SETTINGS_CLEAR_EXTERNAL_KEY, (_e, p) => {
    const data = validateIpcPayload(ClearExternalKeySchema, p);
    if (data.provider === 'claude') vault.clearAnthropicApiKey();
    else if (data.provider === 'codex') vault.clearOpenAiCodexApiKey();
    else if (data.provider === 'gemini') vault.clearGeminiApiKey();
    else vault.clearCustomApiKey();
    auditLogger.log({
      category: 'security',
      action: 'api_key_cleared',
      actor: 'user',
      details: { provider: data.provider }
    });
    return {
      hasClaudeKey: Boolean(vault.getAnthropicApiKey()),
      hasCodexKey: Boolean(vault.getOpenAiCodexApiKey()),
      hasGeminiKey: Boolean(vault.getGeminiApiKey()),
      hasSelfHostedKey: Boolean(vault.getCustomApiKey())
    };
  });

  handleTrusted(IPC_CHANNELS.SETTINGS_EXTERNAL_KEYS_STATUS, () => ({
    hasClaudeKey: Boolean(vault.getAnthropicApiKey()),
    hasCodexKey: Boolean(vault.getOpenAiCodexApiKey()),
    hasGeminiKey: Boolean(vault.getGeminiApiKey()),
    hasSelfHostedKey: Boolean(vault.getCustomApiKey())
  }));

  handleTrusted(IPC_CHANNELS.MCP_CLIENT_CONFIGS, (_e, p) => {
    const data = validateIpcPayload(McpClientConfigsRequestSchema, p ?? {});
    const cfg = mcpServer.getConfig();
    const tokenPlaceholder = data.includeToken ? vault.getOrCreateMcpToken() : undefined;
    return buildMcpClientConfigs({
      port: cfg.port,
      slimMode: data.slimMode,
      fullTools: cfg.allowedTools,
      tokenPlaceholder
    });
  });

  handleTrusted(IPC_CHANNELS.FAST_FETCH, async (_e, p) => {
    if (!fastFetchEngine) {
      throw new Error('FastFetch engine unavailable.');
    }
    const data = validateIpcPayload(FastFetchRequestSchema, p);
    return fastFetchEngine.fetch(data.url, {
      skipCache: data.skipCache,
      timeoutMs: data.timeoutMs
    });
  });

  handleTrusted(IPC_CHANNELS.FAST_FETCH_PREFETCH, async (_e, p) => {
    if (!fastFetchEngine) return;
    const data = validateIpcPayload(FastFetchRequestSchema, p);
    await fastFetchEngine.prefetch(data.url, { timeoutMs: data.timeoutMs });
  });

  handleTrusted(IPC_CHANNELS.SETTINGS_CLEAR_API_KEY, () => {
    vault.clearGeminiApiKey();
    return getSettings();
  });

  handleTrusted(IPC_CHANNELS.SETTINGS_PROVIDER_STATUS, async (): Promise<ProviderStatusInfo> => {
    const s = getSettings();
    const activeModel = s.selfHostedModel || s.defaultModel;
    const endpoint = s.selfHostedEndpointUrl || s.customEndpointUrl;
    if (!endpoint) {
      return {
        activeProvider: 'self_hosted',
        model: activeModel,
        endpointUrl: endpoint,
        isLive: false,
        hasGeminiKey: false,
        hasSelfHostedKey: s.hasSelfHostedApiKey,
        supportsVision: false,
        supportsTools: true,
        supportsStructuredOutput: true,
        warning: 'Self-hosted runtime endpoint URL is empty.'
      };
    }

    if (selfHostedProvider) {
      const runtime = await selfHostedProvider.getRuntimeStatus(activeModel);
      return {
        activeProvider: 'self_hosted',
        model: activeModel,
        endpointUrl: endpoint,
        isLive: runtime.reachable && runtime.modelAvailable,
        hasGeminiKey: false,
        hasSelfHostedKey: s.hasSelfHostedApiKey,
        supportsVision: false,
        supportsTools: runtime.supportsTools,
        supportsStructuredOutput: runtime.supportsStructuredOutput,
        warning:
          runtime.reachable && runtime.modelAvailable
            ? undefined
            : runtime.statusMessage
      };
    }

    return {
      activeProvider: 'self_hosted',
      model: activeModel,
      endpointUrl: endpoint,
      isLive: false,
      hasGeminiKey: false,
      hasSelfHostedKey: s.hasSelfHostedApiKey,
      supportsVision: false,
      supportsTools: true,
      supportsStructuredOutput: true,
      warning: 'Self-hosted provider is not initialized.'
    };
  });

  handleTrusted(IPC_CHANNELS.SETTINGS_TEST_PROVIDER, async (_e, p?: { model?: string }) => {
    const s = getSettings();
    if (!selfHostedProvider) throw new Error('Self-hosted provider not initialized');
    return selfHostedProvider.testConnection(p?.model || s.selfHostedModel || s.defaultModel);
  });

  handleTrusted(IPC_CHANNELS.SETTINGS_DISCOVER_MODELS, async () => {
    const s = getSettings();
    if (!selfHostedProvider) {
      return {
        backendKind: 'unconfigured',
        endpointUrl: s.selfHostedEndpointUrl || '',
        configuredModel: s.selfHostedModel || '',
        reachable: false,
        modelAvailable: false,
        availableModels: [],
        latencyMs: 0,
        supportsStreaming: true,
        supportsTools: true,
        supportsStructuredOutput: true,
        statusMessage: 'Self-hosted provider unavailable'
      };
    }
    return selfHostedProvider.getRuntimeStatus(s.selfHostedModel || s.defaultModel);
  });

  // --- Checkpoints, Research, Page Understanding, Cross-Tab, Proactive, Skill Test ---
  handleTrusted(IPC_CHANNELS.AGENT_LIST_INTERRUPTED, () => agentRepo.listInterruptedRuns());
  handleTrusted(IPC_CHANNELS.AGENT_RESUME_CHECKPOINT, (_e, p: { runId: string }) =>
    orchestrator.resumeFromCheckpoint(p.runId)
  );

  handleTrusted(
    IPC_CHANNELS.RESEARCH_RUN,
    async (_e, p: { query: string; tabIds?: string[] }) => {
      if (!researchEngine) throw new Error('Research engine unavailable');
      const allowedTabs = (crossTab
        ? crossTab.filterAllowedTabs(tabManager.getAllTabs(), p.tabIds)
        : tabManager.getAllTabs().filter((t) => !t.isPrivate)
      ).slice(0, 8);

      const perceptions = [];
      for (const tab of allowedTabs) {
        const wc = tabManager.getWebContents(tab.id);
        if (!wc) continue;
        try {
          perceptions.push(await perception.capture(tab.id, wc, { includeAxTree: false }));
        } catch {
          // ignore unreadable tab
        }
      }
      const model = getConfiguredModel();
      return researchEngine.buildReport({
        query: p.query,
        sources: researchEngine.sourcesFromPerceptions(perceptions),
        model,
        isPrivate: allowedTabs.some((t) => t.isPrivate)
      });
    }
  );
  handleTrusted(IPC_CHANNELS.RESEARCH_LIST, () => agentRepo.listResearchReports(30));
  handleTrusted(IPC_CHANNELS.RESEARCH_EXPORT_MD, (_e, p: { reportId: string }) => {
    if (!researchEngine) return '';
    const r = agentRepo.getResearchReport(p.reportId);
    return r ? researchEngine.toMarkdown(r) : '';
  });

  handleTrusted(
    IPC_CHANNELS.PAGE_UNDERSTAND,
    async (_e, p: { tabId: string; question: string }) => {
      if (!pageUnderstanding) throw new Error('Page understanding engine unavailable');
      const wc = tabManager.getWebContents(p.tabId);
      if (!wc) throw new Error('Tab not found');
      const perc = await perception.capture(p.tabId, wc, { includeAxTree: false });
      const model = getConfiguredModel();
      return pageUnderstanding.answerQuestion({ perception: perc, question: p.question, model });
    }
  );

  handleTrusted(
    IPC_CHANNELS.PAGE_SEMANTIC_SEARCH,
    async (_e, p: { tabId: string; query: string }) => {
      if (!pageUnderstanding) return [];
      const wc = tabManager.getWebContents(p.tabId);
      if (!wc) return [];
      const perc = await perception.capture(p.tabId, wc, { includeAxTree: false });
      return pageUnderstanding.semanticSearchInPage(perc, p.query, 6);
    }
  );

  handleTrusted(IPC_CHANNELS.PAGE_CHECK_CHANGES, async (_e, p: { tabId: string }) => {
    if (!pageUnderstanding) throw new Error('Page understanding engine unavailable');
    const tab = tabManager.getTab(p.tabId);
    const wc = tabManager.getWebContents(p.tabId);
    if (!tab || !wc) throw new Error('Tab not found');
    const perc = await perception.capture(p.tabId, wc, { includeAxTree: false });
    return pageUnderstanding.checkAndRecordPageChanges(perc, !tab.info.isPrivate);
  });

  handleTrusted(IPC_CHANNELS.CROSSTAB_ANALYZE, async (_e, p?: { tabIds?: string[] }) => {
    if (!crossTab) throw new Error('Cross-tab engine unavailable');
    const tabs = crossTab.filterAllowedTabs(tabManager.getAllTabs(), p?.tabIds);
    const map = new Map<string, import('@shared/types').PagePerception>();
    for (const t of tabs.slice(0, 10)) {
      const wc = tabManager.getWebContents(t.id);
      if (!wc) continue;
      try {
        map.set(t.id, await perception.capture(t.id, wc, { includeAxTree: false }));
      } catch {
        // skip
      }
    }
    return crossTab.analyzeTabs(tabs, map);
  });

  handleTrusted(
    IPC_CHANNELS.CROSSTAB_COMPARE,
    async (_e, p: { tabIds?: string[]; criteria: string }) => {
      if (!crossTab) throw new Error('Cross-tab engine unavailable');
      const tabs = crossTab.filterAllowedTabs(tabManager.getAllTabs(), p.tabIds);
      const perceptions = [];
      for (const t of tabs.slice(0, 8)) {
        const wc = tabManager.getWebContents(t.id);
        if (!wc) continue;
        perceptions.push(await perception.capture(t.id, wc, { includeAxTree: false }));
      }
      const model = getConfiguredModel();
      return crossTab.compareSelectedTabs({ tabs, perceptions, criteria: p.criteria, model });
    }
  );

  handleTrusted(
    IPC_CHANNELS.SKILL_TEST,
    async (_e, p: { skillId: string; params: Record<string, unknown>; tabId?: string | null }) => {
      const skill = platformRepo.getSkill(p.skillId);
      if (!skill) throw new Error('Skill not found');
      const targetTabId = p.tabId || tabManager.getAllTabs().find((t) => !t.isPrivate)?.id || '';
      return skillRunner.runSkill({
        skill,
        args: p.params ?? {},
        mode: 'agent', // Skill test mode runs in AGENT mode; sensitive actions still require confirmation
        createContext: (runId) => {
          const ctx = {
            runId,
            tabId: targetTabId,
            mode: 'agent' as const,
            isPrivate: Boolean(tabManager.getTab(targetTabId)?.info.isPrivate),
            experimentalScriptingEnabled: false,
            tabManager,
            browserRepo,
            cdp,
            resolver,
            perception,
            lastPerception: null as import('@shared/types').PagePerception | null,
            updateLastPerception: (next: import('@shared/types').PagePerception) => {
              ctx.lastPerception = next;
            },
            setActiveTabId: (id: string) => {
              ctx.tabId = id;
            }
          };
          return ctx;
        }
      });
    }
  );

  handleTrusted(IPC_CHANNELS.PROACTIVE_CHECK, async (_e, p: { tabId?: string | null }) => {
    const enabled = platformRepo.getSetting<boolean>('agent.proactiveAssistanceEnabled', false);
    if (!proactiveAssistant || !enabled) return [];
    const tabs = tabManager.getAllTabs().filter((t) => !t.isPrivate);
    const activeTab = (p?.tabId ? tabManager.getTab(p.tabId)?.info : tabs[0]) ?? null;
    let activePerc = null;
    if (activeTab && !activeTab.isPrivate) {
      const wc = tabManager.getWebContents(activeTab.id);
      if (wc && !wc.isLoading()) {
        try {
          activePerc = await perception.capture(activeTab.id, wc, { includeAxTree: false });
        } catch {
          // ignore
        }
      }
    }
    const analysis = crossTab ? crossTab.analyzeTabs(tabs, new Map()) : { duplicateGroups: [], relatedPairs: [] };
    return proactiveAssistant.evaluate({
      enabled,
      tabs,
      activeTab,
      activePerception: activePerc,
      relatedPairsCount: analysis.relatedPairs.length,
      duplicateGroups: analysis.duplicateGroups
    });
  });

  // --- LAVRAY Intelligent Search & Cloud Synchronization ---
  handleTrusted(IPC_CHANNELS.SEARCH_EXECUTE, async (_e, raw) => {
    if (!cloudClient) throw new Error('Search service unavailable');
    const data = SearchExecuteSchema.parse(raw);
    return cloudClient.executeSearch(data);
  });

  handleTrusted(IPC_CHANNELS.SEARCH_HISTORY_LIST, async () => {
    if (!cloudClient) return [];
    return cloudClient.listSearchHistory();
  });

  handleTrusted(IPC_CHANNELS.SEARCH_HISTORY_CLEAR, async () => {
    if (!cloudClient) return false;
    await cloudClient.clearSearchHistory();
    return true;
  });

  handleTrusted(IPC_CHANNELS.INDEX_STATS, async () => {
    if (!cloudClient) throw new Error('Index service unavailable');
    return cloudClient.getIndexStats();
  });

  handleTrusted(IPC_CHANNELS.INDEX_CRAWL, async (_e, raw) => {
    if (!cloudClient) throw new Error('Crawler service unavailable');
    return cloudClient.crawlIndexSeeds(raw as import('@shared/types').CrawlSeedConfig);
  });

  handleTrusted(
    IPC_CHANNELS.SEARCH_OPEN_GROUP,
    async (_e, p: { title: string; urls: string[] }, win) => {
      const group = tabManager.createGroup(p.title || 'Search Selection', '#3b82f6');
      const created = [];
      for (const u of (p.urls || []).slice(0, 10)) {
        if (!u.startsWith('http://') && !u.startsWith('https://')) continue;
        created.push(tabManager.createTab(win.id, { url: u, groupId: group.id, activate: created.length === 0 }));
      }
      return { group, tabs: created };
    }
  );

  handleTrusted(
    IPC_CHANNELS.SEARCH_SAVE_TO_RESEARCH,
    async (_e, p: { query: string; sources: Array<{ url: string; title: string; snippet?: string }> }) => {
      if (!researchEngine) throw new Error('Research engine unavailable');
      const model = getConfiguredModel();
      return researchEngine.buildReport({
        query: p.query,
        sources: (p.sources || []).map((s) => ({
          url: s.url,
          title: s.title,
          text: s.snippet || s.title,
          headings: [s.title]
        })),
        model,
        isPrivate: false
      });
    }
  );

  handleTrusted(IPC_CHANNELS.CLOUD_STATUS, async () => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    return cloudClient.getStatus();
  });

  handleTrusted(IPC_CHANNELS.CLOUD_REGISTER, async (_e, raw) => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    const data = CloudAuthSchema.parse(raw);
    return cloudClient.register(data);
  });

  handleTrusted(IPC_CHANNELS.CLOUD_LOGIN, async (_e, raw) => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    const data = CloudAuthSchema.omit({ displayName: true }).parse(raw);
    const status = await cloudClient.login(data);
    windowManager.broadcast(IPC_CHANNELS.SETTINGS_CHANGED, getSettings());
    return status;
  });

  handleTrusted(IPC_CHANNELS.CLOUD_OAUTH_PROVIDERS, async () => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    return cloudClient.getOAuthProviders();
  });

  handleTrusted(IPC_CHANNELS.CLOUD_OAUTH_LOGIN, async (_e, raw) => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    const data = CloudOAuthSchema.parse(raw);
    const status = await cloudClient.oauthLogin(data.provider);
    windowManager.broadcast(IPC_CHANNELS.SETTINGS_CHANGED, getSettings());
    return status;
  });

  handleTrusted(IPC_CHANNELS.CLOUD_LOGOUT, async () => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    const status = await cloudClient.logout();
    windowManager.broadcast(IPC_CHANNELS.SETTINGS_CHANGED, getSettings());
    return status;
  });

  handleTrusted(IPC_CHANNELS.CLOUD_UPDATE_CONSENT, async (_e, patch) => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    return cloudClient.updateConsent(patch || {});
  });

  handleTrusted(IPC_CHANNELS.CLOUD_SYNC_NOW, async () => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    return cloudClient.syncApprovedData();
  });

  handleTrusted(IPC_CHANNELS.CLOUD_EXPORT_DATA, async () => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    return cloudClient.exportCloudData();
  });

  handleTrusted(IPC_CHANNELS.CLOUD_DELETE_ACCOUNT_DATA, async () => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    return cloudClient.deleteAccountData();
  });

  handleTrusted(IPC_CHANNELS.CLOUD_NOTES_LIST, async () => {
    if (!cloudClient) return [];
    return cloudClient.listNotes();
  });

  handleTrusted(
    IPC_CHANNELS.CLOUD_NOTES_SAVE,
    async (_e, p: { title: string; content: string; sourceUrl?: string | null; tags?: string[] }) => {
      if (!cloudClient) throw new Error('Cloud client unavailable');
      return cloudClient.saveNote(p);
    }
  );

  handleTrusted(
    IPC_CHANNELS.CLOUD_UPDATE_PROFILE,
    async (_e, patch: { displayName?: string; avatarUrl?: string | null }) => {
      if (!cloudClient) throw new Error('Cloud client unavailable');
      return cloudClient.updateProfile(patch);
    }
  );

  handleTrusted(IPC_CHANNELS.CLOUD_REQUEST_VERIFICATION, async () => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    return cloudClient.requestEmailVerification();
  });

  handleTrusted(IPC_CHANNELS.CLOUD_VERIFY_EMAIL, async (_e, token: string) => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    return cloudClient.verifyEmail(token);
  });

  handleTrusted(IPC_CHANNELS.CLOUD_FORGOT_PASSWORD, async (_e, email: string) => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    return cloudClient.forgotPassword(email);
  });

  handleTrusted(
    IPC_CHANNELS.CLOUD_RESET_PASSWORD,
    async (_e, payload: { token: string; newPassword: string }) => {
      if (!cloudClient) throw new Error('Cloud client unavailable');
      return cloudClient.resetPassword(payload.token, payload.newPassword);
    }
  );

  handleTrusted(
    IPC_CHANNELS.CLOUD_CHANGE_PASSWORD,
    async (_e, payload: { currentPassword: string; newPassword: string }) => {
      if (!cloudClient) throw new Error('Cloud client unavailable');
      return cloudClient.changePassword(payload.currentPassword, payload.newPassword);
    }
  );

  handleTrusted(IPC_CHANNELS.CLOUD_LIST_DEVICES, async () => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    return cloudClient.listDevices();
  });

  handleTrusted(IPC_CHANNELS.CLOUD_REVOKE_DEVICE, async (_e, deviceId: string) => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    return cloudClient.revokeDevice(deviceId);
  });

  handleTrusted(IPC_CHANNELS.CLOUD_REVOKE_OTHER_SESSIONS, async () => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    return cloudClient.revokeAllOtherSessions();
  });

  handleTrusted(IPC_CHANNELS.CLOUD_SETUP_E2EE, async (_e, customRecoveryKey?: string) => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    return cloudClient.setupE2ee(customRecoveryKey);
  });

  handleTrusted(IPC_CHANNELS.CLOUD_UNLOCK_E2EE, async (_e, recoveryKey: string) => {
    if (!cloudClient) throw new Error('Cloud client unavailable');
    return cloudClient.unlockE2eeWithRecoveryKey(recoveryKey);
  });

  handleTrusted(
    IPC_CHANNELS.VOICE_TRANSCRIBE,
    async (_e, payload: { audioBase64: string; mimeType: string }) => {
      const geminiKey = vault.getGeminiApiKey();
      if (geminiKey) {
        let lastErr = '';
        for (const model of ['gemini-2.5-flash', 'gemini-2.0-flash']) {
          try {
            const res = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-goog-api-key': geminiKey
                },
                body: JSON.stringify({
                  contents: [
                    {
                      parts: [
                        {
                          text: 'Transcribe the spoken audio verbatim as plain text. Return only the transcribed words, nothing else.'
                        },
                        {
                          inlineData: {
                            mimeType: payload.mimeType || 'audio/webm',
                            data: payload.audioBase64
                          }
                        }
                      ]
                    }
                  ]
                })
              }
            );
            if (res.ok) {
              const data = (await res.json()) as {
                candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
              };
              const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
              if (text) return { ok: true, text };
              lastErr = 'No speech detected in audio.';
              break;
            }
            lastErr = `Gemini transcription HTTP ${res.status}`;
          } catch (err) {
            lastErr = err instanceof Error ? err.message : 'Gemini transcription request failed';
          }
        }
        if (lastErr) {
          return { ok: false, error: lastErr };
        }
      }

      return {
        ok: false,
        error:
          'Microphone audio captured, but speech-to-text requires a Gemini API key in Settings → HAYA Agent.'
      };
    }
  );

  // --- VPN & Leak Protection ---
  handleTrusted(IPC_CHANNELS.VPN_STATUS, () => {
    if (!vpnService) throw new Error('VPN service unavailable');
    return vpnService.getStatus();
  });

  handleTrusted(IPC_CHANNELS.VPN_LIST_SERVERS, () => {
    if (!vpnService) throw new Error('VPN service unavailable');
    return vpnService.listServers();
  });

  handleTrusted(IPC_CHANNELS.VPN_IMPORT_WIREGUARD_CONFIG, (_e, payload) => {
    if (!vpnService) throw new Error('VPN service unavailable');
    const data = validateIpcPayload(VpnImportWireGuardSchema, payload);
    return vpnService.importWireGuardConfig(data.configText, {
      name: data.name,
      country: data.country,
      countryCode: data.countryCode,
      city: data.city
    });
  });

  handleTrusted(IPC_CHANNELS.VPN_PICK_WIREGUARD_FILE, async (e) => {
    if (!vpnService) throw new Error('VPN service unavailable');
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined;
    const res = await dialog.showOpenDialog(win ?? BrowserWindow.getFocusedWindow()!, {
      title: 'Import WireGuard Configuration (.conf)',
      properties: ['openFile'],
      filters: [{ name: 'WireGuard Config', extensions: ['conf'] }]
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const filePath = res.filePaths[0];
    const stat = fs.lstatSync(filePath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16_384) {
      throw new Error('Selected WireGuard file is invalid, a symlink, or exceeds 16 KB.');
    }
    const configText = fs.readFileSync(filePath, 'utf8');
    const baseName = path.basename(filePath, path.extname(filePath));
    return vpnService.importWireGuardConfig(configText, { name: baseName });
  });

  handleTrusted(IPC_CHANNELS.VPN_ADD_MACOS_SYSTEM_SERVICE, (_e, payload) => {
    if (!vpnService) throw new Error('VPN service unavailable');
    const data = validateIpcPayload(VpnMacOsServiceSchema, payload);
    return vpnService.addMacOsSystemService(data.serviceName, {
      country: data.country,
      city: data.city
    });
  });

  handleTrusted(IPC_CHANNELS.VPN_REMOVE_SERVER, (_e, payload) => {
    if (!vpnService) throw new Error('VPN service unavailable');
    const data = validateIpcPayload(VpnServerIdSchema, payload);
    return vpnService.removeServer(data.serverId);
  });

  handleTrusted(IPC_CHANNELS.VPN_TOGGLE_FAVORITE, (_e, payload) => {
    if (!vpnService) throw new Error('VPN service unavailable');
    const data = validateIpcPayload(VpnToggleFavoriteSchema, payload);
    return vpnService.toggleFavorite(data.serverId, data.favorite);
  });

  handleTrusted(IPC_CHANNELS.VPN_CONNECT, (_e, payload) => {
    if (!vpnService) throw new Error('VPN service unavailable');
    const data = payload ? validateIpcPayload(VpnConnectSchema, payload) : {};
    return vpnService.connect(data);
  });

  handleTrusted(IPC_CHANNELS.VPN_DISCONNECT, () => {
    if (!vpnService) throw new Error('VPN service unavailable');
    return vpnService.disconnect();
  });

  handleTrusted(IPC_CHANNELS.VPN_RECONNECT, () => {
    if (!vpnService) throw new Error('VPN service unavailable');
    return vpnService.reconnect();
  });

  handleTrusted(IPC_CHANNELS.VPN_MEASURE_LATENCY, () => {
    if (!vpnService) throw new Error('VPN service unavailable');
    return vpnService.measureLatencies();
  });

  handleTrusted(IPC_CHANNELS.VPN_UPDATE_SETTINGS, (_e, payload) => {
    if (!vpnService) throw new Error('VPN service unavailable');
    const patch = validateIpcPayload(VpnSettingsPatchSchema, payload);
    return vpnService.updateSettings(patch);
  });

  handleTrusted(IPC_CHANNELS.VPN_RUN_LEAK_AUDIT, (_e, payload) => {
    if (!vpnService) throw new Error('VPN service unavailable');
    const data = payload ? validateIpcPayload(VpnLeakAuditRequestSchema, payload) : {};
    return vpnService.runLeakAudit(Boolean(data.checkPublicIp));
  });

  handleTrusted(IPC_CHANNELS.VPN_RECOVER_NETWORK, () => {
    if (!vpnService) throw new Error('VPN service unavailable');
    return vpnService.recoverNetwork();
  });

  handleTrusted(IPC_CHANNELS.VPN_GENERATE_KEYPAIR, (_e, payload?: { rotate?: boolean }) => {
    if (!vpnService) throw new Error('VPN service unavailable');
    return vpnService.generateOrGetDeviceKeyPair(Boolean(payload?.rotate));
  });

  handleTrusted(IPC_CHANNELS.VPN_CLOUD_REFRESH_SERVERS, () => {
    if (!vpnService) throw new Error('VPN service unavailable');
    return vpnService.refreshCloudServers();
  });

  handleTrusted(IPC_CHANNELS.VPN_CLOUD_REGISTER_DEVICE, (_e, payload) => {
    if (!vpnService) throw new Error('VPN service unavailable');
    const data = validateIpcPayload(VpnCloudServerIdSchema, payload);
    return vpnService.registerCloudDevice(data.cloudServerId);
  });

  handleTrusted(IPC_CHANNELS.VPN_CLOUD_REVOKE_DEVICE, (_e, payload) => {
    if (!vpnService) throw new Error('VPN service unavailable');
    const data = validateIpcPayload(VpnCloudServerIdSchema, payload);
    return vpnService.revokeCloudDevice(data.cloudServerId);
  });

  handleTrusted(IPC_CHANNELS.VPN_EXPORT_PROFILE, async (e, payload) => {
    if (!vpnService) throw new Error('VPN service unavailable');
    const data = validateIpcPayload(VpnServerIdSchema, payload);
    // Write canonical .conf directly via Main process save dialog so PrivateKey never enters Renderer IPC
    const confText = vpnService.exportWireGuardConfig(data.serverId);
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined;
    const res = await dialog.showSaveDialog(win ?? BrowserWindow.getFocusedWindow()!, {
      title: 'Export WireGuard Configuration (.conf)',
      defaultPath: `${data.serverId.replace(/[^a-zA-Z0-9_-]/g, '')}.conf`,
      filters: [{ name: 'WireGuard Config', extensions: ['conf'] }]
    });
    if (res.canceled || !res.filePath) {
      return { saved: false };
    }
    writeSecureFileNoFollow(res.filePath, confText, 0o600);
    return { saved: true, filePath: res.filePath };
  });

  handleTrusted(IPC_CHANNELS.VPN_TRUST_CURRENT_NETWORK, () => {
    if (!vpnService) throw new Error('VPN service unavailable');
    return vpnService.trustCurrentNetwork();
  });

  handleTrusted(IPC_CHANNELS.VPN_CLOUD_LIST_DEDICATED_IPS, () => {
    if (!vpnService) throw new Error('VPN service unavailable');
    return vpnService.listDedicatedIps();
  });

  handleTrusted(IPC_CHANNELS.VPN_CLOUD_CLAIM_DEDICATED_IP, (_e, payload) => {
    if (!vpnService) throw new Error('VPN service unavailable');
    const data = validateIpcPayload(VpnDedicatedIpIdSchema, payload);
    return vpnService.claimDedicatedIp(data.dedicatedIpId);
  });

  handleTrusted(IPC_CHANNELS.VPN_CLOUD_RELEASE_DEDICATED_IP, (_e, payload) => {
    if (!vpnService) throw new Error('VPN service unavailable');
    const data = validateIpcPayload(VpnDedicatedIpIdSchema, payload);
    return vpnService.releaseDedicatedIp(data.dedicatedIpId);
  });

  handleTrusted(IPC_CHANNELS.VPN_CONNECT_MULTIHOP, (_e, payload) => {
    if (!vpnService) throw new Error('VPN service unavailable');
    const data = validateIpcPayload(VpnMultiHopConnectSchema, payload);
    return vpnService.connectMultiHop(data.entryServerId, data.exitServerId);
  });

  // --- Profile Context & Sign-In Migration ---
  handleTrusted(IPC_CHANNELS.PROFILE_CONTEXT_GET, async () => {
    if (profileDataService) return profileDataService.getActiveContext();
    return {
      scope: getActiveScope(),
      authenticated: false,
      userId: null,
      profileId: null,
      userEmail: null,
      displayName: platformRepo.getSetting<string | null>('profile.localName', null) || 'Local Profile',
      includeLocalInSuggestions: platformRepo.getSetting<boolean>('profile.includeLocalInSuggestions', false),
      consent: DEFAULT_CLOUD_CONSENT,
      syncState: 'idle',
      pendingSyncCount: 0,
      lastSyncedAt: null
    };
  });

  handleTrusted(IPC_CHANNELS.PROFILE_MIGRATION_CHECK, () => {
    if (!profileDataService) {
      return {
        pending: false,
        userId: null,
        userEmail: null,
        displayName: null,
        dismissed: false,
        counts: { history: 0, searchHistory: 0, openTabs: 0, bookmarks: 0, bookmarkFolders: 0, tabGroups: 0, closedTabs: 0 }
      };
    }
    return profileDataService.detectPendingMigration();
  });

  handleTrusted(IPC_CHANNELS.PROFILE_MIGRATION_EXECUTE, (_e, payload) => {
    if (!profileDataService) throw new Error('Profile data service unavailable');
    const selection = validateIpcPayload(ProfileMigrationExecuteSchema, payload ?? {});
    return profileDataService.migrateLocalToAccount(selection);
  });

  handleTrusted(IPC_CHANNELS.PROFILE_MIGRATION_DISMISS, (_e, p: { permanently?: boolean }) => {
    if (!profileDataService) return;
    return profileDataService.dismissMigrationPrompt(Boolean(p?.permanently));
  });

  handleTrusted(IPC_CHANNELS.CLOUD_SYNCED_TABS_LIST, () => {
    return cloudClient?.listSyncedDeviceSessions() ?? [];
  });

  // --- Browser Extensions ---
  handleTrusted(IPC_CHANNELS.EXTENSIONS_LIST, () => {
    return extensionService?.listExtensions() ?? [];
  });

  handleTrusted(IPC_CHANNELS.EXTENSION_PICK_UNPACKED, async (_e, _p, win) => {
    if (!extensionService) throw new Error('Extension service unavailable');
    const res = await dialog.showOpenDialog(win, {
      title: 'Load Unpacked Extension Directory',
      properties: ['openDirectory']
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return extensionService.stageUnpackedDirectory(res.filePaths[0]);
  });

  handleTrusted(IPC_CHANNELS.EXTENSION_PICK_PACKAGE, async (_e, _p, win) => {
    if (!extensionService) throw new Error('Extension service unavailable');
    const res = await dialog.showOpenDialog(win, {
      title: 'Install Extension Package (.zip / .crx)',
      properties: ['openFile'],
      filters: [{ name: 'Browser Extension Package', extensions: ['zip', 'crx'] }]
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return extensionService.stagePackageFile(res.filePaths[0]);
  });

  handleTrusted(IPC_CHANNELS.EXTENSION_INSTALL_CONFIRM, (_e, payload) => {
    if (!extensionService) throw new Error('Extension service unavailable');
    const data = validateIpcPayload(ExtensionStageIdSchema, payload);
    return extensionService.confirmInstall(data.stageId);
  });

  handleTrusted(IPC_CHANNELS.EXTENSION_DISCARD_STAGE, (_e, payload) => {
    if (!extensionService) return;
    const data = validateIpcPayload(ExtensionStageIdSchema, payload);
    extensionService.discardStage(data.stageId);
  });

  handleTrusted(IPC_CHANNELS.EXTENSION_SET_ENABLED, (_e, p: { extensionId: string; enabled: boolean }) => {
    if (!extensionService) throw new Error('Extension service unavailable');
    const data = validateIpcPayload(ExtensionIdSchema, { extensionId: p?.extensionId });
    return extensionService.setEnabled(data.extensionId, Boolean(p?.enabled));
  });

  handleTrusted(IPC_CHANNELS.EXTENSION_REMOVE, (_e, payload) => {
    if (!extensionService) throw new Error('Extension service unavailable');
    const data = validateIpcPayload(ExtensionIdSchema, payload);
    return extensionService.removeExtension(data.extensionId);
  });

  handleTrusted(IPC_CHANNELS.EXTENSION_RELOAD, (_e, payload) => {
    if (!extensionService) throw new Error('Extension service unavailable');
    const data = validateIpcPayload(ExtensionIdSchema, payload);
    return extensionService.reloadExtension(data.extensionId);
  });

  handleTrusted(IPC_CHANNELS.EXTENSION_OPEN_POPUP, (_e, payload, win) => {
    if (!extensionService) throw new Error('Extension service unavailable');
    const data = validateIpcPayload(ExtensionIdSchema, payload);
    const popupUrl = extensionService.getActionPopupUrl(data.extensionId);
    if (!popupUrl) return null;
    return tabManager.createTab(win.id, { url: popupUrl, activate: true });
  });

  // Secure Auto-Updater (narrow, sender-validated, parameterless IPC triggers)
  handleTrusted(IPC_CHANNELS.UPDATER_STATUS, () => {
    if (!updaterService) {
      return {
        configured: false,
        reason: 'Updater service is unavailable.',
        state: {
          status: 'idle',
          currentVersion: '0.0.0',
          channel: 'stable',
          downloadBytesReceived: 0,
          downloadBytesTotal: 0
        }
      };
    }
    return updaterService.getStatus();
  });

  handleTrusted(IPC_CHANNELS.UPDATER_CHECK, async () => {
    if (!updaterService) {
      throw new Error('Updater service is unavailable.');
    }
    return updaterService.checkForUpdates();
  });

  handleTrusted(IPC_CHANNELS.UPDATER_CANCEL, () => {
    if (!updaterService) {
      throw new Error('Updater service is unavailable.');
    }
    return updaterService.cancel();
  });
}
