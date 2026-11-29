import React, { useMemo, useState } from 'react';
import { Braces, Clock, Code2, Copy, KeyRound, Regex, RefreshCw, X } from 'lucide-react';
import { useLavrayStore } from '../../store/useLavrayStore';

type WorkbenchTab = 'json' | 'jwt' | 'regex' | 'time';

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

export const DevWorkbenchView: React.FC = () => {
  const { setOverlayView, pushToast } = useLavrayStore();
  const [tab, setTab] = useState<WorkbenchTab>('json');

  // JSON
  const [jsonInput, setJsonInput] = useState('{\n  "service": "lavray",\n  "features": ["e2ee", "sync", "devtools"]\n}');
  const jsonResult = useMemo(() => {
    try {
      const parsed = JSON.parse(jsonInput);
      return { ok: true as const, parsed };
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : 'Invalid JSON' };
    }
  }, [jsonInput]);

  // JWT & Base64/URL
  const [jwtInput, setJwtInput] = useState('');
  const [encodeInput, setEncodeInput] = useState('');
  const [encodeOutput, setEncodeOutput] = useState('');
  const decodedJwt = useMemo(() => {
    const trimmed = jwtInput.trim();
    if (!trimmed) return null;
    const parts = trimmed.split('.');
    if (parts.length < 2) return { error: 'Not a valid JWT (expected header.payload.signature)' };
    try {
      const header = JSON.parse(decodeBase64Url(parts[0]));
      const payload = JSON.parse(decodeBase64Url(parts[1]));
      const expSec = typeof payload.exp === 'number' ? payload.exp : null;
      const expired = expSec !== null ? expSec * 1000 <= Date.now() : null;
      return { header, payload, expSec, expired };
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Failed to decode JWT' };
    }
  }, [jwtInput]);

  // Regex
  const [regexPattern, setRegexPattern] = useState('\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Z|a-z]{2,}\\b');
  const [regexFlags, setRegexFlags] = useState('g');
  const [regexText, setRegexText] = useState('Contact dev@lavray.app or security@lavray.dev for details.');
  const regexResult = useMemo(() => {
    try {
      const re = new RegExp(regexPattern, regexFlags.includes('g') ? regexFlags : `${regexFlags}g`);
      const matches: Array<{ match: string; index: number; groups: string[] }> = [];
      let m: RegExpExecArray | null;
      while ((m = re.exec(regexText)) !== null) {
        matches.push({ match: m[0], index: m.index, groups: m.slice(1) });
        if (m[0].length === 0) re.lastIndex += 1;
        if (matches.length >= 200) break;
      }
      return { ok: true as const, matches };
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : 'Invalid regex' };
    }
  }, [regexPattern, regexFlags, regexText]);

  // Time & UUID
  const [unixInput, setUnixInput] = useState(String(Math.floor(Date.now() / 1000)));
  const [uuids, setUuids] = useState<string[]>(() => [crypto.randomUUID(), crypto.randomUUID()]);

  const parsedUnixDate = useMemo(() => {
    const n = Number(unixInput.trim());
    if (!Number.isFinite(n)) return null;
    const ms = unixInput.trim().length <= 10 ? n * 1000 : n;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }, [unixInput]);

  const copyText = (text: string, label = 'Copied') => {
    void navigator.clipboard.writeText(text);
    pushToast(label, 'success');
  };

  return (
    <div className="flex h-full flex-col bg-lavray-bg text-lavray-text overflow-y-auto">
      <div className="flex items-center justify-between border-b border-lavray-border px-6 py-4 bg-lavray-shell">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-lavray-accent/15 text-lavray-accent">
            <Code2 className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-[15px] font-semibold">Developer Workbench</h1>
            <p className="text-[12px] text-lavray-muted">
              100% local offline utilities — JSON, JWT/Base64, Regex, Unix Time & UUIDs
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setOverlayView(null)}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text"
          aria-label="Close Developer Workbench"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mx-auto w-full max-w-5xl p-6 space-y-5">
        <div className="flex gap-1 border-b border-lavray-border">
          {(
            [
              ['json', 'JSON Formatter', <Braces key="j" className="h-3.5 w-3.5" />],
              ['jwt', 'JWT & Encoding', <KeyRound key="k" className="h-3.5 w-3.5" />],
              ['regex', 'Regex Tester', <Regex key="r" className="h-3.5 w-3.5" />],
              ['time', 'Time & UUID', <Clock key="t" className="h-3.5 w-3.5" />]
            ] as Array<[WorkbenchTab, string, React.ReactNode]>
          ).map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-medium border-b-2 transition-colors ${
                tab === id
                  ? 'border-lavray-accent text-lavray-text'
                  : 'border-transparent text-lavray-muted hover:text-lavray-text'
              }`}
            >
              {icon}
              {label}
            </button>
          ))}
        </div>

        {tab === 'json' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!jsonResult.ok}
                  onClick={() => jsonResult.ok && setJsonInput(JSON.stringify(jsonResult.parsed, null, 2))}
                  className="rounded-lg bg-lavray-accent px-3 py-1.5 text-[12px] font-medium text-lavray-accent-fg disabled:opacity-40"
                >
                  Format (2 spaces)
                </button>
                <button
                  type="button"
                  disabled={!jsonResult.ok}
                  onClick={() => jsonResult.ok && setJsonInput(JSON.stringify(jsonResult.parsed))}
                  className="rounded-lg border border-lavray-border px-3 py-1.5 text-[12px] hover:bg-lavray-elevated disabled:opacity-40"
                >
                  Minify
                </button>
                <button
                  type="button"
                  disabled={!jsonResult.ok}
                  onClick={() => jsonResult.ok && setJsonInput(JSON.stringify(sortKeysDeep(jsonResult.parsed), null, 2))}
                  className="rounded-lg border border-lavray-border px-3 py-1.5 text-[12px] hover:bg-lavray-elevated disabled:opacity-40"
                >
                  Sort Keys
                </button>
                <button
                  type="button"
                  onClick={() => copyText(jsonInput, 'JSON copied')}
                  className="inline-flex items-center gap-1 rounded-lg border border-lavray-border px-3 py-1.5 text-[12px] hover:bg-lavray-elevated"
                >
                  <Copy className="h-3.5 w-3.5" /> Copy
                </button>
              </div>
              <span className={`text-[12px] font-medium ${jsonResult.ok ? 'text-emerald-500' : 'text-red-500'}`}>
                {jsonResult.ok ? 'Valid JSON' : jsonResult.error}
              </span>
            </div>
            <textarea
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              rows={16}
              spellCheck={false}
              className="w-full rounded-xl border border-lavray-border bg-lavray-surface p-3.5 font-mono text-[12.5px] outline-none"
            />
          </div>
        )}

        {tab === 'jwt' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-lavray-border bg-lavray-surface p-4 space-y-3">
              <h3 className="text-[13px] font-semibold">JWT Inspector (Offline)</h3>
              <textarea
                value={jwtInput}
                onChange={(e) => setJwtInput(e.target.value)}
                rows={4}
                placeholder="Paste eyJ... JWT here"
                spellCheck={false}
                className="w-full rounded-lg border border-lavray-border bg-lavray-bg p-2.5 font-mono text-[12px] outline-none"
              />
              {decodedJwt && 'error' in decodedJwt ? (
                <div className="text-[12px] text-red-500">{decodedJwt.error}</div>
              ) : decodedJwt ? (
                <div className="space-y-2 text-[12px]">
                  {decodedJwt.expSec !== null && (
                    <div className={decodedJwt.expired ? 'text-red-500 font-medium' : 'text-emerald-500 font-medium'}>
                      {decodedJwt.expired ? 'Expired' : 'Active'} — exp:{' '}
                      {new Date(decodedJwt.expSec * 1000).toLocaleString()}
                    </div>
                  )}
                  <div className="font-semibold text-lavray-secondary">Header</div>
                  <pre className="rounded-lg bg-lavray-bg p-2.5 font-mono text-[11.5px] overflow-x-auto">
                    {JSON.stringify(decodedJwt.header, null, 2)}
                  </pre>
                  <div className="font-semibold text-lavray-secondary">Payload</div>
                  <pre className="rounded-lg bg-lavray-bg p-2.5 font-mono text-[11.5px] overflow-x-auto">
                    {JSON.stringify(decodedJwt.payload, null, 2)}
                  </pre>
                </div>
              ) : null}
            </div>

            <div className="rounded-2xl border border-lavray-border bg-lavray-surface p-4 space-y-3">
              <h3 className="text-[13px] font-semibold">Base64 & URL Encoder / Decoder</h3>
              <textarea
                value={encodeInput}
                onChange={(e) => setEncodeInput(e.target.value)}
                rows={4}
                placeholder="Input text..."
                spellCheck={false}
                className="w-full rounded-lg border border-lavray-border bg-lavray-bg p-2.5 font-mono text-[12px] outline-none"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setEncodeOutput(btoa(unescape(encodeURIComponent(encodeInput))))}
                  className="rounded-lg border border-lavray-border px-2.5 py-1 text-[11.5px] hover:bg-lavray-elevated"
                >
                  Base64 Encode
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
                  className="rounded-lg border border-lavray-border px-2.5 py-1 text-[11.5px] hover:bg-lavray-elevated"
                >
                  Base64 Decode
                </button>
                <button
                  type="button"
                  onClick={() => setEncodeOutput(encodeURIComponent(encodeInput))}
                  className="rounded-lg border border-lavray-border px-2.5 py-1 text-[11.5px] hover:bg-lavray-elevated"
                >
                  URL Encode
                </button>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      setEncodeOutput(decodeURIComponent(encodeInput));
                    } catch {
                      setEncodeOutput('Invalid URL encoding');
                    }
                  }}
                  className="rounded-lg border border-lavray-border px-2.5 py-1 text-[11.5px] hover:bg-lavray-elevated"
                >
                  URL Decode
                </button>
              </div>
              <textarea
                readOnly
                value={encodeOutput}
                rows={4}
                placeholder="Output..."
                className="w-full rounded-lg border border-lavray-border bg-lavray-bg p-2.5 font-mono text-[12px] outline-none"
              />
            </div>
          </div>
        )}

        {tab === 'regex' && (
          <div className="space-y-4">
            <div className="flex gap-2">
              <input
                value={regexPattern}
                onChange={(e) => setRegexPattern(e.target.value)}
                placeholder="Regex pattern"
                className="flex-1 rounded-lg border border-lavray-border bg-lavray-surface px-3 py-2 font-mono text-[12.5px] outline-none"
              />
              <input
                value={regexFlags}
                onChange={(e) => setRegexFlags(e.target.value)}
                placeholder="Flags"
                className="w-20 rounded-lg border border-lavray-border bg-lavray-surface px-3 py-2 font-mono text-[12.5px] outline-none"
              />
            </div>
            <textarea
              value={regexText}
              onChange={(e) => setRegexText(e.target.value)}
              rows={5}
              className="w-full rounded-xl border border-lavray-border bg-lavray-surface p-3 font-mono text-[12.5px] outline-none"
            />
            {regexResult.ok ? (
              <div className="rounded-xl border border-lavray-border bg-lavray-surface p-4 space-y-2">
                <div className="text-[12.5px] font-semibold">
                  {regexResult.matches.length} match(es)
                </div>
                <div className="space-y-1">
                  {regexResult.matches.map((m, i) => (
                    <div key={i} className="font-mono text-[12px] text-lavray-secondary">
                      [{i}] @ {m.index}: <span className="text-lavray-accent font-semibold">{m.match}</span>
                      {m.groups.length > 0 && ` (groups: ${JSON.stringify(m.groups)})`}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="text-[12.5px] text-red-500">{regexResult.error}</div>
            )}
          </div>
        )}

        {tab === 'time' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-lavray-border bg-lavray-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-semibold">Unix Timestamp Converter</h3>
                <button
                  type="button"
                  onClick={() => setUnixInput(String(Math.floor(Date.now() / 1000)))}
                  className="text-[11.5px] text-lavray-accent hover:underline"
                >
                  Now
                </button>
              </div>
              <input
                value={unixInput}
                onChange={(e) => setUnixInput(e.target.value)}
                className="w-full rounded-lg border border-lavray-border bg-lavray-bg px-3 py-2 font-mono text-[12.5px] outline-none"
              />
              {parsedUnixDate ? (
                <div className="space-y-1 text-[12px] font-mono">
                  <div>UTC: {parsedUnixDate.toISOString()}</div>
                  <div>Local: {parsedUnixDate.toLocaleString()}</div>
                </div>
              ) : (
                <div className="text-[12px] text-red-500">Invalid timestamp</div>
              )}
            </div>

            <div className="rounded-2xl border border-lavray-border bg-lavray-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-semibold">UUID v4 Generator</h3>
                <button
                  type="button"
                  onClick={() =>
                    setUuids([crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()])
                  }
                  className="inline-flex items-center gap-1 text-[11.5px] text-lavray-accent hover:underline"
                >
                  <RefreshCw className="h-3 w-3" /> Regenerate
                </button>
              </div>
              <div className="space-y-1.5">
                {uuids.map((id) => (
                  <div key={id} className="flex items-center justify-between rounded-lg bg-lavray-bg px-3 py-1.5 font-mono text-[12px]">
                    <span className="select-all">{id}</span>
                    <button
                      type="button"
                      onClick={() => copyText(id, 'UUID copied')}
                      className="text-lavray-muted hover:text-lavray-text"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
