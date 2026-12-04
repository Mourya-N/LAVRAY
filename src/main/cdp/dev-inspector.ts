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
  private startTimesByTab = new Map<string, Map<string, number>>();
  private listenersByTab = new Map<
    string,
    { webContents: WebContents; onMessage: (event: Electron.Event, method: string, params: Record<string, unknown>) => void }
  >();
  private pickersByTab = new Map<string, () => void>();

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
    if (!this.startTimesByTab.has(tabId)) this.startTimesByTab.set(tabId, new Map());

    const onMessage = (_event: Electron.Event, method: string, params: Record<string, unknown>) => {
      if (webContents.isDestroyed()) return;
      const tabStarts = this.startTimesByTab.get(tabId);
      if (method === 'Network.requestWillBeSent') {
        const req = (params.request ?? {}) as { url?: string; method?: string; headers?: Record<string, unknown> };
        const requestId = String(params.requestId || '');
        if (!requestId || !req.url) return;
        tabStarts?.set(requestId, Date.now());
        if (tabStarts && tabStarts.size > MAX_ENTRIES_PER_TAB * 2) {
          const oldest = tabStarts.keys().next().value;
          if (oldest) tabStarts.delete(oldest);
        }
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
          const st = tabStarts?.get(requestId);
          if (st) {
            entry.durationMs = Date.now() - st;
            tabStarts?.delete(requestId);
          }
        }
      } else if (method === 'Network.loadingFailed') {
        const requestId = String(params.requestId || '');
        const list = this.networkByTab.get(tabId);
        const entry = list?.find((e) => e.requestId === requestId);
        if (entry) {
          entry.failed = true;
          entry.errorText = String(params.errorText || 'Network load failed');
          const st = tabStarts?.get(requestId);
          if (st) {
            entry.durationMs = Date.now() - st;
            tabStarts?.delete(requestId);
          }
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

    this.listenersByTab.set(tabId, { webContents, onMessage });
    webContents.debugger.on('message', onMessage);
    webContents.debugger.once('detach', () => {
      if (!webContents.isDestroyed()) {
        webContents.debugger.removeListener('message', onMessage);
      }
      this.attachedTabs.delete(tabId);
      this.listenersByTab.delete(tabId);
    });
    webContents.once('destroyed', () => {
      this.stopInspecting(tabId);
      this.networkByTab.delete(tabId);
      this.consoleByTab.delete(tabId);
      this.startTimesByTab.delete(tabId);
    });
  }

  public stopInspecting(tabId: string): void {
    const entry = this.listenersByTab.get(tabId);
    if (entry && !entry.webContents.isDestroyed()) {
      entry.webContents.debugger.removeListener('message', entry.onMessage);
    }
    this.listenersByTab.delete(tabId);
    this.attachedTabs.delete(tabId);
  }

  public isInspecting(tabId: string): boolean {
    return this.attachedTabs.has(tabId);
  }

  public clearTab(tabId: string): void {
    this.networkByTab.set(tabId, []);
    this.consoleByTab.set(tabId, []);
    this.startTimesByTab.set(tabId, new Map());
  }

  public async inspectDomNode(
    tabId: string,
    webContents: WebContents,
    opts?: { selector?: string; backendNodeId?: number }
  ): Promise<{
    backendNodeId: number;
    tag: string;
    id: string;
    classes: string[];
    attributes: Record<string, string>;
    childCount: number;
    cssSelector: string;
    xpath: string;
    outerHtml: string;
    boxModel: { width: number; height: number; content: number[]; padding: number[]; margin: number[] } | null;
    computedStyles: Record<string, string>;
    accessibility: { role?: string; name?: string } | null;
  }> {
    if (webContents.isDestroyed()) throw new Error('Tab WebContents destroyed');
    let nodeId = 0;
    let backendNodeId = opts?.backendNodeId ?? 0;

    if (backendNodeId) {
      const resolved = await this.cdp.sendCommand<{ nodeIds?: number[] }>(
        tabId,
        webContents,
        'DOM.pushNodesByBackendIdsToFrontend',
        { backendNodeIds: [backendNodeId] }
      );
      nodeId = resolved.nodeIds?.[0] ?? 0;
    } else {
      const doc = await this.cdp.sendCommand<{ root: { nodeId: number } }>(tabId, webContents, 'DOM.getDocument', {
        depth: 2
      });
      const sel = opts?.selector?.trim() || 'body';
      const queried = await this.cdp.sendCommand<{ nodeId: number }>(tabId, webContents, 'DOM.querySelector', {
        nodeId: doc.root.nodeId,
        selector: sel
      });
      nodeId = queried.nodeId;
    }

    if (!nodeId) {
      throw new Error(`Element not found (${opts?.selector || opts?.backendNodeId || 'body'})`);
    }

    const described = await this.cdp.sendCommand<{
      node: {
        backendNodeId: number;
        nodeName: string;
        childNodeCount?: number;
        attributes?: string[];
      };
    }>(tabId, webContents, 'DOM.describeNode', { nodeId, depth: 1 });
    backendNodeId = described.node.backendNodeId;

    const attrPairs = described.node.attributes ?? [];
    const attributes: Record<string, string> = {};
    for (let i = 0; i < attrPairs.length; i += 2) {
      attributes[attrPairs[i]] = String(attrPairs[i + 1] ?? '').slice(0, 300);
    }

    const [outerRes, boxRes, cssRes, axRes] = await Promise.all([
      this.cdp.sendCommand<{ outerHTML: string }>(tabId, webContents, 'DOM.getOuterHTML', { nodeId }).catch(() => ({
        outerHTML: ''
      })),
      this.cdp
        .sendCommand<{
          model: { width: number; height: number; content: number[]; padding: number[]; margin: number[] };
        }>(tabId, webContents, 'DOM.getBoxModel', { nodeId })
        .catch(() => null),
      this.cdp
        .sendCommand<{ computedStyle: Array<{ name: string; value: string }> }>(
          tabId,
          webContents,
          'CSS.getComputedStyleForNode',
          { nodeId }
        )
        .catch(() => null),
      this.cdp
        .sendCommand<{ nodes?: Array<{ role?: { value?: string }; name?: { value?: string } }> }>(
          tabId,
          webContents,
          'Accessibility.getPartialAXTree',
          { nodeId, fetchRelatives: false }
        )
        .catch(() => null)
    ]);

    const interestingCss = new Set([
      'display',
      'position',
      'width',
      'height',
      'margin',
      'padding',
      'color',
      'background-color',
      'font-size',
      'font-family',
      'z-index',
      'flex-direction',
      'grid-template-columns'
    ]);
    const computedStyles: Record<string, string> = {};
    for (const item of cssRes?.computedStyle ?? []) {
      if (interestingCss.has(item.name)) {
        computedStyles[item.name] = item.value;
      }
    }

    const axNode = axRes?.nodes?.[0];
    const tag = described.node.nodeName.toLowerCase();
    const idAttr = attributes.id || '';
    const classes = (attributes.class || '').split(/\s+/).filter(Boolean);

    // Compute concise CSS selector & XPath via read-only DOM.resolveNode + Runtime.callFunctionOn
    let cssSelector = idAttr
      ? `#${idAttr}`
      : classes.length > 0
      ? `${tag}.${classes.slice(0, 3).join('.')}`
      : tag;
    let xpath = `//${tag}`;
    try {
      const resolved = await this.cdp.sendCommand<{ object?: { objectId?: string } }>(
        tabId,
        webContents,
        'DOM.resolveNode',
        { backendNodeId }
      );
      if (resolved.object?.objectId) {
        const fnRes = await this.cdp.sendCommand<{
          result?: { value?: { cssSelector?: string; xpath?: string } };
        }>(tabId, webContents, 'Runtime.callFunctionOn', {
          objectId: resolved.object.objectId,
          returnByValue: true,
          functionDeclaration: `function() {
            const el = this;
            if (!el || el.nodeType !== 1) return {};
            const getCss = (node) => {
              if (node.id) return '#' + CSS.escape(node.id);
              const parts = [];
              let cur = node;
              while (cur && cur.nodeType === 1 && parts.length < 5) {
                let sel = cur.tagName.toLowerCase();
                if (cur.id) { parts.unshift('#' + CSS.escape(cur.id)); break; }
                const cls = Array.from(cur.classList || []).slice(0, 2).map((c) => '.' + CSS.escape(c)).join('');
                if (cls) sel += cls;
                else if (cur.parentElement) {
                  const sibs = Array.from(cur.parentElement.children).filter((s) => s.tagName === cur.tagName);
                  if (sibs.length > 1) sel += ':nth-of-type(' + (sibs.indexOf(cur) + 1) + ')';
                }
                parts.unshift(sel);
                cur = cur.parentElement;
              }
              return parts.join(' > ');
            };
            const getXpath = (node) => {
              const segs = [];
              let cur = node;
              while (cur && cur.nodeType === 1) {
                let idx = 1;
                let sib = cur.previousElementSibling;
                while (sib) { if (sib.tagName === cur.tagName) idx++; sib = sib.previousElementSibling; }
                segs.unshift(cur.tagName.toLowerCase() + (idx > 1 ? '[' + idx + ']' : ''));
                cur = cur.parentElement;
              }
              return '/' + segs.join('/');
            };
            return { cssSelector: getCss(el), xpath: getXpath(el) };
          }`
        });
        if (fnRes.result?.value?.cssSelector) cssSelector = fnRes.result.value.cssSelector;
        if (fnRes.result?.value?.xpath) xpath = fnRes.result.value.xpath;
      }
    } catch {
      // Safe fallback to deterministic tag/id/class selector
    }

    return {
      backendNodeId,
      tag,
      id: idAttr,
      classes,
      attributes,
      childCount: described.node.childNodeCount ?? 0,
      cssSelector,
      xpath,
      outerHtml: (outerRes.outerHTML || '').slice(0, 16_384),
      boxModel: boxRes?.model ?? null,
      computedStyles,
      accessibility: axNode ? { role: axNode.role?.value, name: axNode.name?.value } : null
    };
  }

  public async searchDomNodes(
    tabId: string,
    webContents: WebContents,
    query: string
  ): Promise<Array<{ backendNodeId: number; tag: string; id: string; classes: string[] }>> {
    if (webContents.isDestroyed() || !query.trim()) return [];
    const { searchId, resultCount } = await this.cdp.sendCommand<{ searchId: string; resultCount: number }>(
      tabId,
      webContents,
      'DOM.performSearch',
      { query: query.trim(), includeUserAgentShadowDOM: false }
    );
    try {
      if (!resultCount) return [];
      const res = await this.cdp.sendCommand<{ nodeIds: number[] }>(tabId, webContents, 'DOM.getSearchResults', {
        searchId,
        fromIndex: 0,
        toIndex: Math.min(20, resultCount)
      });
      const out: Array<{ backendNodeId: number; tag: string; id: string; classes: string[] }> = [];
      for (const nid of res.nodeIds ?? []) {
        if (!nid) continue;
        const d = await this.cdp
          .sendCommand<{ node: { backendNodeId: number; nodeName: string; attributes?: string[] } }>(
            tabId,
            webContents,
            'DOM.describeNode',
            { nodeId: nid, depth: 0 }
          )
          .catch(() => null);
        if (!d) continue;
        const attrs = d.node.attributes ?? [];
        let idAttr = '';
        let clsAttr = '';
        for (let i = 0; i < attrs.length; i += 2) {
          if (attrs[i] === 'id') idAttr = attrs[i + 1] || '';
          if (attrs[i] === 'class') clsAttr = attrs[i + 1] || '';
        }
        out.push({
          backendNodeId: d.node.backendNodeId,
          tag: d.node.nodeName.toLowerCase(),
          id: idAttr,
          classes: clsAttr.split(/\s+/).filter(Boolean)
        });
      }
      return out;
    } finally {
      await this.cdp.sendCommand(tabId, webContents, 'DOM.discardSearchResults', { searchId }).catch(() => {});
    }
  }

  public async highlightNode(tabId: string, webContents: WebContents, backendNodeId?: number): Promise<void> {
    if (webContents.isDestroyed()) return;
    await this.cdp.sendCommand(tabId, webContents, 'Overlay.enable', {}).catch(() => {});
    if (!backendNodeId) {
      await this.cdp.sendCommand(tabId, webContents, 'Overlay.hideHighlight', {}).catch(() => {});
      return;
    }
    await this.cdp
      .sendCommand(tabId, webContents, 'Overlay.highlightNode', {
        backendNodeId,
        highlightConfig: {
          showInfo: true,
          contentColor: { r: 111, g: 168, b: 220, a: 0.45 },
          paddingColor: { r: 147, g: 196, b: 125, a: 0.35 },
          marginColor: { r: 246, g: 178, b: 107, a: 0.35 }
        }
      })
      .catch(() => {});
  }

  public async startDomPicker(
    tabId: string,
    webContents: WebContents,
    onPicked: (node: Awaited<ReturnType<DevInspectorService['inspectDomNode']>>) => void
  ): Promise<void> {
    if (webContents.isDestroyed()) throw new Error('Tab WebContents destroyed');
    this.stopDomPicker(tabId);
    await this.startInspecting(tabId, webContents);
    await this.cdp.sendCommand(tabId, webContents, 'DOM.enable', {});
    await this.cdp.sendCommand(tabId, webContents, 'Overlay.enable', {});
    await this.cdp.sendCommand(tabId, webContents, 'Overlay.setInspectMode', {
      mode: 'searchForNode',
      highlightConfig: {
        showInfo: true,
        showStyles: true,
        contentColor: { r: 111, g: 168, b: 220, a: 0.45 },
        paddingColor: { r: 147, g: 196, b: 125, a: 0.35 },
        marginColor: { r: 246, g: 178, b: 107, a: 0.35 }
      }
    });

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      this.pickersByTab.delete(tabId);
      if (!webContents.isDestroyed()) {
        webContents.debugger.removeListener('message', onOverlayMessage);
        webContents.removeListener('did-start-navigation', cleanup);
        void this.cdp
          .sendCommand(tabId, webContents, 'Overlay.setInspectMode', { mode: 'none' })
          .catch(() => {});
      }
    };

    const onOverlayMessage = (_event: Electron.Event, method: string, params: Record<string, unknown>) => {
      if (method !== 'Overlay.inspectNodeRequested') return;
      const backendNodeId = Number(params.backendNodeId || 0);
      cleanup();
      if (!backendNodeId || webContents.isDestroyed()) return;
      void this.inspectDomNode(tabId, webContents, { backendNodeId })
        .then((node) => onPicked(node))
        .catch(() => {});
    };

    this.pickersByTab.set(tabId, cleanup);
    webContents.debugger.on('message', onOverlayMessage);
    webContents.once('did-start-navigation', cleanup);
    webContents.once('destroyed', cleanup);
    webContents.debugger.once('detach', cleanup);
  }

  public stopDomPicker(tabId: string): void {
    const cleanup = this.pickersByTab.get(tabId);
    if (cleanup) cleanup();
  }

  public isPickerActive(tabId: string): boolean {
    return this.pickersByTab.has(tabId);
  }

  public getNetworkEntries(tabId: string): InspectedNetworkEntry[] {
    return [...(this.networkByTab.get(tabId) ?? [])];
  }

  public getConsoleEntries(tabId: string): InspectedConsoleEntry[] {
    return [...(this.consoleByTab.get(tabId) ?? [])];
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
