import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Braces,
  Clock,
  Code2,
  Copy,
  Crosshair,
  Download,
  KeyRound,
  Play,
  RefreshCw,
  Regex,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import {
  csvToJson,
  diffJson,
  escapeHtml,
  generateJsonSchema,
  generateRequestCode,
  generateUuidV7,
  getJsonErrorLocation,
  getJsonPointer,
  hmacSha256Hex,
  inspectUnicode,
  interpolateTemplate,
  jsonToCsv,
  queryJsonPath,
  sha256Hex,
  unescapeHtml,
  validateJsonSchema,
  verifyJwtHmacLocal
} from '@shared/dev-workbench-utils';
import { runSafeRegex, type SafeRegexResult } from '../../utils/safe-regex';
import { useLavrayStore } from '../../store/useLavrayStore';
import { JsonTreeViewer } from './JsonTreeViewer';

type WorkbenchTab = 'json' | 'jwt' | 'regex' | 'time' | 'api' | 'inspector';

function sortKeysDeep(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(sortKeysDeep);
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(val as Record<string, unknown>).sort()) {
      out[k] = sortKeysDeep((val as Record<string, unknown>)[k]);
    }
    return out;
  }
  return val;
}

function decodeBase64Url(seg: string): string {
  const pad = (4 - (seg.length % 4)) % 4;
  const norm = seg.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad);
  const bytes = Uint8Array.from(atob(norm), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

const REGEX_PRESETS = [
  { label: 'Email', pattern: '\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b' },
  { label: 'IPv4', pattern: '\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b' },
  { label: 'ISO Date', pattern: '\\b\\d{4}-\\d{2}-\\d{2}(?:T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?Z?)?\\b' },
  { label: 'Named Date', pattern: '(?<year>\\d{4})-(?<month>\\d{2})-(?<day>\\d{2})' },
  { label: 'URL', pattern: 'https?://[^\\s"\'<>]+' }
];

export const DevWorkbenchView: React.FC = () => {
  const {
    activeTabId,
    activeConversationId,
    setOverlayView,
    setAgentPanelOpen,
    pushToast
  } = useLavrayStore();
  const [tab, setTab] = useState<WorkbenchTab>('json');

  // --- JSON Workbench ---
  const [jsonInput, setJsonInput] = useState(
    '{\n  "service": "lavray",\n  "version": 2,\n  "features": ["e2ee", "mcp", "devtools"]\n}'
  );
  const [jsonIndent, setJsonIndent] = useState<2 | 4>(2);
  const [jsonQuery, setJsonQuery] = useState('$.features[*]');
  const [jsonDiffInput, setJsonDiffInput] = useState(
    '{\n  "service": "lavray",\n  "version": 3,\n  "features": ["e2ee", "mcp", "devtools", "inspector"]\n}'
  );
  const [jsonSchemaInput, setJsonSchemaInput] = useState('');
  const [jsonSubMode, setJsonSubMode] = useState<'tree' | 'query' | 'schema' | 'diff'>('tree');

  const jsonResult = useMemo(() => {
    if (jsonInput.length > 2_000_000) {
      return { ok: false as const, error: { message: 'Payload exceeds 2MB live-parse limit' } };
    }
    try {
      const parsed = JSON.parse(jsonInput);
      return { ok: true as const, parsed };
    } catch (err) {
      return { ok: false as const, error: getJsonErrorLocation(jsonInput, err) };
    }
  }, [jsonInput]);

  const jsonQueryOutput = useMemo(() => {
    if (!jsonResult.ok || !jsonQuery.trim()) return null;
    if (jsonQuery.trim().startsWith('/')) {
      return getJsonPointer(jsonResult.parsed, jsonQuery.trim());
    }
    return { found: true, value: queryJsonPath(jsonResult.parsed, jsonQuery.trim()) };
  }, [jsonResult, jsonQuery]);

  const jsonSchemaErrors = useMemo(() => {
    if (!jsonResult.ok || !jsonSchemaInput.trim()) return null;
    try {
      const schema = JSON.parse(jsonSchemaInput) as Record<string, unknown>;
      return { ok: true as const, errors: validateJsonSchema(jsonResult.parsed, schema) };
    } catch (err) {
      return { ok: false as const, parseError: err instanceof Error ? err.message : 'Invalid schema JSON' };
    }
  }, [jsonResult, jsonSchemaInput]);

  const jsonDiffEntries = useMemo(() => {
    if (!jsonResult.ok || jsonSubMode !== 'diff') return null;
    try {
      const b = JSON.parse(jsonDiffInput);
      return { ok: true as const, entries: diffJson(jsonResult.parsed, b) };
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : 'Invalid comparison JSON' };
    }
  }, [jsonResult, jsonDiffInput, jsonSubMode]);

  // --- JWT & Token Inspector ---
  const [jwtInput, setJwtInput] = useState('');
  const [jwtSecret, setJwtSecret] = useState('');
  const [jwtVerifyStatus, setJwtVerifyStatus] = useState<{
    verified: boolean;
    algorithm: string;
    reason: string;
  } | null>(null);

  const decodedJwt = useMemo(() => {
    const trimmed = jwtInput.trim();
    if (!trimmed) return null;
    const parts = trimmed.split('.');
    if (parts.length < 2) return { error: 'Not a valid JWT (expected header.payload.signature)' };
    try {
      const header = JSON.parse(decodeBase64Url(parts[0])) as Record<string, unknown>;
      const payload = JSON.parse(decodeBase64Url(parts[1])) as Record<string, unknown>;
      const expSec = typeof payload.exp === 'number' ? payload.exp : null;
      const nbfSec = typeof payload.nbf === 'number' ? payload.nbf : null;
      const iatSec = typeof payload.iat === 'number' ? payload.iat : null;
      const nowMs = Date.now();
      return {
        header,
        payload,
        expSec,
        nbfSec,
        iatSec,
        expired: expSec !== null ? expSec * 1000 <= nowMs : null,
        notYetValid: nbfSec !== null ? nbfSec * 1000 > nowMs : false
      };
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Failed to decode JWT' };
    }
  }, [jwtInput]);

  // --- Safe Regex Workbench (Worker-isolated) ---
  const [regexPattern, setRegexPattern] = useState('\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b');
  const [regexFlags, setRegexFlags] = useState('g');
  const [regexText, setRegexText] = useState('Contact dev@lavray.app or security@lavray.dev for details.');
  const [regexReplace, setRegexReplace] = useState('[REDACTED]');
  const [regexResult, setRegexResult] = useState<SafeRegexResult>({ ok: true, matches: [], durationMs: 0 });

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void runSafeRegex({
        pattern: regexPattern,
        flags: regexFlags,
        text: regexText,
        replaceWith: regexReplace,
        timeoutMs: 350
      }).then((res) => {
        if (!cancelled) setRegexResult(res);
      });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [regexPattern, regexFlags, regexText, regexReplace]);

  // --- Encoding, Hashing, CSV & Time/UUID ---
  const [encodeInput, setEncodeInput] = useState('LAVRAY Developer Workbench <v2>');
  const [encodeOutput, setEncodeOutput] = useState('');
  const [hmacKey, setHmacKey] = useState('');
  const [unixInput, setUnixInput] = useState(String(Math.floor(Date.now() / 1000)));
  const [uuids, setUuids] = useState<string[]>(() => [crypto.randomUUID(), generateUuidV7()]);
  const unicodeInfo = useMemo(() => inspectUnicode(encodeInput), [encodeInput]);

  const parsedUnixDate = useMemo(() => {
    const n = Number(unixInput.trim());
    if (!Number.isFinite(n)) return null;
    const ms = unixInput.trim().length <= 10 ? n * 1000 : n;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }, [unixInput]);

  // --- API Request Composer ---
  const [apiMethod, setApiMethod] = useState<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'>('GET');
  const [apiUrl, setApiUrl] = useState('https://api.github.com/repos/electron/electron');
  const [apiHeadersText, setApiHeadersText] = useState('{\n  "Accept": "application/json"\n}');
  const [apiBodyText, setApiBodyText] = useState('');
  const [apiAllowLocalhost, setApiAllowLocalhost] = useState(false);
  const [apiSecretName, setApiSecretName] = useState('default-bearer');
  const [apiSecretValue, setApiSecretValue] = useState('');
  const [apiUseSecret, setApiUseSecret] = useState(false);
  const [activeEnvName, setActiveEnvName] = useState('default');
  const [newEnvName, setNewEnvName] = useState('');
  const [newVarKey, setNewVarKey] = useState('');
  const [newVarVal, setNewVarVal] = useState('');
  const [apiSavedState, setApiSavedState] = useState<{
    collections: Array<{
      id: string;
      name: string;
      requests: Array<{
        id: string;
        name: string;
        method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
        url: string;
        headers: Record<string, string>;
        body?: string;
        updatedAt: number;
      }>;
    }>;
    environments: Record<string, Record<string, string>>;
    history: Array<{ id: string; method: string; url: string; status: number; durationMs: number; sizeBytes: number; timestamp: number }>;
    secretIds: string[];
  }>({ collections: [], environments: { default: {} }, history: [], secretIds: [] });
  const [apiLoading, setApiLoading] = useState(false);
  const [apiSnippetLang, setApiSnippetLang] = useState<'curl' | 'fetch' | 'python' | 'java'>('curl');
  const [apiResponse, setApiResponse] = useState<{
    ok: boolean;
    status: number;
    statusText: string;
    finalUrl?: string;
    redirectCount?: number;
    durationMs: number;
    sizeBytes: number;
    headers: Record<string, string>;
    body: string;
    truncated: boolean;
  } | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => {
    if (tab === 'api') {
      void window.lavray.getApiWorkbenchState().then((s) => {
        setApiSavedState({
          collections: s.collections,
          environments: s.environments && Object.keys(s.environments).length > 0 ? s.environments : { default: {} },
          history: s.history,
          secretIds: s.secretIds
        });
      }).catch(() => {});
    }
  }, [tab]);

  const activeEnvVars = useMemo(
    () => apiSavedState.environments[activeEnvName] ?? {},
    [apiSavedState.environments, activeEnvName]
  );

  const apiUrlPreview = useMemo(() => {
    const secretPlaceholders: Record<string, string> = {};
    for (const sid of apiSavedState.secretIds) {
      secretPlaceholders[sid] = '[SECRET]';
      if (sid.startsWith(`env:${activeEnvName}:`)) {
        secretPlaceholders[sid.slice(`env:${activeEnvName}:`.length)] = '[SECRET]';
      }
    }
    return interpolateTemplate(apiUrl, activeEnvVars, secretPlaceholders);
  }, [apiUrl, activeEnvVars, activeEnvName, apiSavedState.secretIds]);

  // --- Live CDP Network & Console Inspector ---
  const [inspectorData, setInspectorData] = useState<{
    network: Array<{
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
    }>;
    console: Array<{
      level: 'log' | 'info' | 'warn' | 'error' | 'debug';
      text: string;
      sourceUrl?: string;
      lineNumber?: number;
      timestamp: number;
    }>;
  }>({ network: [], console: [] });
  const [inspectorSubTab, setInspectorSubTab] = useState<'network' | 'console' | 'dom'>('network');
  const [inspectorFilter, setInspectorFilter] = useState('');
  const [domSelector, setDomSelector] = useState('body');
  const [domPicking, setDomPicking] = useState(false);
  const [domNode, setDomNode] = useState<{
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
  } | null>(null);
  const [domMatches, setDomMatches] = useState<Array<{ backendNodeId: number; tag: string; id: string; classes: string[] }>>([]);

  useEffect(() => {
    const unsub = window.lavray.onDomNodePicked((payload) => {
      if (payload.tabId === activeTabId) {
        setDomPicking(false);
        setDomNode(payload.node);
        setDomSelector(payload.node.cssSelector);
      }
    });
    return () => {
      unsub();
    };
  }, [activeTabId]);

  useEffect(() => {
    if (!domPicking) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && activeTabId) {
        void window.lavray.stopDomPicker(activeTabId);
        setDomPicking(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (activeTabId) void window.lavray.stopDomPicker(activeTabId);
      setDomPicking(false);
    };
  }, [domPicking, activeTabId]);

  const refreshInspector = async () => {
    if (!activeTabId) return;
    try {
      await window.lavray.startDevInspector(activeTabId);
      const data = await window.lavray.getDevInspectorData(activeTabId);
      setInspectorData(data);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to attach DevInspector', 'danger');
    }
  };

  useEffect(() => {
    if (tab === 'inspector' && activeTabId) {
      void refreshInspector();
    }
  }, [tab, activeTabId]);

  const copyText = (text: string, label = 'Copied') => {
    void navigator.clipboard.writeText(text);
    pushToast(label, 'success');
  };

  const askHaya = async (goal: string) => {
    if (!activeConversationId || !activeTabId) {
      pushToast('Open a tab first to ask HAYA', 'info');
      return;
    }
    setOverlayView(null);
    setAgentPanelOpen(true);
    await window.lavray.startAgentRun({
      conversationId: activeConversationId,
      tabId: activeTabId,
      mode: 'ask',
      goal
    });
  };

  const sendApiRequest = async () => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(apiMethod)) {
      const confirmed = window.confirm(
        `Confirm ${apiMethod} request to ${apiUrl}? Browser cookies are omitted by default.`
      );
      if (!confirmed) return;
    }
    setApiLoading(true);
    setApiError(null);
    try {
      const headers = apiHeadersText.trim()
        ? (JSON.parse(apiHeadersText) as Record<string, string>)
        : {};
      const res = await window.lavray.sendDevHttpRequest({
        method: apiMethod,
        url: apiUrl.trim(),
        headers,
        secretHeaderRefs: apiUseSecret && apiSecretName ? { Authorization: apiSecretName } : undefined,
        environmentName: activeEnvName,
        body: apiBodyText || undefined,
        allowLocalhost: apiAllowLocalhost
      });
      setApiResponse(res);
      const nextHist = [
        {
          id: crypto.randomUUID(),
          method: apiMethod,
          url: apiUrl.trim(),
          status: res.status,
          durationMs: res.durationMs,
          sizeBytes: res.sizeBytes,
          timestamp: Date.now()
        },
        ...apiSavedState.history
      ].slice(0, 50);
      setApiSavedState((prev) => ({ ...prev, history: nextHist }));
      void window.lavray.saveApiWorkbenchState({ history: nextHist });
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setApiLoading(false);
    }
  };

  const tabItems: Array<{ id: WorkbenchTab; label: string; icon: React.ReactNode }> = [
    { id: 'json', label: 'JSON & Schema', icon: <Braces className="h-3.5 w-3.5" /> },
    { id: 'jwt', label: 'JWT Inspector', icon: <KeyRound className="h-3.5 w-3.5" /> },
    { id: 'regex', label: 'Safe Regex', icon: <Regex className="h-3.5 w-3.5" /> },
    { id: 'time', label: 'Encode / Hash / Time', icon: <Clock className="h-3.5 w-3.5" /> },
    { id: 'api', label: 'API Composer', icon: <Send className="h-3.5 w-3.5" /> },
    { id: 'inspector', label: 'Network & Console', icon: <Activity className="h-3.5 w-3.5" /> }
  ];

  return (
    <div className="flex h-full flex-col bg-lavray-bg text-lavray-text overflow-y-auto select-text">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-lavray-border px-6 py-3.5 bg-lavray-shell">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-lavray-accent/15 text-lavray-accent">
            <Code2 className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-[14px] font-semibold">LAVRAY Developer Workbench</h1>
            <p className="text-[11.5px] text-lavray-muted">
              JSON Schema/Path/Diff, local JWT verification, Worker-safe Regex, API Composer & CDP Inspector
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setOverlayView(null)}
          className="rounded-lg p-1.5 text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-lavray-border px-6 py-2 bg-lavray-surface">
        {tabItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
              tab === item.id
                ? 'bg-lavray-accent text-lavray-accent-fg'
                : 'text-lavray-secondary hover:bg-lavray-elevated hover:text-lavray-text'
            }`}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>

      <div className="flex-1 p-5 max-w-6xl w-full mx-auto space-y-4 text-xs">
        {/* ================= JSON WORKBENCH ================= */}
        {tab === 'json' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={!jsonResult.ok}
                  onClick={() => jsonResult.ok && setJsonInput(JSON.stringify(jsonResult.parsed, null, jsonIndent))}
                  className="rounded-lg bg-lavray-accent px-2.5 py-1.5 font-medium text-lavray-accent-fg disabled:opacity-40"
                >
                  Format ({jsonIndent}sp)
                </button>
                <button
                  type="button"
                  disabled={!jsonResult.ok}
                  onClick={() => jsonResult.ok && setJsonInput(JSON.stringify(jsonResult.parsed))}
                  className="rounded-lg border border-lavray-border bg-lavray-surface px-2.5 py-1.5 hover:bg-lavray-elevated disabled:opacity-40"
                >
                  Minify
                </button>
                <button
                  type="button"
                  disabled={!jsonResult.ok}
                  onClick={() =>
                    jsonResult.ok && setJsonInput(JSON.stringify(sortKeysDeep(jsonResult.parsed), null, jsonIndent))
                  }
                  className="rounded-lg border border-lavray-border bg-lavray-surface px-2.5 py-1.5 hover:bg-lavray-elevated disabled:opacity-40"
                >
                  Sort Keys
                </button>
                <select
                  value={jsonIndent}
                  onChange={(e) => setJsonIndent(Number(e.target.value) as 2 | 4)}
                  className="rounded-lg border border-lavray-border bg-lavray-surface px-2 py-1.5"
                >
                  <option value={2}>2 spaces</option>
                  <option value={4}>4 spaces</option>
                </select>
                <button
                  type="button"
                  onClick={() => copyText(jsonInput, 'JSON copied')}
                  className="inline-flex items-center gap-1 rounded-lg border border-lavray-border bg-lavray-surface px-2.5 py-1.5 hover:bg-lavray-elevated"
                >
                  <Copy className="h-3.5 w-3.5" /> Copy
                </button>
              </div>
              <span className={jsonResult.ok ? 'text-lavray-success font-medium' : 'text-lavray-danger font-medium'}>
                {jsonResult.ok
                  ? `Valid JSON (${new TextEncoder().encode(jsonInput).length} bytes)`
                  : `Error${jsonResult.error.line ? ` L${jsonResult.error.line}:C${jsonResult.error.column}` : ''}: ${jsonResult.error.message}`}
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <textarea
                value={jsonInput}
                onChange={(e) => setJsonInput(e.target.value)}
                rows={16}
                spellCheck={false}
                className="w-full rounded-xl border border-lavray-border bg-lavray-surface p-3 font-mono text-[12px] outline-none focus:border-lavray-accent"
              />

              <div className="rounded-xl border border-lavray-border bg-lavray-surface p-3 space-y-3">
                <div className="flex gap-1.5 border-b border-lavray-border pb-2">
                  {(['tree', 'query', 'schema', 'diff'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setJsonSubMode(m)}
                      className={`rounded-md px-2.5 py-1 font-medium capitalize ${
                        jsonSubMode === m
                          ? 'bg-lavray-accent/15 text-lavray-accent'
                          : 'text-lavray-muted hover:text-lavray-text'
                      }`}
                    >
                      {m === 'tree'
                        ? 'Tree Editor'
                        : m === 'query'
                        ? 'JSONPath / Pointer'
                        : m === 'schema'
                        ? 'JSON Schema'
                        : 'Structural Diff'}
                    </button>
                  ))}
                </div>

                {jsonSubMode === 'tree' && (
                  jsonResult.ok ? (
                    <JsonTreeViewer
                      data={jsonResult.parsed}
                      onChange={(nextData) => setJsonInput(JSON.stringify(nextData, null, jsonIndent))}
                      onCopy={copyText}
                    />
                  ) : (
                    <div className="text-lavray-danger text-[11px]">Fix JSON syntax errors to inspect tree.</div>
                  )
                )}

                {jsonSubMode === 'query' && (
                  <div className="space-y-2">
                    <input
                      value={jsonQuery}
                      onChange={(e) => setJsonQuery(e.target.value)}
                      placeholder="JSONPath ($.features[*]) or Pointer (/features/0)"
                      className="w-full rounded-lg border border-lavray-border bg-lavray-bg px-2.5 py-1.5 font-mono text-[12px] outline-none"
                    />
                    <pre className="max-h-72 overflow-auto rounded-lg bg-lavray-bg p-2.5 font-mono text-[11px]">
                      {jsonQueryOutput ? JSON.stringify(jsonQueryOutput.value, null, 2) : 'Enter valid JSON'}
                    </pre>
                  </div>
                )}

                {jsonSubMode === 'schema' && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={!jsonResult.ok}
                      onClick={() =>
                        jsonResult.ok && setJsonSchemaInput(JSON.stringify(generateJsonSchema(jsonResult.parsed), null, 2))
                      }
                      className="rounded-lg bg-lavray-elevated px-2.5 py-1 font-medium hover:bg-lavray-hover disabled:opacity-40"
                    >
                      Generate Schema from Sample
                    </button>
                    <textarea
                      value={jsonSchemaInput}
                      onChange={(e) => setJsonSchemaInput(e.target.value)}
                      rows={9}
                      placeholder="Paste JSON Schema here..."
                      className="w-full rounded-lg border border-lavray-border bg-lavray-bg p-2 font-mono text-[11px] outline-none"
                    />
                    {jsonSchemaErrors && (
                      <div className="text-[11px]">
                        {!jsonSchemaErrors.ok ? (
                          <span className="text-lavray-danger">{jsonSchemaErrors.parseError}</span>
                        ) : jsonSchemaErrors.errors.length === 0 ? (
                          <span className="text-lavray-success font-medium">Schema validation passed (0 errors)</span>
                        ) : (
                          <ul className="space-y-1 text-lavray-danger">
                            {jsonSchemaErrors.errors.map((e, i) => (
                              <li key={i}>• {e}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {jsonSubMode === 'diff' && (
                  <div className="space-y-2">
                    <textarea
                      value={jsonDiffInput}
                      onChange={(e) => setJsonDiffInput(e.target.value)}
                      rows={7}
                      placeholder="Paste second JSON document to diff..."
                      className="w-full rounded-lg border border-lavray-border bg-lavray-bg p-2 font-mono text-[11px] outline-none"
                    />
                    <div className="max-h-44 overflow-auto space-y-1 font-mono text-[11px]">
                      {jsonDiffEntries?.ok ? (
                        jsonDiffEntries.entries.length === 0 ? (
                          <div className="text-lavray-success">No structural differences.</div>
                        ) : (
                          jsonDiffEntries.entries.map((d, i) => (
                            <div
                              key={i}
                              className={`rounded px-2 py-1 ${
                                d.kind === 'added'
                                  ? 'bg-lavray-success/10 text-lavray-success'
                                  : d.kind === 'removed'
                                  ? 'bg-lavray-danger/10 text-lavray-danger'
                                  : 'bg-lavray-warning/10 text-lavray-warning'
                              }`}
                            >
                              [{d.kind.toUpperCase()}] {d.path}{' '}
                              {d.kind === 'changed'
                                ? `${JSON.stringify(d.before)} -> ${JSON.stringify(d.after)}`
                                : JSON.stringify(d.after ?? d.before)}
                            </div>
                          ))
                        )
                      ) : (
                        <div className="text-lavray-danger">{jsonDiffEntries?.error}</div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================= JWT INSPECTOR ================= */}
        {tab === 'jwt' && (
          <div className="space-y-3">
            <div className="rounded-xl border border-lavray-warning/35 bg-lavray-warning/10 px-3 py-2 text-[11.5px] text-lavray-warning flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>
                Decoding a JWT does <strong>not</strong> verify authenticity or trust. Tokens stay 100% local and are never sent to external APIs.
              </span>
            </div>
            <textarea
              value={jwtInput}
              onChange={(e) => {
                setJwtInput(e.target.value);
                setJwtVerifyStatus(null);
              }}
              rows={3}
              placeholder="Paste JWT (eyJ...) — never persisted to disk"
              className="w-full rounded-xl border border-lavray-border bg-lavray-surface p-3 font-mono text-[12px] outline-none focus:border-lavray-accent"
            />
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                value={jwtSecret}
                onChange={(e) => setJwtSecret(e.target.value)}
                placeholder="Optional local HMAC secret (HS256/384/512) for signature check"
                className="flex-1 min-w-[260px] rounded-lg border border-lavray-border bg-lavray-surface px-3 py-1.5 font-mono outline-none"
              />
              <button
                type="button"
                onClick={async () => {
                  const res = await verifyJwtHmacLocal(jwtInput, jwtSecret);
                  setJwtVerifyStatus(res);
                }}
                className="rounded-lg bg-lavray-accent px-3 py-1.5 font-medium text-lavray-accent-fg"
              >
                Verify Signature Locally
              </button>
              {jwtVerifyStatus && (
                <span className={jwtVerifyStatus.verified ? 'text-lavray-success font-medium' : 'text-lavray-danger font-medium'}>
                  {jwtVerifyStatus.reason}
                </span>
              )}
            </div>

            {decodedJwt && 'error' in decodedJwt && (
              <div className="rounded-xl border border-lavray-danger/40 bg-lavray-danger/10 p-3 text-lavray-danger">
                {decodedJwt.error}
              </div>
            )}

            {decodedJwt && !('error' in decodedJwt) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-lavray-border bg-lavray-surface p-3 space-y-2">
                  <div className="font-semibold">Header</div>
                  <pre className="overflow-auto rounded-lg bg-lavray-bg p-2.5 font-mono text-[11px]">
                    {JSON.stringify(decodedJwt.header, null, 2)}
                  </pre>
                  <div className="font-semibold pt-2">Registered Claims</div>
                  <div className="space-y-1 text-[11px] text-lavray-secondary">
                    {decodedJwt.expSec !== null && (
                      <div className={decodedJwt.expired ? 'text-lavray-danger font-medium' : 'text-lavray-success font-medium'}>
                        exp: {new Date(decodedJwt.expSec * 1000).toISOString()} ({decodedJwt.expired ? 'EXPIRED' : 'Unexpired'})
                      </div>
                    )}
                    {decodedJwt.iatSec !== null && <div>iat: {new Date(decodedJwt.iatSec * 1000).toISOString()}</div>}
                    {decodedJwt.nbfSec !== null && (
                      <div>
                        nbf: {new Date(decodedJwt.nbfSec * 1000).toISOString()} {decodedJwt.notYetValid ? '(NOT YET VALID)' : ''}
                      </div>
                    )}
                    {typeof decodedJwt.payload.iss === 'string' && <div>iss: {decodedJwt.payload.iss}</div>}
                    {typeof decodedJwt.payload.sub === 'string' && <div>sub: {decodedJwt.payload.sub}</div>}
                    {decodedJwt.payload.aud !== undefined && <div>aud: {JSON.stringify(decodedJwt.payload.aud)}</div>}
                  </div>
                </div>
                <div className="rounded-xl border border-lavray-border bg-lavray-surface p-3 space-y-2">
                  <div className="font-semibold">Payload (Decoded Only)</div>
                  <pre className="max-h-72 overflow-auto rounded-lg bg-lavray-bg p-2.5 font-mono text-[11px]">
                    {JSON.stringify(decodedJwt.payload, null, 2)}
                  </pre>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= SAFE REGEX WORKBENCH ================= */}
        {tab === 'regex' && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {REGEX_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setRegexPattern(p.pattern)}
                  className="rounded-md border border-lavray-border bg-lavray-surface px-2.5 py-1 text-[11px] hover:bg-lavray-elevated"
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                value={regexPattern}
                onChange={(e) => setRegexPattern(e.target.value)}
                placeholder="Regex pattern"
                className="flex-1 rounded-lg border border-lavray-border bg-lavray-surface px-3 py-1.5 font-mono outline-none"
              />
              <input
                value={regexFlags}
                onChange={(e) => setRegexFlags(e.target.value)}
                placeholder="Flags"
                className="w-20 rounded-lg border border-lavray-border bg-lavray-surface px-3 py-1.5 font-mono outline-none"
              />
              <input
                value={regexReplace}
                onChange={(e) => setRegexReplace(e.target.value)}
                placeholder="Replace with..."
                className="w-48 rounded-lg border border-lavray-border bg-lavray-surface px-3 py-1.5 font-mono outline-none"
              />
            </div>
            <textarea
              value={regexText}
              onChange={(e) => setRegexText(e.target.value)}
              rows={5}
              className="w-full rounded-xl border border-lavray-border bg-lavray-surface p-3 font-mono text-[12px] outline-none"
            />
            {!regexResult.ok ? (
              <div className="rounded-xl border border-lavray-danger/40 bg-lavray-danger/10 p-3 text-lavray-danger">
                {regexResult.error}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-lavray-border bg-lavray-surface p-3 space-y-2">
                  <div className="font-semibold">
                    Matches ({regexResult.matches.length}) • {regexResult.durationMs}ms (Worker-isolated)
                  </div>
                  <div className="max-h-56 overflow-auto space-y-1 font-mono text-[11px]">
                    {regexResult.matches.map((m, i) => (
                      <div key={i} className="rounded bg-lavray-bg px-2.5 py-1.5">
                        <span className="text-lavray-accent font-semibold">@{m.index}:</span> {JSON.stringify(m.match)}
                        {m.namedGroups && (
                          <span className="ml-2 text-lavray-muted">named={JSON.stringify(m.namedGroups)}</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
                <div className="rounded-xl border border-lavray-border bg-lavray-surface p-3 space-y-2">
                  <div className="font-semibold">Replace Preview</div>
                  <pre className="max-h-56 overflow-auto rounded-lg bg-lavray-bg p-2.5 font-mono text-[11px] whitespace-pre-wrap">
                    {regexResult.replacedText ?? ''}
                  </pre>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= ENCODE / HASH / CSV / TIME ================= */}
        {tab === 'time' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-lavray-border bg-lavray-surface p-4 space-y-3">
              <div className="font-semibold">Encoding, HTML, CSV & WebCrypto Hashing</div>
              <textarea
                value={encodeInput}
                onChange={(e) => setEncodeInput(e.target.value)}
                rows={4}
                className="w-full rounded-lg border border-lavray-border bg-lavray-bg p-2.5 font-mono text-[11.5px] outline-none"
              />
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setEncodeOutput(btoa(unescape(encodeURIComponent(encodeInput))))}
                  className="rounded bg-lavray-elevated px-2.5 py-1 hover:bg-lavray-hover"
                >
                  Base64 Enc
                </button>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      setEncodeOutput(decodeURIComponent(escape(atob(encodeInput.trim()))));
                    } catch {
                      setEncodeOutput('Invalid Base64');
                    }
                  }}
                  className="rounded bg-lavray-elevated px-2.5 py-1 hover:bg-lavray-hover"
                >
                  Base64 Dec
                </button>
                <button
                  type="button"
                  onClick={() => setEncodeOutput(encodeURIComponent(encodeInput))}
                  className="rounded bg-lavray-elevated px-2.5 py-1 hover:bg-lavray-hover"
                >
                  URL Enc
                </button>
                <button
                  type="button"
                  onClick={() => setEncodeOutput(escapeHtml(encodeInput))}
                  className="rounded bg-lavray-elevated px-2.5 py-1 hover:bg-lavray-hover"
                >
                  HTML Esc
                </button>
                <button
                  type="button"
                  onClick={() => setEncodeOutput(unescapeHtml(encodeInput))}
                  className="rounded bg-lavray-elevated px-2.5 py-1 hover:bg-lavray-hover"
                >
                  HTML Unesc
                </button>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      setEncodeOutput(jsonToCsv(JSON.parse(encodeInput)));
                    } catch {
                      setEncodeOutput('Input must be valid JSON array/object for JSON→CSV');
                    }
                  }}
                  className="rounded bg-lavray-elevated px-2.5 py-1 hover:bg-lavray-hover"
                >
                  JSON → CSV
                </button>
                <button
                  type="button"
                  onClick={() => setEncodeOutput(JSON.stringify(csvToJson(encodeInput), null, 2))}
                  className="rounded bg-lavray-elevated px-2.5 py-1 hover:bg-lavray-hover"
                >
                  CSV → JSON
                </button>
                <button
                  type="button"
                  onClick={async () => setEncodeOutput(await sha256Hex(encodeInput))}
                  className="rounded bg-lavray-accent/15 text-lavray-accent px-2.5 py-1 font-medium"
                >
                  SHA-256
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={hmacKey}
                  onChange={(e) => setHmacKey(e.target.value)}
                  placeholder="Optional local HMAC-SHA256 secret"
                  className="flex-1 rounded-lg border border-lavray-border bg-lavray-bg px-2.5 py-1 font-mono"
                />
                <button
                  type="button"
                  onClick={async () => setEncodeOutput(await hmacSha256Hex(encodeInput, hmacKey))}
                  className="rounded bg-lavray-accent px-2.5 py-1 text-lavray-accent-fg font-medium"
                >
                  HMAC-256
                </button>
              </div>
              <div className="text-[11px] text-lavray-muted">
                Chars: {unicodeInfo.charCount} • UTF-8 Bytes: {unicodeInfo.utf8Bytes}
              </div>
              <pre className="max-h-36 overflow-auto rounded-lg bg-lavray-bg p-2.5 font-mono text-[11px] whitespace-pre-wrap">
                {encodeOutput || '(output)'}
              </pre>
            </div>

            <div className="rounded-xl border border-lavray-border bg-lavray-surface p-4 space-y-3">
              <div className="font-semibold">Unix Timestamp & UUID v4 / v7</div>
              <input
                value={unixInput}
                onChange={(e) => setUnixInput(e.target.value)}
                className="w-full rounded-lg border border-lavray-border bg-lavray-bg px-3 py-1.5 font-mono"
              />
              {parsedUnixDate && (
                <div className="space-y-1 text-[11.5px] font-mono bg-lavray-bg p-2.5 rounded-lg">
                  <div>ISO: {parsedUnixDate.toISOString()}</div>
                  <div>Local: {parsedUnixDate.toString()}</div>
                </div>
              )}
              <div className="flex items-center justify-between pt-2">
                <span className="font-semibold">UUIDs (v4 + RFC 9562 v7)</span>
                <button
                  type="button"
                  onClick={() => setUuids([crypto.randomUUID(), generateUuidV7()])}
                  className="inline-flex items-center gap-1 rounded bg-lavray-elevated px-2.5 py-1 hover:bg-lavray-hover"
                >
                  <RefreshCw className="h-3 w-3" /> Generate
                </button>
              </div>
              <div className="space-y-1.5 font-mono text-[11.5px]">
                {uuids.map((u, idx) => (
                  <div key={u} className="flex items-center justify-between rounded bg-lavray-bg px-2.5 py-1.5">
                    <span>
                      <strong className="text-lavray-muted mr-2">{idx === 0 ? 'v4' : 'v7'}</strong>
                      {u}
                    </span>
                    <button type="button" onClick={() => copyText(u, 'UUID copied')} className="text-lavray-accent">
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ================= API REQUEST COMPOSER ================= */}
        {tab === 'api' && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <select
                value={apiMethod}
                onChange={(e) => setApiMethod(e.target.value as typeof apiMethod)}
                className="rounded-lg border border-lavray-border bg-lavray-surface px-2.5 py-1.5 font-mono font-semibold"
              >
                {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <input
                value={apiUrl}
                onChange={(e) => setApiUrl(e.target.value)}
                placeholder="https://api.example.com/v1/resource"
                className="flex-1 min-w-[260px] rounded-lg border border-lavray-border bg-lavray-surface px-3 py-1.5 font-mono outline-none"
              />
              <button
                type="button"
                disabled={apiLoading}
                onClick={() => void sendApiRequest()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-lavray-accent px-3.5 py-1.5 font-medium text-lavray-accent-fg disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" /> {apiLoading ? 'Sending...' : 'Send'}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-lavray-muted">
              <span>
                SSRF-protected (`http/https` only, redirects validated, `credentials: omit`). Mutating methods require confirmation.
              </span>
              <label className="flex items-center gap-1.5 cursor-pointer text-lavray-text">
                <input
                  type="checkbox"
                  checked={apiAllowLocalhost}
                  onChange={(e) => setApiAllowLocalhost(e.target.checked)}
                />
                Allow localhost dev targets
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-lavray-border bg-lavray-surface px-3 py-2 text-[11px]">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={apiUseSecret}
                  onChange={(e) => setApiUseSecret(e.target.checked)}
                />
                Inject Vault Secret (`Authorization`)
              </label>
              <input
                value={apiSecretName}
                onChange={(e) => setApiSecretName(e.target.value)}
                placeholder="Secret ID"
                className="w-32 rounded border border-lavray-border bg-lavray-bg px-2 py-0.5 font-mono"
              />
              <input
                type="password"
                value={apiSecretValue}
                onChange={(e) => setApiSecretValue(e.target.value)}
                placeholder="Bearer <token> (stored in OS SecretVault)"
                className="flex-1 min-w-[180px] rounded border border-lavray-border bg-lavray-bg px-2 py-0.5 font-mono"
              />
              <button
                type="button"
                onClick={async () => {
                  const res = await window.lavray.setApiSecret(apiSecretName.trim(), apiSecretValue);
                  setApiSavedState((prev) => ({ ...prev, secretIds: res.secretIds }));
                  setApiSecretValue('');
                  pushToast('Secret saved to encrypted SecretVault', 'success');
                }}
                className="rounded bg-lavray-elevated px-2.5 py-0.5 hover:bg-lavray-hover font-medium"
              >
                Save Secret
              </button>
              <button
                type="button"
                onClick={() => {
                  const defaultCol = apiSavedState.collections[0] ?? { id: 'default', name: 'Saved Requests', requests: [] };
                  let parsedHdrs: Record<string, string> = {};
                  try {
                    parsedHdrs = apiHeadersText.trim() ? JSON.parse(apiHeadersText) : {};
                  } catch {
                    parsedHdrs = {};
                  }
                  const updatedCol = {
                    ...defaultCol,
                    requests: [
                      {
                        id: crypto.randomUUID(),
                        name: `${apiMethod} ${apiUrl.slice(0, 40)}`,
                        method: apiMethod,
                        url: apiUrl,
                        headers: parsedHdrs,
                        body: apiBodyText || undefined,
                        updatedAt: Date.now()
                      },
                      ...defaultCol.requests
                    ].slice(0, 40)
                  };
                  const nextCols = [updatedCol, ...apiSavedState.collections.slice(1)];
                  setApiSavedState((prev) => ({ ...prev, collections: nextCols }));
                  void window.lavray.saveApiWorkbenchState({ collections: nextCols });
                  pushToast('Request saved (secrets redacted)', 'success');
                }}
                className="rounded bg-lavray-accent/15 text-lavray-accent px-2.5 py-0.5 font-medium"
              >
                Save Request
              </button>
              <button
                type="button"
                onClick={() =>
                  copyText(
                    JSON.stringify(
                      {
                        version: 2,
                        exportedAt: new Date().toISOString(),
                        exportedWithSecretsRedacted: true,
                        collections: apiSavedState.collections,
                        environments: apiSavedState.environments
                      },
                      null,
                      2
                    ),
                    'Redacted collection & environments exported'
                  )
                }
                className="rounded bg-lavray-elevated px-2.5 py-0.5 hover:bg-lavray-hover"
              >
                Export Redacted
              </button>
            </div>

            {/* Environment Selector & {{var}} Interpolation */}
            <div className="rounded-lg border border-lavray-border bg-lavray-surface p-3 space-y-2 text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">Environment:</span>
                  <select
                    value={activeEnvName}
                    onChange={(e) => setActiveEnvName(e.target.value)}
                    aria-label="Active API Environment"
                    className="rounded border border-lavray-border bg-lavray-bg px-2 py-0.5 font-mono"
                  >
                    {Object.keys(apiSavedState.environments).map((env) => (
                      <option key={env} value={env}>
                        {env}
                      </option>
                    ))}
                  </select>
                  <input
                    value={newEnvName}
                    onChange={(e) => setNewEnvName(e.target.value)}
                    placeholder="New env name"
                    className="w-28 rounded border border-lavray-border bg-lavray-bg px-2 py-0.5 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = newEnvName.trim();
                      if (!clean) return;
                      const nextEnvs = { ...apiSavedState.environments, [clean]: { ...(apiSavedState.environments[activeEnvName] ?? {}) } };
                      setApiSavedState((prev) => ({ ...prev, environments: nextEnvs }));
                      setActiveEnvName(clean);
                      setNewEnvName('');
                      void window.lavray.saveApiWorkbenchState({ environments: nextEnvs });
                    }}
                    className="rounded bg-lavray-elevated px-2 py-0.5 hover:bg-lavray-hover"
                  >
                    Create / Clone
                  </button>
                  {activeEnvName !== 'default' && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextEnvs = { ...apiSavedState.environments };
                        delete nextEnvs[activeEnvName];
                        setApiSavedState((prev) => ({ ...prev, environments: nextEnvs }));
                        setActiveEnvName('default');
                        void window.lavray.saveApiWorkbenchState({ environments: nextEnvs });
                      }}
                      className="rounded text-lavray-danger px-2 py-0.5 hover:bg-lavray-danger/10"
                    >
                      Delete Env
                    </button>
                  )}
                </div>
                <span className="font-mono text-lavray-muted truncate max-w-md" title={apiUrlPreview.redactedPreview}>
                  Resolved: {apiUrlPreview.redactedPreview}
                </span>
              </div>
              {apiUrlPreview.missingVars.length > 0 && (
                <div className="text-lavray-warning font-medium">
                  Missing variables: {apiUrlPreview.missingVars.map((v) => `{{${v}}}`).join(', ')}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  value={newVarKey}
                  onChange={(e) => setNewVarKey(e.target.value)}
                  placeholder="varName (e.g. baseUrl)"
                  className="w-36 rounded border border-lavray-border bg-lavray-bg px-2 py-0.5 font-mono"
                />
                <input
                  value={newVarVal}
                  onChange={(e) => setNewVarVal(e.target.value)}
                  placeholder="value (ordinary non-secret)"
                  className="flex-1 min-w-[160px] rounded border border-lavray-border bg-lavray-bg px-2 py-0.5 font-mono"
                />
                <button
                  type="button"
                  onClick={() => {
                    const k = newVarKey.trim();
                    if (!k) return;
                    const nextEnvs = {
                      ...apiSavedState.environments,
                      [activeEnvName]: { ...(apiSavedState.environments[activeEnvName] ?? {}), [k]: newVarVal }
                    };
                    setApiSavedState((prev) => ({ ...prev, environments: nextEnvs }));
                    setNewVarKey('');
                    setNewVarVal('');
                    void window.lavray.saveApiWorkbenchState({ environments: nextEnvs });
                  }}
                  className="rounded bg-lavray-elevated px-2.5 py-0.5 hover:bg-lavray-hover font-medium"
                >
                  Set Variable
                </button>
                {Object.entries(activeEnvVars).map(([vk, vv]) => (
                  <span key={vk} className="inline-flex items-center gap-1 rounded bg-lavray-bg px-2 py-0.5 font-mono border border-lavray-border">
                    {`{{${vk}}}`}=<span className="text-lavray-secondary max-w-[120px] truncate">{vv}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const copy = { ...activeEnvVars };
                        delete copy[vk];
                        const nextEnvs = { ...apiSavedState.environments, [activeEnvName]: copy };
                        setApiSavedState((prev) => ({ ...prev, environments: nextEnvs }));
                        void window.lavray.saveApiWorkbenchState({ environments: nextEnvs });
                      }}
                      className="text-lavray-muted hover:text-lavray-danger"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="font-semibold">Headers (JSON)</div>
                <textarea
                  value={apiHeadersText}
                  onChange={(e) => setApiHeadersText(e.target.value)}
                  rows={4}
                  className="w-full rounded-lg border border-lavray-border bg-lavray-surface p-2.5 font-mono text-[11px] outline-none"
                />
                {apiMethod !== 'GET' && (
                  <>
                    <div className="font-semibold">Body</div>
                    <textarea
                      value={apiBodyText}
                      onChange={(e) => setApiBodyText(e.target.value)}
                      rows={5}
                      className="w-full rounded-lg border border-lavray-border bg-lavray-surface p-2.5 font-mono text-[11px] outline-none"
                    />
                  </>
                )}
                <div className="flex items-center justify-between pt-1">
                  <span className="font-semibold">Code Snippet</span>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={apiSnippetLang}
                      onChange={(e) => setApiSnippetLang(e.target.value as typeof apiSnippetLang)}
                      className="rounded border border-lavray-border bg-lavray-surface px-2 py-0.5 text-[11px]"
                    >
                      <option value="curl">cURL</option>
                      <option value="fetch">JS Fetch</option>
                      <option value="python">Python Requests</option>
                      <option value="java">Java HttpClient</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        let hdrs: Record<string, string> = {};
                        try {
                          hdrs = apiHeadersText.trim() ? JSON.parse(apiHeadersText) : {};
                        } catch {
                          hdrs = {};
                        }
                        copyText(
                          generateRequestCode(
                            { method: apiMethod, url: apiUrl, headers: hdrs, body: apiBodyText },
                            apiSnippetLang
                          ),
                          'Snippet copied'
                        );
                      }}
                      className="rounded bg-lavray-elevated px-2 py-0.5 hover:bg-lavray-hover"
                    >
                      Copy Snippet
                    </button>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-lavray-border bg-lavray-surface p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Response</span>
                  {apiResponse && (
                    <span className={apiResponse.ok ? 'text-lavray-success font-medium' : 'text-lavray-danger font-medium'}>
                      {apiResponse.status} {apiResponse.statusText} • {apiResponse.durationMs}ms • {apiResponse.sizeBytes}B
                    </span>
                  )}
                </div>
                {apiError && <div className="text-lavray-danger">{apiError}</div>}
                <pre className="max-h-80 overflow-auto rounded-lg bg-lavray-bg p-2.5 font-mono text-[11px] whitespace-pre-wrap">
                  {apiResponse ? apiResponse.body : 'Send a request to inspect response headers and body.'}
                </pre>
              </div>
            </div>
          </div>
        )}

        {/* ================= LIVE CDP NETWORK & CONSOLE INSPECTOR ================= */}
        {tab === 'inspector' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setInspectorSubTab('network')}
                  className={`rounded-lg px-2.5 py-1 font-medium ${
                    inspectorSubTab === 'network' ? 'bg-lavray-accent/15 text-lavray-accent' : 'bg-lavray-surface'
                  }`}
                >
                  Network ({inspectorData.network.length})
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorSubTab('console')}
                  className={`rounded-lg px-2.5 py-1 font-medium ${
                    inspectorSubTab === 'console' ? 'bg-lavray-accent/15 text-lavray-accent' : 'bg-lavray-surface'
                  }`}
                >
                  Console ({inspectorData.console.length})
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorSubTab('dom')}
                  className={`rounded-lg px-2.5 py-1 font-medium ${
                    inspectorSubTab === 'dom' ? 'bg-lavray-accent/15 text-lavray-accent' : 'bg-lavray-surface'
                  }`}
                >
                  DOM & CSS
                </button>
                <input
                  value={inspectorFilter}
                  onChange={(e) => setInspectorFilter(e.target.value)}
                  placeholder="Filter URL, status, or message..."
                  className="w-56 rounded-lg border border-lavray-border bg-lavray-surface px-2.5 py-1 outline-none"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void refreshInspector()}
                  className="inline-flex items-center gap-1 rounded-lg bg-lavray-elevated px-2.5 py-1 hover:bg-lavray-hover"
                >
                  <RefreshCw className="h-3 w-3" /> Refresh
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!activeTabId) return;
                    const har = await window.lavray.exportDevInspectorHar(activeTabId);
                    copyText(JSON.stringify(har, null, 2), 'Sanitized HAR copied');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-lavray-elevated px-2.5 py-1 hover:bg-lavray-hover"
                >
                  <Download className="h-3 w-3" /> Copy Sanitized HAR
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!activeTabId) return;
                    await window.lavray.clearDevInspector(activeTabId);
                    setInspectorData({ network: [], console: [] });
                  }}
                  className="inline-flex items-center gap-1 rounded-lg text-lavray-danger hover:bg-lavray-danger/10 px-2.5 py-1"
                >
                  <Trash2 className="h-3 w-3" /> Clear
                </button>
              </div>
            </div>

            {inspectorSubTab === 'dom' ? (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <input
                    value={domSelector}
                    onChange={(e) => setDomSelector(e.target.value)}
                    placeholder="CSS selector (e.g. body, #main, h1) or search query"
                    className="flex-1 min-w-[240px] rounded-lg border border-lavray-border bg-lavray-surface px-3 py-1.5 font-mono outline-none"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!activeTabId) return;
                      if (domPicking) {
                        await window.lavray.stopDomPicker(activeTabId);
                        setDomPicking(false);
                      } else {
                        try {
                          await window.lavray.startDomPicker(activeTabId);
                          setDomPicking(true);
                          pushToast('Hover and click an element on the page (Esc to cancel)', 'info');
                        } catch (err) {
                          pushToast(err instanceof Error ? err.message : 'Picker failed to start', 'danger');
                        }
                      }
                    }}
                    aria-pressed={domPicking}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
                      domPicking ? 'bg-lavray-danger text-white' : 'bg-lavray-elevated hover:bg-lavray-hover'
                    }`}
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    {domPicking ? 'Cancel Pick (Esc)' : 'Pick Element'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!activeTabId) return;
                      try {
                        const res = await window.lavray.inspectDom({ tabId: activeTabId, selector: domSelector });
                        if (res.node) setDomNode(res.node);
                      } catch (err) {
                        pushToast(err instanceof Error ? err.message : 'DOM inspect failed', 'danger');
                      }
                    }}
                    className="rounded-lg bg-lavray-accent px-3 py-1.5 font-medium text-lavray-accent-fg"
                  >
                    Inspect Selector
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!activeTabId) return;
                      const res = await window.lavray.inspectDom({ tabId: activeTabId, searchQuery: domSelector });
                      setDomMatches(res.matches ?? []);
                    }}
                    className="rounded-lg bg-lavray-elevated px-3 py-1.5 hover:bg-lavray-hover"
                  >
                    Search DOM
                  </button>
                  {domNode && (
                    <button
                      type="button"
                      onClick={() => activeTabId && void window.lavray.highlightDomNode(activeTabId, domNode.backendNodeId)}
                      className="rounded-lg bg-lavray-elevated px-3 py-1.5 hover:bg-lavray-hover"
                    >
                      Highlight on Page
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => activeTabId && void window.lavray.highlightDomNode(activeTabId, undefined)}
                    className="rounded-lg bg-lavray-elevated px-3 py-1.5 hover:bg-lavray-hover"
                  >
                    Clear Highlight
                  </button>
                </div>

                {domMatches.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {domMatches.map((m) => (
                      <button
                        key={m.backendNodeId}
                        type="button"
                        onClick={async () => {
                          if (!activeTabId) return;
                          const res = await window.lavray.inspectDom({ tabId: activeTabId, backendNodeId: m.backendNodeId });
                          if (res.node) setDomNode(res.node);
                        }}
                        className="rounded border border-lavray-border bg-lavray-surface px-2 py-0.5 font-mono text-[10.5px] hover:border-lavray-accent"
                      >
                        &lt;{m.tag}
                        {m.id ? `#${m.id}` : ''}&gt;
                      </button>
                    ))}
                  </div>
                )}

                {domNode && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="rounded-xl border border-lavray-border bg-lavray-surface p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-lavray-accent">
                          &lt;{domNode.tag}
                          {domNode.id ? `#${domNode.id}` : ''}
                          {domNode.classes.length ? `.${domNode.classes.join('.')}` : ''}&gt;
                        </span>
                        <div className="flex flex-wrap gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() => copyText(domNode.cssSelector, 'CSS Selector copied')}
                            className="text-lavray-accent hover:underline"
                          >
                            Copy Selector
                          </button>
                          <button
                            type="button"
                            onClick={() => copyText(domNode.xpath, 'XPath copied')}
                            className="text-lavray-accent hover:underline"
                          >
                            Copy XPath
                          </button>
                          <button
                            type="button"
                            onClick={() => copyText(JSON.stringify(domNode, null, 2), 'Node JSON copied')}
                            className="text-lavray-accent hover:underline"
                          >
                            Copy JSON
                          </button>
                          <button
                            type="button"
                            onClick={() => copyText(domNode.outerHtml, 'outerHTML copied')}
                            className="text-lavray-accent hover:underline"
                          >
                            Copy outerHTML
                          </button>
                        </div>
                      </div>
                      <div className="text-[10.5px] font-mono text-lavray-muted truncate" title={domNode.cssSelector}>
                        Selector: {domNode.cssSelector} • XPath: {domNode.xpath}
                      </div>
                      {domNode.boxModel && (
                        <div className="text-[11px] font-mono text-lavray-secondary">
                          Box: {domNode.boxModel.width}px × {domNode.boxModel.height}px • Children: {domNode.childCount}
                        </div>
                      )}
                      {domNode.accessibility && (
                        <div className="text-[11px] font-mono text-lavray-secondary">
                          AX Role: {domNode.accessibility.role || 'none'} • Name: {domNode.accessibility.name || '—'}
                        </div>
                      )}
                      <div className="font-semibold pt-1">Computed CSS</div>
                      <pre className="max-h-48 overflow-auto rounded bg-lavray-bg p-2 font-mono text-[10.5px]">
                        {JSON.stringify(domNode.computedStyles, null, 2)}
                      </pre>
                    </div>
                    <div className="rounded-xl border border-lavray-border bg-lavray-surface p-3 space-y-2">
                      <div className="font-semibold">Attributes &amp; outerHTML (max 16KB)</div>
                      <pre className="max-h-32 overflow-auto rounded bg-lavray-bg p-2 font-mono text-[10.5px]">
                        {JSON.stringify(domNode.attributes, null, 2)}
                      </pre>
                      <pre className="max-h-44 overflow-auto rounded bg-lavray-bg p-2 font-mono text-[10.5px] whitespace-pre-wrap">
                        {domNode.outerHtml}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            ) : inspectorSubTab === 'network' ? (
              <div className="space-y-1.5 max-h-[420px] overflow-auto">
                {inspectorData.network
                  .filter(
                    (n) =>
                      !inspectorFilter ||
                      n.url.toLowerCase().includes(inspectorFilter.toLowerCase()) ||
                      String(n.status ?? '').includes(inspectorFilter)
                  )
                  .map((n) => (
                    <div
                      key={n.requestId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-lavray-border bg-lavray-surface px-3 py-2 font-mono text-[11px]"
                    >
                      <div className="min-w-0 flex-1 truncate">
                        <span className="font-semibold mr-2">{n.method}</span>
                        <span
                          className={`mr-2 font-semibold ${
                            n.failed || (n.status && n.status >= 400) ? 'text-lavray-danger' : 'text-lavray-success'
                          }`}
                        >
                          {n.failed ? 'ERR' : n.status ?? '...'}
                        </span>
                        <span className="text-lavray-text">{n.url}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {n.durationMs != null && <span className="text-lavray-muted">{n.durationMs}ms</span>}
                        <button
                          type="button"
                          onClick={() =>
                            copyText(
                              generateRequestCode({ method: n.method, url: n.url, headers: n.requestHeaders }, 'curl'),
                              'Redacted cURL copied'
                            )
                          }
                          className="text-lavray-accent hover:underline"
                        >
                          cURL
                        </button>
                        {(n.failed || (n.status && n.status >= 400)) && (
                          <button
                            type="button"
                            onClick={() =>
                              void askHaya(
                                `Explain this HTTP/network failure and suggest debugging steps (distinguish verified observations from hypotheses):\n${n.method} ${n.url}\nStatus: ${n.status ?? 'failed'} ${n.errorText ?? ''}`
                              )
                            }
                            className="inline-flex items-center gap-1 text-lavray-accent hover:underline"
                          >
                            <Sparkles className="h-3 w-3" /> Ask HAYA
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            ) : (
              <div className="space-y-1.5 max-h-[420px] overflow-auto">
                {inspectorData.console
                  .filter((c) => !inspectorFilter || c.text.toLowerCase().includes(inspectorFilter.toLowerCase()))
                  .map((c, idx) => (
                    <div
                      key={idx}
                      className={`flex items-start justify-between gap-2 rounded-lg border px-3 py-2 font-mono text-[11px] ${
                        c.level === 'error'
                          ? 'border-lavray-danger/40 bg-lavray-danger/10 text-lavray-danger'
                          : c.level === 'warn'
                          ? 'border-lavray-warning/40 bg-lavray-warning/10 text-lavray-warning'
                          : 'border-lavray-border bg-lavray-surface text-lavray-text'
                      }`}
                    >
                      <div className="min-w-0 flex-1 break-all">
                        <span className="uppercase font-semibold mr-2">[{c.level}]</span>
                        <span>{c.text}</span>
                        {c.sourceUrl && (
                          <div className="text-[10px] opacity-75 mt-0.5">
                            {c.sourceUrl}
                            {c.lineNumber ? `:${c.lineNumber}` : ''}
                          </div>
                        )}
                      </div>
                      {c.level === 'error' && (
                        <button
                          type="button"
                          onClick={() =>
                            void askHaya(
                              `Explain this browser console error, likely root cause, and debugging steps (distinguish verified observations from hypotheses):\nError: ${c.text}\nSource: ${c.sourceUrl ?? 'unknown'}:${c.lineNumber ?? ''}`
                            )
                          }
                          className="inline-flex items-center gap-1 shrink-0 text-lavray-accent hover:underline"
                        >
                          <Sparkles className="h-3 w-3" /> Ask HAYA
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
