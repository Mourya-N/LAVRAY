# LAVRAY External AI Integrations

- **Providers:**
  - [claude-provider.ts](file:///Users/mouuuryan/LAVRAY/src/main/agent/providers/claude-provider.ts) (`ClaudeProvider`, `id = 'claude'`, Anthropic Messages API, `x-api-key` header)
  - [codex-provider.ts](file:///Users/mouuuryan/LAVRAY/src/main/agent/providers/codex-provider.ts) (`CodexProvider`, `id = 'codex'`, OpenAI/Codex Chat Completions API, `Authorization: Bearer` header)
- **Secret Storage:** [secrets.ts](file:///Users/mouuuryan/LAVRAY/src/main/security/secrets.ts) (`anthropicApiKey`, `openaiCodexApiKey` encrypted via OS `safeStorage` in `lavray-secrets.enc`; never stored in `localStorage`).
- **MCP Client Configs:** [client-configs.ts](file:///Users/mouuuryan/LAVRAY/src/main/mcp/client-configs.ts) (`SLIM_MCP_TOOLS`, `buildMcpClientConfigs`)
- **UI:** [ExternalAgentsSettingsSection.tsx](file:///Users/mouuuryan/LAVRAY/src/renderer/components/views/ExternalAgentsSettingsSection.tsx)

## Authentication Distinction

| Integration | Auth Method | Status |
| --- | --- | --- |
| Anthropic Claude (`ClaudeProvider`) | **API Key Connection** (`x-api-key`, `SecretVault`) | Implemented & unit-tested |
| OpenAI / Codex (`CodexProvider`) | **API Key Connection** (`Authorization: Bearer`, `SecretVault`) | Implemented & unit-tested |
| Claude Desktop / Claude Code / Codex CLI | **MCP Client Integration** (`http://127.0.0.1:<port>/mcp`, placeholder bearer token) | Config generator implemented & tested; live CLI execution **NOT TESTED** (`claude`/`codex` CLIs not installed) |
| Account OAuth Login | Not implemented (no unofficial OAuth flows or private CLI credential scraping) | Not supported |
