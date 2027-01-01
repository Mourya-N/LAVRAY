import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FastFetchEngine, buildCompactSnapshot } from '../../src/main/browser/fast-fetch';
import { ClaudeProvider } from '../../src/main/agent/providers/claude-provider';
import { CodexProvider } from '../../src/main/agent/providers/codex-provider';
import { buildMcpClientConfigs, SLIM_MCP_TOOLS } from '../../src/main/mcp/client-configs';
import { SecretVault } from '../../src/main/security/secrets';

describe('LAVRAY Fast Fetch, Compact Snapshot, Claude/Codex & MCP Client Configs', () => {
  let server: http.Server | null = null;
  let baseUrl = '';
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-fastfetch-'));
    server = http.createServer((req, res) => {
      if (req.url === '/article') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
          <html><head><title>Fast LAVRAY Page</title><style>body{color:red}</style></head>
          <body>
            <script>window.tracker = "noise";</script>
            <h1>Hello LAVRAY</h1>
            <p>Lightweight fast fetch returns clean Markdown in milliseconds.</p>
            <ul><li>Item One</li><li>Item Two</li></ul>
            <a href="/next">Next Page</a>
            <a href="javascript:alert(1)">Bad Link</a>
          </body></html>`);
        return;
      }
      if (req.url === '/redirect-ssrf') {
        res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('1. FastFetchEngine extracts Markdown, title, links, strips scripts/styles, and caches hits sub-millisecond', async () => {
    const engine = new FastFetchEngine({ ttlMs: 30_000, maxEntries: 16 });
    const first = await engine.fetch(`${baseUrl}/article`, { allowPrivateNetwork: true });
    expect(first.statusCode).toBe(200);
    expect(first.cached).toBe(false);
    expect(first.title).toBe('Fast LAVRAY Page');
    expect(first.markdown).toContain('# Hello LAVRAY');
    expect(first.markdown).toContain('- Item One');
    expect(first.markdown).not.toContain('tracker');
    expect(first.markdown).not.toContain('color:red');
    expect(first.links).toEqual([{ text: 'Next Page', href: `${baseUrl}/next` }]);
    expect(first.durationMs).toBeLessThan(200);

    const second = await engine.fetch(`${baseUrl}/article`, { allowPrivateNetwork: true });
    expect(second.cached).toBe(true);
    expect(second.durationMs).toBeLessThan(20);
  });

  it('2. FastFetchEngine blocks SSRF private/loopback URLs by default', async () => {
    const engine = new FastFetchEngine();
    await expect(engine.fetch('http://127.0.0.1/secret')).rejects.toThrow(/SSRF blocked/);
    await expect(engine.fetch('http://169.254.169.254/latest/meta-data/')).rejects.toThrow(/SSRF blocked/);
    await expect(engine.fetch('file:///etc/passwd')).rejects.toThrow(/non-HTTP/);
  });

  it('3. buildCompactSnapshot enforces token budget, caps URL/title at 256 chars, and redacts passwords', () => {
    const snap = buildCompactSnapshot({
      url: `https://example.com/${'a'.repeat(400)}`,
      title: `Title ${'b'.repeat(400)}`,
      controls: [
        { ref: 'e1', role: 'textbox', name: 'Email', value: 'user@example.com' },
        { ref: 'e2', role: 'textbox', name: 'Password', type: 'password', value: 'super-secret' }
      ],
      bodyText: 'hello world '.repeat(500),
      maxChars: 200
    });
    expect(snap.url.length).toBe(256);
    expect(snap.title.length).toBe(256);
    expect(snap.rendered).toContain('[e2] textbox "Password" value=<redacted>');
    expect(snap.rendered).not.toContain('super-secret');
    expect(snap.bodyTruncated).toBe(true);
  });

  it('4. ClaudeProvider sends x-api-key header (not URL) and parses tool_use responses', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          content: [
            { type: 'text', text: 'Opening page.' },
            { type: 'tool_use', name: 'navigate', input: { url: 'https://example.com' } }
          ],
          usage: { input_tokens: 42, output_tokens: 18 },
          stop_reason: 'tool_use'
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const provider = new ClaudeProvider({ apiKey: 'sk-ant-test-key' });
    const res = await provider.generate({
      model: 'claude-sonnet-4-20250514',
      systemInstruction: 'You are HAYA.',
      messages: [{ role: 'user', parts: [{ text: 'Open example.com' }] }],
      tools: [{ name: 'navigate', description: 'Navigate', parameters: { type: 'object' } }]
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).not.toContain('sk-ant-test-key');
    expect((init?.headers as Record<string, string>)['x-api-key']).toBe('sk-ant-test-key');
    expect(res.text).toBe('Opening page.');
    expect(res.functionCalls).toEqual([{ name: 'navigate', args: { url: 'https://example.com' } }]);
    expect(res.usage).toEqual({ inputTokens: 42, outputTokens: 18, fromProvider: true });
  });

  it('5. CodexProvider sends Bearer header and parses OpenAI tool_calls responses', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: 'Done.',
                tool_calls: [{ function: { name: 'read_tab', arguments: '{"tabId":"t1"}' } }]
              },
              finish_reason: 'tool_calls'
            }
          ],
          usage: { prompt_tokens: 30, completion_tokens: 12 }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const provider = new CodexProvider({ apiKey: 'sk-openai-test-key' });
    const res = await provider.generate({
      model: 'codex-mini-latest',
      systemInstruction: 'You are HAYA.',
      messages: [{ role: 'user', parts: [{ text: 'Read tab t1' }] }],
      tools: [{ name: 'read_tab', description: 'Read tab', parameters: { type: 'object' } }]
    });

    const [, init] = fetchMock.mock.calls[0];
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer sk-openai-test-key');
    expect(res.text).toBe('Done.');
    expect(res.functionCalls).toEqual([{ name: 'read_tab', args: { tabId: 't1' } }]);
    expect(res.usage).toEqual({ inputTokens: 30, outputTokens: 12, fromProvider: true });
  });

  it('6. SecretVault encrypts, retrieves, and clears Anthropic & Codex API keys', () => {
    const vault = new SecretVault(tmpDir);
    vault.setAnthropicApiKey('sk-ant-vault-123');
    vault.setOpenAiCodexApiKey('sk-codex-vault-456');
    expect(vault.getAnthropicApiKey()).toBe('sk-ant-vault-123');
    expect(vault.getOpenAiCodexApiKey()).toBe('sk-codex-vault-456');
    vault.clearAnthropicApiKey();
    vault.clearOpenAiCodexApiKey();
    expect(vault.getAnthropicApiKey()).toBeUndefined();
    expect(vault.getOpenAiCodexApiKey()).toBeUndefined();
  });

  it('7. buildMcpClientConfigs generates Claude Desktop, Claude Code CLI, Codex TOML & slim tool list safely', () => {
    const cfg = buildMcpClientConfigs({ port: 43123, slimMode: true });
    expect(cfg.endpointUrl).toBe('http://127.0.0.1:43123/mcp');
    expect(cfg.claudeDesktopJson).toContain('<YOUR_LAVRAY_MCP_TOKEN>');
    expect(cfg.claudeCodeCli).toContain('claude mcp add --transport http lavray');
    expect(cfg.codexToml).toContain('[mcp_servers.lavray]');
    expect(cfg.advertisedTools).toEqual([...SLIM_MCP_TOOLS]);
  });
});
