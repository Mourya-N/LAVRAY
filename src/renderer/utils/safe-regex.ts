export interface RegexMatchItem {
  match: string;
  index: number;
  groups: string[];
  namedGroups?: Record<string, string>;
}

export interface SafeRegexResult {
  ok: boolean;
  matches: RegexMatchItem[];
  replacedText?: string;
  timedOut?: boolean;
  error?: string;
  durationMs: number;
}

const WORKER_SCRIPT = `
self.onmessage = function(e) {
  const { pattern, flags, text, replaceWith, maxMatches } = e.data;
  const started = Date.now();
  try {
    const normalizedFlags = flags.includes('g') ? flags : flags + 'g';
    const re = new RegExp(pattern, normalizedFlags);
    const matches = [];
    let m;
    while ((m = re.exec(text)) !== null) {
      matches.push({
        match: m[0],
        index: m.index,
        groups: m.slice(1),
        namedGroups: m.groups ? Object.assign({}, m.groups) : undefined
      });
      if (m[0].length === 0) re.lastIndex += 1;
      if (matches.length >= (maxMatches || 200)) break;
    }
    const replacedText = typeof replaceWith === 'string'
      ? text.replace(new RegExp(pattern, normalizedFlags), replaceWith)
      : undefined;
    self.postMessage({ ok: true, matches, replacedText, durationMs: Date.now() - started });
  } catch (err) {
    self.postMessage({
      ok: false,
      matches: [],
      error: err && err.message ? err.message : String(err),
      durationMs: Date.now() - started
    });
  }
};
`;

export function runSafeRegex(params: {
  pattern: string;
  flags: string;
  text: string;
  replaceWith?: string;
  timeoutMs?: number;
  maxMatches?: number;
}): Promise<SafeRegexResult> {
  const timeoutMs = params.timeoutMs ?? 350;
  const maxMatches = params.maxMatches ?? 200;

  // Fallback for non-browser / SSR / Vitest node environments
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL.createObjectURL !== 'function') {
    const started = Date.now();
    try {
      const normalizedFlags = params.flags.includes('g') ? params.flags : `${params.flags}g`;
      const re = new RegExp(params.pattern, normalizedFlags);
      const matches: RegexMatchItem[] = [];
      let m: RegExpExecArray | null;
      while ((m = re.exec(params.text)) !== null) {
        matches.push({
          match: m[0],
          index: m.index,
          groups: m.slice(1),
          namedGroups: m.groups ? { ...m.groups } : undefined
        });
        if (m[0].length === 0) re.lastIndex += 1;
        if (matches.length >= maxMatches) break;
      }
      const replacedText =
        typeof params.replaceWith === 'string'
          ? params.text.replace(new RegExp(params.pattern, normalizedFlags), params.replaceWith)
          : undefined;
      return Promise.resolve({ ok: true, matches, replacedText, durationMs: Date.now() - started });
    } catch (err) {
      return Promise.resolve({
        ok: false,
        matches: [],
        error: err instanceof Error ? err.message : String(err),
        durationMs: Date.now() - started
      });
    }
  }

  return new Promise((resolve) => {
    const blob = new Blob([WORKER_SCRIPT], { type: 'application/javascript' });
    const blobUrl = URL.createObjectURL(blob);
    const worker = new Worker(blobUrl);
    let settled = false;

    const cleanup = () => {
      worker.terminate();
      URL.revokeObjectURL(blobUrl);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        ok: false,
        matches: [],
        timedOut: true,
        error: `Regex execution aborted after ${timeoutMs}ms (possible catastrophic backtracking / ReDoS)`,
        durationMs: timeoutMs
      });
    }, timeoutMs);

    worker.onmessage = (ev: MessageEvent<SafeRegexResult>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve(ev.data);
    };

    worker.onerror = (ev) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve({
        ok: false,
        matches: [],
        error: ev.message || 'Regex worker error',
        durationMs: 0
      });
    };

    worker.postMessage({
      pattern: params.pattern,
      flags: params.flags,
      text: params.text,
      replaceWith: params.replaceWith,
      maxMatches
    });
  });
}
