import http from 'node:http';
import zlib from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  FastFetchEngine,
  SnapshotRefRegistry,
  isForbiddenIp
} from '../../src/main/browser/fast-fetch';
import { buildMcpClientConfigs, SLIM_MCP_TOOLS } from '../../src/main/mcp/client-configs';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

describe('LAVRAY Fast Fetch Engine — Security, Cache & 100-URL Local Benchmark', () => {
  let server: http.Server;
  let baseUrl = '';
  let hits = 0;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      hits += 1;
      const urlPath = req.url || '/';

      if (urlPath === '/gzip-page') {
        const html = `<!doctype html><html lang="en"><head>
          <title>Gzip Article</title>
          <meta name="description" content="Fast compressed page">
          <link rel="canonical" href="https://example.org/gzip-page">
          <meta property="og:title" content="OG Gzip Title">
          <meta property="og:image" content="https://example.org/og.png">
        </head><body><h1>Compressed</h1><p>Works with gzip decompression.</p></body></html>`;
        const gz = zlib.gzipSync(Buffer.from(html, 'utf8'));
        res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' });
        res.end(gz);
        return;
      }

      if (urlPath === '/etag-page') {
        const etag = '"lavray-v1"';
        if (req.headers['if-none-match'] === etag) {
          res.writeHead(304, { ETag: etag });
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html', ETag: etag, 'Cache-Control': 'max-age=0' });
        res.end('<html><head><title>ETag Page</title></head><body><p>Conditional content.</p></body></html>');
        return;
      }

      if (urlPath === '/private-nostore') {
        res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'private, no-store' });
        res.end('<html><head><title>Secret</title></head><body><p>Do not cache.</p></body></html>');
        return;
      }

      if (urlPath === '/slow-dedup') {
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end('<html><head><title>Dedup</title></head><body><p>Shared response.</p></body></html>');
        }, 40);
        return;
      }

      if (urlPath.startsWith('/bench/')) {
        const id = urlPath.slice('/bench/'.length);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          `<!doctype html><html><head><title>Bench Page ${id}</title></head>` +
            `<body><h1>Page ${id}</h1><p>${'Fast local document retrieval. '.repeat(25)}</p>` +
            `<a href="/bench/${Number(id) + 1}">Next</a></body></html>`
        );
        return;
      }

      res.writeHead(404);
      res.end('not found');
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('1. enforces LAVRAY IANA SSRF deny-set (IPv4, CGNAT, metadata, IPv6, mapped hex/dotted)', () => {
    const blocked = [
      '0.0.0.0',
      '10.0.0.1',
      '127.0.0.1',
      '169.254.169.254',
      '172.16.0.5',
      '192.168.1.10',
      '100.64.0.1',
      '100.100.100.200',
      '198.18.0.1',
      '192.88.99.1',
      '192.0.0.1',
      '224.0.0.1',
      '240.0.0.1',
      '::1',
      '::',
      'fc00::1',
      'fd12::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:7f00:1',
      '::ffff:a9fe:a9fe',
      '::7f00:1',
      '::a9fe:a9fe'
    ];
    for (const ip of blocked) {
      expect(isForbiddenIp(ip), `Expected ${ip} to be blocked`).toBe(true);
    }
    expect(isForbiddenIp('93.184.216.34')).toBe(false);
    expect(isForbiddenIp('1.1.1.1')).toBe(false);
    expect(isForbiddenIp('192.0.0.9')).toBe(false);
    // Regression: Node URL normalizes http://[::ffff:127.0.0.1]/ -> hostname "[::ffff:7f00:1]"
    expect(isForbiddenIp(new URL('http://[::ffff:127.0.0.1]/').hostname)).toBe(true);
    expect(isForbiddenIp(new URL('http://[::ffff:169.254.169.254]/').hostname)).toBe(true);
  });

  it('2. decompresses gzip responses and extracts SEO/OpenGraph metadata + phase timings', async () => {
    const engine = new FastFetchEngine();
    const res = await engine.fetch(`${baseUrl}/gzip-page`, { allowPrivateNetwork: true });
    expect(res.title).toBe('Gzip Article');
    expect(res.metadata.lang).toBe('en');
    expect(res.metadata.description).toBe('Fast compressed page');
    expect(res.metadata.canonicalUrl).toBe('https://example.org/gzip-page');
    expect(res.metadata.ogTitle).toBe('OG Gzip Title');
    expect(res.metadata.ogImage).toBe('https://example.org/og.png');
    expect(res.timing.totalMs).toBeGreaterThan(0);
  });

  it('3. revalidates ETag responses with HTTP 304 Not Modified', async () => {
    const engine = new FastFetchEngine({ ttlMs: 1 });
    const first = await engine.fetch(`${baseUrl}/etag-page`, { allowPrivateNetwork: true });
    expect(first.cached).toBe(false);
    expect(first.revalidated).toBe(false);
    await new Promise((r) => setTimeout(r, 10));
    const second = await engine.fetch(`${baseUrl}/etag-page`, { allowPrivateNetwork: true });
    expect(second.cached).toBe(true);
    expect(second.revalidated).toBe(true);
    expect(second.title).toBe('ETag Page');
  });

  it('4. excludes Cache-Control: private, no-store responses from cache and isolates partitions', async () => {
    const engine = new FastFetchEngine();
    await engine.fetch(`${baseUrl}/private-nostore`, { allowPrivateNetwork: true });
    expect(engine.getCacheSize()).toBe(0);

    await engine.fetch(`${baseUrl}/gzip-page`, { allowPrivateNetwork: true, cachePartition: 'tab-a' });
    const tabB = await engine.fetch(`${baseUrl}/gzip-page`, { allowPrivateNetwork: true, cachePartition: 'tab-b' });
    expect(tabB.cached).toBe(false);
    expect(engine.getCacheSize()).toBe(2);
    engine.clearCache('tab-a');
    expect(engine.getCacheSize()).toBe(1);
  });

  it('5. deduplicates concurrent identical in-flight requests', async () => {
    const engine = new FastFetchEngine();
    const before = hits;
    const [a, b, c] = await Promise.all([
      engine.fetch(`${baseUrl}/slow-dedup`, { allowPrivateNetwork: true }),
      engine.fetch(`${baseUrl}/slow-dedup`, { allowPrivateNetwork: true }),
      engine.fetch(`${baseUrl}/slow-dedup`, { allowPrivateNetwork: true })
    ]);
    expect(hits - before).toBe(1);
    expect(a.title).toBe('Dedup');
    expect(b.title).toBe('Dedup');
    expect(c.title).toBe('Dedup');
  });

  it('6. SnapshotRefRegistry issues generation-scoped refs and rejects stale refs after navigation/refresh', () => {
    const reg = new SnapshotRefRegistry();
    const s1 = reg.issue('https://a.example/', [{ role: 'button', name: 'Submit' }]);
    const ref1 = s1.controls[0].ref;
    expect(reg.resolve(ref1, 'https://a.example/').name).toBe('Submit');
    expect(() => reg.resolve(ref1, 'https://b.example/')).toThrow(/navigated/);

    const s2 = reg.issue('https://a.example/', [{ role: 'button', name: 'Other' }]);
    expect(() => reg.resolve(ref1)).toThrow(/Stale/);
    expect(reg.resolve(s2.controls[0].ref).name).toBe('Other');

    reg.invalidate();
    expect(() => reg.resolve(s2.controls[0].ref)).toThrow(/Stale/);
  });

  it('7. runs reproducible 100-URL local benchmark (cold vs warm cache, p50/p95/p99)', async () => {
    const engine = new FastFetchEngine({ maxEntries: 200, ttlMs: 60_000 });
    const coldMs: number[] = [];
    const warmMs: number[] = [];

    for (let i = 0; i < 100; i++) {
      const r = await engine.fetch(`${baseUrl}/bench/${i}`, { allowPrivateNetwork: true });
      coldMs.push(r.timing.totalMs);
    }
    for (let i = 0; i < 100; i++) {
      const r = await engine.fetch(`${baseUrl}/bench/${i}`, { allowPrivateNetwork: true });
      expect(r.cached).toBe(true);
      warmMs.push(r.timing.totalMs);
    }

    coldMs.sort((a, b) => a - b);
    warmMs.sort((a, b) => a - b);
    const stats = {
      urls: 100,
      cold: { p50: percentile(coldMs, 50), p95: percentile(coldMs, 95), p99: percentile(coldMs, 99) },
      warm: { p50: percentile(warmMs, 50), p95: percentile(warmMs, 95), p99: percentile(warmMs, 99) }
    };
    console.info('[LAVRAY_FAST_FETCH_100URL_LOCAL_BENCH]', JSON.stringify(stats));
    expect(stats.cold.p95).toBeLessThan(50);
    expect(stats.warm.p95).toBeLessThan(5);
  });

  it('8. MCP client config supports both slim and full tool lists cleanly', () => {
    const slim = buildMcpClientConfigs({ port: 47291, slimMode: true });
    const full = buildMcpClientConfigs({
      port: 47291,
      slimMode: false,
      fullTools: [...SLIM_MCP_TOOLS, 'browser_snapshot', 'browser_markdown']
    });
    expect(slim.advertisedTools.length).toBeLessThan(full.advertisedTools.length);
  });
});
