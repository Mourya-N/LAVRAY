import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
  jsonToCsv,
  queryJsonPath,
  sha256Hex,
  unescapeHtml,
  validateJsonSchema,
  verifyJwtHmacLocal
} from '../../src/shared/dev-workbench-utils';
import { runSafeRegex } from '../../src/renderer/utils/safe-regex';
import { redactHeaders } from '../../src/main/cdp/dev-inspector';
import { LavrayDatabase } from '../../src/main/db/database';
import { PlatformRepository } from '../../src/main/db/repositories/platform-repo';
import { SecretVault } from '../../src/main/security/secrets';
import { AuditLogger } from '../../src/main/security/audit-logger';
import { LocalMcpServer } from '../../src/main/mcp/mcp-server';

describe('LAVRAY Developer Platform — Workbench, Inspector, MCP Security & Performance', () => {
  it('supports JSONPath, JSON Pointer, Schema generation/validation, structural diff, and line/col errors', () => {
    const sample = { service: 'lavray', version: 2, features: ['e2ee', 'mcp'] };
    expect(queryJsonPath(sample, '$.features[*]')).toEqual(['e2ee', 'mcp']);
    expect(getJsonPointer(sample, '/features/1')).toEqual({ found: true, value: 'mcp' });

    const schema = generateJsonSchema(sample);
    expect(validateJsonSchema(sample, schema)).toEqual([]);
    expect(validateJsonSchema({ service: 123 }, schema).length).toBeGreaterThan(0);

    const diff = diffJson(sample, { service: 'lavray', version: 3, features: ['e2ee', 'mcp', 'cdp'] });
    expect(diff.some((d) => d.path === '$.version' && d.kind === 'changed')).toBe(true);
    expect(diff.some((d) => d.path === '$.features[2]' && d.kind === 'added')).toBe(true);

    let errInfo: ReturnType<typeof getJsonErrorLocation> | null = null;
    try {
      JSON.parse('{\n  "a": 1,\n  "b": \n}');
    } catch (e) {
      errInfo = getJsonErrorLocation('{\n  "a": 1,\n  "b": \n}', e);
    }
    expect(errInfo?.message).toBeTruthy();
  });

  it('handles large 10,000-item JSON parsing, JSONPath, and schema validation within tight latency', () => {
    const large = {
      items: Array.from({ length: 10_000 }, (_, i) => ({ id: i, name: `item-${i}`, active: i % 2 === 0 }))
    };
    const raw = JSON.stringify(large);
    const started = performance.now();
    const parsed = JSON.parse(raw);
    const ids = queryJsonPath(parsed, '$.items[9999].id');
    const schema = generateJsonSchema({ id: 1, name: 'x', active: true });
    const errs = validateJsonSchema(parsed.items[0], schema);
    const elapsedMs = performance.now() - started;

    console.info('[DEV_WORKBENCH_LARGE_JSON_BENCH]', JSON.stringify({ bytes: raw.length, elapsedMs: Number(elapsedMs.toFixed(2)) }));
    expect(ids).toEqual([9999]);
    expect(errs).toEqual([]);
    expect(elapsedMs).toBeLessThan(250);
  });

  it('verifies HS256 JWT locally via WebCrypto and rejects tampered signatures', async () => {
    const enc = (obj: unknown) =>
      Buffer.from(JSON.stringify(obj))
        .toString('base64')
        .replace(/=+$/, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');

    const header = enc({ alg: 'HS256', typ: 'JWT' });
    const payload = enc({ sub: 'dev-1', exp: Math.floor(Date.now() / 1000) + 3600 });
    const signingInput = `${header}.${payload}`;

    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode('super-local-secret'),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const sigBuf = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(signingInput));
    const sigB64 = Buffer.from(sigBuf)
      .toString('base64')
      .replace(/=+$/, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');

    const validJwt = `${signingInput}.${sigB64}`;
    const ok = await verifyJwtHmacLocal(validJwt, 'super-local-secret');
    const bad = await verifyJwtHmacLocal(validJwt, 'wrong-secret');

    expect(ok.verified).toBe(true);
    expect(bad.verified).toBe(false);
  });

  it('executes named capture group regex and replace preview safely', async () => {
    const res = await runSafeRegex({
      pattern: '(?<year>\\d{4})-(?<month>\\d{2})-(?<day>\\d{2})',
      flags: 'g',
      text: 'Release: 2026-12-04',
      replaceWith: '$<day>/$<month>/$<year>'
    });
    expect(res.ok).toBe(true);
    expect(res.matches).toHaveLength(1);
    expect(res.matches[0].namedGroups).toEqual({ year: '2026', month: '12', day: '04' });
    expect(res.replacedText).toBe('Release: 04/12/2026');
  });

  it('handles encoding, HTML, CSV, Unicode, SHA-256, HMAC, UUID v7, and request codegen', async () => {
    expect(unescapeHtml(escapeHtml('<script>"test"</script>'))).toBe('<script>"test"</script>');
    expect(inspectUnicode('hi 🚀').utf8Bytes).toBe(7);

    const csv = jsonToCsv([{ a: 1, b: 'hello, world' }]);
    expect(csvToJson(csv)).toEqual([{ a: '1', b: 'hello, world' }]);

    const hash = await sha256Hex('lavray');
    expect(hash).toHaveLength(64);
    expect(await hmacSha256Hex('lavray', 'key')).toHaveLength(64);

    const u1 = generateUuidV7();
    expect(u1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

    const curl = generateRequestCode({ method: 'POST', url: 'https://api.example.com', headers: { Authorization: '[REDACTED]' }, body: '{"x":1}' }, 'curl');
    expect(curl).toContain("curl -X POST 'https://api.example.com'");
    expect(curl).toContain('[REDACTED]');
  });

  it('redacts sensitive headers in DevInspector', () => {
    const clean = redactHeaders({
      Authorization: 'Bearer secret-token',
      Cookie: 'session=abc',
      'X-Api-Key': 'key-123',
      'Content-Type': 'application/json'
    });
    expect(clean.Authorization).toBe('[REDACTED]');
    expect(clean.Cookie).toBe('[REDACTED]');
    expect(clean['X-Api-Key']).toBe('[REDACTED]');
    expect(clean['Content-Type']).toBe('application/json');
  });

  it('enforces MCP loopback Host/Origin checks, auth, protocol allowlist, and private-tab isolation', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-mcp-sec-'));
    const db = new LavrayDatabase(path.join(dir, 'lavray.db'));
    const repo = new PlatformRepository(db.db);
    const vault = new SecretVault(dir);
    const audit = new AuditLogger(repo);

    const fakeTabManager = {
      getAllTabs: () => [
        { id: 'priv-1', isPrivate: true, isActive: false, title: 'Private', url: 'https://secret.example' },
        { id: 'pub-1', isPrivate: false, isActive: true, title: 'Docs', url: 'https://example.org' }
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
      { getActiveRuns: () => [] } as never
    );

    const port = await mcp.start(0);
    const token = vault.getOrCreateMcpToken();

    try {
      // 1. Non-loopback Origin rejected (403)
      const badOrigin = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example.com',
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      });
      expect(badOrigin.status).toBe(403);

      // 2. Missing auth rejected (401)
      const unauth = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
      });
      expect(unauth.status).toBe(401);

      // 3. Valid get_active_tab returns only non-private tab
      const activeRes = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_active_tab', arguments: {} } })
      });
      expect(activeRes.status).toBe(200);
      const activeJson = (await activeRes.json()) as { result: { tab: { id: string } } };
      expect(activeJson.result.tab.id).toBe('pub-1');

      // 4. Disallowed protocol in navigate fails even when allowNavigation is enabled
      await mcp.configure({ allowNavigation: true });
      const navBad = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: { name: 'navigate', arguments: { tabId: 'pub-1', url: 'javascript:alert(1)' } }
        })
      });
      expect(navBad.status).toBe(500);
    } finally {
      await mcp.stop();
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
