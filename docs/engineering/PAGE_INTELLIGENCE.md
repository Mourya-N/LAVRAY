# LAVRAY Page Intelligence

- **Source:** [fast-fetch.ts](file:///Users/mouuuryan/LAVRAY/src/main/browser/fast-fetch.ts) (`buildCompactSnapshot`, `SnapshotRefRegistry`)
- **MCP Integration:** [mcp-server.ts](file:///Users/mouuuryan/LAVRAY/src/main/mcp/mcp-server.ts) (`browser_snapshot`, `browser_markdown`)

## Purpose

Produces compact, token-budgeted page snapshots and generation-scoped opaque element references for HAYA and authorized MCP clients.

## Key Capabilities

- **Token-budgeted snapshots (`buildCompactSnapshot`):** Default `4,000`-character budget prioritizing actionable controls before body text, URL & title capped at `256` characters, password values redacted (`value=<redacted>`), and explicit omission/truncation markers.
- **Generation-scoped references (`SnapshotRefRegistry`):** Issues opaque refs (`g<gen>_e<idx>`). Navigation mismatch, fresh snapshot issuance, or explicit `invalidate()` rejects stale refs immediately rather than acting on replacement elements.
- **MCP Exposure:** Registered as read-only tools (`READ_ONLY_MCP_TOOLS`, `TOOL_PERMISSION_TIER: 'read_only'`). Private tabs are excluded from MCP access.

## Known Limitations

- `browser_snapshot` reads the existing `PerceptionEngine` capture; dynamic shadow-DOM/iframe widgets outside the capture remain handled via HAYA's CDP pipeline.
