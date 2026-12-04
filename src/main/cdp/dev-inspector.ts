import type { WebContents } from 'electron';
import type { CDPManager } from './cdp-manager';

export interface InspectedNetworkEntry {
  requestId: string;
  method: string;
  url: string;
  resourceType: string;
  status: number | null;
  statusText: string;
  mimeType: string;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  durationMs: number | null;
  failed: boolean;
  errorText?: string;
  timestamp: number;
}

export interface InspectedConsoleEntry {
  level: 'log' | 'info' | 'warn' | 'error' | 'debug';
  text: string;
  sourceUrl?: string;
  lineNumber?: number;
  stackTrace?: string;
  timestamp: number;
}

const SENSITIVE_HEADER_RE = /^(authorization|cookie|set-cookie|x-api-key|x-auth-token|proxy-authorization|x-csrf-token)$/i;
const MAX_ENTRIES_PER_TAB = 150;

export function redactHeaders(headers?: Record<string, unknown>): Record<string, string> {
  if (!headers || typeof headers !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (SENSITIVE_HEADER_RE.test(k)) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = String(v ?? '').slice(0, 500);
    }
  }
  return out;
}

export class DevInspectorService {
  private networkByTab = new Map<string, InspectedNetworkEntry[]>();
  private consoleByTab = new Map<string, InspectedConsoleEntry[]>();
  private attachedTabs = new Set<string>();
  private startTimes = new Map<string, number>();

  constructor(private readonly cdp: CDPManager) {}

  public async startInspecting(tabId: string, webContents: WebContents): Promise<void> {
    if (this.attachedTabs.has(tabId)) return;
    await this.cdp.attach(tabId, webContents);
    await this.cdp.sendCommand(tabId, webContents, 'Network.enable', {
      maxPostDataSize: 4096
    });
    await this.cdp.sendCommand(tabId, webContents, 'Runtime.enable', {});

    this.attachedTabs.add(tabId);
    if (!this.networkByTab.has(tabId)) this.networkByTab.set(tabId, []);
    if (!this.consoleByTab.has(tabId)) this.consoleByTab.set(tabId, []);

    const onMessage = (_event: Electron.Event, method: string, params: Record<string, unknown>) => {
      if (method === 'Network.requestWillBeSent') {
        const req = (params.request ?? {}) as { url?: string; method?: string; headers?: Record<string, unknown> };
        const requestId = String(params.requestId || '');
        if (!requestId || !req.url) return;
        this.startTimes.set(requestId, Date.now());
        const list = this.networkByTab.get(tabId) ?? [];
        list.push({
          requestId,
          method: String(req.method || 'GET'),
          url: String(req.url).slice(0, 2048),
          resourceType: String(params.type || 'Other'),
          status: null,
          statusText: '',
          mimeType: '',
          requestHeaders: redactHeaders(req.headers),
          responseHeaders: {},
          durationMs: null,
          failed: false,
          timestamp: Date.now()
        });
        if (list.length > MAX_ENTRIES_PER_TAB) list.shift();
        this.networkByTab.set(tabId, list);
      } else if (method === 'Network.responseReceived') {
        const requestId = String(params.requestId || '');
        const resp = (params.response ?? {}) as {
          status?: number;
          statusText?: string;
          mimeType?: string;
          headers?: Record<string, unknown>;
        };
        const list = this.networkByTab.get(tabId);
        const entry = list?.find((e) => e.requestId === requestId);
        if (entry) {
          entry.status = typeof resp.status === 'number' ? resp.status : null;
          entry.statusText = String(resp.statusText || '');
          entry.mimeType = String(resp.mimeType || '');
          entry.responseHeaders = redactHeaders(resp.headers);
          const st = this.startTimes.get(requestId);
          if (st) entry.durationMs = Date.now() - st;
        }
      } else if (method === 'Network.loadingFailed') {
        const requestId = String(params.requestId || '');
        const list = this.networkByTab.get(tabId);
        const entry = list?.find((e) => e.requestId === requestId);
        if (entry) {
          entry.failed = true;
          entry.errorText = String(params.errorText || 'Network load failed');
          const st = this.startTimes.get(requestId);
          if (st) entry.durationMs = Date.now() - st;
        }
      } else if (method === 'Runtime.consoleAPICalled') {
        const typeRaw = String(params.type || 'log');
        const level: InspectedConsoleEntry['level'] =
          typeRaw === 'error'
            ? 'error'
            : typeRaw === 'warning' || typeRaw === 'warn'
            ? 'warn'
            : typeRaw === 'info'
            ? 'info'
            : typeRaw === 'debug'
            ? 'debug'
            : 'log';
        const args = Array.isArray(params.args) ? (params.args as Array<{ value?: unknown; description?: string }>) : [];
        const text = args
          .map((a) => (a.value !== undefined ? String(a.value) : a.description || ''))
          .filter(Boolean)
          .join(' ')
          .slice(0, 2000);
        const stack = params.stackTrace as { callFrames?: Array<{ url?: string; lineNumber?: number }> } | undefined;
        const topFrame = stack?.callFrames?.[0];
        const list = this.consoleByTab.get(tabId) ?? [];
        list.push({
          level,
          text,
          sourceUrl: topFrame?.url,
          lineNumber: typeof topFrame?.lineNumber === 'number' ? topFrame.lineNumber + 1 : undefined,
          timestamp: Date.now()
        });
        if (list.length > MAX_ENTRIES_PER_TAB) list.shift();
        this.consoleByTab.set(tabId, list);
      } else if (method === 'Runtime.exceptionThrown') {
        const details = (params.exceptionDetails ?? {}) as {
          text?: string;
          url?: string;
          lineNumber?: number;
          exception?: { description?: string };
        };
        const list = this.consoleByTab.get(tabId) ?? [];
        list.push({
          level: 'error',
          text: String(details.exception?.description || details.text || 'Uncaught exception').slice(0, 2000),
          sourceUrl: details.url,
          lineNumber: typeof details.lineNumber === 'number' ? details.lineNumber + 1 : undefined,
          timestamp: Date.now()
        });
        if (list.length > MAX_ENTRIES_PER_TAB) list.shift();
        this.consoleByTab.set(tabId, list);
      }
    };

    webContents.debugger.on('message', onMessage);
    webContents.debugger.once('detach', () => {
      webContents.debugger.removeListener('message', onMessage);
      this.attachedTabs.delete(tabId);
    });
    webContents.once('destroyed', () => {
      this.attachedTabs.delete(tabId);
      this.networkByTab.delete(tabId);
      this.consoleByTab.delete(tabId);
    });
  }

  public getNetworkEntries(tabId: string): InspectedNetworkEntry[] {
    return [...(this.networkByTab.get(tabId) ?? [])];
  }

  public getConsoleEntries(tabId: string): InspectedConsoleEntry[] {
    return [...(this.consoleByTab.get(tabId) ?? [])];
  }

  public clearTab(tabId: string): void {
    this.networkByTab.set(tabId, []);
    this.consoleByTab.set(tabId, []);
  }

  public exportSanitizedHar(tabId: string): Record<string, unknown> {
    const entries = this.getNetworkEntries(tabId);
    return {
      log: {
        version: '1.2',
        creator: { name: 'LAVRAY DevInspector', version: '1.0.0' },
        entries: entries.map((e) => ({
          startedDateTime: new Date(e.timestamp).toISOString(),
          time: e.durationMs ?? 0,
          request: {
            method: e.method,
            url: e.url,
            headers: Object.entries(e.requestHeaders).map(([name, value]) => ({ name, value }))
          },
          response: {
            status: e.status ?? 0,
            statusText: e.statusText,
            headers: Object.entries(e.responseHeaders).map(([name, value]) => ({ name, value })),
            content: { mimeType: e.mimeType, size: 0 }
          }
        }))
      }
    };
  }
}
