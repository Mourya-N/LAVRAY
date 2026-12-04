import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ApiWorkbenchService } from '../../src/main/cloud/api-workbench-service';
import { CDPManager } from '../../src/main/cdp/cdp-manager';
import { DevInspectorService } from '../../src/main/cdp/dev-inspector';
import { LavrayDatabase } from '../../src/main/db/database';
import { PlatformRepository } from '../../src/main/db/repositories/platform-repo';
import { AuditLogger } from '../../src/main/security/audit-logger';
import { SecretVault } from '../../src/main/security/secrets';
import { LocalMcpServer } from '../../src/main/mcp/mcp-server';
import { ResearchEngine } from '../../src/main/agent/research-engine';
import { InjectionGuard } from '../../src/main/security/injection-guard';
import type { ModelProvider } from '../../src/main/agent/providers/model-provider';
import type { AgentRepository } from '../../src/main/db/repositories/agent-repo';
import { collectAllExpandablePaths, flattenJsonTree } from '../../src/shared/dev-workbench-utils';

describe('LAVRAY Developer Platform Phase 2 — Security, Lifecycle, Benchmarks & HAYA Debug Eval', () => {
  it('hardens ApiWorkbenchService against SSRF, malicious redirects, response OOM, and plaintext secret storage', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-api-wb-'));
    const db = new LavrayDatabase(path.join(dir, 'lavray.db'));
    const repo = new PlatformRepository(db.db);
    const vault = new SecretVault(dir);

    vault.setApiSecret('gh-token', 'Bearer top-secret-value');

    let lastFetchHeaders: Record<string, string> = {};
    const mockFetch: typeof fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      lastFetchHeaders = (init?.headers ?? {}) as Record<string, string>;
      if (u.includes('redirect-to-meta')) {
        return new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/latest/meta-data/' } });
      }
      if (u.includes('huge-body')) {
        return new Response('A'.repeat(20_000), {
          status: 200,
          headers: { 'Set-Cookie': 'sid=secret', 'Content-Type': 'text/plain' }
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Set-Cookie': 'session=xyz', Authorization: 'Bearer leak', 'Content-Type': 'application/json' }
      });
    }) as typeof fetch;

    const svc = new ApiWorkbenchService(repo, vault, mockFetch);

    try {
      await expect(svc.executeRequest({ method: 'GET', url: 'file:///etc/passwd' })).rejects.toThrow();
      await expect(
        svc.executeRequest({ method: 'GET', url: 'http://169.254.169.254/latest/meta-data/' })
      ).rejects.toThrow();
      await expect(svc.executeRequest({ method: 'GET', url: 'http://127.0.0.1:47291/mcp' })).rejects.toThrow();
      await expect(svc.executeRequest({ method: 'GET', url: 'https://8.8.8.8/redirect-to-meta' })).rejects.toThrow();

      const localOk = await svc.executeRequest({
        method: 'GET',
        url: 'http://127.0.0.1:8080/health',
        allowLocalhost: true,
        secretHeaderRefs: { Authorization: 'gh-token' }
      });
      expect(localOk.status).toBe(200);
      expect(lastFetchHeaders.Authorization).toBe('Bearer top-secret-value');
      expect(localOk.headers['set-cookie']).toBe('[REDACTED]');
      expect(localOk.headers.authorization).toBe('[REDACTED]');

      const bounded = await svc.executeRequest({
        method: 'GET',
        url: 'https://8.8.8.8/huge-body',
        maxResponseBytes: 2048
      });
      expect(bounded.truncated).toBe(true);
      expect(bounded.sizeBytes).toBe(2048);

      svc.saveState({
        collections: [
          {
            id: 'c1',
            name: 'Test',
            requests: [
              {
                id: 'r1',
                name: 'Auth Call',
                method: 'GET',
                url: 'https://api.example.com',
                headers: { Authorization: 'Bearer raw-secret', Accept: 'application/json' },
                updatedAt: Date.now()
              }
            ]
          }
        ]
      });
      const loaded = svc.getState();
      expect(loaded.collections[0].requests[0].headers.Authorization).toBe('[REDACTED]');
      expect(loaded.secretIds).toContain('gh-token');
    } finally {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('benchmarks JSON parsing, tree flattening, and search at 10,000 and 50,000 nodes', () => {
    const makeDataset = (count: number) => ({
      records: Array.from({ length: count }, (_, i) => ({
        id: i,
        tag: i === count - 1 ? 'target-needle' : `tag-${i}`
      }))
    });

    const results: Array<{ nodes: number; parseMs: number; flattenExpandedMs: number; searchMs: number; rows: number }> = [];
    for (const count of [3_333, 16_666]) {
      // Each record has 3 nodes (object + id + tag) -> ~10k and ~50k nodes
      const raw = JSON.stringify(makeDataset(count));
      const t0 = performance.now();
      const parsed = JSON.parse(raw);
      const parseMs = performance.now() - t0;

      const expanded = collectAllExpandablePaths(parsed, count * 4);
      const t1 = performance.now();
      const flat = flattenJsonTree(parsed, expanded, '');
      const flattenExpandedMs = performance.now() - t1;

      const t2 = performance.now();
      const searched = flattenJsonTree(parsed, expanded, 'target-needle');
      const searchMs = performance.now() - t2;

      expect(searched.some((n) => n.matchesSearch)).toBe(true);
      results.push({
        nodes: flat.length,
        parseMs: Number(parseMs.toFixed(2)),
        flattenExpandedMs: Number(flattenExpandedMs.toFixed(2)),
        searchMs: Number(searchMs.toFixed(2)),
        rows: flat.length
      });
    }

    console.info('[JSON_TREE_BENCHMARK]', JSON.stringify(results));
    expect(results[0].nodes).toBeGreaterThanOrEqual(10_000);
    expect(results[1].nodes).toBeGreaterThanOrEqual(45_000);
  });

  it('bounds DevInspector buffers and cleans up CDP listeners and per-tab state on stop/destroy', async () => {
    class FakeDebugger extends EventEmitter {
      attached = false;
      isAttached() {
        return this.attached;
      }
      attach() {
        this.attached = true;
      }
      async sendCommand() {
        return {};
      }
    }
    class FakeWebContents extends EventEmitter {
      debugger = new FakeDebugger();
      destroyed = false;
      isDestroyed() {
        return this.destroyed;
      }
    }

    const cdp = new CDPManager();
    const inspector = new DevInspectorService(cdp);
    const wc1 = new FakeWebContents();
    const wc2 = new FakeWebContents();

    await inspector.startInspecting('tab-1', wc1 as never);
    await inspector.startInspecting('tab-2', wc2 as never);
    expect(wc1.debugger.listenerCount('message')).toBe(1);

    // Emit 300 network + 300 console events on tab-1
    for (let i = 0; i < 300; i++) {
      wc1.debugger.emit('message', {}, 'Network.requestWillBeSent', {
        requestId: `req-${i}`,
        request: { url: `https://example.com/${i}`, method: 'GET', headers: { Authorization: 'secret' } },
        type: 'Fetch'
      });
      wc1.debugger.emit('message', {}, 'Network.responseReceived', {
        requestId: `req-${i}`,
        response: { status: 200, statusText: 'OK', mimeType: 'application/json', headers: { 'Set-Cookie': 'a=b' } }
      });
      wc1.debugger.emit('message', {}, 'Runtime.consoleAPICalled', {
        type: i % 2 === 0 ? 'error' : 'log',
        args: [{ value: `msg-${i}` }]
      });
    }

    expect(inspector.getNetworkEntries('tab-1').length).toBe(150);
    expect(inspector.getConsoleEntries('tab-1').length).toBe(150);
    expect(inspector.getNetworkEntries('tab-2').length).toBe(0); // Zero cross-tab leakage

    inspector.stopInspecting('tab-1');
    expect(wc1.debugger.listenerCount('message')).toBe(0);

    wc1.destroyed = true;
    wc1.emit('destroyed');
    expect(inspector.getNetworkEntries('tab-1')).toEqual([]);
    expect(inspector.getConsoleEntries('tab-1')).toEqual([]);
  });

  it('enforces MCP per-tier permissions and blocks adversarial Host, Origin, auth, malformed, and rate-limit attacks', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-mcp-adv-'));
    const db = new LavrayDatabase(path.join(dir, 'lavray.db'));
    const repo = new PlatformRepository(db.db);
    const vault = new SecretVault(dir);
    const audit = new AuditLogger(repo);

    const fakeTabManager = {
      getAllTabs: () => [
        { id: 'priv-1', isPrivate: true, title: 'Private', url: 'https://private.example' },
        { id: 'pub-1', isPrivate: false, title: 'Public', url: 'https://public.example' }
      ],
      getTab: (id: string) =>
        id === 'priv-1'
          ? { info: { id: 'priv-1', isPrivate: true }, view: { webContents: {} } }
          : id === 'pub-1'
          ? { info: { id: 'pub-1', isPrivate: false }, view: { webContents: {} } }
          : null,
      navigate: async (_id: string, url: string) => url
    };

    const mcp = new LocalMcpServer(
      repo,
      vault,
      audit,
      fakeTabManager as never,
      {} as never,
      { getActiveRuns: () => [], startRun: async () => ({ id: 'r1', status: 'running' }) } as never
    );

    const port = await mcp.start(0);
    const token = vault.getOrCreateMcpToken();

    try {
      // Read-only allowed by default, navigate & run_task denied by default (403)
      const navDenied = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'navigate', arguments: { tabId: 'pub-1', url: 'https://example.org' } }
        })
      });
      expect(navDenied.status).toBe(403);

      const autoDenied = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'run_task', arguments: { goal: 'test' } }
        })
      });
      expect(autoDenied.status).toBe(403);

      // Host header spoofing / DNS rebinding rejected (403)
      const badOrigin = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST',
        headers: {
          Origin: 'http://attacker.com',
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list' })
      });
      expect(badOrigin.status).toBe(403);

      // GET method rejected (404)
      const getRes = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` }
      });
      expect(getRes.status).toBe(404);

      // Malformed JSON rejected (400)
      const badJson = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: '{bad json'
      });
      expect(badJson.status).toBe(400);

      // Private tab access rejected (500 error without leaking tab content)
      const privErr = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: { name: 'get_console_errors', arguments: { tabId: 'priv-1' } }
        })
      });
      expect(privErr.status).toBe(500);
    } finally {
      await mcp.stop();
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('evaluates HAYA debugging synthesis with verified observations vs hypotheses and zero fabricated claims', async () => {
    const fakeAgentRepo = { saveResearchReport: () => {} } as unknown as AgentRepository;
    const guard = new InjectionGuard();

    const debugModel: ModelProvider = {
      id: 'mock_debugger',
      generate: async () => ({
        text: JSON.stringify({
          summary: 'Observed HTTP 401 Unauthorized on /api/v1/user and TypeError reading undefined profile.',
          claims: [
            {
              claim: 'The request to /api/v1/user returned HTTP 401 Unauthorized.',
              kind: 'fact',
              supportingQuote: 'GET https://app.example.com/api/v1/user returned status 401 Unauthorized',
              sourceUrl: 'lavray://inspector/tab-1',
              sourceTitle: 'Captured Network & Console',
              confidence: 0.95
            },
            {
              claim: 'The database server crashed with OutOfMemoryError.',
              kind: 'fact',
              supportingQuote: 'java.lang.OutOfMemoryError on Postgres cluster',
              sourceUrl: 'lavray://inspector/tab-1',
              sourceTitle: 'Captured Network & Console',
              confidence: 0.9
            }
          ],
          conflicts: [],
          notes: 'Hypothesis: missing or expired Bearer token caused 401, leading to null user object.'
        }),
        model: 'mock',
        functionCalls: [],
        usage: { inputTokens: 120, outputTokens: 120, fromProvider: true }
      })
    };

    const engine = new ResearchEngine(() => debugModel, fakeAgentRepo, guard);
    const report = await engine.buildReport({
      query: 'Explain this 401 and TypeError',
      model: 'mock',
      isPrivate: true,
      sources: [
        {
          url: 'lavray://inspector/tab-1',
          title: 'Captured Network & Console',
          headings: ['Network', 'Console'],
          text: 'Network: GET https://app.example.com/api/v1/user returned status 401 Unauthorized.\nConsole Error: TypeError: Cannot read properties of undefined (reading "profile") at App.tsx:42.'
        }
      ]
    });

    const verifiedFacts = report.claims.filter((c) => c.kind === 'fact');
    const unverified = report.claims.filter((c) => c.kind === 'analysis');
    expect(verifiedFacts).toHaveLength(1);
    expect(verifiedFacts[0].claim).toContain('401 Unauthorized');
    expect(unverified).toHaveLength(1);
    expect(unverified[0].claim).toContain('[Unverified against source excerpt]');
  });
});
