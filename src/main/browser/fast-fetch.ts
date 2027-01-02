import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import { performance } from 'node:perf_hooks';

export interface FastFetchTiming {
  dnsMs: number;
  ttfbMs: number;
  downloadMs: number;
  parseMs: number;
  totalMs: number;
}

export interface FastFetchOptions {
  /** Request timeout in milliseconds (default: 5000). */
  timeoutMs?: number;
  /** Maximum decompressed response body size in bytes (default: 2 MiB). */
  maxBytes?: number;
  /** Maximum redirect hops allowed (default: 5). */
  maxRedirects?: number;
  /** Bypass in-memory LRU cache (still honours in-flight dedup unless cachePartition differs). */
  skipCache?: boolean;
  /** Partition key for cache isolation (e.g. 'default' vs private tabId). */
  cachePartition?: string;
  /** Allow private/loopback URLs (TEST-ONLY; never enable for untrusted web URLs). */
  allowPrivateNetwork?: boolean;
  /** Optional abort signal. */
  signal?: AbortSignal;
}

export interface FastFetchLink {
  text: string;
  href: string;
}

export interface FastFetchMetadata {
  description?: string;
  canonicalUrl?: string;
  ogTitle?: string;
  ogImage?: string;
  lang?: string;
}

export interface FastFetchResult {
  url: string;
  finalUrl: string;
  statusCode: number;
  title: string;
  metadata: FastFetchMetadata;
  markdown: string;
  text: string;
  links: FastFetchLink[];
  wordCount: number;
  byteLength: number;
  durationMs: number;
  timing: FastFetchTiming;
  cached: boolean;
  revalidated: boolean;
}

export interface SnapshotControl {
  ref: string;
  role: string;
  name?: string;
  value?: string;
  type?: string;
  disabled?: boolean;
  checked?: boolean;
}

export interface CompactSnapshotInput {
  url: string;
  title: string;
  controls: SnapshotControl[];
  bodyText: string;
  /** Default 4000 characters (LAVRAY compact snapshot budget). */
  maxChars?: number;
  /** Optional snapshot generation identifier for stale-ref tracking. */
  generation?: number;
}

export interface CompactSnapshotResult {
  generation: number;
  url: string;
  title: string;
  controls: string[];
  bodyText: string;
  omittedControls: number;
  bodyTruncated: boolean;
  rendered: string;
}

const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_REDIRECTS = 5;
const DEFAULT_CACHE_TTL_MS = 30_000;
const DEFAULT_CACHE_MAX = 128;

// Keep-alive agents for connection/TLS session reuse across repeated fast fetches
const KEEP_ALIVE_HTTP_AGENT = new http.Agent({ keepAlive: true, maxSockets: 16, maxFreeSockets: 8 });
const KEEP_ALIVE_HTTPS_AGENT = new https.Agent({ keepAlive: true, maxSockets: 16, maxFreeSockets: 8 });

/**
 * Closes idle keep-alive sockets on graceful application shutdown.
 */
export function destroyFastFetchAgents(): void {
  KEEP_ALIVE_HTTP_AGENT.destroy();
  KEEP_ALIVE_HTTPS_AGENT.destroy();
}

export interface BatchFetchItemResult {
  url: string;
  ok: boolean;
  result?: FastFetchResult;
  error?: string;
}

/**
 * LAVRAY Network Security — centralized SSRF IP deny-set.
 * Covers loopback, RFC1918, link-local (169.254.0.0/16), CGNAT (100.64.0.0/10 incl. Alibaba
 * metadata 100.100.100.200), benchmarking (198.18.0.0/15), 6to4 relay (192.88.99.0/24),
 * special-purpose 192.0.0.0/24 (except .9/.10), reserved 240.0.0.0/4, IPv6 ULA/link-local,
 * and IPv4-mapped IPv6 forms.
 */
function ipv4FromMappedV6Tail(tail: string): string | null {
  if (net.isIP(tail) === 4) return tail;
  const parts = tail.split(':');
  if (parts.length !== 2) return null;
  const hi = parseInt(parts[0], 16);
  const lo = parseInt(parts[1], 16);
  if (
    !Number.isFinite(hi) ||
    !Number.isFinite(lo) ||
    hi < 0 ||
    hi > 0xffff ||
    lo < 0 ||
    lo > 0xffff ||
    !/^[0-9a-f]{1,4}$/i.test(parts[0]) ||
    !/^[0-9a-f]{1,4}$/i.test(parts[1])
  ) {
    return null;
  }
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

export function isForbiddenIp(rawIp: string): boolean {
  const ip = rawIp.toLowerCase().replace(/^\[|\]$/g, '');
  const ver = net.isIP(ip);
  if (ver === 4) {
    const [a, b, c, d] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 192 && b === 88 && c === 99) return true;
    if (a === 192 && b === 0 && c === 0 && d !== 9 && d !== 10) return true;
    if (a >= 224) return true; // multicast + reserved + broadcast
    return false;
  }
  if (ver === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80:') || ip.startsWith('ff')) {
      return true;
    }
    if (ip.startsWith('::ffff:')) {
      const v4 = ipv4FromMappedV6Tail(ip.slice('::ffff:'.length));
      return v4 ? isForbiddenIp(v4) : true; // fail closed on ambiguous mapped IPv6
    }
    if (ip.startsWith('::') && ip.length > 2) {
      const v4 = ipv4FromMappedV6Tail(ip.slice(2));
      if (v4) return isForbiddenIp(v4);
    }
    return false;
  }
  return true;
}

function isPrivateHostnameLiteral(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.local') || host === 'metadata.google.internal' || host === 'metadata.goog') {
    return true;
  }
  if (net.isIP(host) !== 0) {
    return isForbiddenIp(host);
  }
  return false;
}

function validateUrl(rawUrl: string, allowPrivateNetwork: boolean): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Blocked non-HTTP(S) scheme: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Blocked URL with embedded credentials');
  }
  if (!allowPrivateNetwork && isPrivateHostnameLiteral(parsed.hostname)) {
    throw new Error(`SSRF blocked private/loopback host: ${parsed.hostname}`);
  }
  return parsed;
}

/**
 * DNS-resolution-time SSRF guard (prevents DNS rebinding bypasses).
 * Returns the validated resolved IP address so the socket connects to the checked IP.
 */
async function resolveAndCheckHost(
  hostname: string,
  allowPrivateNetwork: boolean
): Promise<{ ip?: string; family?: 4 | 6; dnsMs: number }> {
  const t0 = performance.now();
  const cleanHost = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (allowPrivateNetwork || net.isIP(cleanHost) !== 0) {
    return { dnsMs: Number((performance.now() - t0).toFixed(2)) };
  }
  const records = await dns.promises.lookup(cleanHost, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error(`DNS resolution returned no records for ${cleanHost}`);
  }
  for (const rec of records) {
    if (isForbiddenIp(rec.address)) {
      throw new Error(`SSRF blocked DNS-resolved forbidden IP ${rec.address} for host ${cleanHost}`);
    }
  }
  return {
    ip: records[0].address,
    family: records[0].family === 6 ? 6 : 4,
    dnsMs: Number((performance.now() - t0).toFixed(2))
  };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    });
}

function stripNoiseBlocks(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
}

function extractTitle(html: string): string {
  const m = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? decodeHtmlEntities(m[1]).replace(/\s+/g, ' ').trim().slice(0, 256) : '';
}

function extractMetadata(html: string): FastFetchMetadata {
  const meta: FastFetchMetadata = {};
  const langMatch = /<html\b[^>]*\blang=["']([^"']+)["']/i.exec(html);
  if (langMatch) meta.lang = langMatch[1].trim().slice(0, 32);

  const canonMatch = /<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i.exec(html);
  if (canonMatch) meta.canonicalUrl = decodeHtmlEntities(canonMatch[1]).trim().slice(0, 512);

  const descMatch =
    /<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']*)["']/i.exec(html) ||
    /<meta\b[^>]*content=["']([^"']*)["'][^>]*name=["']description["']/i.exec(html);
  if (descMatch) meta.description = decodeHtmlEntities(descMatch[1]).trim().slice(0, 512);

  const ogTitle =
    /<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']*)["']/i.exec(html) ||
    /<meta\b[^>]*content=["']([^"']*)["'][^>]*property=["']og:title["']/i.exec(html);
  if (ogTitle) meta.ogTitle = decodeHtmlEntities(ogTitle[1]).trim().slice(0, 256);

  const ogImage =
    /<meta\b[^>]*property=["']og:image["'][^>]*content=["']([^"']*)["']/i.exec(html) ||
    /<meta\b[^>]*content=["']([^"']*)["'][^>]*property=["']og:image["']/i.exec(html);
  if (ogImage) meta.ogImage = decodeHtmlEntities(ogImage[1]).trim().slice(0, 512);

  return meta;
}

function extractLinks(cleanedHtml: string, baseUrl: string): FastFetchLink[] {
  const links: FastFetchLink[] = [];
  const seen = new Set<string>();
  const re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(cleanedHtml)) !== null && links.length < 100) {
    const rawHref = decodeHtmlEntities(match[1]).trim();
    if (!rawHref || rawHref.startsWith('#') || /^javascript:/i.test(rawHref)) continue;
    let absHref: string;
    try {
      absHref = new URL(rawHref, baseUrl).toString();
    } catch {
      continue;
    }
    if (seen.has(absHref)) continue;
    seen.add(absHref);
    const label = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    links.push({ text: label.slice(0, 120) || absHref, href: absHref });
  }
  return links;
}

function htmlToMarkdown(cleanedHtml: string): { markdown: string; text: string } {
  const withMd = cleanedHtml
    .replace(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi, '\n# $1\n')
    .replace(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi, '\n## $1\n')
    .replace(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi, '\n### $1\n')
    .replace(/<h[4-6]\b[^>]*>([\s\S]*?)<\/h[4-6]>/gi, '\n#### $1\n')
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1')
    .replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, '\n> $1\n')
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, '\n```\n$1\n```\n')
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|header|footer|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const decoded = decodeHtmlEntities(withMd);
  const lines = decoded
    .split(/\r?\n/)
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter((l) => l.length > 0);

  const markdown = lines.join('\n');
  const text = lines.map((l) => l.replace(/^#+\s+/, '').replace(/^[-*>]\s+/, '')).join(' ');
  return { markdown, text };
}

/**
 * LAVRAY Snapshot Reference Registry — generation-scoped opaque element references.
 * Navigation or a fresh snapshot immediately invalidates all prior references
 */
export class SnapshotRefRegistry {
  private generation = 0;
  private currentUrl = '';
  private refs = new Map<string, { role: string; name?: string; selectorHint?: string }>();

  issue(
    url: string,
    controls: Array<{ role: string; name?: string; selectorHint?: string }>
  ): { generation: number; controls: SnapshotControl[] } {
    this.generation += 1;
    this.currentUrl = url;
    this.refs.clear();
    const out: SnapshotControl[] = [];
    controls.forEach((c, idx) => {
      const ref = `g${this.generation}_e${idx + 1}`;
      this.refs.set(ref, { role: c.role, name: c.name, selectorHint: c.selectorHint });
      out.push({ ref, role: c.role, name: c.name });
    });
    return { generation: this.generation, controls: out };
  }

  invalidate(): void {
    this.generation += 1;
    this.currentUrl = '';
    this.refs.clear();
  }

  resolve(ref: string, expectedUrl?: string): { role: string; name?: string; selectorHint?: string } {
    if (expectedUrl && this.currentUrl && expectedUrl !== this.currentUrl) {
      throw new Error(`Stale element reference "${ref}": page navigated from ${this.currentUrl} to ${expectedUrl}`);
    }
    const found = this.refs.get(ref);
    if (!found) {
      throw new Error(`Stale or unknown element reference "${ref}" (current generation: ${this.generation}). Take a fresh snapshot.`);
    }
    return found;
  }

  getGeneration(): number {
    return this.generation;
  }
}

/**
 * LAVRAY Compact Page Snapshot — token-budgeted accessibility snapshot builder.
 */
export function buildCompactSnapshot(input: CompactSnapshotInput): CompactSnapshotResult {
  const maxChars = Math.max(0, input.maxChars ?? 4000);
  const generation = input.generation ?? 1;
  const url = input.url.slice(0, 256);
  const title = input.title.slice(0, 256);

  if (maxChars === 0) {
    return {
      generation,
      url,
      title,
      controls: [],
      bodyText: '',
      omittedControls: input.controls.length,
      bodyTruncated: input.bodyText.length > 0,
      rendered: `URL: ${url}\nTitle: ${title}`
    };
  }

  let budget = maxChars;
  const controls: string[] = [];
  let omittedControls = 0;

  for (const c of input.controls) {
    const parts: string[] = [`[${c.ref}]`, c.role];
    if (c.name) parts.push(`"${c.name.slice(0, 80)}"`);
    const isPassword = (c.type || '').toLowerCase() === 'password';
    if (isPassword) {
      parts.push('value=<redacted>');
    } else if (c.value !== undefined && c.value !== '') {
      parts.push(`value="${c.value.slice(0, 80)}"`);
    }
    if (c.disabled) parts.push('(disabled)');
    if (c.checked) parts.push('(checked)');
    const line = parts.join(' ');
    if (line.length + 1 <= budget) {
      controls.push(line);
      budget -= line.length + 1;
    } else {
      omittedControls += 1;
    }
  }

  const cleanBody = input.bodyText.replace(/\s+/g, ' ').trim();
  let bodyText = '';
  let bodyTruncated = false;
  if (budget > 0 && cleanBody.length > 0) {
    if (cleanBody.length <= budget) {
      bodyText = cleanBody;
    } else {
      bodyText = cleanBody.slice(0, budget);
      bodyTruncated = true;
    }
  } else if (cleanBody.length > 0) {
    bodyTruncated = true;
  }

  const sections: string[] = [`URL: ${url}`, `Title: ${title}`];
  if (controls.length > 0) sections.push(`Controls:\n${controls.join('\n')}`);
  if (omittedControls > 0) sections.push(`[... ${omittedControls} controls omitted ...]`);
  if (bodyText.length > 0) sections.push(`Text:\n${bodyText}`);
  if (bodyTruncated) sections.push('[... body text truncated ...]');

  return {
    generation,
    url,
    title,
    controls,
    bodyText,
    omittedControls,
    bodyTruncated,
    rendered: sections.join('\n')
  };
}

interface CacheEntry {
  result: FastFetchResult;
  expiresAt: number;
  etag?: string;
  lastModified?: string;
}

function decompressBounded(raw: Buffer, encoding: string | undefined, maxBytes: number): Buffer {
  const encList = (encoding || '')
    .toLowerCase()
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== 'identity');
  if (encList.length === 0) {
    if (raw.length > maxBytes) throw new Error(`FastFetch body exceeded ${maxBytes} bytes`);
    return raw;
  }
  let buf = raw;
  const opts = { maxOutputLength: maxBytes };
  for (let i = encList.length - 1; i >= 0; i--) {
    const enc = encList[i];
    if (enc === 'gzip' || enc === 'x-gzip') buf = zlib.gunzipSync(buf, opts);
    else if (enc === 'deflate') buf = zlib.inflateSync(buf, opts);
    else if (enc === 'br') buf = zlib.brotliDecompressSync(buf, opts);
    else throw new Error(`Unsupported Content-Encoding: ${enc}`);
  }
  return buf;
}

function shouldCacheResponse(cacheControl: string | undefined): boolean {
  if (!cacheControl) return true;
  const cc = cacheControl.toLowerCase();
  if (cc.includes('no-store') || cc.includes('private')) return false;
  return true;
}

/**
 * LAVRAY Fast Fetch Engine — lightweight HTTP/HTML retrieval and Markdown extraction.
 * Features:
 * - Keep-alive connection pooling (HTTP/HTTPS)
 * - DNS-resolution-time SSRF guard (anti-DNS-rebinding) + IANA special-range deny-set
 * - Bounded gzip / deflate / brotli decompression (decompression-bomb safe)
 * - Partitioned LRU + TTL cache with ETag / Last-Modified 304 revalidation
 * - Sensitive-response exclusion (`Cache-Control: no-store / private`)
 * - In-flight request deduplication
 * - Detailed phase timings (`dnsMs`, `ttfbMs`, `downloadMs`, `parseMs`, `totalMs`)
 */
export class FastFetchEngine {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inflight = new Map<string, Promise<FastFetchResult>>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(opts?: { maxEntries?: number; ttlMs?: number }) {
    this.maxEntries = opts?.maxEntries ?? DEFAULT_CACHE_MAX;
    this.ttlMs = opts?.ttlMs ?? DEFAULT_CACHE_TTL_MS;
  }

  clearCache(partition?: string): void {
    if (!partition) {
      this.cache.clear();
      return;
    }
    const prefix = `${partition}::`;
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) this.cache.delete(key);
    }
  }

  getCacheSize(): number {
    return this.cache.size;
  }

  async prefetch(url: string, options?: FastFetchOptions): Promise<void> {
    try {
      await this.fetch(url, options);
    } catch {
      // Best-effort prefetch never throws.
    }
  }

  /**
   * Bounded-concurrency batch retrieval with per-URL error isolation.
   * Caps concurrency between 1 and 16 to avoid exhausting sockets or memory.
   */
  async fetchBatch(
    urls: string[],
    options: FastFetchOptions & { maxConcurrency?: number } = {}
  ): Promise<BatchFetchItemResult[]> {
    const concurrency = Math.max(1, Math.min(16, Math.floor(options.maxConcurrency ?? 4)));
    const results: BatchFetchItemResult[] = new Array(urls.length);
    let nextIndex = 0;

    const worker = async (): Promise<void> => {
      while (nextIndex < urls.length) {
        const idx = nextIndex++;
        const url = urls[idx];
        if (options.signal?.aborted) {
          results[idx] = { url, ok: false, error: 'FastFetch batch aborted' };
          continue;
        }
        try {
          const result = await this.fetch(url, options);
          results[idx] = { url, ok: true, result };
        } catch (err) {
          results[idx] = {
            url,
            ok: false,
            error: err instanceof Error ? err.message : String(err)
          };
        }
      }
    };

    const workerCount = Math.min(concurrency, urls.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    return results;
  }

  async fetch(rawUrl: string, options: FastFetchOptions = {}): Promise<FastFetchResult> {
    const start = performance.now();
    const allowPrivate = Boolean(options.allowPrivateNetwork);
    const parsedInitial = validateUrl(rawUrl, allowPrivate);
    const partition = options.cachePartition || 'default';
    const cacheKey = `${partition}::${parsedInitial.toString()}`;

    const existingEntry = this.cache.get(cacheKey);
    if (!options.skipCache && existingEntry && existingEntry.expiresAt > Date.now()) {
      this.cache.delete(cacheKey);
      this.cache.set(cacheKey, existingEntry);
      const totalMs = Math.max(0.01, Number((performance.now() - start).toFixed(2)));
      return {
        ...existingEntry.result,
        cached: true,
        revalidated: false,
        durationMs: totalMs,
        timing: { dnsMs: 0, ttfbMs: 0, downloadMs: 0, parseMs: 0, totalMs }
      };
    }

    // Deduplicate concurrent identical requests within the same partition (unless abort signal is unique)
    if (!options.signal && !options.skipCache) {
      const pending = this.inflight.get(cacheKey);
      if (pending) return pending;
    }

    const work = this.executeFetch(
      rawUrl,
      parsedInitial.toString(),
      cacheKey,
      existingEntry,
      options,
      start,
      allowPrivate
    );

    if (!options.signal && !options.skipCache) {
      this.inflight.set(cacheKey, work);
      const cleanup = () => {
        if (this.inflight.get(cacheKey) === work) this.inflight.delete(cacheKey);
      };
      work.then(cleanup, cleanup);
    }

    return work;
  }

  private async executeFetch(
    rawUrl: string,
    normalizedUrl: string,
    cacheKey: string,
    existingEntry: CacheEntry | undefined,
    options: FastFetchOptions,
    start: number,
    allowPrivate: boolean
  ): Promise<FastFetchResult> {
    const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    const rawResp = await this.fetchRawWithRedirects(
      normalizedUrl,
      options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      maxBytes,
      options.maxRedirects ?? DEFAULT_MAX_REDIRECTS,
      allowPrivate,
      options.signal,
      existingEntry?.etag,
      existingEntry?.lastModified
    );

    if (rawResp.statusCode === 304 && existingEntry) {
      if (!shouldCacheResponse(rawResp.cacheControl)) {
        this.cache.delete(cacheKey);
      } else {
        existingEntry.expiresAt = Date.now() + this.ttlMs;
        if (rawResp.etag) existingEntry.etag = rawResp.etag;
        if (rawResp.lastModified) existingEntry.lastModified = rawResp.lastModified;
        this.cache.set(cacheKey, existingEntry);
      }
      const totalMs = Math.max(0.01, Number((performance.now() - start).toFixed(2)));
      return {
        ...existingEntry.result,
        cached: true,
        revalidated: true,
        durationMs: totalMs,
        timing: {
          dnsMs: rawResp.dnsMs,
          ttfbMs: rawResp.ttfbMs,
          downloadMs: rawResp.downloadMs,
          parseMs: 0,
          totalMs
        }
      };
    }

    const parseStart = performance.now();
    const decompressed = decompressBounded(rawResp.body, rawResp.contentEncoding, maxBytes);
    const html = decompressed.toString('utf8');
    const title = extractTitle(html);
    const metadata = extractMetadata(html);
    const cleaned = stripNoiseBlocks(html);
    const { markdown, text } = htmlToMarkdown(cleaned);
    const links = extractLinks(cleaned, rawResp.finalUrl);
    const wordCount = text ? text.split(/\s+/).filter(Boolean).length : 0;
    const parseMs = Math.max(0.01, Number((performance.now() - parseStart).toFixed(2)));
    const totalMs = Math.max(0.01, Number((performance.now() - start).toFixed(2)));

    const result: FastFetchResult = {
      url: rawUrl,
      finalUrl: rawResp.finalUrl,
      statusCode: rawResp.statusCode,
      title,
      metadata,
      markdown,
      text,
      links,
      wordCount,
      byteLength: decompressed.length,
      durationMs: totalMs,
      timing: {
        dnsMs: rawResp.dnsMs,
        ttfbMs: rawResp.ttfbMs,
        downloadMs: rawResp.downloadMs,
        parseMs,
        totalMs
      },
      cached: false,
      revalidated: false
    };

    if (
      rawResp.statusCode >= 200 &&
      rawResp.statusCode < 400 &&
      shouldCacheResponse(rawResp.cacheControl)
    ) {
      if (this.cache.size >= this.maxEntries) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey !== undefined) this.cache.delete(oldestKey);
      }
      this.cache.set(cacheKey, {
        result,
        expiresAt: Date.now() + this.ttlMs,
        etag: rawResp.etag,
        lastModified: rawResp.lastModified
      });
    }

    return result;
  }

  private async fetchRawWithRedirects(
    urlStr: string,
    timeoutMs: number,
    maxBytes: number,
    maxRedirects: number,
    allowPrivate: boolean,
    signal?: AbortSignal,
    etag?: string,
    lastModified?: string,
    hop = 0,
    accDnsMs = 0
  ): Promise<{
    statusCode: number;
    finalUrl: string;
    body: Buffer;
    contentEncoding?: string;
    cacheControl?: string;
    etag?: string;
    lastModified?: string;
    dnsMs: number;
    ttfbMs: number;
    downloadMs: number;
  }> {
    const parsed = validateUrl(urlStr, allowPrivate);
    const dnsCheck = await resolveAndCheckHost(parsed.hostname, allowPrivate);
    const totalDnsMs = Number((accDnsMs + dnsCheck.dnsMs).toFixed(2));
    const transport = parsed.protocol === 'https:' ? https : http;
    const agent = parsed.protocol === 'https:' ? KEEP_ALIVE_HTTPS_AGENT : KEEP_ALIVE_HTTP_AGENT;

    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new Error('FastFetch aborted'));
        return;
      }

      const headers: Record<string, string> = {
        'User-Agent': 'LAVRAY-FastFetch/2.0',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
        'Accept-Encoding': 'gzip, deflate, br'
      };
      if (hop === 0 && etag) headers['If-None-Match'] = etag;
      if (hop === 0 && lastModified) headers['If-Modified-Since'] = lastModified;

      const reqStart = performance.now();
      const reqOpts: https.RequestOptions = {
        method: 'GET',
        headers,
        agent,
        timeout: timeoutMs,
        // Pin DNS lookup result to prevent DNS rebinding TOCTOU (handles Node options.all)
        ...(dnsCheck.ip
          ? {
              lookup: (_host, opts, cb) => {
                const family = dnsCheck.family ?? 4;
                if (opts && typeof opts === 'object' && opts.all) {
                  (cb as (err: Error | null, addrs: Array<{ address: string; family: number }>) => void)(null, [
                    { address: dnsCheck.ip!, family }
                  ]);
                } else {
                  cb(null, dnsCheck.ip!, family);
                }
              }
            }
          : {})
      };

      const req = transport.request(parsed, reqOpts, (res) => {
        const ttfbMs = Number((performance.now() - reqStart).toFixed(2));
        const code = res.statusCode ?? 0;

        if ([301, 302, 303, 307, 308].includes(code)) {
          res.resume();
          const loc = res.headers.location;
          if (!loc) {
            reject(new Error(`HTTP ${code} redirect missing Location header`));
            return;
          }
          if (hop >= maxRedirects) {
            reject(new Error('Exceeded maximum redirects in FastFetch'));
            return;
          }
          let nextUrl: string;
          try {
            nextUrl = new URL(loc, parsed).toString();
          } catch {
            reject(new Error(`Invalid redirect URL: ${loc}`));
            return;
          }
          if (parsed.protocol === 'https:' && nextUrl.startsWith('http://')) {
            reject(new Error('Blocked HTTPS-to-HTTP redirect downgrade'));
            return;
          }
          this.fetchRawWithRedirects(
            nextUrl,
            timeoutMs,
            maxBytes,
            maxRedirects,
            allowPrivate,
            signal,
            undefined,
            undefined,
            hop + 1,
            totalDnsMs
          ).then(resolve, reject);
          return;
        }

        if (code === 304) {
          res.resume();
          resolve({
            statusCode: 304,
            finalUrl: parsed.toString(),
            body: Buffer.alloc(0),
            cacheControl: String(res.headers['cache-control'] ?? ''),
            etag: res.headers.etag ? String(res.headers.etag) : undefined,
            lastModified: res.headers['last-modified'] ? String(res.headers['last-modified']) : undefined,
            dnsMs: totalDnsMs,
            ttfbMs,
            downloadMs: 0
          });
          return;
        }

        const dlStart = performance.now();
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxBytes) {
            res.destroy();
            reject(new Error(`FastFetch response exceeded ${maxBytes} bytes`));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          resolve({
            statusCode: code,
            finalUrl: parsed.toString(),
            body: Buffer.concat(chunks),
            contentEncoding: String(res.headers['content-encoding'] ?? ''),
            cacheControl: String(res.headers['cache-control'] ?? ''),
            etag: res.headers.etag ? String(res.headers.etag) : undefined,
            lastModified: res.headers['last-modified'] ? String(res.headers['last-modified']) : undefined,
            dnsMs: totalDnsMs,
            ttfbMs,
            downloadMs: Number((performance.now() - dlStart).toFixed(2))
          });
        });
        res.on('error', reject);
      });

      const onAbort = () => req.destroy(new Error('FastFetch aborted'));
      signal?.addEventListener('abort', onAbort, { once: true });
      req.on('close', () => signal?.removeEventListener('abort', onAbort));
      req.on('timeout', () => req.destroy(new Error(`FastFetch timed out after ${timeoutMs}ms`)));
      req.on('error', reject);
      req.end();
    });
  }
}
