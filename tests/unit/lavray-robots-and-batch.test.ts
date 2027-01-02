import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FastFetchEngine } from '../../src/main/browser/fast-fetch';
import {
  RobotsPolicyCache,
  isPathAllowed,
  parseRobotsTxt
} from '../../src/main/browser/robots-policy';

describe('LAVRAY RobotsPolicyCache & Bounded FastFetch Batch Pool', () => {
  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/ok/1' || req.url === '/ok/2' || req.url === '/ok/3') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`<html><head><title>Item ${req.url}</title></head><body><p>Hello ${req.url}</p></body></html>`);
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

  it('1. parses robots.txt with User-agent specificity, Allow/Disallow longest match, wildcards, and Crawl-delay', () => {
    const robots = `
      User-agent: *
      Disallow: /private/
      Allow: /private/public/
      Disallow: /*.pdf$
      Crawl-delay: 2

      User-agent: LAVRAY
      Disallow: /bot-trap/
      Allow: /private/
      Crawl-delay: 0.5
    `;

    const lavrayPolicy = parseRobotsTxt(robots, 'LAVRAY-FastFetch/2.0');
    expect(lavrayPolicy.crawlDelayMs).toBe(500);
    expect(isPathAllowed(lavrayPolicy, '/bot-trap/x')).toBe(false);
    expect(isPathAllowed(lavrayPolicy, '/private/doc')).toBe(true);

    const genericPolicy = parseRobotsTxt(robots, 'OtherBot/1.0');
    expect(genericPolicy.crawlDelayMs).toBe(2000);
    expect(isPathAllowed(genericPolicy, '/private/secret')).toBe(false);
    expect(isPathAllowed(genericPolicy, '/private/public/ok')).toBe(true);
    expect(isPathAllowed(genericPolicy, '/files/report.pdf')).toBe(false);
    expect(isPathAllowed(genericPolicy, '/files/report.pdf?download=1')).toBe(true);
  });

  it('2. caches and expires robots.txt policies by origin', async () => {
    const cache = new RobotsPolicyCache({ ttlMs: 15, maxEntries: 4 });
    cache.set('https://example.org', 'User-agent: *\nDisallow: /admin/');
    expect(cache.get('https://example.org')?.rules.length).toBe(1);
    await new Promise((r) => setTimeout(r, 25));
    expect(cache.get('https://example.org')).toBeNull();
  });

  it('3. fetchBatch processes URLs with bounded concurrency and isolates per-URL failures', async () => {
    const engine = new FastFetchEngine();
    const results = await engine.fetchBatch(
      [`${baseUrl}/ok/1`, 'http://127.0.0.1:1/bad-port', `${baseUrl}/ok/2`, `${baseUrl}/ok/3`],
      { allowPrivateNetwork: true, maxConcurrency: 2, timeoutMs: 1000 }
    );
    expect(results.length).toBe(4);
    expect(results[0].ok).toBe(true);
    expect(results[0].result?.title).toBe('Item /ok/1');
    expect(results[1].ok).toBe(false);
    expect(results[2].ok).toBe(true);
    expect(results[3].ok).toBe(true);
    // Test SSRF rejection explicitly without allowPrivateNetwork
    const strict = await engine.fetchBatch(['http://127.0.0.1/secret', 'http://169.254.169.254/latest/meta-data/']);
    expect(strict[0].ok).toBe(false);
    expect(strict[0].error).toMatch(/SSRF/);
    expect(strict[1].ok).toBe(false);
    expect(strict[1].error).toMatch(/SSRF/);
  });

  it('4. fetchBatch respects AbortSignal cancellation', async () => {
    const controller = new AbortController();
    controller.abort();
    const engine = new FastFetchEngine();
    const results = await engine.fetchBatch([`${baseUrl}/ok/1`, `${baseUrl}/ok/2`], {
      allowPrivateNetwork: true,
      signal: controller.signal
    });
    expect(results.every((r) => !r.ok && /aborted/i.test(r.error || ''))).toBe(true);
  });
});
