/**
 * LAVRAY MCP client connection helpers for Claude Desktop, Claude Code CLI,
 * and OpenAI Codex CLI — plus a compact `--slim` tool subset to reduce LLM context usage.
 *
 * Security: uses a placeholder token by default so raw MCP bearer tokens are never
 * embedded into logs, documentation, or committed configs.
 */

export const SLIM_MCP_TOOLS = [
  'navigate',
  'read_tab',
  'extract_content',
  'get_active_tab',
  'list_tabs',
  'run_task',
  'get_task_status',
  'stop_task'
] as const;

export interface McpClientConnectionConfigs {
  endpointUrl: string;
  slimMode: boolean;
  claudeDesktopJson: string;
  claudeCodeCli: string;
  codexToml: string;
  advertisedTools: string[];
}

export function buildMcpClientConfigs(opts: {
  port: number;
  slimMode?: boolean;
  fullTools?: string[];
  tokenPlaceholder?: string;
}): McpClientConnectionConfigs {
  const port = Math.max(1, Math.min(65535, Math.floor(opts.port)));
  const slimMode = Boolean(opts.slimMode);
  const endpointUrl = `http://127.0.0.1:${port}/mcp`;
  const tokenRef = opts.tokenPlaceholder?.trim() || '<YOUR_LAVRAY_MCP_TOKEN>';

  const claudeDesktopObj = {
    mcpServers: {
      lavray: {
        url: endpointUrl,
        headers: {
          Authorization: `Bearer ${tokenRef}`
        }
      }
    }
  };

  const claudeCodeCli = `claude mcp add --transport http lavray ${endpointUrl} --header "Authorization: Bearer ${tokenRef}"`;

  const codexToml = [
    '[mcp_servers.lavray]',
    `url = "${endpointUrl}"`,
    `http_headers = { Authorization = "Bearer ${tokenRef}" }`
  ].join('\n');

  const advertisedTools = slimMode
    ? [...SLIM_MCP_TOOLS]
    : [...(opts.fullTools ?? SLIM_MCP_TOOLS)];

  return {
    endpointUrl,
    slimMode,
    claudeDesktopJson: JSON.stringify(claudeDesktopObj, null, 2),
    claudeCodeCli,
    codexToml,
    advertisedTools
  };
}
