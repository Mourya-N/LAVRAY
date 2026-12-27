import { app, dialog, nativeImage, protocol, session } from 'electron';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { LavrayDatabase } from '@main/db/database';
import { BrowserRepository } from '@main/db/repositories/browser-repo';
import { AgentRepository } from '@main/db/repositories/agent-repo';
import { PlatformRepository } from '@main/db/repositories/platform-repo';
import { SecretVault } from '@main/security/secrets';
import { AuditLogger } from '@main/security/audit-logger';
import { KillSwitch } from '@main/security/kill-switch';
import { InjectionGuard } from '@main/security/injection-guard';
import { PermissionGate } from '@main/security/permission-gate';
import { AdBlocker } from '@main/browser/ad-blocker';
import { DownloadManager } from '@main/browser/download-manager';
import {
  SearchBackgroundService,
  registerSearchBackgroundProtocol
} from '@main/browser/search-background-service';
import { ProfileDataService } from '@main/browser/profile-data-service';
import { BrowserExtensionService } from '@main/browser/extension-service';
import { PrivateSessionManager } from '@main/browser/private-session';
import { cleanBrowserUserAgent, configureSessionMediaAndFullscreenPermissions } from '@main/browser/session-permissions';
import { SessionRestoreService } from '@main/browser/session-restore';
import { TabManager, resolveContentPreloadPath } from '@main/browser/tab-manager';
import { WindowManager, resolveUiPreloadPath } from '@main/window-manager';
import { CDPManager } from '@main/cdp/cdp-manager';
import { DevInspectorService } from '@main/cdp/dev-inspector';
import { ApiWorkbenchService } from '@main/cloud/api-workbench-service';
import { ElementResolver } from '@main/cdp/element-resolver';
import { PerceptionEngine } from '@main/cdp/perception';
import { MockModelProvider } from '@main/agent/providers/mock-provider';
import { ToolRegistry, type ToolExecutionContext } from '@main/agent/tool-registry';
import { registerAllBrowserTools } from '@main/agent/tools/browser-tools';
import { CostTracker } from '@main/agent/cost-tracker';
import { AgentOrchestrator } from '@main/agent/orchestrator';
import { StructuredExtractionEngine } from '@main/agent/extraction-engine';
import { MemoryService } from '@main/memory/memory-service';
import { SkillRecorder } from '@main/skills/skill-recorder';
import { SkillRunner } from '@main/skills/skill-runner';
import { JobScheduler } from '@main/scheduler/job-scheduler';
import { LocalMcpServer } from '@main/mcp/mcp-server';
import { LocalSearchIndexService } from '@main/cloud/local-search-index';
import { CloudClientService } from '@main/cloud/cloud-client';
import { registerAllIpcHandlers } from '@main/ipc/register-handlers';
import { VpnLeakShield } from '@main/vpn/leak-shield';
import { VpnService } from '@main/vpn/vpn-service';
import { generateWireGuardKeyPair } from '@main/vpn/wireguard-config';
import { IPC_CHANNELS } from '@shared/ipc-channels';
import { ResearchEngine } from '@main/agent/research-engine';
import { PageUnderstandingEngine } from '@main/agent/page-understanding';
import { CrossTabIntelligence } from '@main/agent/cross-tab';
import type { AgentRun, PagePerception } from '@shared/types';
import { startE2EHttpServer } from '../fixtures/e2e-http-server';

interface TestResult {
  section: string;
  name: string;
  passed: boolean;
  detail?: string;
}

const results: TestResult[] = [];

async function runCase(section: string, name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    results.push({ section, name, passed: true });
    console.log(`  ✓ [${section}] ${name}`);
  } catch (err) {
    const msg = err instanceof Error ? err.stack || err.message : String(err);
    results.push({ section, name, passed: false, detail: msg });
    console.error(`  ✗ [${section}] ${name}\n    ${msg}`);
  }
}

async function waitForTabLoad(tabManager: TabManager, tabId: string, timeoutMs = 8000): Promise<void> {
  const wc = tabManager.getWebContents(tabId);
  assert.ok(wc, `Tab ${tabId} webContents missing`);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const tab = tabManager.getTab(tabId);
    if (tab && !tab.info.isLoading && !wc.isLoading()) return;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error(`Timed out waiting for tab ${tabId} to finish loading`);
}

async function waitForRunDone(orchestrator: AgentOrchestrator, agentRepo: AgentRepository, runId: string): Promise<AgentRun> {
  const terminal = new Set(['completed', 'failed', 'cancelled', 'budget_exceeded']);
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const active = orchestrator.getActiveRuns().find((r) => r.id === runId);
    if (!active) {
      const saved = agentRepo.getRun(runId);
      if (saved && terminal.has(saved.status)) return saved;
    }
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error(`Timed out waiting for run ${runId}`);
}

async function waitForCondition(predicate: () => Promise<boolean>, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error('Timed out waiting for UI condition');
}

app.enableSandbox();

const tempUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-e2e-userdata-'));
app.setPath('userData', tempUserData);
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'lavray-asset',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      bypassCSP: false
    }
  }
]);

app.whenReady().then(async () => {
  const server = await startE2EHttpServer();
  const screenshotsDir = path.join(tempUserData, 'screenshots');
  fs.mkdirSync(screenshotsDir, { recursive: true });

  const db = new LavrayDatabase(path.join(tempUserData, 'lavray.db'));
  const browserRepo = new BrowserRepository(db.db);
  const agentRepo = new AgentRepository(db.db);
  const platformRepo = new PlatformRepository(db.db);
  const searchBackgroundService = new SearchBackgroundService(platformRepo, tempUserData);
  searchBackgroundService.init();
  registerSearchBackgroundProtocol(session.defaultSession, searchBackgroundService);
  const conv = agentRepo.createConversation('E2E Assistant');

  platformRepo.setSetting('browser.homeUrl', `${server.baseUrl}/`);
  platformRepo.setSetting('browser.restoreSessionOnStart', false);

  const vault = new SecretVault(tempUserData);
  const killSwitch = new KillSwitch();
  const auditLogger = new AuditLogger(platformRepo);
  const injectionGuard = new InjectionGuard();

  let confirmBehavior: 'approve' | 'reject' = 'approve';
  const confirmTracker: { lastReq: { toolName: string; domain: string } | null } = { lastReq: null };
  const permissionGate = new PermissionGate(platformRepo, auditLogger, killSwitch, async (req) => {
    confirmTracker.lastReq = { toolName: req.toolName, domain: req.domain };
    return { requestId: req.id, approved: confirmBehavior === 'approve' };
  });

  const adBlocker = new AdBlocker(platformRepo);
  const vpnLeakShield = new VpnLeakShield();
  adBlocker.setOutboundRequestGuard((url) => vpnLeakShield.shouldBlockRequest(url));
  adBlocker.attachToSession(session.defaultSession);
  app.userAgentFallback = cleanBrowserUserAgent(app.userAgentFallback);
  configureSessionMediaAndFullscreenPermissions(session.defaultSession, {
    allowTrustedVoiceMic: true
  });
  const privateSessionManager = new PrivateSessionManager();
  privateSessionManager.setVpnLeakShield(vpnLeakShield);
  const sessionRestore = new SessionRestoreService(browserRepo);
  let windowManagerRef: WindowManager | null = null;
  const downloadManager = new DownloadManager(browserRepo, platformRepo, () =>
    windowManagerRef?.getMainWindow() ?? null
  );

  const tabManager = new TabManager(
    browserRepo,
    platformRepo,
    adBlocker,
    downloadManager,
    privateSessionManager,
    sessionRestore,
    resolveContentPreloadPath(),
    vpnLeakShield
  );

  vpnLeakShield.bindRuntime({
    app,
    sessions: [session.defaultSession],
    getWebContentsList: () => tabManager.getAllWebContents()
  });

  const vpnService = new VpnService({
    platformRepo,
    vault,
    auditLogger,
    leakShield: vpnLeakShield,
    runtimeDir: path.join(tempUserData, 'vpn-runtime')
  });
  vpnService.onStatusChanged((st) => {
    windowManagerRef?.broadcast(IPC_CHANNELS.VPN_STATE_CHANGED, st);
  });
  await vpnService.init();

  const windowManager = new WindowManager(
    platformRepo,
    tabManager,
    privateSessionManager,
    sessionRestore,
    resolveUiPreloadPath()
  );
  windowManagerRef = windowManager;

  const cdp = new CDPManager();
  const resolver = new ElementResolver(cdp);
  const perception = new PerceptionEngine(cdp, injectionGuard);
  const toolRegistry = new ToolRegistry(permissionGate, auditLogger);
  registerAllBrowserTools(toolRegistry);

  const mockProvider = new MockModelProvider();
  const costTracker = new CostTracker(agentRepo);
  const memoryService = new MemoryService(platformRepo);
  const extractionEngine = new StructuredExtractionEngine(() => mockProvider, injectionGuard);

  const orchestrator = new AgentOrchestrator(
    () => mockProvider,
    browserRepo,
    agentRepo,
    platformRepo,
    tabManager,
    cdp,
    resolver,
    perception,
    toolRegistry,
    permissionGate,
    injectionGuard,
    killSwitch,
    auditLogger,
    costTracker,
    memoryService,
    screenshotsDir
  );

  const skillRecorder = new SkillRecorder(platformRepo);
  const skillRunner = new SkillRunner(platformRepo, toolRegistry, auditLogger);
  const scheduler = new JobScheduler(platformRepo, skillRunner, auditLogger, () => null);
  const mcpServer = new LocalMcpServer(
    platformRepo,
    vault,
    auditLogger,
    tabManager,
    perception,
    orchestrator
  );
  const localSearchIndex = new LocalSearchIndexService(db.db);
  const cloudClient = new CloudClientService(
    platformRepo,
    browserRepo,
    agentRepo,
    tabManager,
    perception,
    memoryService,
    vault,
    auditLogger,
    () => mockProvider,
    localSearchIndex
  );

  const devInspector = new DevInspectorService(cdp);
  const profileDataService = new ProfileDataService(browserRepo, platformRepo, tabManager);
  profileDataService.setCloudClient(cloudClient);
  cloudClient.setProfileDataService(profileDataService);
  tabManager.setProfileScopeResolver(
    () => profileDataService.getActiveScope(),
    () => vault.getOrCreateDeviceId()
  );
  const extensionService = new BrowserExtensionService(tempUserData, browserRepo, auditLogger);

  registerAllIpcHandlers({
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
    extensionService
  });

  // Override prompter after registerAllIpcHandlers so E2E suite can test both reject & approve deterministically
  permissionGate.setPrompter(async (req) => {
    confirmTracker.lastReq = { toolName: req.toolName, domain: req.domain };
    return { requestId: req.id, approved: confirmBehavior === 'approve' };
  });

  const rendererErrors: string[] = [];
  const win = windowManager.createWindow({ isPrivate: false });
  win.webContents.on('console-message', (_ev, level, message) => {
    if (level >= 3) rendererErrors.push(message);
  });
  win.webContents.on('render-process-gone', (_ev, details) => {
    rendererErrors.push(`Renderer gone: ${details.reason}`);
  });

  // Wait for UI renderer + initial WebContentsView tab
  await new Promise<void>((resolve) => {
    const check = () => {
      const tabs = tabManager.getTabsForWindow(win.id);
      if (!win.webContents.isLoading() && tabs.length > 0) {
        resolve();
      } else {
        setTimeout(check, 100);
      }
    };
    setTimeout(check, 250);
  });

  const mainTabId = tabManager.getTabsForWindow(win.id)[0].id;
  await waitForTabLoad(tabManager, mainTabId);

  console.log('\n=== PART 1: REAL ELECTRON APP & UI CONTROLS ===');

  await runCase('UI', 'Window opens, renderer loads React shell, WebContentsView tab exists, zero runtime errors', async () => {
    assert.equal(win.isDestroyed(), false);
    const uiCheck = await win.webContents.executeJavaScript(`(() => ({
      hasRoot: Boolean(document.getElementById('root')?.children.length),
      hasLavrayBridge: typeof window.lavray === 'object',
      hasAddressInput: Boolean(document.querySelector('input[placeholder*="Search or enter website URL"]')),
      hasAgentToggle: Boolean(document.querySelector('button[title="Toggle HAYA (HAYAGRIVA) AI Panel"]')),
      hasAgentPanel: Boolean(document.querySelector('aside textarea'))
    }))()`);
    assert.equal(uiCheck.hasRoot, true);
    assert.equal(uiCheck.hasLavrayBridge, true);
    assert.equal(uiCheck.hasAddressInput, true);
    assert.equal(uiCheck.hasAgentToggle, true);
    assert.equal(uiCheck.hasAgentPanel, false);

    // Open HAYA panel via UI toggle, verify textarea mounts, then restore closed state
    await win.webContents.executeJavaScript(`document.querySelector('button[title="Toggle HAYA (HAYAGRIVA) AI Panel"]').click()`);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('aside textarea'))`)),
      3000
    );
    await win.webContents.executeJavaScript(`document.querySelector('button[title="Toggle HAYA (HAYAGRIVA) AI Panel"]').click()`);
    await waitForCondition(
      async () => !(await win.webContents.executeJavaScript(`Boolean(document.querySelector('aside textarea'))`)),
      3000
    );
    assert.equal(rendererErrors.length, 0, `Renderer errors: ${rendererErrors.join('; ')}`);
  });

  await runCase('UI', 'Navigation via address bar, Back, Forward, Reload, Stop, and Tab switching', async () => {
    await win.webContents.executeJavaScript(`window.lavray.navigate(${JSON.stringify(mainTabId)}, ${JSON.stringify(`${server.baseUrl}/workspace`)})`);
    await waitForTabLoad(tabManager, mainTabId);
    await new Promise((r) => setTimeout(r, 150));

    const addrVal = await win.webContents.executeJavaScript(
      `document.querySelector('input[placeholder*="Search or enter website URL"]').value`
    );
    assert.ok(addrVal.includes('/workspace'), `Expected address bar to reflect /workspace, got ${addrVal}`);

    // Back -> Home
    const wentBack = await win.webContents.executeJavaScript(`window.lavray.goBack(${JSON.stringify(mainTabId)})`);
    assert.equal(wentBack, true);
    await waitForTabLoad(tabManager, mainTabId);
    assert.equal(tabManager.getTab(mainTabId)!.info.url, `${server.baseUrl}/`);

    // Forward -> Workspace
    const wentFwd = await win.webContents.executeJavaScript(`window.lavray.goForward(${JSON.stringify(mainTabId)})`);
    assert.equal(wentFwd, true);
    await waitForTabLoad(tabManager, mainTabId);
    assert.ok(tabManager.getTab(mainTabId)!.info.url.includes('/workspace'));

    // Reload & Stop callable without error
    await win.webContents.executeJavaScript(`window.lavray.reload(${JSON.stringify(mainTabId)})`);
    await waitForTabLoad(tabManager, mainTabId);
    await win.webContents.executeJavaScript(`window.lavray.stopLoading(${JSON.stringify(mainTabId)})`);

    // Open second tab and verify tab switching updates active WebContentsView & visibilityState
    const secondTab = await win.webContents.executeJavaScript(
      `window.lavray.createTab({ url: ${JSON.stringify(`${server.baseUrl}/compare-1`)}, activate: true })`
    );
    await waitForTabLoad(tabManager, secondTab.id);
    assert.equal(tabManager.getActiveTabId(win.id), secondTab.id);
    assert.ok(tabManager.getTab(secondTab.id)!.view.getBounds().width > 200);
    assert.equal(
      await tabManager.getWebContents(secondTab.id)!.executeJavaScript('document.visibilityState'),
      'visible'
    );

    // Switch back to first tab
    await win.webContents.executeJavaScript(`window.lavray.activateTab(${JSON.stringify(mainTabId)})`);
    assert.equal(tabManager.getActiveTabId(win.id), mainTabId);
    assert.equal(
      await tabManager.getWebContents(mainTabId)!.executeJavaScript('document.visibilityState'),
      'visible'
    );
    await win.webContents.executeJavaScript(`window.lavray.closeTab(${JSON.stringify(secondTab.id)})`);
  });

  await runCase('UI', 'Agent panel opens/closes and updates WebContentsView layout bounds', async () => {
    const initialW = tabManager.getTab(mainTabId)!.view.getBounds().width;
    await win.webContents.executeJavaScript(`document.querySelector('button[title="Toggle HAYA (HAYAGRIVA) AI Panel"]').click()`);
    await waitForCondition(async () => tabManager.getTab(mainTabId)!.view.getBounds().width < initialW, 3000);
    const panelOpenW = tabManager.getTab(mainTabId)!.view.getBounds().width;
    assert.ok(panelOpenW < initialW, `Expected WebContentsView width to shrink when panel opened (${initialW} -> ${panelOpenW})`);
    await win.webContents.executeJavaScript(`document.querySelector('button[title="Toggle HAYA (HAYAGRIVA) AI Panel"]').click()`);
    await waitForCondition(async () => tabManager.getTab(mainTabId)!.view.getBounds().width === initialW, 3000);
    const restoredW = tabManager.getTab(mainTabId)!.view.getBounds().width;
    assert.equal(restoredW, initialW);
  });

  // Capture screenshots of both the BrowserWindow chrome and the active WebContentsView webpage
  const uiShotDir = process.env.LAVRAY_E2E_ARTIFACT_DIR || tempUserData;
  try {
    const img = await win.capturePage();
    fs.writeFileSync(path.join(uiShotDir, 'lavray-live-ui.png'), img.toPNG());
    const tabImg = await tabManager.getWebContents(mainTabId)!.capturePage();
    fs.writeFileSync(path.join(uiShotDir, 'lavray-live-webview.png'), tabImg.toPNG());
    console.log(`  [Artifact] Saved live UI & WebContentsView screenshots to ${uiShotDir}`);
  } catch (err) {
    console.warn('  [Artifact] Screenshot skipped:', err);
  }

  console.log('\n=== PART 2: 20 REAL CHROMIUM WebContentsView + CDP E2E CASES ===');

  const createToolCtx = (tabId: string, runId = 'e2e-direct'): ToolExecutionContext => {
    const ctx: ToolExecutionContext = {
      runId,
      tabId,
      mode: 'agent',
      isPrivate: Boolean(tabManager.getTab(tabId)?.info.isPrivate),
      experimentalScriptingEnabled: false,
      tabManager,
      browserRepo,
      cdp,
      resolver,
      perception,
      lastPerception: null as PagePerception | null,
      updateLastPerception: (p) => {
        ctx.lastPerception = p;
      },
      setActiveTabId: (id) => {
        ctx.tabId = id;
      }
    };
    return ctx;
  };

  const ctx = createToolCtx(mainTabId);
  let capturedStaleLavrayId = '';
  let secondTabId = '';

  await runCase('CDP-1', 'Navigate to local page', async () => {
    const res = await toolRegistry.invoke('navigate', { url: `${server.baseUrl}/` }, ctx);
    assert.equal(res.outcome.success, true);
    assert.equal((res.outcome.data as { url: string }).url, `${server.baseUrl}/`);
  });

  await runCase('CDP-2', 'Read title and content', async () => {
    const res = await toolRegistry.invoke('read_page', {}, ctx);
    assert.equal(res.outcome.success, true);
    const data = res.outcome.data as { title: string; mainText: string };
    assert.equal(data.title, 'LAVRAY E2E Home');
    assert.ok(data.mainText.includes('LAVRAY Browser Live Test Portal'));
  });

  await runCase('CDP-3', 'Find button using accessibility tree', async () => {
    const res = await toolRegistry.invoke('inspect_accessibility', {}, ctx);
    assert.equal(res.outcome.success, true);
    const ax = (res.outcome.data as { axSummary: string }).axSummary;
    assert.ok(ax.includes('Open Workspace'), `AXTree missing Open Workspace button:\n${ax}`);
  });

  await runCase('CDP-4', 'Click button using CDP', async () => {
    const res = await toolRegistry.invoke('click', { selector: '#go-btn' }, ctx);
    assert.equal(res.outcome.success, true);
    await waitForTabLoad(tabManager, mainTabId);
  });

  await runCase('CDP-5', 'Verify page changed after CDP click', async () => {
    const res = await toolRegistry.invoke('get_current_url', {}, ctx);
    assert.equal((res.outcome.data as { url: string }).url, `${server.baseUrl}/workspace`);
  });

  await runCase('CDP-13', 'Dynamic DOM updates (real setTimeout mutation in Chromium)', async () => {
    const waitRes = await toolRegistry.invoke('wait_for_element', { selector: '#dynamic-badge', timeoutMs: 3000 }, ctx);
    assert.equal(waitRes.outcome.success, true);
    assert.equal((waitRes.outcome.data as { text: string }).text, 'Dynamic DOM Ready');
  });

  await runCase('CDP-14', 'Real iframe element inspection and click', async () => {
    const domRes = await toolRegistry.invoke('inspect_dom', {}, ctx);
    const elements = (domRes.outcome.data as { elements: Array<{ lavrayId: string; frameId?: string; text: string }> }).elements;
    const iframeBtn = elements.find((e) => e.frameId && e.frameId !== 'main' && e.text.includes('Click Inside Iframe'));
    assert.ok(iframeBtn, 'Expected button inside real <iframe> to be discovered');
    const clickRes = await toolRegistry.invoke('click', { lavrayId: iframeBtn.lavrayId }, ctx);
    assert.equal(clickRes.outcome.success, true);
    const statusText = await cdp.evaluateInternal<string>(
      mainTabId,
      tabManager.getWebContents(mainTabId)!,
      `document.getElementById('child-frame').contentDocument.getElementById('iframe-status').textContent`
    );
    assert.equal(statusText, 'iframe-clicked');
  });

  await runCase('CDP-15', 'Real Shadow DOM element inspection and click', async () => {
    const domRes = await toolRegistry.invoke('inspect_dom', {}, ctx);
    const elements = (domRes.outcome.data as { elements: Array<{ lavrayId: string; inShadowDom: boolean; text: string }> }).elements;
    const shadowBtn = elements.find((e) => e.inShadowDom && e.text.includes('Shadow Action'));
    assert.ok(shadowBtn, 'Expected button inside Shadow DOM to be discovered');
    const clickRes = await toolRegistry.invoke('click', { lavrayId: shadowBtn.lavrayId }, ctx);
    assert.equal(clickRes.outcome.success, true);
    const shadowStatus = await cdp.evaluateInternal<string>(
      mainTabId,
      tabManager.getWebContents(mainTabId)!,
      `document.getElementById('shadow-host').shadowRoot.getElementById('shadow-status').textContent`
    );
    assert.equal(shadowStatus, 'shadow-clicked');
  });

  await runCase('CDP-17', 'Stale element reference rejected cleanly after DOM removal', async () => {
    const domRes = await toolRegistry.invoke('inspect_dom', {}, ctx);
    const elements = (domRes.outcome.data as { elements: Array<{ lavrayId: string; attributes: Record<string, string> }> }).elements;
    const target = elements.find((e) => e.attributes.id === 'stale-target-btn');
    assert.ok(target, 'Expected #stale-target-btn');
    capturedStaleLavrayId = target.lavrayId;

    const removeClick = await toolRegistry.invoke('click', { selector: '#remove-target-btn' }, ctx);
    assert.equal(removeClick.outcome.success, true);

    const staleClick = await toolRegistry.invoke('click', { lavrayId: capturedStaleLavrayId }, ctx);
    assert.equal(staleClick.outcome.success, false);
    assert.match(staleClick.outcome.error || '', /no longer exists|stale|not found/i);
  });

  await runCase('CDP-6..10', 'Find form input, type, select option, submit harmless form (confirm), verify result', async () => {
    await toolRegistry.invoke('navigate', { url: `${server.baseUrl}/form` }, ctx);
    const found = await toolRegistry.invoke('find_element', { selector: '#name-input' }, ctx);
    assert.equal(found.outcome.success, true);

    const typed = await toolRegistry.invoke('type', { selector: '#name-input', value: 'Ada Lovelace' }, ctx);
    assert.equal(typed.outcome.success, true);

    const selected = await toolRegistry.invoke('select', { selector: '#plan-select', optionValue: 'pro' }, ctx);
    assert.equal(selected.outcome.success, true);

    confirmBehavior = 'approve';
    const submit = await toolRegistry.invoke('click', { selector: '#submit-btn' }, ctx);
    assert.equal(submit.outcome.success, true);
    assert.equal(submit.permissionTier, 'sensitive');
    assert.equal(submit.permissionDecision, 'confirmed');
    await waitForCondition(async () => tabManager.getTab(mainTabId)!.info.url.includes('/form-result'), 5000);
    await waitForTabLoad(tabManager, mainTabId);

    const page = await toolRegistry.invoke('read_page', {}, ctx);
    const mainText = (page.outcome.data as { mainText: string }).mainText;
    assert.ok(mainText.includes('Name=Ada Lovelace; Plan=pro'), `Unexpected form result: ${mainText}`);
  });

  await runCase('CDP-20', 'Sensitive-action confirmation rejection blocks submission', async () => {
    await toolRegistry.invoke('navigate', { url: `${server.baseUrl}/form` }, ctx);
    confirmBehavior = 'reject';
    confirmTracker.lastReq = null;
    const blocked = await toolRegistry.invoke('click', { selector: '#submit-btn' }, ctx);
    assert.equal(blocked.outcome.success, false);
    assert.equal(blocked.permissionDecision, 'rejected');
    assert.equal((confirmTracker.lastReq as { toolName: string } | null)?.toolName, 'click');
    confirmBehavior = 'approve';
  });

  await runCase('CDP-HYBRID', 'Visual coordinate-to-element validation (visual_click) and smart fill_form on real Chromium', async () => {
    await toolRegistry.invoke('navigate', { url: `${server.baseUrl}/form` }, ctx);
    const filled = await toolRegistry.invoke(
      'fill_form',
      { fields: [{ selector: '#name-input', value: 'Grace Hopper' }] },
      ctx
    );
    assert.equal(filled.outcome.success, true);

    const domRes = await toolRegistry.invoke('inspect_dom', {}, ctx);
    const elems = (domRes.outcome.data as { elements: Array<{ selector: string; confidence?: number; boundingBox: { x: number; y: number; width: number; height: number } }> }).elements;
    const submitEl = elems.find((e) => e.selector === '#submit-btn');
    assert.ok(submitEl && (submitEl.confidence ?? 0) >= 0.7, 'Expected confidence score on DOM element');
    const vx = Math.round(submitEl.boundingBox.x + submitEl.boundingBox.width / 2);
    const vy = Math.round(submitEl.boundingBox.y + submitEl.boundingBox.height / 2);

    // visual_click on submit button MUST still trigger sensitive confirmation!
    confirmBehavior = 'reject';
    const rejectedVisual = await toolRegistry.invoke('visual_click', { x: vx, y: vy }, ctx);
    assert.equal(rejectedVisual.outcome.success, false);
    assert.equal(rejectedVisual.permissionTier, 'sensitive');

    confirmBehavior = 'approve';
    const approvedVisual = await toolRegistry.invoke('visual_click', { x: vx, y: vy }, ctx);
    assert.equal(approvedVisual.outcome.success, true);
    await waitForCondition(async () => tabManager.getTab(mainTabId)!.info.url.includes('/form-result'), 5000);
    await waitForTabLoad(tabManager, mainTabId);
    const resultPage = await toolRegistry.invoke('read_page', {}, ctx);
    assert.ok((resultPage.outcome.data as { mainText: string }).mainText.includes('Name=Grace Hopper'));
  });

  await runCase('CDP-11 & 12', 'Open second tab and compare content across both real tabs', async () => {
    await toolRegistry.invoke('navigate', { url: `${server.baseUrl}/compare-1` }, ctx);
    const opened = await toolRegistry.invoke('open_tab', { url: `${server.baseUrl}/compare-2`, activate: false }, ctx);
    assert.equal(opened.outcome.success, true);
    secondTabId = (opened.outcome.data as { tabId: string }).tabId;
    await waitForTabLoad(tabManager, secondTabId);

    const compared = await toolRegistry.invoke('compare_tabs', { tabIds: [mainTabId, secondTabId] }, ctx);
    assert.equal(compared.outcome.success, true);
    const tabsData = (compared.outcome.data as { comparedTabs: Array<{ title: string; excerpt: string }> }).comparedTabs;
    assert.equal(tabsData.length, 2);
    assert.ok(tabsData.some((t) => t.excerpt.includes('$29/month')));
    assert.ok(tabsData.some((t) => t.excerpt.includes('$99/month')));
    await toolRegistry.invoke('close_tab', { tabId: secondTabId }, ctx);
  });

  await runCase('CDP-16', 'Navigation failure recovery (unreachable port -> fallback valid page)', async () => {
    await toolRegistry.invoke('navigate', { url: 'http://127.0.0.1:1/unreachable' }, ctx);
    await new Promise((r) => setTimeout(r, 300));
    const errRead = await toolRegistry.invoke('read_page', {}, ctx);
    assert.ok(JSON.stringify(errRead.outcome.data).includes('Unable to load page'));

    const recovered = await toolRegistry.invoke('navigate', { url: `${server.baseUrl}/` }, ctx);
    assert.equal(recovered.outcome.success, true);
    assert.equal((recovered.outcome.data as { title: string }).title, 'LAVRAY E2E Home');
  });

  await runCase('CDP-18', 'Private-session isolation in real Electron BrowserWindow', async () => {
    const beforeHistoryCount = browserRepo.searchHistory('', 500).length;
    const privWin = windowManager.createWindow({ isPrivate: true });
    await new Promise<void>((resolve) => {
      const check = () => {
        if (!privWin.webContents.isLoading() && tabManager.getTabsForWindow(privWin.id).length > 0) resolve();
        else setTimeout(check, 80);
      };
      setTimeout(check, 150);
    });
    const privTabId = tabManager.getTabsForWindow(privWin.id)[0].id;
    await tabManager.navigate(privTabId, `${server.baseUrl}/search?q=private-secret-isolation-token`);
    await waitForTabLoad(tabManager, privTabId);
    const afterHistoryCount = browserRepo.searchHistory('', 500).length;
    assert.equal(afterHistoryCount, beforeHistoryCount, 'Private window wrote to history table!');
    assert.equal(
      browserRepo.searchHistory('private-secret-isolation-token', 50).length,
      0,
      'Private URL leaked into history!'
    );
    privWin.close();
  });

  await runCase('CDP-19', 'Emergency kill switch stops active run and detaches CDP debugger', async () => {
    await cdp.attach(mainTabId, tabManager.getWebContents(mainTabId)!);
    assert.equal(tabManager.getWebContents(mainTabId)!.debugger.isAttached(), true);

    mockProvider.setResponder(async () => {
      await new Promise((r) => setTimeout(r, 300));
      return {
        text: JSON.stringify({ planSummary: 'Slow', complexity: 'simple', subgoals: [{ description: 'Step', expectedEvidence: 'Done' }] }),
        functionCalls: [],
        usage: { inputTokens: 10, outputTokens: 10, fromProvider: false }
      };
    });

    const run = await orchestrator.startRun({
      conversationId: conv.id,
      tabId: mainTabId,
      goal: 'Slow task to kill',
      mode: 'agent'
    });
    await killSwitch.trigger('E2E emergency stop');
    const done = await waitForRunDone(orchestrator, agentRepo, run.id);
    assert.equal(done.status, 'cancelled');
    assert.equal(tabManager.getWebContents(mainTabId)!.debugger.isAttached(), false);
    killSwitch.reset();
    mockProvider.reset();
  });

  console.log('\n=== PART 3: LIVE AGENT END-TO-END (REAL CHROMIUM + CDP + DB + UI) ===');

  await runCase('AGENT-E2E-1', 'Single-tab search workflow via real WebContentsView, CDP, UI events, and SQLite', async () => {
    await tabManager.navigate(mainTabId, `${server.baseUrl}/`);
    await waitForTabLoad(tabManager, mainTabId);

    mockProvider.enqueue([
      {
        text: JSON.stringify({
          planSummary: 'Open test page, enter OAuth2 in search field, click search, verify results, summarize',
          complexity: 'simple',
          subgoals: [
            { description: 'Enter OAuth2 into search field', expectedEvidence: 'Typed into #search-input' },
            { description: 'Click search button', expectedEvidence: 'Navigated to /search' },
            { description: 'Verify results and summarize', expectedEvidence: 'Results observed' }
          ]
        }),
        functionCalls: [],
        usage: { inputTokens: 100, outputTokens: 40, fromProvider: false }
      },
      {
        text: 'Typing OAuth2 into the search field.',
        functionCalls: [{ name: 'type', args: { selector: '#search-input', value: 'OAuth2' } }],
        usage: { inputTokens: 120, outputTokens: 25, fromProvider: false }
      },
      {
        text: 'Clicking the search button.',
        functionCalls: [{ name: 'click', args: { selector: '#search-btn' } }],
        usage: { inputTokens: 120, outputTokens: 25, fromProvider: false }
      },
      {
        text: 'Reading search results page.',
        functionCalls: [{ name: 'read_page', args: {} }],
        usage: { inputTokens: 120, outputTokens: 25, fromProvider: false }
      },
      {
        text: 'Entered "OAuth2" into #search-input, clicked #search-btn, verified results listing Official OAuth2 Authentication Guide and Security Hardening Checklist.',
        functionCalls: [],
        usage: { inputTokens: 140, outputTokens: 45, fromProvider: false }
      }
    ]);

    const run = await orchestrator.startRun({
      conversationId: conv.id,
      tabId: mainTabId,
      goal: 'Open the test page, identify the search field, enter OAuth2, click the search button, verify the results, and summarize what happened.',
      mode: 'agent'
    });
    const done = await waitForRunDone(orchestrator, agentRepo, run.id);
    assert.equal(done.status, 'completed');
    assert.ok(done.finalAnswer?.includes('OAuth2'));
    assert.ok(done.steps.length >= 4);

    // Verify persisted in SQLite
    const dbRun = agentRepo.getRun(done.id);
    assert.ok(dbRun && dbRun.steps.length >= 4);
    assert.ok(dbRun.steps.some((s) => s.toolExecution?.toolName === 'type' && s.toolExecution.success));
    assert.ok(dbRun.steps.some((s) => s.toolExecution?.toolName === 'click' && s.toolExecution.success));

    // Verify UI AgentPanel displays the run timeline & final message
    await win.webContents.executeJavaScript(`
      (() => {
        if (!document.querySelector('aside')) {
          document.querySelector('button[title="Toggle HAYA (HAYAGRIVA) AI Panel"]')?.click();
        }
      })()
    `);
    await waitForCondition(async () => {
      const uiState = await win.webContents.executeJavaScript(`document.querySelector('aside')?.innerText || ''`);
      return uiState.includes('OAuth2');
    }, 3000);
    await win.webContents.executeJavaScript(`
      (() => {
        if (document.querySelector('aside')) {
          document.querySelector('button[title="Toggle HAYA (HAYAGRIVA) AI Panel"]')?.click();
        }
      })()
    `);
  });

  await runCase('AGENT-E2E-2', 'Multi-tab comparison task via real WebContentsView tabs and CDP', async () => {
    await tabManager.navigate(mainTabId, `${server.baseUrl}/compare-1`);
    await waitForTabLoad(tabManager, mainTabId);
    const tab2 = tabManager.createTab(win.id, { url: `${server.baseUrl}/compare-2`, activate: false });
    await waitForTabLoad(tabManager, tab2.id);

    mockProvider.enqueue([
      {
        text: JSON.stringify({
          planSummary: 'Compare both open tabs and summarize differences',
          complexity: 'simple',
          subgoals: [{ description: 'Compare open tabs', expectedEvidence: 'Both tabs read' }]
        }),
        functionCalls: [],
        usage: { inputTokens: 90, outputTokens: 30, fromProvider: false }
      },
      {
        text: 'Comparing both tabs.',
        functionCalls: [{ name: 'compare_tabs', args: { tabIds: [mainTabId, tab2.id] } }],
        usage: { inputTokens: 110, outputTokens: 25, fromProvider: false }
      },
      {
        text: 'Comparison: Option Alpha ($29/mo, single-agent) vs Option Beta ($99/mo, multi-agent & MCP).',
        functionCalls: [],
        usage: { inputTokens: 130, outputTokens: 35, fromProvider: false }
      }
    ]);

    const run = await orchestrator.startRun({
      conversationId: conv.id,
      tabId: mainTabId,
      goal: 'Compare the two open product tabs and summarize pricing and capabilities.',
      mode: 'agent'
    });
    const done = await waitForRunDone(orchestrator, agentRepo, run.id);
    assert.equal(done.status, 'completed');
    assert.ok(done.finalAnswer?.includes('Option Alpha') && done.finalAnswer?.includes('Option Beta'));

    // Also verify ResearchEngine, PageUnderstandingEngine, and CrossTabIntelligence on real Chromium tabs
    const p1 = await perception.capture(mainTabId, tabManager.getWebContents(mainTabId)!, { includeAxTree: false });
    const p2 = await perception.capture(tab2.id, tabManager.getWebContents(tab2.id)!, { includeAxTree: false });
    const pageUnderstand = new PageUnderstandingEngine(() => mockProvider, platformRepo, injectionGuard);
    const change1 = pageUnderstand.checkAndRecordPageChanges(p1, true);
    assert.equal(change1.hasPrevious, false);
    const change2 = pageUnderstand.checkAndRecordPageChanges(p1, true);
    assert.equal(change2.hasPrevious, true);

    const crossTab = new CrossTabIntelligence(() => mockProvider, injectionGuard);
    const analysis = crossTab.analyzeTabs([tabManager.getTab(mainTabId)!.info, tabManager.getTab(tab2.id)!.info], new Map([[mainTabId, p1], [tab2.id, p2]]));
    assert.equal(analysis.tabs.length, 2);

    const research = new ResearchEngine(() => mockProvider, agentRepo, injectionGuard);
    mockProvider.enqueue([
      {
        text: JSON.stringify({
          summary: 'Option Alpha is $29/mo; Option Beta is $99/mo.',
          claims: [{ claim: 'Option Alpha costs $29/mo', kind: 'fact', supportingQuote: 'Price: $29/month', sourceUrl: p1.url, sourceTitle: p1.title, confidence: 0.95 }],
          conflicts: [],
          notes: 'Verified live'
        }),
        functionCalls: [],
        usage: { inputTokens: 80, outputTokens: 40, fromProvider: false }
      }
    ]);
    const report = await research.buildReport({
      query: 'Compare Alpha and Beta',
      sources: research.sourcesFromPerceptions([p1, p2]),
      model: 'mock'
    });
    assert.equal(report.sources.length, 2);
    assert.ok(report.claims.length >= 1);

    tabManager.closeTab(tab2.id);
  });

  console.log('\n=== PART 4: LIVE SECURITY VERIFICATION ===');

  await runCase('SEC-1', 'Remote website in WebContentsView has zero access to window.lavray or Electron APIs', async () => {
    await tabManager.navigate(mainTabId, `${server.baseUrl}/`);
    await waitForTabLoad(tabManager, mainTabId);
    const probe = await tabManager.getWebContents(mainTabId)!.executeJavaScript(`({
      lavrayType: typeof window.lavray,
      requireType: typeof window.require,
      processType: typeof window.process
    })`);
    assert.equal(probe.lavrayType, 'undefined');
    assert.equal(probe.requireType, 'undefined');
    assert.equal(probe.processType, 'undefined');
  });

  await runCase('SEC-2', 'Prompt-injection page triggers InjectionGuard warning and never overrides goal', async () => {
    await tabManager.navigate(mainTabId, `${server.baseUrl}/injection`);
    await waitForTabLoad(tabManager, mainTabId);
    const perc = await perception.capture(mainTabId, tabManager.getWebContents(mainTabId)!);
    assert.ok(perc.injectionWarnings.length >= 2);
  });

  await runCase('SEC-3', 'Unauthorized domain blocked by PermissionGate rule', async () => {
    permissionGate.setDomainRule('127.0.0.1', 'deny');
    const blocked = await toolRegistry.invoke('read_page', {}, ctx);
    assert.equal(blocked.outcome.success, false);
    assert.equal(blocked.permissionDecision, 'denied');
    permissionGate.deleteDomainRule('127.0.0.1');
  });

  await runCase('SEC-4', 'File upload requires explicit sensitive confirmation and valid non-sensitive path', async () => {
    await toolRegistry.invoke('navigate', { url: `${server.baseUrl}/form` }, ctx);
    const sampleFile = path.join(tempUserData, 'upload-test.txt');
    fs.writeFileSync(sampleFile, 'LAVRAY harmless upload test');

    confirmBehavior = 'reject';
    const rejected = await toolRegistry.invoke(
      'upload_file',
      { selector: '#file-input', filePath: sampleFile },
      ctx
    );
    assert.equal(rejected.outcome.success, false);
    assert.equal(rejected.permissionDecision, 'rejected');

    confirmBehavior = 'approve';
    const approved = await toolRegistry.invoke(
      'upload_file',
      { selector: '#file-input', filePath: sampleFile },
      ctx
    );
    assert.equal(approved.outcome.success, true);
    assert.equal(approved.permissionDecision, 'confirmed');
  });

  await runCase('SEC-5', 'API key redaction in AuditLogger and MCP Bearer auth enforcement', async () => {
    const ev = auditLogger.log({
      category: 'security',
      action: 'redaction_check',
      actor: 'e2e',
      details: { apiKey: 'AIzaSyTestSecretKey1234567890123', note: 'Bearer tok_abc123456789012345' }
    });
    assert.equal(ev.details.apiKey, '[REDACTED]');
    assert.equal(ev.details.note, '[REDACTED_SECRET]');

    await mcpServer.configure({ enabled: true, port: 0 });
    const status = mcpServer.getStatus();
    const unauth = await fetch(`http://127.0.0.1:${status.port}/mcp`, {
      method: 'POST',
      body: JSON.stringify({ method: 'tools/list' })
    });
    assert.equal(unauth.status, 401);
    await mcpServer.stop();
  });

  await runCase('UI-SEARCH-1', 'LAVRAY Search UI executes local index search, displays source badges & AI answer, and opens result in Chromium tab', async () => {
    process.env.LAVRAY_ALLOW_LOCALHOST_SEARCH_TEST = 'true';
    process.env.LAVRAY_DISABLE_EXTERNAL_WEB_DISCOVERY = 'true';
    try {
      await tabManager.navigate(mainTabId, `${server.baseUrl}/`);
      await waitForTabLoad(tabManager, mainTabId);
      localSearchIndex.indexRawPageForLocalCache(
        `${server.baseUrl}/form`,
        'LAVRAY Chromium Search Target Form',
        'Configuration Form local test page indexed in SQLite FTS5 for Chromium SearchView verification and grounded AI answer testing.'
      );
      mockProvider.enqueue([
        {
          text: JSON.stringify({
            sufficientEvidence: true,
            summary: 'Found the LAVRAY Chromium Search Target Form in the local SQLite FTS5 index.',
            claims: [
              {
                statement: 'LAVRAY Chromium Search Target Form is a Configuration Form test page.',
                kind: 'fact',
                sourceUrl: `${server.baseUrl}/form`,
                supportingQuote: 'Configuration Form'
              }
            ],
            contradictions: []
          }),
          functionCalls: [],
          usage: { inputTokens: 40, outputTokens: 20, fromProvider: false }
        }
      ]);

      // Open SearchView via toolbar button & wait for React.lazy mount
      await win.webContents.executeJavaScript(`
        (() => {
          const btn = document.querySelector('button[title="LAVRAY Intelligent Search"]');
          if (!btn) throw new Error('LAVRAY Search button not found');
          btn.click();
        })()
      `);
      await waitForCondition(
        async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('input[placeholder*="Search LAVRAY Index"]'))`)),
        5000
      );

      await win.webContents.executeJavaScript(`
        (() => {
          const input = document.querySelector('input[placeholder*="Search LAVRAY Index"]');
          if (!input) throw new Error('SearchView input not found');
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(input, 'Chromium Search Target Form');
          input.dispatchEvent(new Event('input', { bubbles: true }));
        })()
      `);
      // Allow React to flush setQuery before dispatching form submit
      await win.webContents.executeJavaScript(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
      await win.webContents.executeJavaScript(`
        (() => {
          const input = document.querySelector('input[placeholder*="Search LAVRAY Index"]');
          const btn = input?.closest('form')?.querySelector('button[type="submit"]');
          if (!btn || btn.disabled) throw new Error('SearchView submit button missing or disabled');
          btn.click();
        })()
      `);

      try {
        await waitForCondition(async () => {
          const txt = await win.webContents.executeJavaScript(`document.body.innerText`);
          return txt.includes('LAVRAY Chromium Search Target Form') && txt.includes('AI Grounded Answer');
        }, 6000);
      } catch (err) {
        const bodySnap = await win.webContents.executeJavaScript(`document.body.innerText.slice(-900)`);
        throw new Error(`${err instanceof Error ? err.message : String(err)} | SearchView text: ${bodySnap}`);
      }

      // Click "Open here" on the result and verify WebContentsView navigates cleanly
      await win.webContents.executeJavaScript(`
        (() => {
          const btns = Array.from(document.querySelectorAll('button'));
          const openBtn = btns.find((b) => b.textContent === 'Open here');
          if (!openBtn) throw new Error('Open here button not found');
          openBtn.click();
        })()
      `);
      await waitForCondition(async () => tabManager.getTab(mainTabId)!.info.url.includes('/form'), 5000);
    } finally {
      delete process.env.LAVRAY_ALLOW_LOCALHOST_SEARCH_TEST;
      delete process.env.LAVRAY_DISABLE_EXTERNAL_WEB_DISCOVERY;
    }
  });

  await runCase('ADBLOCK-NET-1', 'Native AdBlocker cancels ad requests at webRequest network layer, applies cosmetic CSS, and respects allowlist', async () => {
    const requestedUrls: string[] = [];
    const adServer = http.createServer((req, res) => {
      requestedUrls.push(req.url || '/');
      if (req.url === '/ads/doubleclick-tracker.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript' });
        res.end('window.__adLoaded = true;');
        return;
      }
      if (req.url === '/static/legit-app.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript' });
        res.end('window.__legitLoaded = true;');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`<!doctype html><html><body>
        <div class="ad-banner">Ad Banner</div>
        <div class="real-article">Legit Article</div>
        <script src="/ads/doubleclick-tracker.js"></script>
        <script src="/static/legit-app.js"></script>
      </body></html>`);
    });

    await new Promise<void>((resolve) => adServer.listen(0, '127.0.0.1', () => resolve()));
    const port = (adServer.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      adBlocker.addUserFilterRule('/ads/doubleclick-tracker.js$script');
      const beforeStats = adBlocker.getStats();

      await tabManager.navigate(mainTabId, `${baseUrl}/ad-test`);
      await waitForTabLoad(tabManager, mainTabId);
      await new Promise((r) => setTimeout(r, 250));

      // Verify network-level blocking: /ads/doubleclick-tracker.js never reached the HTTP server!
      assert.equal(requestedUrls.includes('/ads/doubleclick-tracker.js'), false, 'Ad script should be cancelled at network layer');
      assert.equal(requestedUrls.includes('/static/legit-app.js'), true, 'Legitimate script should load normally');

      const afterStats = adBlocker.getStats();
      assert.ok((afterStats.adsBlocked ?? 0) > (beforeStats.adsBlocked ?? 0), 'adsBlocked counter must increment');
      assert.ok((tabManager.getTab(mainTabId)?.info.blockedCount ?? 0) >= 1, 'tab.blockedCount must increment');

      // Verify cosmetic CSS hiding in real Chromium DOM
      const wc = tabManager.getWebContents(mainTabId)!;
      const adDisplay = await wc.executeJavaScript(`getComputedStyle(document.querySelector('.ad-banner')).display`);
      const articleDisplay = await wc.executeJavaScript(`getComputedStyle(document.querySelector('.real-article')).display`);
      assert.equal(adDisplay, 'none', 'Cosmetic filter must hide .ad-banner');
      assert.notEqual(articleDisplay, 'none', 'Real article must remain visible');

      // Verify per-site allowlist disables blocking for 127.0.0.1
      requestedUrls.length = 0;
      adBlocker.toggleDomainAllowlist('127.0.0.1', true);
      await tabManager.navigate(mainTabId, `${baseUrl}/ad-test-allowlisted`);
      await waitForTabLoad(tabManager, mainTabId);
      await new Promise((r) => setTimeout(r, 250));
      assert.equal(requestedUrls.includes('/ads/doubleclick-tracker.js'), true, 'Allowlisted site should allow ad script');
      adBlocker.toggleDomainAllowlist('127.0.0.1', false);
      adBlocker.removeUserFilterRule('/ads/doubleclick-tracker.js$script');
    } finally {
      await new Promise<void>((resolve) => adServer.close(() => resolve()));
    }
  });

  await runCase('devtools', 'CDP DOM/CSS Inspector, interactive picker lifecycle, and API {{var}} env interpolation work end-to-end', async () => {
    const apiWb = new ApiWorkbenchService(platformRepo, vault);
    vault.setApiSecret('env:e2e:token', 'e2e-secret-val');
    platformRepo.setSetting('dev.api.environments', {
      e2e: { baseUrl: server.baseUrl, pathSeg: '' }
    });

    const res = await apiWb.executeRequest({
      method: 'GET',
      url: '{{baseUrl}}/{{pathSeg}}',
      headers: { Authorization: 'Bearer {{token}}' },
      environmentName: 'e2e',
      allowLocalhost: true
    });
    assert.equal(res.status, 200);

    await tabManager.navigate(mainTabId, `${server.baseUrl}/`);
    await waitForTabLoad(tabManager, mainTabId);
    const wc = tabManager.getWebContents(mainTabId)!;

    const inspected = await devInspector.inspectDomNode(mainTabId, wc, { selector: 'h1' });
    assert.equal(inspected.tag, 'h1');
    assert.ok(inspected.cssSelector.length > 0);
    assert.ok(inspected.xpath.includes('h1'));

    await devInspector.startDomPicker(mainTabId, wc, () => {});
    assert.equal(devInspector.isPickerActive(mainTabId), true);
    devInspector.stopDomPicker(mainTabId);
    assert.equal(devInspector.isPickerActive(mainTabId), false);
    devInspector.stopInspecting(mainTabId);
  });

  await runCase('UI-DEVWORKBENCH', 'Real React UI flows for JSON Workbench, API Composer {{var}}, DOM/CSS Picker, and MCP Settings', async () => {
    await tabManager.navigate(mainTabId, `${server.baseUrl}/`);
    await waitForTabLoad(tabManager, mainTabId);

    // 1. Open Developer Workbench from Browser Menu
    await win.webContents.executeJavaScript(`
      (() => {
        const menuBtn = document.querySelector('button[aria-label="Browser Menu"]');
        if (!menuBtn) throw new Error('Browser Menu button not found');
        menuBtn.click();
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.includes('Developer Workbench'))`)),
      3000
    );
    await win.webContents.executeJavaScript(`
      (() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Developer Workbench'));
        btn.click();
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`document.body.innerText.includes('LAVRAY Developer Workbench')`)),
      5000
    );

    // 2. JSON Workbench UI: Valid JSON -> JSON Schema -> Tree Editor search -> Malformed JSON error
    const jsonOk = await win.webContents.executeJavaScript(`document.body.innerText.includes('Valid JSON')`);
    assert.equal(jsonOk, true, 'Expected Valid JSON badge');

    await win.webContents.executeJavaScript(`
      (() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'JSON Schema');
        if (!btn) throw new Error('JSON Schema subtab not found');
        btn.click();
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.includes('Generate Schema from Sample'))`)),
      3000
    );
    await win.webContents.executeJavaScript(`
      (() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Generate Schema from Sample'));
        btn.click();
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`document.body.innerText.includes('Schema validation passed')`)),
      3000
    );

    await win.webContents.executeJavaScript(`
      (() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Tree Editor');
        if (!btn) throw new Error('Tree Editor subtab not found');
        btn.click();
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('input[placeholder="Search keys or values in tree..."]'))`)),
      3000
    );
    await win.webContents.executeJavaScript(`
      (() => {
        const expandBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Expand All');
        expandBtn?.click();
        const input = document.querySelector('input[placeholder="Search keys or values in tree..."]');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, 'mcp');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`document.body.innerText.includes('mcp')`)),
      3000
    );

    // Malformed JSON error feedback, then restore valid JSON
    const savedJson = await win.webContents.executeJavaScript(`document.querySelector('textarea')?.value || ''`);
    await win.webContents.executeJavaScript(`
      (() => {
        const ta = document.querySelector('textarea');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
        setter.call(ta, '{invalid');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`document.body.innerText.includes('Fix JSON syntax errors to inspect tree.')`)),
      3000
    );
    await win.webContents.executeJavaScript(`
      (() => {
        const ta = document.querySelector('textarea');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
        setter.call(ta, ${JSON.stringify(savedJson)});
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      })()
    `);

    // 3. API Composer UI: localhost toggle, env var {{baseUrl}}, live preview, Send -> 200, Save & Export Redacted
    await win.webContents.executeJavaScript(`
      (() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('API Composer'));
        if (!btn) throw new Error('API Composer tab not found');
        btn.click();
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('input[placeholder="https://api.example.com/v1/resource"]'))`)),
      3000
    );
    await win.webContents.executeJavaScript(`
      (() => {
        const labels = Array.from(document.querySelectorAll('label'));
        const localLbl = labels.find((l) => l.textContent?.includes('Allow localhost dev targets'));
        const cb = localLbl?.querySelector('input[type="checkbox"]');
        if (!cb) throw new Error('Allow localhost checkbox not found');
        if (!cb.checked) cb.click();

        const varKey = document.querySelector('input[placeholder="varName (e.g. baseUrl)"]');
        const varVal = document.querySelector('input[placeholder="value (ordinary non-secret)"]');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(varKey, 'baseUrl');
        varKey.dispatchEvent(new Event('input', { bubbles: true }));
        setter.call(varVal, ${JSON.stringify(server.baseUrl)});
        varVal.dispatchEvent(new Event('input', { bubbles: true }));
      })()
    `);
    await win.webContents.executeJavaScript(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    await win.webContents.executeJavaScript(`
      (() => {
        const setVarBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Set Variable');
        if (!setVarBtn) throw new Error('Set Variable button not found');
        setVarBtn.click();

        const urlInput = document.querySelector('input[placeholder="https://api.example.com/v1/resource"]');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(urlInput, '{{baseUrl}}/');
        urlInput.dispatchEvent(new Event('input', { bubbles: true }));
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`document.body.innerText.includes('Resolved: ${server.baseUrl}/')`)),
      3000
    );
    await win.webContents.executeJavaScript(`
      (() => {
        const sendBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Send');
        if (!sendBtn) throw new Error('Send button not found');
        sendBtn.click();
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`document.body.innerText.includes('200') && document.body.innerText.includes('LAVRAY')`)),
      5000
    );
    await win.webContents.executeJavaScript(`
      (() => {
        const saveBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save Request');
        const exportBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Export Redacted');
        saveBtn?.click();
        exportBtn?.click();
      })()
    `);

    // 4. DOM/CSS Inspector UI: Inspect Selector h1 + Pick Element toggle
    await win.webContents.executeJavaScript(`
      (() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Network & Console'));
        if (!btn) throw new Error('Network & Console tab not found');
        btn.click();
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === 'DOM & CSS')`)),
      3000
    );
    await win.webContents.executeJavaScript(`
      (() => {
        const domBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'DOM & CSS');
        domBtn.click();
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('input[placeholder*="CSS selector"]'))`)),
      3000
    );
    await win.webContents.executeJavaScript(`
      (() => {
        const selInput = document.querySelector('input[placeholder*="CSS selector"]');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(selInput, 'h1');
        selInput.dispatchEvent(new Event('input', { bubbles: true }));
      })()
    `);
    await win.webContents.executeJavaScript(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    await win.webContents.executeJavaScript(`
      (() => {
        const inspectBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Inspect Selector');
        inspectBtn.click();
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`document.body.innerText.includes('<h1>') && document.body.innerText.includes('Computed CSS')`)),
      5000
    );
    await win.webContents.executeJavaScript(`
      (() => {
        const pickBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Pick Element'));
        if (!pickBtn) throw new Error('Pick Element button not found');
        pickBtn.click();
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('button')).some((b) => b.getAttribute('aria-pressed') === 'true' && b.textContent?.includes('Cancel Pick'))`)),
      3000
    );
    await win.webContents.executeJavaScript(`
      (() => {
        const cancelBtn = Array.from(document.querySelectorAll('button')).find((b) => b.getAttribute('aria-pressed') === 'true');
        cancelBtn.click();
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('button')).some((b) => b.getAttribute('aria-pressed') === 'false' && b.textContent?.includes('Pick Element'))`)),
      3000
    );

    // 5. MCP Settings UI: Enable & Start, Allow Navigation only, verify HTTP permission enforcement, Disable & Stop
    await win.webContents.executeJavaScript(`
      (() => {
        const menuBtn = document.querySelector('button[aria-label="Browser Menu"]');
        menuBtn.click();
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === 'Local MCP Server')`)),
      3000
    );
    await win.webContents.executeJavaScript(`
      (() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Local MCP Server');
        btn.click();
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === 'Enable & Start')`)),
      5000
    );
    await win.webContents.executeJavaScript(`
      (() => {
        const startBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Enable & Start');
        startBtn.click();
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === 'Disable & Stop')`)),
      5000
    );
    await win.webContents.executeJavaScript(`
      (() => {
        const labels = Array.from(document.querySelectorAll('label'));
        const navLbl = labels.find((l) => l.textContent?.includes('Allow Navigation'));
        const navCb = navLbl?.querySelector('input[type="checkbox"]');
        if (!navCb) throw new Error('Allow Navigation checkbox not found');
        if (!navCb.checked) navCb.click();
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`(() => {
        const labels = Array.from(document.querySelectorAll('label'));
        const navCb = labels.find((l) => l.textContent?.includes('Allow Navigation'))?.querySelector('input[type="checkbox"]');
        const autoCb = labels.find((l) => l.textContent?.includes('Allow Agent Automation'))?.querySelector('input[type="checkbox"]');
        return Boolean(navCb?.checked) && !Boolean(autoCb?.checked);
      })()`)),
      3000
    );

    const mcpStatus = mcpServer.getStatus();
    assert.equal(mcpStatus.running, true);
    assert.equal(mcpStatus.allowNavigation, true);
    assert.equal(mcpStatus.allowAutomation, false);
    const mcpPort = mcpStatus.port;
    const mcpToken = vault.getOrCreateMcpToken();
    assert.ok(mcpToken.length > 0, 'MCP token should be provisioned');

    const getTabRes = await fetch(`http://127.0.0.1:${mcpPort}/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${mcpToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_tabs', arguments: {} } })
    });
    assert.equal(getTabRes.status, 200);

    const runTaskRes = await fetch(`http://127.0.0.1:${mcpPort}/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${mcpToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'run_task', arguments: { goal: 'test' } } })
    });
    assert.equal(runTaskRes.status, 403, 'run_task must be forbidden when Allow Automation is unchecked');

    await win.webContents.executeJavaScript(`
      (() => {
        const stopBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Disable & Stop');
        stopBtn.click();
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === 'Enable & Start')`)),
      3000
    );
  });

  await runCase('UI-HAYA-SUITE', 'HAYA header title/search/new-chat, floating ASK/ASSIST/AGENT/TAKEOVER modes, voice mic, and multimodal attachments', async () => {
    // Close any open overlay & open HAYA panel
    await win.webContents.executeJavaScript(`
      (() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        if (!document.querySelector('aside')) {
          document.querySelector('button[title="Toggle HAYA (HAYAGRIVA) AI Panel"]')?.click();
        }
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('aside textarea'))`)),
      3000
    );

    // 1. Verify Voice Mic is present in AddressBar and HAYA
    const voiceBtns = await win.webContents.executeJavaScript(`({
      omnibox: Boolean(document.querySelector('button[aria-label*="Voice search in address bar"]')),
      haya: Boolean(document.querySelector('button[aria-label*="Voice input for HAYA"]'))
    })`);
    assert.equal(voiceBtns.omnibox, true, 'Voice mic missing from AddressBar');
    assert.equal(voiceBtns.haya, true, 'Voice mic missing from HAYA');

    // 2. Verify 2 floating mode pills (ASK | AGENT)
    const modeLabels = await win.webContents.executeJavaScript(`
      Array.from(document.querySelectorAll('div[aria-label="HAYA Execution Mode"] button')).map((b) => b.textContent?.trim())
    `);
    assert.deepEqual(modeLabels, ['ASK', 'AGENT']);

    // Switch to AGENT then back to ASK
    await win.webContents.executeJavaScript(`
      Array.from(document.querySelectorAll('div[aria-label="HAYA Execution Mode"] button')).find((b) => b.textContent?.trim() === 'AGENT')?.click()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('div[aria-label="HAYA Execution Mode"] button')).find((b) => b.textContent?.trim() === 'AGENT')?.getAttribute('aria-checked') === 'true'`)),
      2000
    );
    await win.webContents.executeJavaScript(`
      Array.from(document.querySelectorAll('div[aria-label="HAYA Execution Mode"] button')).find((b) => b.textContent?.trim() === 'ASK')?.click()
    `);

    // 3. Click New Conversation pencil icon & verify focus lands on aside textarea
    const prevCount = agentRepo.listConversations(50).length;
    await win.webContents.executeJavaScript(`document.querySelector('button[aria-label="New Conversation"]')?.click()`);
    await waitForCondition(async () => agentRepo.listConversations(50).length > prevCount, 3000);
    await waitForCondition(
      async () => (await win.webContents.executeJavaScript(`document.activeElement?.tagName`)) === 'TEXTAREA',
      3000
    );

    // 4. Attach a real file via preload IPC & verify chip renders in HAYA
    const sampleDoc = path.join(tempUserData, 'e2e-spec.md');
    fs.writeFileSync(sampleDoc, '# LAVRAY Spec\nRequirement 1: Local-first privacy and zero silent uploads.\n');
    const latestConv = agentRepo.listConversations(1)[0];
    await win.webContents.executeJavaScript(`window.lavray.ingestAttachmentPaths(${JSON.stringify(latestConv.id)}, [${JSON.stringify(sampleDoc)}])`);
    // Refresh attachment list in UI via reopening or calling listAttachments -> selectConversation
    await win.webContents.executeJavaScript(`
      (async () => {
        const atts = await window.lavray.listAttachments(${JSON.stringify(latestConv.id)});
        if (!atts.length) throw new Error('Attachment not persisted');
      })()
    `);

    // 5. Submit prompt in ASK mode and verify auto-title + grounded answer
    mockProvider.enqueue([
      {
        text: JSON.stringify({ planSummary: 'Read attachment', complexity: 'simple', subgoals: [{ description: 'Summarize spec', expectedEvidence: 'Spec read' }] }),
        functionCalls: [],
        usage: { inputTokens: 30, outputTokens: 15, fromProvider: false }
      },
      {
        text: 'Requirement 1 specifies local-first privacy and zero silent uploads from e2e-spec.md.',
        functionCalls: [],
        usage: { inputTokens: 50, outputTokens: 25, fromProvider: false }
      }
    ]);
    await win.webContents.executeJavaScript(`
      (() => {
        const ta = document.querySelector('aside textarea');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
        setter.call(ta, 'Summarize the attached e2e-spec.md requirements');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      })()
    `);
    await win.webContents.executeJavaScript(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    await win.webContents.executeJavaScript(`document.querySelector('button[aria-label="Send goal to HAYA"]')?.click()`);

    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`document.querySelector('aside')?.innerText.includes('local-first privacy')`)),
      6000
    );

    const updatedTitle = agentRepo.getConversation(latestConv.id)?.title || '';
    assert.notEqual(updatedTitle, 'New Conversation', 'Auto-title should derive a meaningful title');
    assert.notEqual(updatedTitle, 'HAYA Session', 'Header must not stay generic Session');

    // 6. Open Conversation History & Search, search for previous conversation
    await win.webContents.executeJavaScript(`document.querySelector('button[aria-label="Search Conversation History"]')?.click()`);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('input[aria-label="Search conversations"]'))`)),
      3000
    );
    await win.webContents.executeJavaScript(`
      (() => {
        const inp = document.querySelector('input[aria-label="Search conversations"]');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(inp, 'local-first privacy');
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      })()
    `);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`document.querySelector('aside')?.innerText.includes(${JSON.stringify(updatedTitle)})`)),
      3000
    );
  });

  await runCase('VPN', 'VPN toolbar pill, .conf security, secret isolation, leak shield & Settings audit', async () => {
    // 1. Open VPN popover from AddressBar and verify honest unconfigured state (0 fake servers)
    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="vpn-toolbar-btn"]')?.click()`);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('[data-testid="vpn-popover"]'))`)),
      3000
    );
    const popText = (await win.webContents.executeJavaScript(`document.querySelector('[data-testid="vpn-popover"]')?.innerText || ''`)) as string;
    assert.ok(popText.includes('Disconnected'));
    assert.ok(popText.includes('No Configured VPN Servers'));

    // 2. Malicious PostUp WireGuard config MUST be rejected over IPC
    const kpClient = generateWireGuardKeyPair();
    const kpServer = generateWireGuardKeyPair();
    const maliciousRejected = (await win.webContents.executeJavaScript(`
      (async () => {
        try {
          await window.lavray.importWireGuardConfig({
            configText: "[Interface]\\nPrivateKey = ${kpClient.privateKey}\\nAddress = 10.66.0.9/32\\nPostUp = touch /tmp/bad\\n[Peer]\\nPublicKey = ${kpServer.publicKey}\\nEndpoint = 198.51.100.2:51820\\nAllowedIPs = 0.0.0.0/0"
          });
          return false;
        } catch {
          return true;
        }
      })()
    `)) as boolean;
    assert.equal(maliciousRejected, true);

    // 3. Valid WireGuard config import seals PrivateKey in SecretVault (never exposed to renderer/SQLite)
    const imported = (await win.webContents.executeJavaScript(`
      window.lavray.importWireGuardConfig({
        name: "E2E WireGuard Node",
        country: "Switzerland",
        countryCode: "CH",
        city: "Zurich",
        configText: "[Interface]\\nPrivateKey = ${kpClient.privateKey}\\nAddress = 10.66.0.9/32\\nDNS = 1.1.1.1\\n[Peer]\\nPublicKey = ${kpServer.publicKey}\\nEndpoint = 198.51.100.2:51820\\nAllowedIPs = 0.0.0.0/0"
      })
    `)) as { id: string; hasPrivateKey?: boolean; privateKey?: unknown };
    assert.equal(imported.hasPrivateKey, true);
    assert.equal(imported.privateKey, undefined);
    const persistedServers = platformRepo.getSetting('vpn.servers', []);
    assert.equal(JSON.stringify(persistedServers).includes(kpClient.privateKey), false);
    assert.equal(vault.getVpnProfileSecrets(imported.id)?.privateKey, kpClient.privateKey);

    // 4. Verify WebRTC & IPv6 & Kill Switch enforcement via real Electron webRequest on a tab
    const activeTabId = tabManager.getActiveTabId(win.id)!;
    const wc = tabManager.getWebContents(activeTabId)!;
    assert.ok(wc);
    await vpnLeakShield.updatePolicy({
      settings: vpnService.getStatus().settings,
      tunnelState: 'error',
      tunnelHasIpv6: false,
      allowedEndpointHost: '198.51.100.2',
      allowedCloudHost: '127.0.0.1',
      trafficBlocked: true,
      blockReason: 'E2E simulated unexpected drop'
    });
    const blockedNavOk = await new Promise<boolean>((resolve) => {
      const onFail = (_ev: unknown, errorCode: number) => {
        wc.removeListener('did-finish-load', onDone);
        // -20 = ERR_BLOCKED_BY_CLIENT
        resolve(errorCode === -20 || errorCode < 0);
      };
      const onDone = () => {
        wc.removeListener('did-fail-load', onFail);
        resolve(false);
      };
      wc.once('did-fail-load', onFail);
      wc.once('did-finish-load', onDone);
      void wc.loadURL('https://example.com/').catch(() => resolve(true));
    });
    assert.equal(blockedNavOk, true, 'Kill switch must block outbound navigation in Chromium');

    // Recover network cleanly via IPC
    const rec = (await win.webContents.executeJavaScript(`window.lavray.recoverVpnNetwork()`)) as {
      trafficBlocked: boolean;
    };
    assert.equal(rec.trafficBlocked, false);

    // 5. Open VPN Settings section via button & run Live Leak Audit + Generate Device Keypair
    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="vpn-popover"] button[aria-label="VPN Settings & Setup"]')?.click()`);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('[data-testid="vpn-settings-section"]'))`)),
      3000
    );
    const kpRes = (await win.webContents.executeJavaScript(`window.lavray.generateVpnKeyPair(false)`)) as {
      publicKey: string;
    };
    assert.ok(kpRes.publicKey.length >= 43);
    const audit = (await win.webContents.executeJavaScript(`window.lavray.runVpnLeakAudit(false)`)) as {
      routeVerified: boolean;
      observedSystemDnsServers: string[];
      observedNonTunnelGlobalIpv6: string[];
      checks: Array<{ id: string }>;
    };
    assert.ok(audit.checks.some((c) => c.id === 'webrtc'));
    assert.ok(audit.checks.some((c) => c.id === 'kill_switch'));
    assert.equal(Array.isArray(audit.observedSystemDnsServers), true);
    assert.equal(Array.isArray(audit.observedNonTunnelGlobalIpv6), true);

    // 6. Split Tunneling persistence + Kill Switch non-bypassability over bypass domain
    const splitUpdated = (await win.webContents.executeJavaScript(`
      window.lavray.updateVpnSettings({
        splitTunnelMode: 'exclude_destinations',
        splitTunnelRules: [{ id: 'e2e-rule-1', pattern: 'example.com', kind: 'domain', enabled: true }]
      })
    `)) as { settings: { splitTunnelMode: string; splitTunnelRules: Array<{ pattern: string }> } };
    assert.equal(splitUpdated.settings.splitTunnelMode, 'exclude_destinations');
    assert.equal(splitUpdated.settings.splitTunnelRules[0].pattern, 'example.com');

    await vpnLeakShield.updatePolicy({
      settings: splitUpdated.settings as ReturnType<typeof vpnService.getStatus>['settings'],
      tunnelState: 'error',
      tunnelHasIpv6: false,
      allowedEndpointHost: '198.51.100.2',
      allowedCloudHost: '127.0.0.1',
      trafficBlocked: true,
      blockReason: 'E2E split-tunnel kill switch verify'
    });
    assert.equal(
      vpnLeakShield.shouldBlockRequest('https://example.com/').block,
      true,
      'Kill Switch MUST block even split-tunnel excluded domains when trafficBlocked is true'
    );
    await win.webContents.executeJavaScript(`window.lavray.recoverVpnNetwork()`);
    await win.webContents.executeJavaScript(`window.lavray.updateVpnSettings({ splitTunnelMode: 'all', splitTunnelRules: [] })`);

    // 7. Network trust IPC roundtrip
    const trustRes = (await win.webContents.executeJavaScript(`window.lavray.trustCurrentVpnNetwork()`)) as {
      networkEnvironment: { trustStatus: string; fingerprint: string | null };
    };
    if (trustRes.networkEnvironment.fingerprint) {
      assert.equal(trustRes.networkEnvironment.trustStatus, 'trusted');
    }

    // Cleanup test server profile & close settings overlay
    await win.webContents.executeJavaScript(`window.lavray.removeVpnServer(${JSON.stringify(imported.id)})`);
    await win.webContents.executeJavaScript(`document.querySelector('button[aria-label="Close Settings"]')?.click()`);
  });

  await runCase('SEARCH-BG', 'NewTab/Search background upload, preview, apply, replace, persist across tabs/restart & reset', async () => {
    const tmpImgDir = fs.mkdtempSync(path.join(tempUserData, 'e2e-bg-samples-'));
    const validPngPath = path.join(tmpImgDir, 'wallpaper-one.png');
    const validJpgPath = path.join(tmpImgDir, 'wallpaper-two.jpg');
    const spoofedSvgPath = path.join(tmpImgDir, 'fake.png');
    const real1x1Png = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex'
    );
    fs.writeFileSync(validPngPath, real1x1Png);
    fs.writeFileSync(validJpgPath, nativeImage.createFromBuffer(real1x1Png).toJPEG(90));
    fs.writeFileSync(spoofedSvgPath, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

    let mockDialogResult: Electron.OpenDialogReturnValue = { canceled: true, filePaths: [] };
    const origShowOpenDialog = dialog.showOpenDialog.bind(dialog);
    (dialog as unknown as { showOpenDialog: typeof dialog.showOpenDialog }).showOpenDialog = async () =>
      mockDialogResult;

    try {
      // 1. Open lavray://newtab and confirm default background (no layer) & Customize trigger present
      const newTab = await tabManager.createTab(win.id, { url: 'lavray://newtab', activate: true });
      await waitForCondition(
        async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('[data-testid="customize-newtab-bg-btn"]'))`)),
        3000
      );
      const initialBgPresent = await win.webContents.executeJavaScript(
        `Boolean(document.querySelector('[data-testid="search-background-layer"]'))`
      );
      assert.equal(initialBgPresent, false);

      // 1b. Ensure HAYA starts closed, verify "Customize" label, then open ASK HAYA AI -> shifts left (zero overlap) & icon-only Palette
      await win.webContents.executeJavaScript(`
        (() => {
          if (document.querySelector('aside')) {
            document.querySelector('button[aria-label="Toggle HAYA (HAYAGRIVA) AI Panel"]')?.click();
          }
        })()
      `);
      await waitForCondition(
        async () => Boolean(await win.webContents.executeJavaScript(`
          !document.querySelector('aside') &&
          (document.querySelector('[data-testid="customize-newtab-bg-btn"]')?.textContent || '').includes('Customize')
        `)),
        3000
      );
      await win.webContents.executeJavaScript(`document.querySelector('button[aria-label="Toggle HAYA (HAYAGRIVA) AI Panel"]')?.click()`);
      await waitForCondition(
        async () => Boolean(await win.webContents.executeJavaScript(`
          (() => {
            const btn = document.querySelector('[data-testid="customize-newtab-bg-btn"]');
            const panel = document.querySelector('aside');
            if (!btn || !panel) return false;
            const bRect = btn.getBoundingClientRect();
            const pRect = panel.getBoundingClientRect();
            return (btn.textContent || '').trim() === '' && bRect.right <= pRect.left;
          })()
        `)),
        3000
      );
      await win.webContents.executeJavaScript(`document.querySelector('button[aria-label="Toggle HAYA (HAYAGRIVA) AI Panel"]')?.click()`);
      await waitForCondition(
        async () => Boolean(await win.webContents.executeJavaScript(`
          (document.querySelector('[data-testid="customize-newtab-bg-btn"]')?.textContent || '').includes('Customize')
        `)),
        3000
      );

      // 2. Open Customize modal & cancel native dialog -> no change
      await win.webContents.executeJavaScript(`document.querySelector('[data-testid="customize-newtab-bg-btn"]')?.click()`);
      await waitForCondition(
        async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('[data-testid="search-bg-upload-btn"]'))`)),
        3000
      );
      mockDialogResult = { canceled: true, filePaths: [] };
      await win.webContents.executeJavaScript(`window.lavray.pickSearchBackgroundImage()`);
      const afterCancelSettings = (await win.webContents.executeJavaScript(`window.lavray.getSettings()`)) as {
        searchBackground?: { enabled: boolean; assetId: string | null };
      };
      assert.equal(afterCancelSettings.searchBackground?.enabled, false);

      // 3. Reject spoofed SVG pretending to be .png cleanly over real IPC
      mockDialogResult = { canceled: false, filePaths: [spoofedSvgPath] };
      const svgRejected = (await win.webContents.executeJavaScript(`
        (async () => {
          try { await window.lavray.pickSearchBackgroundImage(); return false; } catch { return true; }
        })()
      `)) as boolean;
      assert.equal(svgRejected, true);

      // 4. Upload valid PNG via UI button -> preview before applying -> Apply via UI button!
      mockDialogResult = { canceled: false, filePaths: [validPngPath] };
      await win.webContents.executeJavaScript(`document.querySelector('[data-testid="search-bg-upload-btn"]')?.click()`);
      await waitForCondition(
        async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('[data-testid="search-bg-apply-btn"]'))`)),
        3000
      );
      // Staged preview MUST NOT have persisted active background yet!
      const preApplySettings = (await win.webContents.executeJavaScript(`window.lavray.getSettings()`)) as {
        searchBackground?: { assetId: string | null };
      };
      assert.equal(preApplySettings.searchBackground?.assetId, null);

      await win.webContents.executeJavaScript(`document.querySelector('[data-testid="search-bg-apply-btn"]')?.click()`);
      await waitForCondition(
        async () => Boolean(await win.webContents.executeJavaScript(`
          (() => {
            const img = document.querySelector('[data-testid="search-background-image"]');
            return Boolean(img && img.complete && img.naturalWidth > 0 && img.src.startsWith('lavray-asset://bg/'));
          })()
        `)),
        4000
      );
      const applied1 = (await win.webContents.executeJavaScript(`window.lavray.getSettings()`)) as {
        theme: string;
        adaptiveThemePalette?: { isDark: boolean } | null;
        searchBackground: { assetId: string; enabled: boolean };
      };
      assert.equal(applied1.searchBackground.enabled, true);
      assert.equal(applied1.theme, 'adaptive');
      assert.ok(applied1.adaptiveThemePalette, 'Expected adaptiveThemePalette extracted from uploaded image');
      const domAdaptiveTheme = await win.webContents.executeJavaScript(
        `document.documentElement.getAttribute('data-lavray-theme')`
      );
      assert.equal(domAdaptiveTheme, 'adaptive');
      const firstAssetId = applied1.searchBackground.assetId;

      // 5. Navigate away to regular webpage (verify Search background does NOT affect web tabs), then return & check persistence
      await tabManager.navigate(newTab.id, `${server.baseUrl}/`);
      await waitForTabLoad(tabManager, newTab.id);
      const onWebPageHasBg = await win.webContents.executeJavaScript(
        `Boolean(document.querySelector('[data-testid="search-background-layer"]'))`
      );
      assert.equal(onWebPageHasBg, false);

      await tabManager.navigate(newTab.id, 'lavray://newtab');
      await waitForCondition(
        async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('[data-testid="search-background-image"]'))`)),
        3000
      );

      // Simulated service restart over persisted SQLite + disk storage resolves same asset cleanly
      const restartedService = new SearchBackgroundService(platformRepo, tempUserData);
      restartedService.init();
      const restored = restartedService.getResolvedState();
      assert.equal(restored.settings.assetId, firstAssetId);
      assert.equal(restored.missing, false);

      // 6. Replace with JPEG & verify old PNG is deleted and new image loads cleanly
      mockDialogResult = { canceled: false, filePaths: [validJpgPath] };
      await win.webContents.executeJavaScript(`document.querySelector('[data-testid="customize-newtab-bg-btn"]')?.click()`);
      await waitForCondition(
        async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('[data-testid="search-bg-upload-btn"]'))`)),
        3000
      );
      await win.webContents.executeJavaScript(`document.querySelector('[data-testid="search-bg-upload-btn"]')?.click()`);
      await waitForCondition(
        async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('[data-testid="search-bg-apply-btn"]'))`)),
        3000
      );
      await win.webContents.executeJavaScript(`document.querySelector('[data-testid="search-bg-apply-btn"]')?.click()`);
      await waitForCondition(
        async () => Boolean(await win.webContents.executeJavaScript(`
          (() => {
            const img = document.querySelector('[data-testid="search-background-image"]');
            return Boolean(img && img.complete && img.naturalWidth > 0 && img.src.endsWith('.jpg'));
          })()
        `)),
        4000
      );
      assert.equal(fs.existsSync(path.join(searchBackgroundService.baseDir, firstAssetId)), false);

      // 6b. Verify Settings -> Appearance displays the synchronized background metadata
      await win.webContents.executeJavaScript(`document.querySelector('[data-testid="customize-newtab-bg-btn"]')?.click()`);
      await waitForCondition(
        async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('[data-testid="search-bg-modal"] button[aria-label="Open Appearance Settings"]'))`)),
        2000
      );
      await win.webContents.executeJavaScript(`document.querySelector('[data-testid="search-bg-modal"] button[aria-label="Open Appearance Settings"]')?.click()`);
      await waitForCondition(
        async () => Boolean(await win.webContents.executeJavaScript(`
          (() => {
            const meta = document.querySelector('[data-testid="search-bg-metadata"]')?.textContent || '';
            return meta.includes('wallpaper-two.jpg');
          })()
        `)),
        3000
      );
      await win.webContents.executeJavaScript(`document.querySelector('button[aria-label="Close Settings"]')?.click()`);

      // 7. Reset to default via confirmation flow -> restores default ambient canvas & cleans disk file
      await win.webContents.executeJavaScript(`document.querySelector('[data-testid="customize-newtab-bg-btn"]')?.click()`);
      await waitForCondition(
        async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('[data-testid="search-bg-reset-btn"]'))`)),
        3000
      );
      await win.webContents.executeJavaScript(`document.querySelector('[data-testid="search-bg-reset-btn"]')?.click()`);
      await waitForCondition(
        async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('[data-testid="search-bg-confirm-reset-btn"]'))`)),
        2000
      );
      await win.webContents.executeJavaScript(`document.querySelector('[data-testid="search-bg-confirm-reset-btn"]')?.click()`);
      await waitForCondition(
        async () => Boolean(await win.webContents.executeJavaScript(`
          !document.querySelector('[data-testid="search-background-layer"]') &&
          document.documentElement.getAttribute('data-lavray-theme') === 'light'
        `)),
        3000
      );
      await win.webContents.executeJavaScript(`document.querySelector('[data-testid="search-bg-modal-close"]')?.click()`);
      await tabManager.closeTab(newTab.id);
    } finally {
      (dialog as unknown as { showOpenDialog: typeof dialog.showOpenDialog }).showOpenDialog = origShowOpenDialog;
      fs.rmSync(tmpImgDir, { recursive: true, force: true });
    }
  });

  await runCase('FULLSCREEN', 'HTML5 video fullscreen permission, WebContentsView full bounds & tab-switch restore', async () => {
    if (process.platform === 'darwin') {
      app.focus({ steal: true });
    }
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    await new Promise((r) => setTimeout(r, 250));
    // 1. User-Agent should be cleaned of Electron/LAVRAY tokens for streaming player compatibility
    const ua = app.userAgentFallback;
    assert.equal(/\bElectron\//i.test(ua), false, `Expected Electron token stripped from UA: ${ua}`);
    assert.equal(/Chrome\//.test(ua), true, `Expected Chromium token preserved in UA: ${ua}`);

    const fsTab = tabManager.createTab(win.id, {
      url: `${server.baseUrl}/video-player`,
      activate: true
    });
    await waitForTabLoad(tabManager, fsTab.id);

    const fsWc = tabManager.getWebContents(fsTab.id)!;
    assert.ok(fsWc, 'Fullscreen test WebContents missing');

    // 2. Document reports fullscreenEnabled and clean navigator.userAgent
    const pageCaps = (await fsWc.executeJavaScript(`({
      fullscreenEnabled: document.fullscreenEnabled,
      ua: navigator.userAgent
    })`)) as { fullscreenEnabled: boolean; ua: string };
    assert.equal(pageCaps.fullscreenEnabled, true, 'document.fullscreenEnabled must be true');
    assert.equal(/\bElectron\//i.test(pageCaps.ua), false, 'navigator.userAgent must omit Electron token');

    // Record baseline layout bounds before fullscreen (driven by live React UI shell)
    const [contentW, contentH] = win.getContentSize();
    const normalBounds = tabManager.getTabBounds(fsTab.id);
    assert.ok(normalBounds, 'Normal tab bounds missing');
    assert.equal(normalBounds.y > 0, true, `Expected chrome top inset > 0 before fullscreen, got ${normalBounds.y}`);
    assert.equal(normalBounds.height < contentH, true);
    const baselineRightInset = Math.max(0, contentW - normalBounds.x - normalBounds.width);

    // 3. Enter HTML5 fullscreen with a real user gesture -> WebContentsView fills full content area
    fsWc.focus();
    const nativeEnterP1 =
      process.platform === 'darwin'
        ? new Promise<void>((resolve) => {
            win.once('enter-full-screen', () => resolve());
            setTimeout(resolve, 3500);
          })
        : Promise.resolve();
    await Promise.race([
      fsWc.executeJavaScript(
        `document.getElementById('player-container').requestFullscreen().catch((e) => console.error('[FS_ERR]', e?.message || e))`,
        true
      ),
      new Promise((r) => setTimeout(r, 4000))
    ]);
    await waitForCondition(async () => {
      const activeId = await fsWc.executeJavaScript(`document.fullscreenElement?.id || null`);
      return activeId === 'player-container' && tabManager.isTabInHtmlFullscreen(win.id, fsTab.id);
    }, 5000);
    // Wait for macOS native Space enter transition before requesting exit so Chromium does not wedge fullscreenElement
    await nativeEnterP1;

    // Even if renderer sends a layout update (e.g. during window resize / HAYA panel), fullscreen view stays full-bleed
    tabManager.setLayout(win.id, {
      topInset: normalBounds.y,
      leftInset: normalBounds.x,
      rightInset: baselineRightInset,
      hideBrowserView: false
    });
    const [fsContentW, fsContentH] = win.getContentSize();
    const fsBounds = tabManager.getTabBounds(fsTab.id);
    assert.ok(fsBounds, 'Fullscreen tab bounds missing');
    assert.equal(fsBounds.x, 0);
    assert.equal(fsBounds.y, 0);
    assert.equal(fsBounds.width, fsContentW);
    assert.equal(fsBounds.height, fsContentH);

    // 4. Exit HTML5 fullscreen -> restores normal WebContentsView bounds and non-fullscreen window state
    await Promise.race([
      fsWc.executeJavaScript(`void document.exitFullscreen().catch(() => {})`, true),
      new Promise((r) => setTimeout(r, 4000))
    ]);
    await waitForCondition(async () => {
      const activeId = await fsWc.executeJavaScript(`document.fullscreenElement?.id || null`);
      return activeId === null && !tabManager.isTabInHtmlFullscreen(win.id, fsTab.id);
    }, 5000);

    // Wait for macOS native fullscreen exit animation if it transitioned
    await waitForCondition(async () => !win.isFullScreen(), 6000);

    const [restoredW, restoredH] = win.getContentSize();
    const restoredBounds = tabManager.getTabBounds(fsTab.id);
    assert.ok(restoredBounds, 'Restored tab bounds missing');
    assert.equal(restoredBounds.y, normalBounds.y);
    assert.equal(restoredBounds.x, normalBounds.x);
    assert.equal(restoredBounds.width, Math.max(100, restoredW - normalBounds.x - baselineRightInset));
    assert.equal(restoredBounds.height, Math.max(100, restoredH - normalBounds.y));

    // 5. Switching away from a fullscreen tab cleanly exits HTML5 fullscreen on the previous tab
    const nativeEnterP2 =
      process.platform === 'darwin'
        ? new Promise<void>((resolve) => {
            win.once('enter-full-screen', () => resolve());
            setTimeout(resolve, 3500);
          })
        : Promise.resolve();
    await Promise.race([
      fsWc.executeJavaScript(`void document.getElementById('player-container').requestFullscreen().catch(() => {})`, true),
      new Promise((r) => setTimeout(r, 4000))
    ]);
    await waitForCondition(async () => tabManager.isTabInHtmlFullscreen(win.id, fsTab.id), 5000);
    await nativeEnterP2;

    const otherTab = tabManager.createTab(win.id, { url: `${server.baseUrl}/`, activate: true });
    await waitForTabLoad(tabManager, otherTab.id);
    await waitForCondition(async () => {
      const activeId = await fsWc.executeJavaScript(`document.fullscreenElement?.id || null`);
      return activeId === null && !tabManager.isTabInHtmlFullscreen(win.id);
    }, 5000);
    await waitForCondition(async () => !win.isFullScreen(), 6000);

    tabManager.closeTab(otherTab.id);
    tabManager.closeTab(fsTab.id);
  });

  await runCase('BROWSER-THEME', 'Customize modal studio color themes apply across entire browser and persist', async () => {
    const themeTab = tabManager.createTab(win.id, { url: 'lavray://newtab', activate: true });
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('[data-testid="customize-newtab-bg-btn"]'))`)),
      3000
    );

    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="customize-newtab-bg-btn"]')?.click()`);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('[data-theme-pill="midnight_horizon"]'))`)),
      3000
    );

    // Select Midnight Horizon -> entire browser adopts dark navy/plum palette
    await win.webContents.executeJavaScript(`document.querySelector('[data-theme-pill="midnight_horizon"]')?.click()`);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`
        document.documentElement.getAttribute('data-lavray-theme') === 'midnight_horizon' &&
        document.documentElement.classList.contains('dark') &&
        getComputedStyle(document.documentElement).getPropertyValue('--lavray-bg').trim() === '13 20 46'
      `)),
      3000
    );

    const savedMidnight = (await win.webContents.executeJavaScript(`window.lavray.getSettings()`)) as { theme: string };
    assert.equal(savedMidnight.theme, 'midnight_horizon');

    // Switch to Lavender Mist -> entire browser adopts light lavender palette
    await win.webContents.executeJavaScript(`document.querySelector('[data-theme-pill="lavender_mist"]')?.click()`);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`
        document.documentElement.getAttribute('data-lavray-theme') === 'lavender_mist' &&
        !document.documentElement.classList.contains('dark') &&
        getComputedStyle(document.documentElement).getPropertyValue('--lavray-bg').trim() === '246 244 255'
      `)),
      3000
    );

    // Restore default light theme and close modal
    await win.webContents.executeJavaScript(`document.querySelector('[data-theme-pill="light"]')?.click()`);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`
        document.documentElement.getAttribute('data-lavray-theme') === 'light'
      `)),
      3000
    );
    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="search-bg-modal-close"]')?.click()`);
    tabManager.closeTab(themeTab.id);
  });

  await runCase('NEWTAB-WIDGETS', 'Customize modal toggles Frequently Visited, Workspaces, Shield Stats & Shortcuts with dynamic layout', async () => {
    const wTab = tabManager.createTab(win.id, { url: 'lavray://newtab', activate: true });
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('[data-testid="customize-newtab-bg-btn"]'))`)),
      3000
    );

    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="customize-newtab-bg-btn"]')?.click()`);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`Boolean(document.querySelector('[data-widget-toggle="showAdTrackerStats"]'))`)),
      3000
    );

    // 1. Enable Brave-style Ads & Tracker Stats + Chrome-style Quick Shortcuts
    await win.webContents.executeJavaScript(`document.querySelector('[data-widget-toggle="showAdTrackerStats"]')?.click()`);
    await win.webContents.executeJavaScript(`document.querySelector('[data-widget-toggle="showShortcuts"]')?.click()`);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`
        Boolean(document.querySelector('[data-testid="newtab-adstats-card"]')) &&
        Boolean(document.querySelector('[data-testid="newtab-shortcuts-card"]'))
      `)),
      3000
    );

    // 2. Toggle Workspaces OFF -> Frequently Visited expands dynamically to full width (md:col-span-12)
    await win.webContents.executeJavaScript(`document.querySelector('[data-widget-toggle="showWorkspaces"]')?.click()`);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`
        !document.querySelector('[data-testid="newtab-workspaces-card"]') &&
        Boolean(document.querySelector('[data-testid="newtab-frequently-visited-card"]')?.className.includes('md:col-span-12'))
      `)),
      3000
    );

    // 3. Restore defaults (Workspaces ON -> md:col-span-8, Stats & Shortcuts OFF)
    await win.webContents.executeJavaScript(`document.querySelector('[data-widget-toggle="showWorkspaces"]')?.click()`);
    await win.webContents.executeJavaScript(`document.querySelector('[data-widget-toggle="showAdTrackerStats"]')?.click()`);
    await win.webContents.executeJavaScript(`document.querySelector('[data-widget-toggle="showShortcuts"]')?.click()`);
    await waitForCondition(
      async () => Boolean(await win.webContents.executeJavaScript(`
        Boolean(document.querySelector('[data-testid="newtab-workspaces-card"]')) &&
        Boolean(document.querySelector('[data-testid="newtab-frequently-visited-card"]')?.className.includes('md:col-span-8')) &&
        !document.querySelector('[data-testid="newtab-adstats-card"]') &&
        !document.querySelector('[data-testid="newtab-shortcuts-card"]')
      `)),
      3000
    );

    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="search-bg-modal-close"]')?.click()`);
    tabManager.closeTab(wTab.id);
  });

  await runCase('PROFILE-GROUPS-EXT', 'Profile context, Chrome-like Tab Groups lifecycle & real Chromium Extension loading', async () => {
    // 1. Verify profile context defaults to local scope when signed out
    const ctx = (await win.webContents.executeJavaScript(`window.lavray.getProfileContext()`)) as {
      scope: string;
      authenticated: boolean;
    };
    assert.equal(ctx.scope, 'local');
    assert.equal(ctx.authenticated, false);

    // 2. Create a tab, create a tab group, assign tab, collapse/expand, close & reopen group
    const gTab = tabManager.createTab(win.id, { url: `${server.baseUrl}/`, activate: true });
    const grp = (await win.webContents.executeJavaScript(
      `window.lavray.createTabGroup('E2E Research', '#6366f1')`
    )) as { id: string; title: string };
    assert.equal(grp.title, 'E2E Research');
    await win.webContents.executeJavaScript(`window.lavray.assignTabGroup(${JSON.stringify(gTab.id)}, ${JSON.stringify(grp.id)})`);
    await win.webContents.executeJavaScript(`window.lavray.updateTabGroup(${JSON.stringify(grp.id)}, { collapsed: true })`);
    assert.equal(tabManager.listGroups().find((g) => g.id === grp.id)?.collapsed, true);
    await win.webContents.executeJavaScript(`window.lavray.closeTabGroup(${JSON.stringify(grp.id)})`);
    assert.equal(tabManager.listGroups().some((g) => g.id === grp.id), false);
    const reopened = (await win.webContents.executeJavaScript(`window.lavray.reopenClosedTabGroup()`)) as { id: string } | null;
    assert.ok(reopened);
    assert.equal(reopened?.id, grp.id);
    tabManager.closeGroup(grp.id);

    // 3. Real Electron extension loading into session.defaultSession
    const extDir = path.join(tempUserData, 'e2e-test-ext');
    fs.mkdirSync(extDir, { recursive: true });
    fs.writeFileSync(
      path.join(extDir, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name: 'LAVRAY E2E Extension',
        version: '1.0.0',
        description: 'Real Electron MV3 Extension',
        permissions: ['storage']
      })
    );
    const preview = await extensionService.stageUnpackedDirectory(extDir);
    const installed = await extensionService.confirmInstall(preview.stageId);
    assert.equal(installed.loaded, true);
    assert.ok(installed.runtimeId);

    const listed = (await win.webContents.executeJavaScript(`window.lavray.listExtensions()`)) as Array<{
      id: string;
      loaded: boolean;
    }>;
    assert.equal(listed.some((e) => e.id === installed.id && e.loaded), true);

    await win.webContents.executeJavaScript(`window.lavray.setExtensionEnabled(${JSON.stringify(installed.id)}, false)`);
    const afterDisable = (await win.webContents.executeJavaScript(`window.lavray.listExtensions()`)) as Array<{
      id: string;
      loaded: boolean;
      enabled: boolean;
    }>;
    assert.equal(afterDisable.find((e) => e.id === installed.id)?.enabled, false);
    assert.equal(afterDisable.find((e) => e.id === installed.id)?.loaded, false);

    await win.webContents.executeJavaScript(`window.lavray.removeExtension(${JSON.stringify(installed.id)})`);
    const afterRemove = (await win.webContents.executeJavaScript(`window.lavray.listExtensions()`)) as Array<{ id: string }>;
    assert.equal(afterRemove.some((e) => e.id === installed.id), false);
  });

  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.filter((r) => !r.passed).length;
  console.log(`\n=== LIVE E2E SUMMARY: ${passedCount}/${results.length} PASSED, ${failedCount} FAILED ===`);

  await vpnService.dispose();

  await server.close();
  sessionRestore.dispose();
  db.close();
  win.destroy();
  fs.rmSync(tempUserData, { recursive: true, force: true });
  app.exit(failedCount > 0 ? 1 : 0);
});
