export interface JsonErrorLocation {
  message: string;
  line?: number;
  column?: number;
}

export function getJsonErrorLocation(input: string, err: unknown): JsonErrorLocation {
  const message = err instanceof Error ? err.message : 'Invalid JSON';
  const posMatch = /position\s+(\d+)/i.exec(message);
  if (posMatch) {
    const offset = Number(posMatch[1]);
    if (Number.isFinite(offset) && offset >= 0) {
      const upTo = input.slice(0, offset);
      const lines = upTo.split('\n');
      return {
        message,
        line: lines.length,
        column: (lines[lines.length - 1]?.length ?? 0) + 1
      };
    }
  }
  const lineColMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(message);
  if (lineColMatch) {
    return {
      message,
      line: Number(lineColMatch[1]),
      column: Number(lineColMatch[2])
    };
  }
  return { message };
}

export function getJsonPointer(data: unknown, pointer: string): { found: boolean; value?: unknown } {
  if (pointer === '' || pointer === '#') return { found: true, value: data };
  const normalized = pointer.startsWith('#/') ? pointer.slice(1) : pointer;
  if (!normalized.startsWith('/')) return { found: false };
  const parts = normalized
    .slice(1)
    .split('/')
    .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));

  let cur: unknown = data;
  for (const seg of parts) {
    if (Array.isArray(cur)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) return { found: false };
      cur = cur[idx];
    } else if (cur && typeof cur === 'object' && seg in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[seg];
    } else {
      return { found: false };
    }
  }
  return { found: true, value: cur };
}

export function queryJsonPath(data: unknown, pathExpr: string): unknown[] {
  const expr = pathExpr.trim();
  if (!expr || expr === '$') return [data];
  let rest = expr.startsWith('$') ? expr.slice(1) : expr;
  const tokens: Array<{ type: 'prop' | 'index' | 'wildcard' | 'recursive'; value?: string | number }> = [];

  while (rest.length > 0) {
    if (rest.startsWith('..')) {
      rest = rest.slice(2);
      const m = /^([a-zA-Z0-9_$-]+)/.exec(rest);
      if (!m) break;
      tokens.push({ type: 'recursive', value: m[1] });
      rest = rest.slice(m[1].length);
    } else if (rest.startsWith('.')) {
      rest = rest.slice(1);
      if (rest.startsWith('*')) {
        tokens.push({ type: 'wildcard' });
        rest = rest.slice(1);
      } else {
        const m = /^([a-zA-Z0-9_$-]+)/.exec(rest);
        if (!m) break;
        tokens.push({ type: 'prop', value: m[1] });
        rest = rest.slice(m[1].length);
      }
    } else if (rest.startsWith('[')) {
      const end = rest.indexOf(']');
      if (end === -1) break;
      const inner = rest.slice(1, end).trim();
      rest = rest.slice(end + 1);
      if (inner === '*') {
        tokens.push({ type: 'wildcard' });
      } else if (/^\d+$/.test(inner)) {
        tokens.push({ type: 'index', value: Number(inner) });
      } else {
        const unquoted = inner.replace(/^['"]|['"]$/g, '');
        tokens.push({ type: 'prop', value: unquoted });
      }
    } else {
      const m = /^([a-zA-Z0-9_$-]+)/.exec(rest);
      if (!m) break;
      tokens.push({ type: 'prop', value: m[1] });
      rest = rest.slice(m[1].length);
    }
  }

  let current: unknown[] = [data];
  const collectRecursive = (node: unknown, key: string, out: unknown[]) => {
    if (Array.isArray(node)) {
      for (const item of node) collectRecursive(item, key, out);
    } else if (node && typeof node === 'object') {
      const rec = node as Record<string, unknown>;
      if (key in rec) out.push(rec[key]);
      for (const v of Object.values(rec)) collectRecursive(v, key, out);
    }
  };

  for (const tok of tokens) {
    const next: unknown[] = [];
    for (const item of current) {
      if (tok.type === 'prop' && item && typeof item === 'object' && !Array.isArray(item)) {
        const rec = item as Record<string, unknown>;
        if (String(tok.value) in rec) next.push(rec[String(tok.value)]);
      } else if (tok.type === 'index' && Array.isArray(item)) {
        const idx = Number(tok.value);
        if (idx >= 0 && idx < item.length) next.push(item[idx]);
      } else if (tok.type === 'wildcard') {
        if (Array.isArray(item)) next.push(...item);
        else if (item && typeof item === 'object') next.push(...Object.values(item as Record<string, unknown>));
      } else if (tok.type === 'recursive') {
        collectRecursive(item, String(tok.value), next);
      }
    }
    current = next;
  }
  return current;
}

export function generateJsonSchema(sample: unknown): Record<string, unknown> {
  if (sample === null) return { type: 'null' };
  if (Array.isArray(sample)) {
    if (sample.length === 0) return { type: 'array', items: {} };
    return { type: 'array', items: generateJsonSchema(sample[0]) };
  }
  if (typeof sample === 'object') {
    const rec = sample as Record<string, unknown>;
    const properties: Record<string, unknown> = {};
    const required = Object.keys(rec);
    for (const [k, v] of Object.entries(rec)) {
      properties[k] = generateJsonSchema(v);
    }
    return {
      type: 'object',
      properties,
      required
    };
  }
  if (typeof sample === 'number') {
    return { type: Number.isInteger(sample) ? 'integer' : 'number' };
  }
  return { type: typeof sample };
}

export function validateJsonSchema(
  data: unknown,
  schema: Record<string, unknown>,
  path = '$'
): string[] {
  const errors: string[] = [];
  const expectedType = schema.type;
  if (typeof expectedType === 'string') {
    const actualType =
      data === null
        ? 'null'
        : Array.isArray(data)
        ? 'array'
        : typeof data === 'number' && Number.isInteger(data)
        ? 'integer'
        : typeof data;
    const typeOk =
      expectedType === actualType || (expectedType === 'number' && actualType === 'integer');
    if (!typeOk) {
      errors.push(`${path}: expected type "${expectedType}", got "${actualType}"`);
      return errors;
    }
  }

  if (Array.isArray(schema.enum) && !schema.enum.some((v) => JSON.stringify(v) === JSON.stringify(data))) {
    errors.push(`${path}: value not in enum [${schema.enum.map((e) => JSON.stringify(e)).join(', ')}]`);
  }

  if (typeof data === 'number') {
    if (typeof schema.minimum === 'number' && data < schema.minimum) {
      errors.push(`${path}: ${data} < minimum ${schema.minimum}`);
    }
    if (typeof schema.maximum === 'number' && data > schema.maximum) {
      errors.push(`${path}: ${data} > maximum ${schema.maximum}`);
    }
  }

  if (typeof data === 'string') {
    if (typeof schema.minLength === 'number' && data.length < schema.minLength) {
      errors.push(`${path}: string length ${data.length} < minLength ${schema.minLength}`);
    }
    if (typeof schema.maxLength === 'number' && data.length > schema.maxLength) {
      errors.push(`${path}: string length ${data.length} > maxLength ${schema.maxLength}`);
    }
  }

  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const rec = data as Record<string, unknown>;
    if (Array.isArray(schema.required)) {
      for (const req of schema.required) {
        if (typeof req === 'string' && !(req in rec)) {
          errors.push(`${path}: missing required property "${req}"`);
        }
      }
    }
    if (schema.properties && typeof schema.properties === 'object') {
      const props = schema.properties as Record<string, Record<string, unknown>>;
      for (const [k, subSchema] of Object.entries(props)) {
        if (k in rec && subSchema && typeof subSchema === 'object') {
          errors.push(...validateJsonSchema(rec[k], subSchema, `${path}.${k}`));
        }
      }
    }
  }

  if (Array.isArray(data) && schema.items && typeof schema.items === 'object') {
    const itemSchema = schema.items as Record<string, unknown>;
    data.slice(0, 200).forEach((item, idx) => {
      errors.push(...validateJsonSchema(item, itemSchema, `${path}[${idx}]`));
    });
  }

  return errors;
}

export interface JsonDiffEntry {
  path: string;
  kind: 'added' | 'removed' | 'changed';
  before?: unknown;
  after?: unknown;
}

export function diffJson(a: unknown, b: unknown, path = '$'): JsonDiffEntry[] {
  if (Object.is(a, b)) return [];
  if (
    a &&
    b &&
    typeof a === 'object' &&
    typeof b === 'object' &&
    !Array.isArray(a) &&
    !Array.isArray(b)
  ) {
    const recA = a as Record<string, unknown>;
    const recB = b as Record<string, unknown>;
    const keys = Array.from(new Set([...Object.keys(recA), ...Object.keys(recB)])).sort();
    const out: JsonDiffEntry[] = [];
    for (const k of keys) {
      const p = `${path}.${k}`;
      if (!(k in recA)) out.push({ path: p, kind: 'added', after: recB[k] });
      else if (!(k in recB)) out.push({ path: p, kind: 'removed', before: recA[k] });
      else out.push(...diffJson(recA[k], recB[k], p));
    }
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const maxLen = Math.max(a.length, b.length);
    const out: JsonDiffEntry[] = [];
    for (let i = 0; i < maxLen; i++) {
      const p = `${path}[${i}]`;
      if (i >= a.length) out.push({ path: p, kind: 'added', after: b[i] });
      else if (i >= b.length) out.push({ path: p, kind: 'removed', before: a[i] });
      else out.push(...diffJson(a[i], b[i], p));
    }
    return out;
  }
  return [{ path, kind: 'changed', before: a, after: b }];
}

function decodeBase64UrlToBytes(seg: string): Uint8Array {
  const pad = (4 - (seg.length % 4)) % 4;
  const norm = seg.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad);
  const bin = atob(norm);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function verifyJwtHmacLocal(
  token: string,
  secret: string
): Promise<{ verified: boolean; algorithm: string; reason: string }> {
  const parts = token.trim().split('.');
  if (parts.length !== 3) {
    return { verified: false, algorithm: 'unknown', reason: 'JWT must have 3 dot-separated segments' };
  }
  let alg = 'unknown';
  try {
    const header = JSON.parse(new TextDecoder().decode(decodeBase64UrlToBytes(parts[0]))) as { alg?: string };
    alg = header.alg || 'unknown';
  } catch {
    return { verified: false, algorithm: 'unknown', reason: 'Invalid JWT header' };
  }

  const hashByAlg: Record<string, string> = {
    HS256: 'SHA-256',
    HS384: 'SHA-384',
    HS512: 'SHA-512'
  };
  const hashName = hashByAlg[alg];
  if (!hashName) {
    return {
      verified: false,
      algorithm: alg,
      reason: `Local HMAC verification supports HS256/HS384/HS512 only (token uses ${alg})`
    };
  }
  if (!secret) {
    return { verified: false, algorithm: alg, reason: 'Provide a local secret key to verify signature' };
  }

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: hashName },
    false,
    ['verify']
  );
  const sigBytes = decodeBase64UrlToBytes(parts[2]);
  const sigBuf = new Uint8Array(sigBytes).buffer;
  const signingInput = enc.encode(`${parts[0]}.${parts[1]}`);
  const ok = await crypto.subtle.verify('HMAC', key, sigBuf, signingInput);
  return {
    verified: ok,
    algorithm: alg,
    reason: ok ? `Signature verified locally with ${alg}` : `Signature mismatch for ${alg}`
  };
}

export function generateUuidV7(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const nowMs = BigInt(Date.now());
  bytes[0] = Number((nowMs >> 40n) & 0xffn);
  bytes[1] = Number((nowMs >> 32n) & 0xffn);
  bytes[2] = Number((nowMs >> 24n) & 0xffn);
  bytes[3] = Number((nowMs >> 16n) & 0xffn);
  bytes[4] = Number((nowMs >> 8n) & 0xffn);
  bytes[5] = Number(nowMs & 0xffn);
  bytes[6] = (bytes[6] & 0x0f) | 0x70; // version 7
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant 10
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function unescapeHtml(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

export function inspectUnicode(str: string): {
  charCount: number;
  utf8Bytes: number;
  codePoints: Array<{ char: string; codePoint: string; hex: string }>;
} {
  const utf8Bytes = new TextEncoder().encode(str).length;
  const chars = Array.from(str).slice(0, 64);
  return {
    charCount: Array.from(str).length,
    utf8Bytes,
    codePoints: chars.map((ch) => {
      const cp = ch.codePointAt(0) ?? 0;
      return {
        char: ch,
        codePoint: `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`,
        hex: cp.toString(16).toUpperCase()
      };
    })
  };
}

export function jsonToCsv(data: unknown): string {
  const rows = Array.isArray(data) ? data : [data];
  const objs = rows.filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object' && !Array.isArray(r)));
  if (objs.length === 0) return '';
  const headers = Array.from(new Set(objs.flatMap((o) => Object.keys(o))));
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(esc).join(','), ...objs.map((o) => headers.map((h) => esc(o[h])).join(','))].join('\n');
}

export function csvToJson(csv: string): Array<Record<string, string>> {
  const lines = csv.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const parseLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  };
  const headers = parseLine(lines[0]);
  return lines.slice(1).map((line) => {
    const vals = parseLine(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = vals[i] ?? '';
    });
    return obj;
  });
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hmacSha256Hex(text: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(text));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateRequestCode(
  req: { method: string; url: string; headers?: Record<string, string>; body?: string },
  target: 'curl' | 'fetch' | 'node' | 'python' | 'java'
): string {
  const method = (req.method || 'GET').toUpperCase();
  const headers = req.headers ?? {};
  const headerEntries = Object.entries(headers);
  const hasBody = Boolean(req.body && method !== 'GET' && method !== 'HEAD');

  if (target === 'curl') {
    const parts = [`curl -X ${method} '${req.url}'`];
    for (const [k, v] of headerEntries) parts.push(`  -H '${k}: ${v}'`);
    if (hasBody) parts.push(`  -d '${req.body!.replace(/'/g, "'\\''")}'`);
    return parts.join(' \\\n');
  }
  if (target === 'fetch' || target === 'node') {
    const opts: Record<string, unknown> = { method };
    if (headerEntries.length > 0) opts.headers = headers;
    if (hasBody) opts.body = req.body;
    return `const res = await fetch(${JSON.stringify(req.url)}, ${JSON.stringify(opts, null, 2)});\nconst data = await res.json();`;
  }
  if (target === 'python') {
    const hdrLine = headerEntries.length > 0 ? `,\n    headers=${JSON.stringify(headers)}` : '';
    const bodyLine = hasBody ? `,\n    data=${JSON.stringify(req.body)}` : '';
    return `import requests\n\nres = requests.request(\n    ${JSON.stringify(method)},\n    ${JSON.stringify(req.url)}${hdrLine}${bodyLine}\n)\nprint(res.status_code, res.text)`;
  }
  // java HttpClient
  const hdrLines = headerEntries.map(([k, v]) => `    .header(${JSON.stringify(k)}, ${JSON.stringify(v)})`).join('\n');
  const bodyExpr = hasBody ? `HttpRequest.BodyPublishers.ofString(${JSON.stringify(req.body)})` : 'HttpRequest.BodyPublishers.noBody()';
  return `var client = HttpClient.newHttpClient();\nvar req = HttpRequest.newBuilder()\n    .uri(URI.create(${JSON.stringify(req.url)}))\n${hdrLines ? hdrLines + '\n' : ''}    .method(${JSON.stringify(method)}, ${bodyExpr})\n    .build();\nvar res = client.send(req, HttpResponse.BodyHandlers.ofString());`;
}

export interface FlatJsonNode {
  path: string;
  pointer: string;
  keyLabel: string;
  value: unknown;
  depth: number;
  isExpandable: boolean;
  childCount: number;
  matchesSearch: boolean;
}

export function flattenJsonTree(
  root: unknown,
  expandedPaths: Set<string>,
  searchQuery = ''
): FlatJsonNode[] {
  const q = searchQuery.trim().toLowerCase();
  const out: FlatJsonNode[] = [];

  const visit = (val: unknown, path: string, pointer: string, keyLabel: string, depth: number) => {
    const isObj = Boolean(val && typeof val === 'object');
    const childCount = Array.isArray(val)
      ? val.length
      : isObj
      ? Object.keys(val as Record<string, unknown>).length
      : 0;
    const isExpandable = isObj && childCount > 0;
    const valStr = isObj ? '' : String(val);
    const matchesSearch = Boolean(
      q && (keyLabel.toLowerCase().includes(q) || valStr.toLowerCase().includes(q) || path.toLowerCase().includes(q))
    );

    out.push({ path, pointer, keyLabel, value: val, depth, isExpandable, childCount, matchesSearch });

    if (isExpandable && expandedPaths.has(path)) {
      if (Array.isArray(val)) {
        for (let i = 0; i < val.length; i++) {
          visit(val[i], `${path}[${i}]`, `${pointer}/${i}`, `[${i}]`, depth + 1);
        }
      } else {
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
          const escPtr = k.replace(/~/g, '~0').replace(/\//g, '~1');
          const childPath = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k) ? `${path}.${k}` : `${path}[${JSON.stringify(k)}]`;
          visit(v, childPath, `${pointer}/${escPtr}`, k, depth + 1);
        }
      }
    }
  };

  visit(root, '$', '', '$', 0);
  return out;
}

export function collectAllExpandablePaths(root: unknown, maxNodes = 20_000): Set<string> {
  const paths = new Set<string>();
  const visit = (val: unknown, path: string) => {
    if (paths.size >= maxNodes || !val || typeof val !== 'object') return;
    paths.add(path);
    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i++) visit(val[i], `${path}[${i}]`);
    } else {
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        const childPath = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k) ? `${path}.${k}` : `${path}[${JSON.stringify(k)}]`;
        visit(v, childPath);
      }
    }
  };
  visit(root, '$');
  return paths;
}

export interface InterpolationResult {
  resolved: string;
  redactedPreview: string;
  missingVars: string[];
  usedSecrets: string[];
}

const TEMPLATE_VAR_RE = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;

/**
 * Single-pass, non-recursive {{var}} template interpolation.
 * Prevents circular/recursive expansion and produces a secret-redacted preview.
 */
export function interpolateTemplate(
  template: string,
  vars: Record<string, string>,
  secrets: Record<string, string> = {}
): InterpolationResult {
  if (!template) {
    return { resolved: '', redactedPreview: '', missingVars: [], usedSecrets: [] };
  }
  const missingSet = new Set<string>();
  const secretSet = new Set<string>();

  const resolved = template.replace(TEMPLATE_VAR_RE, (full, name: string) => {
    if (Object.prototype.hasOwnProperty.call(secrets, name)) {
      secretSet.add(name);
      return secrets[name];
    }
    if (Object.prototype.hasOwnProperty.call(vars, name)) {
      return vars[name];
    }
    missingSet.add(name);
    return full;
  });

  const redactedPreview = template.replace(TEMPLATE_VAR_RE, (full, name: string) => {
    if (Object.prototype.hasOwnProperty.call(secrets, name)) {
      return `[SECRET:${name}]`;
    }
    if (Object.prototype.hasOwnProperty.call(vars, name)) {
      return vars[name];
    }
    return full;
  });

  return {
    resolved,
    redactedPreview,
    missingVars: Array.from(missingSet),
    usedSecrets: Array.from(secretSet)
  };
}
