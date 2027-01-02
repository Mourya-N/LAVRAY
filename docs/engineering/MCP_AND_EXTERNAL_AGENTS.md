# LAVRAY MCP and External Agents

- **Local MCP Server:** [mcp-server.ts](file:///Users/mouuuryan/LAVRAY/src/main/mcp/mcp-server.ts) (localhost Bearer-authenticated HTTP server, disabled by default).
- **Read-Only Fast Tools:** `browser_snapshot` (token-budgeted, password-redacted), `browser_markdown`, `browser_links`, `browser_metadata`, `read_tab`, `extract_content`, `list_tabs`, `get_active_tab`, `search_tabs`.
- **Client Configuration Helper:** [client-configs.ts](file:///Users/mouuuryan/LAVRAY/src/main/mcp/client-configs.ts) generates **Claude Code CLI**, **Codex CLI (`config.toml`)**, and **Claude Desktop JSON** snippets with **Full / Slim (`SLIM_MCP_TOOLS`)** modes and `<YOUR_LAVRAY_MCP_TOKEN>` placeholders by default.
- **API-Key Providers:** [claude-provider.ts](file:///Users/mouuuryan/LAVRAY/src/main/agent/providers/claude-provider.ts) (`x-api-key`) and [codex-provider.ts](file:///Users/mouuuryan/LAVRAY/src/main/agent/providers/codex-provider.ts) (`Authorization: Bearer`) backed by OS-encrypted `SecretVault`. Explicitly distinguished from OAuth account login.
