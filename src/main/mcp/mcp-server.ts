import http from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { McpConfig, McpServerStatus } from '@shared/types';
import type { PlatformRepository } from '@main/db/repositories/platform-repo';
import type { BrowserRepository } from '@main/db/repositories/browser-repo';
import type { AgentRepository } from '@main/db/repositories/agent-repo';
import type { AuditLogger } from '@main/security/audit-logger';
import type { SecretVault } from '@main/security/secrets';
import type { TabManager } from '@main/browser/tab-manager';
import type { PerceptionEngine } from '@main/cdp/perception';
import type { DevInspectorService } from '@main/cdp/dev-inspector';
import type { AgentOrchestrator } from '@main/agent/orchestrator';
import { FastFetchEngine, buildCompactSnapshot } from '@main/browser/fast-fetch';

export const DEFAULT_MCP_TOOLS = [
  'list_tabs',
  'get_active_tab',
  'get_page_title',
  'get_page_url',
  'read_tab',
  'browser_snapshot',
  'browser_markdown',
  'browser_links',
  'browser_metadata',
  'navigate',
  'search_tabs',
  'extract_content',
  'get_console_errors',
  'get_network_summary',
  'search_history',
  'search_bookmarks',
  'run_task',
  'get_task_status',
  'get_agent_run_details',
  'stop_task'
];

const READ_ONLY_MCP_TOOLS = new Set([
  'list_tabs',
  'get_active_tab',
  'get_page_title',
  'get_page_url',
  'read_tab',
  'browser_snapshot',
  'browser_markdown',
  'browser_links',
  'browser_metadata',
  'search_tabs',
  'extract_content',
  'get_console_errors',
  'get_network_summary',
  'search_history',
  'search_bookmarks',
  'get_task_status',
  'get_agent_run_details'
]);

function isLoopbackHostHeader(host?: string): boolean {
  if (!host) return false;
  const clean = host.trim().toLowerCase();
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(clean);
}

function isAllowedOriginHeader(origin?: string): boolean {
  if (!origin) return true;
  try {
    const u = new URL(origin);
    return ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function redactAuditArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (/token|secret|password|auth|cookie|key/i.test(k)) {
      out[k] = '[REDACTED]';
    } else if (typeof v === 'string' && v.length > 300) {
      out[k] = `${v.slice(0, 300)}...`;
    } else {
      out[k] = v;
    }
  }
  return out;
}

const TOOL_PERMISSION_TIER: Record<string, 'read_only' | 'navigate' | 'automation'> = {
  list_tabs: 'read_only',
  get_active_tab: 'read_only',
  get_page_title: 'read_only',
  get_page_url: 'read_only',
  read_tab: 'read_only',
  browser_snapshot: 'read_only',
  browser_markdown: 'read_only',
  browser_links: 'read_only',
  browser_metadata: 'read_only',
  search_tabs: 'read_only',
  extract_content: 'read_only',
  get_console_errors: 'read_only',
  get_network_summary: 'read_only',
  search_history: 'read_only',
  search_bookmarks: 'read_only',
  get_task_status: 'read_only',
  get_agent_run_details: 'read_only',
  navigate: 'navigate',
  run_task: 'automation',
  stop_task: 'automation'
};

export const DEFAULT_MCP_CONFIG: McpConfig = {
  enabled: false, // Disabled by default
  port: 47291,
  allowedTools: [...DEFAULT_MCP_TOOLS],
  rateLimitPerMinute: 60,
  allowNavigation: false,
  allowAutomation: false
};

export class LocalMcpServer {
  private server: http.Server | null = null;
  private requestTimestamps: number[] = [];
  private requestCount = 0;
  private lastRequestAt: number | null = null;
  private boundPort = 47291;

  constructor(
    private readonly repo: PlatformRepository,
    private readonly vault: SecretVault,
    private readonly auditLogger: AuditLogger,
    private readonly tabManager: TabManager,
    private readonly perception: PerceptionEngine,
    private readonly orchestrator: AgentOrchestrator,
    private readonly devInspector?: DevInspectorService,
    private readonly browserRepo?: BrowserRepository,
    private readonly agentRepo?: AgentRepository
  ) {}

  public getConfig(): McpConfig {
    return this.repo.getSetting<McpConfig>('mcp.config', DEFAULT_MCP_CONFIG);
  }

  public async configure(patch: Partial<McpConfig>): Promise<McpServerStatus> {
    const current = this.getConfig();
    const next: McpConfig = { ...current, ...patch };
    this.repo.setSetting('mcp.config', next);
    if (patch.enabled === true) {
      await this.start(next.port);
    } else if (patch.enabled === false) {
      await this.stop();
    }
    return this.getStatus();
  }

  public getStatus(): McpServerStatus {
    const cfg = this.getConfig();
    const masked = this.vault.getMaskedMcpToken();
    return {
      running: Boolean(this.server && this.server.listening),
      port: this.server?.listening ? this.boundPort : cfg.port,
      boundHost: '127.0.0.1',
      hasToken: masked !== 'Not generated',
      maskedToken: masked,
      requestCount: this.requestCount,
      lastRequestAt: this.lastRequestAt,
      allowedTools: cfg.allowedTools,
      allowNavigation: Boolean(cfg.allowNavigation),
      allowAutomation: Boolean(cfg.allowAutomation)
    };
  }

  public async start(port = this.getConfig().port): Promise<number> {
    if (this.server && this.server.listening) {
      return this.boundPort;
    }

    this.vault.getOrCreateMcpToken();

    this.server = http.createServer((req, res) => {
      void this.handleHttpRequest(req, res);
    });

    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      // Strictly bind to 127.0.0.1 (localhost only)
      this.server!.listen(port, '127.0.0.1', () => {
        const addr = this.server!.address();
        if (addr && typeof addr === 'object') {
          this.boundPort = addr.port;
        }
        resolve();
      });
    });

    this.auditLogger.log({
      category: 'mcp',
      action: 'mcp_server_started',
      actor: 'system',
      details: { host: '127.0.0.1', port: this.boundPort }
    });

    return this.boundPort;
  }

  public async stop(): Promise<void> {
    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    srv.closeAllConnections?.();
    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
    });
    this.auditLogger.log({
      category: 'mcp',
      action: 'mcp_server_stopped',
      actor: 'system',
      details: {}
    });
  }

  private isAuthorized(authHeader: string | undefined): boolean {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
    const supplied = Buffer.from(authHeader.slice(7).trim(), 'utf8');
    const expected = Buffer.from(this.vault.getOrCreateMcpToken(), 'utf8');
    if (supplied.length !== expected.length) return false;
    return timingSafeEqual(supplied, expected);
  }

  private checkRateLimit(limitPerMin: number): boolean {
    const cutoff = Date.now() - 60_000;
    this.requestTimestamps = this.requestTimestamps.filter((ts) => ts > cutoff);
    if (this.requestTimestamps.length >= limitPerMin) return false;
    this.requestTimestamps.push(Date.now());
    return true;
  }

  private async handleHttpRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const requestId = randomUUID();
    const startedAt = Date.now();
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('X-Request-Id', requestId);

    // DNS rebinding & cross-origin protection
    if (!isLoopbackHostHeader(req.headers.host) || !isAllowedOriginHeader(req.headers.origin)) {
      this.auditLogger.log({
        category: 'mcp',
        action: 'mcp_origin_host_rejected',
        actor: 'external_client',
        details: { requestId, host: req.headers.host, origin: req.headers.origin }
      });
      res.statusCode = 403;
      res.end(JSON.stringify({ error: 'Forbidden: non-loopback Host or Origin' }));
      return;
    }

    if (req.method !== 'POST' || req.url !== '/mcp') {
      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'Not found. POST /mcp' }));
      return;
    }

    if (!this.isAuthorized(req.headers.authorization)) {
      this.auditLogger.log({
        category: 'mcp',
        action: 'mcp_auth_failed',
        actor: 'external_client',
        details: { requestId, remoteAddress: req.socket.remoteAddress }
      });
      res.statusCode = 401;
      res.end(JSON.stringify({ error: 'Unauthorized: invalid or missing Bearer token' }));
      return;
    }

    const cfg = this.getConfig();
    if (!this.checkRateLimit(cfg.rateLimitPerMinute)) {
      res.statusCode = 429;
      res.end(JSON.stringify({ error: 'Rate limit exceeded' }));
      return;
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > 262_144) {
        req.destroy();
        res.statusCode = 413;
        res.end(JSON.stringify({ error: 'Payload too large (max 256KB)' }));
        return;
      }
      chunks.push(buf);
    }
    const bodyRaw = Buffer.concat(chunks).toString('utf8');

    let rpcRaw: unknown;
    try {
      rpcRaw = JSON.parse(bodyRaw);
    } catch {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: 'Invalid JSON' }));
      return;
    }

    if (!rpcRaw || typeof rpcRaw !== 'object' || Array.isArray(rpcRaw)) {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: 'Invalid JSON-RPC object' }));
      return;
    }
    const rpc = rpcRaw as { id?: string | number; method?: string; params?: Record<string, unknown> };

    this.requestCount += 1;
    this.lastRequestAt = Date.now();

    if (rpc.method === 'tools/list') {
      const permittedTools = cfg.allowedTools.filter((t) => this.isToolPermittedByTier(t, cfg));
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: rpc.id ?? null,
          result: {
            tools: permittedTools,
            permissions: {
              allowNavigation: Boolean(cfg.allowNavigation),
              allowAutomation: Boolean(cfg.allowAutomation)
            }
          }
        })
      );
      return;
    }

    if (rpc.method !== 'tools/call') {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: `Unsupported method: ${rpc.method}` }));
      return;
    }

    if (!rpc.params || typeof rpc.params !== 'object' || Array.isArray(rpc.params)) {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: 'Invalid params object' }));
      return;
    }
    const toolName = String(rpc.params.name || '');
    const rawArgs = rpc.params.arguments;
    if (rawArgs !== undefined && (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs))) {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: 'Invalid tool arguments object' }));
      return;
    }
    const args: Record<string, unknown> = {};
    for (const [k, v] of Object.entries((rawArgs as Record<string, unknown>) ?? {})) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      args[k] = v;
    }

    if (!cfg.allowedTools.includes(toolName) || !this.isToolPermittedByTier(toolName, cfg)) {
      this.auditLogger.log({
        category: 'mcp',
        action: 'mcp_tool_denied',
        actor: 'external_client',
        details: { requestId, toolName, tier: TOOL_PERMISSION_TIER[toolName] ?? 'unknown' }
      });
      res.statusCode = 403;
      res.end(
        JSON.stringify({
          error: `Tool "${toolName}" is not permitted (tier: ${TOOL_PERMISSION_TIER[toolName] ?? 'unknown'})`
        })
      );
      return;
    }

    const permissionTier = TOOL_PERMISSION_TIER[toolName] ?? (READ_ONLY_MCP_TOOLS.has(toolName) ? 'read_only' : 'automation');
    this.auditLogger.log({
      category: 'mcp',
      action: `mcp_tool_call:${toolName}`,
      actor: 'external_client',
      details: { requestId, toolName, permissionTier, args: redactAuditArgs(args) }
    });

    try {
      const result = await this.executeMcpTool(toolName, args);
      const serialized = JSON.stringify({ jsonrpc: '2.0', id: rpc.id ?? null, result });
      if (serialized.length > 131_072) {
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: rpc.id ?? null,
            result: { truncated: true, summary: serialized.slice(0, 32_768) }
          })
        );
      } else {
        res.statusCode = 200;
        res.end(serialized);
      }
      this.auditLogger.log({
        category: 'mcp',
        action: `mcp_tool_ok:${toolName}`,
        actor: 'external_client',
        details: { requestId, toolName, durationMs: Date.now() - startedAt }
      });
    } catch (err) {
      this.auditLogger.log({
        category: 'mcp',
        action: `mcp_tool_error:${toolName}`,
        actor: 'external_client',
        details: {
          requestId,
          toolName,
          durationMs: Date.now() - startedAt,
          error: err instanceof Error ? err.message : String(err)
        }
      });
      res.statusCode = 500;
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: rpc.id ?? null,
          error: { message: err instanceof Error ? err.message : String(err) }
        })
      );
    }
  }

  private isToolPermittedByTier(toolName: string, cfg: McpConfig): boolean {
    const tier = TOOL_PERMISSION_TIER[toolName];
    if (!tier) return false;
    if (tier === 'read_only') return true;
    if (tier === 'navigate') return Boolean(cfg.allowNavigation);
    if (tier === 'automation') return Boolean(cfg.allowAutomation);
    return false;
  }

  private async executeMcpTool(toolName: string, args: Record<string, unknown>): Promise<unknown> {
    switch (toolName) {
      case 'list_tabs':
        return { tabs: this.tabManager.getAllTabs().filter((t) => !t.isPrivate) };

      case 'get_active_tab':
      case 'get_page_title':
      case 'get_page_url': {
        const publicTabs = this.tabManager.getAllTabs().filter((t) => !t.isPrivate);
        const active = publicTabs[0] ?? null;
        if (!active) return { tab: null };
        if (toolName === 'get_page_title') return { tabId: active.id, title: active.title };
        if (toolName === 'get_page_url') return { tabId: active.id, url: active.url };
        return { tab: active };
      }

      case 'get_console_errors': {
        const tabId = String(args.tabId || '');
        const tab = this.tabManager.getTab(tabId);
        if (!tab || tab.info.isPrivate) throw new Error(`Tab unavailable or private: ${tabId}`);
        const entries = this.devInspector?.getConsoleEntries(tabId) ?? [];
        return {
          tabId,
          errors: entries.filter((e) => e.level === 'error' || e.level === 'warn').slice(-50)
        };
      }

      case 'get_network_summary': {
        const tabId = String(args.tabId || '');
        const tab = this.tabManager.getTab(tabId);
        if (!tab || tab.info.isPrivate) throw new Error(`Tab unavailable or private: ${tabId}`);
        const entries = this.devInspector?.getNetworkEntries(tabId) ?? [];
        return {
          tabId,
          totalRequests: entries.length,
          failedCount: entries.filter((e) => e.failed || (e.status !== null && e.status >= 400)).length,
          requests: entries.slice(-40).map((e) => ({
            method: e.method,
            url: e.url,
            status: e.status,
            durationMs: e.durationMs,
            failed: e.failed
          }))
        };
      }

      case 'search_history': {
        const q = String(args.query || '');
        const limit = Math.min(30, Math.max(1, Number(args.limit ?? 15)));
        return { entries: this.browserRepo ? this.browserRepo.searchHistory(q, limit) : [] };
      }

      case 'search_bookmarks': {
        const q = String(args.query || '');
        return this.browserRepo ? this.browserRepo.listBookmarks(q) : { bookmarks: [], folders: [] };
      }

      case 'get_agent_run_details': {
        const runId = String(args.runId || '');
        const active = this.orchestrator.getActiveRuns().find((r) => r.id === runId);
        if (active) return active;
        if (this.agentRepo && typeof (this.agentRepo as { getRun?: (id: string) => unknown }).getRun === 'function') {
          const saved = (this.agentRepo as { getRun: (id: string) => unknown }).getRun(runId);
          if (saved) return saved;
        }
        throw new Error(`Run not found: ${runId}`);
      }

      case 'search_tabs': {
        const q = String(args.query || '').toLowerCase();
        return {
          tabs: this.tabManager
            .getAllTabs()
            .filter(
              (t) =>
                !t.isPrivate &&
                (t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q))
            )
        };
      }

      case 'read_tab':
      case 'extract_content': {
        const tabId = String(args.tabId || '');
        const tab = this.tabManager.getTab(tabId);
        if (!tab || tab.info.isPrivate) {
          throw new Error(`Tab unavailable or private: ${tabId}`);
        }
        const p = await this.perception.capture(tabId, tab.view.webContents, { includeAxTree: false });
        return {
          url: p.url,
          title: p.title,
          headings: p.headings,
          mainText: p.mainText.slice(0, 8000)
        };
      }

      case 'browser_snapshot': {
        const tabId = String(args.tabId || '');
        const tab = tabId ? this.tabManager.getTab(tabId) : undefined;
        const activeId = tabId || this.tabManager.getActiveTabId(this.tabManager.getAllTabs()[0]?.windowId ?? 0);
        const resolvedTab = tab ?? (activeId ? this.tabManager.getTab(activeId) : undefined);
        if (!resolvedTab || resolvedTab.info.isPrivate) {
          throw new Error(`Tab unavailable or private: ${tabId || activeId || 'none'}`);
        }
        const maxChars =
          typeof args.maxChars === 'number' && Number.isFinite(args.maxChars)
            ? Math.max(0, Math.min(20000, Math.floor(args.maxChars)))
            : 4000;
        const p = await this.perception.capture(resolvedTab.info.id, resolvedTab.view.webContents, {
          includeAxTree: true
        });
        const controls = (p.interactiveElements ?? []).map((el, idx) => ({
          ref: `e${idx + 1}`,
          role: el.role || el.tag || 'element',
          name: el.name || el.text || el.placeholder || undefined,
          value: el.value || undefined,
          type: el.type || undefined
        }));
        return buildCompactSnapshot({
          url: p.url,
          title: p.title,
          controls,
          bodyText: p.mainText,
          maxChars
        });
      }

      case 'browser_markdown': {
        const url = String(args.url || '').trim();
        if (!url) throw new Error('browser_markdown requires a "url" argument');
        const engine = new FastFetchEngine();
        const res = await engine.fetch(url, { timeoutMs: 5000 });
        return {
          url: res.finalUrl,
          title: res.title,
          markdown: res.markdown.slice(0, 16000),
          links: res.links.slice(0, 50),
          durationMs: res.durationMs,
          cached: res.cached
        };
      }

      case 'browser_links': {
        const url = String(args.url || '').trim();
        if (!url) throw new Error('browser_links requires a "url" argument');
        const engine = new FastFetchEngine();
        const res = await engine.fetch(url, { timeoutMs: 5000 });
        return {
          url: res.finalUrl,
          count: res.links.length,
          links: res.links.slice(0, 100),
          durationMs: res.durationMs,
          cached: res.cached
        };
      }

      case 'browser_metadata': {
        const url = String(args.url || '').trim();
        if (!url) throw new Error('browser_metadata requires a "url" argument');
        const engine = new FastFetchEngine();
        const res = await engine.fetch(url, { timeoutMs: 5000 });
        return {
          url: res.finalUrl,
          title: res.title,
          metadata: res.metadata,
          wordCount: res.wordCount,
          byteLength: res.byteLength,
          timing: res.timing,
          cached: res.cached
        };
      }

      case 'navigate': {
        const tabId = String(args.tabId || '');
        const url = String(args.url || '').trim();
        let parsed: URL;
        try {
          parsed = new URL(url);
        } catch {
          throw new Error(`Invalid URL: ${url}`);
        }
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          throw new Error(`Disallowed protocol for MCP navigate: ${parsed.protocol}`);
        }
        if (parsed.username || parsed.password) {
          throw new Error('Embedded credentials disallowed in MCP navigate URL');
        }
        const hostClean = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
        if (
          hostClean === '169.254.169.254' ||
          hostClean === 'metadata' ||
          hostClean === 'metadata.google.internal' ||
          hostClean === 'metadata.goog' ||
          hostClean === '100.100.100.200' ||
          hostClean.startsWith('169.254.') ||
          hostClean.startsWith('::ffff:169.254.') ||
          hostClean.startsWith('::ffff:a9fe:')
        ) {
          throw new Error(`Blocked cloud metadata / link-local target for MCP navigate: ${hostClean}`);
        }
        const tab = this.tabManager.getTab(tabId);
        if (!tab || tab.info.isPrivate) throw new Error(`Tab unavailable: ${tabId}`);
        const finalUrl = await this.tabManager.navigate(tabId, parsed.toString());
        return { tabId, url: finalUrl };
      }

      case 'run_task': {
        const goal = String(args.goal || '').trim();
        if (!goal) throw new Error('Missing goal');
        const publicTabs = this.tabManager.getAllTabs().filter((t) => !t.isPrivate);
        const requestedTabId = args.tabId ? String(args.tabId) : null;
        if (requestedTabId) {
          const requestedTab = this.tabManager.getTab(requestedTabId);
          if (!requestedTab || requestedTab.info.isPrivate) {
            throw new Error(`Tab unavailable or private: ${requestedTabId}`);
          }
        }
        const tabId = requestedTabId ?? publicTabs[0]?.id ?? null;
        const run = await this.orchestrator.startRun({
          conversationId: String(args.conversationId || 'mcp-default'),
          tabId,
          goal,
          mode: 'agent' // External MCP tasks run in AGENT mode; sensitive actions still require confirmation
        });
        return { runId: run.id, status: run.status };
      }

      case 'get_task_status': {
        const runId = String(args.runId || '');
        const active = this.orchestrator.getActiveRuns().find((r) => r.id === runId);
        if (active) return active;
        throw new Error(`Active run not found: ${runId}`);
      }

      case 'stop_task': {
        const runId = String(args.runId || '');
        const stopped = this.orchestrator.stopRun(runId, 'Stopped via MCP');
        return { runId, stopped };
      }

      default:
        throw new Error(`Unknown MCP tool: ${toolName}`);
    }
  }
}
