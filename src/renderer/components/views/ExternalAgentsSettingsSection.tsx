import React, { useEffect, useState } from 'react';
import { Check, Copy, Trash2, Zap } from 'lucide-react';

interface ExternalKeyStatus {
  hasClaudeKey: boolean;
  hasCodexKey: boolean;
  hasGeminiKey: boolean;
  hasSelfHostedKey: boolean;
}

interface McpClientConfigs {
  endpointUrl: string;
  slimMode: boolean;
  claudeDesktopJson: string;
  claudeCodeCli: string;
  codexToml: string;
  advertisedTools: string[];
}

interface FastFetchPreview {
  finalUrl: string;
  title: string;
  markdown: string;
  wordCount: number;
  durationMs: number;
  cached: boolean;
}

interface Props {
  onToast: (message: string, kind?: 'success' | 'danger' | 'info' | 'warning') => void;
}

export const ExternalAgentsSettingsSection: React.FC<Props> = ({ onToast }) => {
  const [status, setStatus] = useState<ExternalKeyStatus>({
    hasClaudeKey: false,
    hasCodexKey: false,
    hasGeminiKey: false,
    hasSelfHostedKey: false
  });
  const [claudeInput, setClaudeInput] = useState('');
  const [codexInput, setCodexInput] = useState('');
  const [slimMode, setSlimMode] = useState(true);
  const [configs, setConfigs] = useState<McpClientConfigs | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [fastUrl, setFastUrl] = useState('https://example.com');
  const [fastBusy, setFastBusy] = useState(false);
  const [fastResult, setFastResult] = useState<FastFetchPreview | null>(null);

  useEffect(() => {
    void window.lavray
      .getExternalKeyStatus?.()
      .then((res) => {
        if (res) setStatus(res as ExternalKeyStatus);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    void window.lavray
      .getMcpClientConfigs?.({ slimMode, includeToken: false })
      .then((res) => {
        if (res) setConfigs(res as McpClientConfigs);
      })
      .catch(() => {});
  }, [slimMode]);

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
      onToast('Copied to clipboard', 'success');
    } catch {
      onToast('Unable to copy to clipboard', 'danger');
    }
  };

  const saveProviderKey = async (provider: 'claude' | 'codex', key: string) => {
    const trimmed = key.trim();
    if (trimmed.length < 4) return;
    try {
      await window.lavray.setApiKey(provider, trimmed);
      const next = (await window.lavray.getExternalKeyStatus?.()) as ExternalKeyStatus | undefined;
      if (next) setStatus(next);
      if (provider === 'claude') setClaudeInput('');
      else setCodexInput('');
      onToast(`${provider === 'claude' ? 'Claude' : 'Codex / OpenAI'} key saved to encrypted vault`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save API key', 'danger');
    }
  };

  const clearProviderKey = async (provider: 'claude' | 'codex') => {
    try {
      const next = (await window.lavray.clearExternalKey?.(provider)) as ExternalKeyStatus | undefined;
      if (next) setStatus(next);
      onToast(`${provider === 'claude' ? 'Claude' : 'Codex / OpenAI'} key removed`, 'info');
    } catch {
      onToast('Failed to clear API key', 'danger');
    }
  };

  const runFastFetch = async () => {
    const target = fastUrl.trim();
    if (!target) return;
    setFastBusy(true);
    try {
      const res = (await window.lavray.fastFetch?.(target)) as FastFetchPreview | undefined;
      if (res) {
        setFastResult(res);
        onToast(`Loaded in ${res.durationMs} ms${res.cached ? ' (cache hit)' : ''}`, 'success');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'FastFetch failed', 'danger');
    } finally {
      setFastBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Anthropic Claude Connection */}
      <div className="rounded-xl border border-lavray-border bg-lavray-surface p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[12.5px] font-semibold text-lavray-text">
              Anthropic Claude (API Connection)
            </div>
            <p className="text-[11.5px] text-lavray-muted">
              Encrypted in OS keychain via SecretVault (`x-api-key` header only; never stored in localStorage).
            </p>
          </div>
          {status.hasClaudeKey && (
            <span className="shrink-0 rounded-md bg-lavray-success/12 px-2 py-0.5 text-[11px] font-medium text-lavray-success">
              Connected
            </span>
          )}
        </div>
        <div className="flex gap-2">
          <input
            type="password"
            value={claudeInput}
            onChange={(e) => setClaudeInput(e.target.value)}
            placeholder={status.hasClaudeKey ? '••••••••••••••••' : 'sk-ant-...'}
            className="flex-1 rounded-lg border border-lavray-border bg-lavray-bg px-3 py-1.5 text-[12px] outline-none focus:border-lavray-accent"
          />
          <button
            type="button"
            onClick={() => void saveProviderKey('claude', claudeInput)}
            className="rounded-lg bg-lavray-accent px-3 py-1.5 text-[12px] font-medium text-lavray-accent-fg"
          >
            Save
          </button>
          {status.hasClaudeKey && (
            <button
              type="button"
              onClick={() => void clearProviderKey('claude')}
              title="Remove Claude API key"
              className="rounded-lg border border-lavray-border px-2.5 py-1.5 text-lavray-muted hover:text-lavray-text"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* OpenAI / Codex Connection */}
      <div className="rounded-xl border border-lavray-border bg-lavray-surface p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[12.5px] font-semibold text-lavray-text">
              OpenAI / Codex (API Connection)
            </div>
            <p className="text-[11.5px] text-lavray-muted">
              Encrypted in OS keychain via SecretVault (`Authorization: Bearer` header only).
            </p>
          </div>
          {status.hasCodexKey && (
            <span className="shrink-0 rounded-md bg-lavray-success/12 px-2 py-0.5 text-[11px] font-medium text-lavray-success">
              Connected
            </span>
          )}
        </div>
        <div className="flex gap-2">
          <input
            type="password"
            value={codexInput}
            onChange={(e) => setCodexInput(e.target.value)}
            placeholder={status.hasCodexKey ? '••••••••••••••••' : 'sk-...'}
            className="flex-1 rounded-lg border border-lavray-border bg-lavray-bg px-3 py-1.5 text-[12px] outline-none focus:border-lavray-accent"
          />
          <button
            type="button"
            onClick={() => void saveProviderKey('codex', codexInput)}
            className="rounded-lg bg-lavray-accent px-3 py-1.5 text-[12px] font-medium text-lavray-accent-fg"
          >
            Save
          </button>
          {status.hasCodexKey && (
            <button
              type="button"
              onClick={() => void clearProviderKey('codex')}
              title="Remove Codex/OpenAI API key"
              className="rounded-lg border border-lavray-border px-2.5 py-1.5 text-lavray-muted hover:text-lavray-text"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* External MCP Client Connectors (Claude Desktop / Claude Code / Codex CLI) */}
      {configs && (
        <div className="rounded-xl border border-lavray-border bg-lavray-surface p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[12.5px] font-semibold text-lavray-text">
                Connect Claude Desktop, Claude Code &amp; Codex via MCP
              </div>
              <p className="text-[11.5px] text-lavray-muted">
                LAVRAY MCP client presets pointing at {configs.endpointUrl} ({configs.advertisedTools.length} tools).
              </p>
            </div>
            <label className="flex items-center gap-1.5 text-[11.5px] text-lavray-secondary cursor-pointer select-none">
              <input
                type="checkbox"
                checked={slimMode}
                onChange={(e) => setSlimMode(e.target.checked)}
                className="accent-lavray-accent"
              />
              Slim mode
            </label>
          </div>

          {[
            { id: 'claude-cli', label: 'Claude Code CLI', value: configs.claudeCodeCli },
            { id: 'codex-toml', label: 'Codex CLI (config.toml)', value: configs.codexToml },
            { id: 'claude-desktop', label: 'Claude Desktop JSON', value: configs.claudeDesktopJson }
          ].map((item) => (
            <div key={item.id} className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-medium text-lavray-secondary">
                <span>{item.label}</span>
                <button
                  type="button"
                  onClick={() => void copyText(item.id, item.value)}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-lavray-hover text-lavray-text"
                >
                  {copiedId === item.id ? <Check className="h-3 w-3 text-lavray-success" /> : <Copy className="h-3 w-3" />}
                  {copiedId === item.id ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg border border-lavray-border bg-lavray-bg p-2 text-[10.5px] leading-relaxed text-lavray-text">
                {item.value}
              </pre>
            </div>
          ))}
        </div>
      )}

      {/* LAVRAY Fast Fetch Instant Preview */}
      <div className="rounded-xl border border-lavray-border bg-lavray-surface p-4 space-y-2.5">
        <div className="flex items-center gap-2">
          <Zap className="h-4 w-4 text-lavray-accent" />
          <div>
            <div className="text-[12.5px] font-semibold text-lavray-text">
              FastFetch Instant Markdown Engine
            </div>
            <p className="text-[11.5px] text-lavray-muted">
              Lightweight SSRF-guarded HTTP → Markdown path bypassing Chromium renderer spin-up with LRU caching.
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <input
            type="url"
            value={fastUrl}
            onChange={(e) => setFastUrl(e.target.value)}
            placeholder="https://example.com"
            className="flex-1 rounded-lg border border-lavray-border bg-lavray-bg px-3 py-1.5 text-[12px] outline-none focus:border-lavray-accent"
          />
          <button
            type="button"
            disabled={fastBusy}
            onClick={() => void runFastFetch()}
            className="rounded-lg bg-lavray-accent px-3 py-1.5 text-[12px] font-medium text-lavray-accent-fg disabled:opacity-50"
          >
            {fastBusy ? 'Fetching...' : 'Fetch'}
          </button>
        </div>
        {fastResult && (
          <div className="rounded-lg border border-lavray-border bg-lavray-bg p-2.5 space-y-1">
            <div className="flex items-center justify-between text-[11px] text-lavray-secondary">
              <span className="truncate font-medium text-lavray-text">{fastResult.title || fastResult.finalUrl}</span>
              <span className="shrink-0 ml-2">
                {fastResult.durationMs} ms · {fastResult.wordCount} words{fastResult.cached ? ' · cached' : ''}
              </span>
            </div>
            <pre className="max-h-36 overflow-auto whitespace-pre-wrap text-[10.5px] text-lavray-muted">
              {fastResult.markdown.slice(0, 1200)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
