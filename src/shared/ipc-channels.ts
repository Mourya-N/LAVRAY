import { z } from 'zod';

export const IPC_CHANNELS = {
  // Tabs & Window
  TAB_LIST: 'lavray:tab:list',
  TAB_CREATE: 'lavray:tab:create',
  TAB_CLOSE: 'lavray:tab:close',
  TAB_ACTIVATE: 'lavray:tab:activate',
  TAB_REORDER: 'lavray:tab:reorder',
  TAB_DUPLICATE: 'lavray:tab:duplicate',
  TAB_PIN: 'lavray:tab:pin',
  TAB_MUTE: 'lavray:tab:mute',
  TAB_RENAME: 'lavray:tab:rename',
  TAB_RESTORE_CLOSED: 'lavray:tab:restore-closed',
  TAB_GROUP_CREATE: 'lavray:tab-group:create',
  TAB_GROUP_UPDATE: 'lavray:tab-group:update',
  TAB_GROUP_ASSIGN: 'lavray:tab-group:assign',
  TAB_GROUPS_LIST: 'lavray:tab-group:list',
  TAB_STATE_CHANGED: 'lavray:tab:state-changed',
  WINDOW_NEW_PRIVATE: 'lavray:window:new-private',
  WINDOW_SET_LAYOUT: 'lavray:window:set-layout',

  // Navigation & Browser Controls
  NAV_GO: 'lavray:nav:go',
  NAV_BACK: 'lavray:nav:back',
  NAV_FORWARD: 'lavray:nav:forward',
  NAV_RELOAD: 'lavray:nav:reload',
  NAV_STOP: 'lavray:nav:stop',
  NAV_HOME: 'lavray:nav:home',
  NAV_SUGGESTIONS: 'lavray:nav:suggestions',
  BROWSER_ZOOM: 'lavray:browser:zoom',
  BROWSER_FIND: 'lavray:browser:find',
  BROWSER_FIND_STOP: 'lavray:browser:find-stop',
  BROWSER_DEVTOOLS: 'lavray:browser:devtools',
  BROWSER_PRINT: 'lavray:browser:print',
  BROWSER_VIEW_SOURCE: 'lavray:browser:view-source',
  BROWSER_FULLSCREEN: 'lavray:browser:fullscreen',
  BROWSER_READER_EXTRACT: 'lavray:browser:reader-extract',

  // History & Bookmarks
  HISTORY_LIST: 'lavray:history:list',
  HISTORY_DELETE: 'lavray:history:delete',
  HISTORY_CLEAR: 'lavray:history:clear',
  HISTORY_TOP_SITES: 'lavray:history:top-sites',
  BOOKMARK_LIST: 'lavray:bookmark:list',
  BOOKMARK_ADD: 'lavray:bookmark:add',
  BOOKMARK_UPDATE: 'lavray:bookmark:update',
  BOOKMARK_DELETE: 'lavray:bookmark:delete',
  BOOKMARK_FOLDER_CREATE: 'lavray:bookmark-folder:create',
  READING_LIST_LIST: 'lavray:reading-list:list',
  READING_LIST_SAVE: 'lavray:reading-list:save',
  READING_LIST_UPDATE: 'lavray:reading-list:update',
  READING_LIST_DELETE: 'lavray:reading-list:delete',

  // Downloads
  DOWNLOAD_LIST: 'lavray:download:list',
  DOWNLOAD_ACTION: 'lavray:download:action',
  DOWNLOAD_UPDATED: 'lavray:download:updated',

  // AdBlocker
  ADBLOCK_STATS: 'lavray:adblock:stats',
  ADBLOCK_TOGGLE_GLOBAL: 'lavray:adblock:toggle-global',
  ADBLOCK_TOGGLE_DOMAIN: 'lavray:adblock:toggle-domain',
  ADBLOCK_TOGGLE_TEMP_DOMAIN: 'lavray:adblock:toggle-temp-domain',
  ADBLOCK_TOGGLE_COSMETIC: 'lavray:adblock:toggle-cosmetic',
  ADBLOCK_TOGGLE_COSMETIC_DOMAIN: 'lavray:adblock:toggle-cosmetic-domain',
  ADBLOCK_ADD_RULE: 'lavray:adblock:add-rule',
  ADBLOCK_REMOVE_RULE: 'lavray:adblock:remove-rule',
  ADBLOCK_UPDATE_LISTS: 'lavray:adblock:update-lists',
  ADBLOCK_TOGGLE_LIST: 'lavray:adblock:toggle-list',
  ADBLOCK_REPORT_BROKEN: 'lavray:adblock:report-broken',

  // Agent
  AGENT_LIST_CONVERSATIONS: 'lavray:agent:list-conversations',
  AGENT_SEARCH_CONVERSATIONS: 'lavray:agent:search-conversations',
  AGENT_CREATE_CONVERSATION: 'lavray:agent:create-conversation',
  AGENT_RENAME_CONVERSATION: 'lavray:agent:rename-conversation',
  AGENT_SET_CONVERSATION_MODE: 'lavray:agent:set-conversation-mode',
  AGENT_GET_MESSAGES: 'lavray:agent:get-messages',
  AGENT_ATTACHMENTS_LIST: 'lavray:agent:attachments-list',
  AGENT_ATTACHMENTS_PICK: 'lavray:agent:attachments-pick',
  AGENT_ATTACHMENTS_INGEST_PATHS: 'lavray:agent:attachments-ingest-paths',
  AGENT_ATTACHMENTS_INGEST_BUFFER: 'lavray:agent:attachments-ingest-buffer',
  AGENT_ATTACHMENTS_REMOVE: 'lavray:agent:attachments-remove',
  AGENT_START_RUN: 'lavray:agent:start-run',
  AGENT_PAUSE_RUN: 'lavray:agent:pause-run',
  AGENT_RESUME_RUN: 'lavray:agent:resume-run',
  AGENT_STOP_RUN: 'lavray:agent:stop-run',
  AGENT_TAKEOVER: 'lavray:agent:takeover',
  AGENT_SET_MODE: 'lavray:agent:set-mode',
  AGENT_RUN_EVENT: 'lavray:agent:run-event',
  AGENT_LIST_RUNS: 'lavray:agent:list-runs',
  AGENT_GET_RUN: 'lavray:agent:get-run',
  AGENT_READ_SCREENSHOT: 'lavray:agent:read-screenshot',
  AGENT_CLEAR_CONVERSATION: 'lavray:agent:clear-conversation',
  AGENT_CONFIRMATION_REQUEST: 'lavray:agent:confirmation-request',
  AGENT_CONFIRMATION_RESPOND: 'lavray:agent:confirmation-respond',
  AGENT_HITL_PAUSE: 'lavray:agent:hitl-pause',
  AGENT_HITL_RESUME: 'lavray:agent:hitl-resume',

  // Safety & Audit
  KILL_SWITCH_TRIGGER: 'lavray:safety:kill-switch',
  DOMAIN_RULES_LIST: 'lavray:safety:domain-rules-list',
  DOMAIN_RULES_SET: 'lavray:safety:domain-rules-set',
  DOMAIN_RULES_DELETE: 'lavray:safety:domain-rules-delete',
  AUDIT_LIST: 'lavray:audit:list',
  AUDIT_DELETE: 'lavray:audit:delete',
  AUDIT_EXPORT: 'lavray:audit:export',
  SECURITY_ANALYZE_TRUST: 'lavray:security:analyze-trust',

  // Skills, Memory, Extraction, Scheduler
  SKILL_LIST: 'lavray:skill:list',
  SKILL_RECORD_FROM_RUN: 'lavray:skill:record-from-run',
  SKILL_SAVE: 'lavray:skill:save',
  SKILL_DELETE: 'lavray:skill:delete',
  SKILL_DUPLICATE: 'lavray:skill:duplicate',
  SKILL_RUN: 'lavray:skill:run',
  SKILL_IMPORT: 'lavray:skill:import',
  SKILL_EXPORT: 'lavray:skill:export',
  SKILL_EXECUTIONS: 'lavray:skill:executions',

  MEMORY_LIST: 'lavray:memory:list',
  MEMORY_SEARCH: 'lavray:memory:search',
  MEMORY_SAVE: 'lavray:memory:save',
  MEMORY_DELETE: 'lavray:memory:delete',
  MEMORY_CLEAR: 'lavray:memory:clear',
  MEMORY_EXPORT: 'lavray:memory:export',

  EXTRACT_STRUCTURED: 'lavray:extract:structured',
  EXTRACT_EXPORT_CSV: 'lavray:extract:export-csv',

  SCHEDULER_LIST: 'lavray:scheduler:list',
  SCHEDULER_SAVE: 'lavray:scheduler:save',
  SCHEDULER_DELETE: 'lavray:scheduler:delete',
  SCHEDULER_TOGGLE: 'lavray:scheduler:toggle',
  SCHEDULER_RUN_NOW: 'lavray:scheduler:run-now',

  // Cost & Observability
  STATS_SUMMARY: 'lavray:stats:summary',

  // MCP
  MCP_STATUS: 'lavray:mcp:status',
  MCP_CONFIGURE: 'lavray:mcp:configure',
  MCP_ROTATE_TOKEN: 'lavray:mcp:rotate-token',
  MCP_GET_TOKEN: 'lavray:mcp:get-token',
  MCP_CLIENT_CONFIGS: 'lavray:mcp:client-configs',

  // LAVRAY Fast Fetch Engine
  FAST_FETCH: 'lavray:fast-fetch:fetch',
  FAST_FETCH_PREFETCH: 'lavray:fast-fetch:prefetch',

  // Settings & Secrets
  SETTINGS_GET: 'lavray:settings:get',
  SETTINGS_UPDATE: 'lavray:settings:update',
  SETTINGS_SET_API_KEY: 'lavray:settings:set-api-key',
  SETTINGS_CLEAR_API_KEY: 'lavray:settings:clear-api-key',
  SETTINGS_CLEAR_EXTERNAL_KEY: 'lavray:settings:clear-external-key',
  SETTINGS_EXTERNAL_KEYS_STATUS: 'lavray:settings:external-keys-status',
  SETTINGS_PROVIDER_STATUS: 'lavray:settings:provider-status',
  SETTINGS_TEST_PROVIDER: 'lavray:settings:test-provider',
  SETTINGS_CHANGED: 'lavray:settings:changed',

  // Search / New Tab Background Customization
  SEARCH_BG_PICK: 'lavray:search-bg:pick',
  SEARCH_BG_APPLY: 'lavray:search-bg:apply',
  SEARCH_BG_DISCARD_STAGE: 'lavray:search-bg:discard-stage',
  SEARCH_BG_UPDATE_OPTIONS: 'lavray:search-bg:update-options',
  SEARCH_BG_RESET: 'lavray:search-bg:reset',

  // Advanced Intelligence: Checkpoints, Research, Page Understanding, Cross-Tab, Proactive, Skills
  AGENT_LIST_INTERRUPTED: 'lavray:agent:list-interrupted',
  AGENT_RESUME_CHECKPOINT: 'lavray:agent:resume-checkpoint',
  AGENT_SKILL_SUGGESTION: 'lavray:agent:skill-suggestion',
  RESEARCH_RUN: 'lavray:research:run',
  RESEARCH_LIST: 'lavray:research:list',
  RESEARCH_EXPORT_MD: 'lavray:research:export-md',
  PAGE_UNDERSTAND: 'lavray:page:understand',
  PAGE_SEMANTIC_SEARCH: 'lavray:page:semantic-search',
  PAGE_CHECK_CHANGES: 'lavray:page:check-changes',
  CROSSTAB_ANALYZE: 'lavray:crosstab:analyze',
  CROSSTAB_COMPARE: 'lavray:crosstab:compare',
  SKILL_TEST: 'lavray:skill:test',
  PROACTIVE_CHECK: 'lavray:proactive:check',

  // LAVRAY Cloud & Intelligent Search Engine
  SEARCH_EXECUTE: 'lavray:search:execute',
  SEARCH_SUGGEST: 'lavray:search:suggest',
  SEARCH_OPEN_GROUP: 'lavray:search:open-group',
  SEARCH_SAVE_TO_RESEARCH: 'lavray:search:save-to-research',
  SEARCH_HISTORY_LIST: 'lavray:search:history-list',
  SEARCH_HISTORY_CLEAR: 'lavray:search:history-clear',
  INDEX_CRAWL: 'lavray:index:crawl',
  INDEX_STATS: 'lavray:index:stats',
  SETTINGS_DISCOVER_MODELS: 'lavray:settings:discover-models',
  CLOUD_STATUS: 'lavray:cloud:status',
  CLOUD_REGISTER: 'lavray:cloud:register',
  CLOUD_LOGIN: 'lavray:cloud:login',
  CLOUD_OAUTH_PROVIDERS: 'lavray:cloud:oauth-providers',
  CLOUD_OAUTH_LOGIN: 'lavray:cloud:oauth-login',
  CLOUD_LOGOUT: 'lavray:cloud:logout',
  CLOUD_UPDATE_CONSENT: 'lavray:cloud:update-consent',
  CLOUD_SYNC_NOW: 'lavray:cloud:sync-now',
  CLOUD_EXPORT_DATA: 'lavray:cloud:export-data',
  CLOUD_DELETE_ACCOUNT_DATA: 'lavray:cloud:delete-account-data',
  CLOUD_NOTES_LIST: 'lavray:cloud:notes-list',
  CLOUD_NOTES_SAVE: 'lavray:cloud:notes-save',
  CLOUD_UPDATE_PROFILE: 'lavray:cloud:update-profile',
  CLOUD_REQUEST_VERIFICATION: 'lavray:cloud:request-verification',
  CLOUD_VERIFY_EMAIL: 'lavray:cloud:verify-email',
  CLOUD_FORGOT_PASSWORD: 'lavray:cloud:forgot-password',
  CLOUD_RESET_PASSWORD: 'lavray:cloud:reset-password',
  CLOUD_CHANGE_PASSWORD: 'lavray:cloud:change-password',
  CLOUD_LIST_DEVICES: 'lavray:cloud:list-devices',
  CLOUD_REVOKE_DEVICE: 'lavray:cloud:revoke-device',
  CLOUD_REVOKE_OTHER_SESSIONS: 'lavray:cloud:revoke-other-sessions',
  CLOUD_SETUP_E2EE: 'lavray:cloud:setup-e2ee',
  CLOUD_UNLOCK_E2EE: 'lavray:cloud:unlock-e2ee',
  VOICE_TRANSCRIBE: 'lavray:voice:transcribe',

  // Developer Inspector & API Workbench
  DEV_INSPECTOR_START: 'lavray:dev:inspector-start',
  DEV_INSPECTOR_GET: 'lavray:dev:inspector-get',
  DEV_INSPECTOR_CLEAR: 'lavray:dev:inspector-clear',
  DEV_INSPECTOR_HAR: 'lavray:dev:inspector-har',
  DEV_INSPECTOR_DOM: 'lavray:dev:inspector-dom',
  DEV_INSPECTOR_HIGHLIGHT: 'lavray:dev:inspector-highlight',
  DEV_INSPECTOR_PICK_START: 'lavray:dev:inspector-pick-start',
  DEV_INSPECTOR_PICK_STOP: 'lavray:dev:inspector-pick-stop',
  DEV_INSPECTOR_PICKED: 'lavray:dev:inspector-picked',
  DEV_INSPECTOR_STOP: 'lavray:dev:inspector-stop',
  DEV_HTTP_REQUEST: 'lavray:dev:http-request',
  DEV_API_STATE_GET: 'lavray:dev:api-state-get',
  DEV_API_STATE_SAVE: 'lavray:dev:api-state-save',
  DEV_API_SECRET_SET: 'lavray:dev:api-secret-set',
  DEV_API_SECRET_DELETE: 'lavray:dev:api-secret-delete',

  // Content events (page -> main -> UI)
  CONTENT_SELECTION: 'lavray:content:selection',
  CONTENT_CONTEXT_ACTION: 'lavray:content:context-action',

  // VPN & Tunnel Security
  VPN_STATUS: 'lavray:vpn:status',
  VPN_STATE_CHANGED: 'lavray:vpn:state-changed',
  VPN_LIST_SERVERS: 'lavray:vpn:list-servers',
  VPN_IMPORT_WIREGUARD_CONFIG: 'lavray:vpn:import-wireguard-config',
  VPN_PICK_WIREGUARD_FILE: 'lavray:vpn:pick-wireguard-file',
  VPN_ADD_MACOS_SYSTEM_SERVICE: 'lavray:vpn:add-macos-system-service',
  VPN_REMOVE_SERVER: 'lavray:vpn:remove-server',
  VPN_TOGGLE_FAVORITE: 'lavray:vpn:toggle-favorite',
  VPN_CONNECT: 'lavray:vpn:connect',
  VPN_DISCONNECT: 'lavray:vpn:disconnect',
  VPN_RECONNECT: 'lavray:vpn:reconnect',
  VPN_MEASURE_LATENCY: 'lavray:vpn:measure-latency',
  VPN_UPDATE_SETTINGS: 'lavray:vpn:update-settings',
  VPN_RUN_LEAK_AUDIT: 'lavray:vpn:run-leak-audit',
  VPN_RECOVER_NETWORK: 'lavray:vpn:recover-network',
  VPN_GENERATE_KEYPAIR: 'lavray:vpn:generate-keypair',
  VPN_CLOUD_REFRESH_SERVERS: 'lavray:vpn:cloud-refresh-servers',
  VPN_CLOUD_REGISTER_DEVICE: 'lavray:vpn:cloud-register-device',
  VPN_CLOUD_REVOKE_DEVICE: 'lavray:vpn:cloud-revoke-device',
  VPN_EXPORT_PROFILE: 'lavray:vpn:export-profile',
  VPN_TRUST_CURRENT_NETWORK: 'lavray:vpn:trust-current-network',
  VPN_CLOUD_LIST_DEDICATED_IPS: 'lavray:vpn:cloud-list-dedicated-ips',
  VPN_CLOUD_CLAIM_DEDICATED_IP: 'lavray:vpn:cloud-claim-dedicated-ip',
  VPN_CLOUD_RELEASE_DEDICATED_IP: 'lavray:vpn:cloud-release-dedicated-ip',
  VPN_CONNECT_MULTIHOP: 'lavray:vpn:connect-multihop',

  // Profile Context & Account Migration
  PROFILE_CONTEXT_GET: 'lavray:profile:context-get',
  PROFILE_CONTEXT_CHANGED: 'lavray:profile:context-changed',
  PROFILE_MIGRATION_CHECK: 'lavray:profile:migration-check',
  PROFILE_MIGRATION_EXECUTE: 'lavray:profile:migration-execute',
  PROFILE_MIGRATION_DISMISS: 'lavray:profile:migration-dismiss',

  // Enhanced History, Bookmarks, Tab Groups & Synced Tabs
  HISTORY_CLEAR_RANGE: 'lavray:history:clear-range',
  HISTORY_DELETE_BATCH: 'lavray:history:delete-batch',
  SEARCH_HISTORY_LOCAL_LIST: 'lavray:search-history:local-list',
  SEARCH_HISTORY_LOCAL_CLEAR: 'lavray:search-history:local-clear',
  BOOKMARK_FOLDER_UPDATE: 'lavray:bookmark-folder:update',
  BOOKMARK_FOLDER_DELETE: 'lavray:bookmark-folder:delete',
  BOOKMARK_REORDER: 'lavray:bookmark:reorder',
  BOOKMARK_IMPORT_HTML: 'lavray:bookmark:import-html',
  BOOKMARK_EXPORT_HTML: 'lavray:bookmark:export-html',
  TAB_GROUP_DELETE: 'lavray:tab-group:delete',
  TAB_GROUP_CLOSE: 'lavray:tab-group:close',
  TAB_GROUP_REOPEN_CLOSED: 'lavray:tab-group:reopen-closed',
  TAB_GROUP_REORDER: 'lavray:tab-group:reorder',
  TAB_MOVE_TO_WINDOW: 'lavray:tab:move-to-window',
  CLOUD_SYNCED_TABS_LIST: 'lavray:cloud:synced-tabs-list',

  // Browser Extensions
  EXTENSIONS_LIST: 'lavray:extensions:list',
  EXTENSION_PICK_UNPACKED: 'lavray:extensions:pick-unpacked',
  EXTENSION_PICK_PACKAGE: 'lavray:extensions:pick-package',
  EXTENSION_INSTALL_CONFIRM: 'lavray:extensions:install-confirm',
  EXTENSION_DISCARD_STAGE: 'lavray:extensions:discard-stage',
  EXTENSION_SET_ENABLED: 'lavray:extensions:set-enabled',
  EXTENSION_REMOVE: 'lavray:extensions:remove',
  EXTENSION_RELOAD: 'lavray:extensions:reload',
  EXTENSION_OPEN_POPUP: 'lavray:extensions:open-popup',

  // Secure Auto-Updater (main-process owned; zero renderer policy params)
  UPDATER_STATUS: 'lavray:updater:status',
  UPDATER_CHECK: 'lavray:updater:check',
  UPDATER_CANCEL: 'lavray:updater:cancel'
} as const;

export const TabCreateSchema = z.object({
  url: z.string().max(4096).optional(),
  activate: z.boolean().optional(),
  groupId: z.string().max(128).nullable().optional()
});

export const TabIdSchema = z.object({
  tabId: z.string().min(1).max(128)
});

export const DevHttpRequestSchema = z.object({
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']),
  url: z.string().min(1).max(4096),
  headers: z.record(z.string(), z.string().max(4096)).optional(),
  secretHeaderRefs: z.record(z.string(), z.string().max(128)).optional(),
  environmentName: z.string().max(128).optional(),
  body: z.string().max(262_144).optional(),
  timeoutMs: z.number().int().min(500).max(30_000).optional(),
  maxResponseBytes: z.number().int().min(1024).max(2_097_152).optional(),
  allowLocalhost: z.boolean().optional()
});

export const DevInspectorDomQuerySchema = z.object({
  tabId: z.string().min(1).max(128),
  selector: z.string().max(512).optional(),
  searchQuery: z.string().max(200).optional(),
  backendNodeId: z.number().int().positive().optional()
});

export const TabReorderSchema = z.object({
  tabId: z.string().min(1).max(128),
  newIndex: z.number().int().min(0).max(500)
});

export const TabRenameSchema = z.object({
  tabId: z.string().min(1).max(128),
  customTitle: z.string().max(200).nullable()
});

export const NavGoSchema = z.object({
  tabId: z.string().min(1).max(128),
  input: z.string().min(1).max(4096)
});

export const LayoutSchema = z.object({
  topInset: z.number().min(0).max(400),
  leftInset: z.number().min(0).max(500),
  rightInset: z.number().min(0).max(900),
  hideBrowserView: z.boolean()
});

export const AgentStartRunSchema = z.object({
  conversationId: z.string().min(1).max(128),
  tabId: z.string().max(128).nullable().optional(),
  goal: z.string().min(1).max(16000),
  mode: z.enum(['ask', 'agent']),
  selectedText: z.string().max(20000).optional(),
  selectedTabIds: z.array(z.string().min(1).max(128)).max(20).optional()
});

export const ConfirmationRespondSchema = z.object({
  requestId: z.string().min(1).max(128),
  approved: z.boolean(),
  rememberForDomain: z.boolean().optional(),
  domainRuleMode: z.enum(['allow', 'deny', 'read_only', 'interact']).optional()
});

export const DomainRuleSetSchema = z.object({
  domain: z.string().min(1).max(255),
  mode: z.enum(['allow', 'deny', 'read_only', 'interact']),
  expiresAt: z.number().int().nullable().optional()
});

export const SettingsSetApiKeySchema = z.object({
  provider: z.enum(['gemini', 'claude', 'codex', 'self_hosted', 'custom_openai_compatible', 'brave_search']),
  apiKey: z.string().min(4).max(512)
});

export const FastFetchRequestSchema = z.object({
  url: z.string().min(1).max(4096),
  skipCache: z.boolean().optional(),
  timeoutMs: z.number().int().min(500).max(15000).optional()
});

export const McpClientConfigsRequestSchema = z.object({
  slimMode: z.boolean().optional(),
  includeToken: z.boolean().optional()
});

export const ClearExternalKeySchema = z.object({
  provider: z.enum(['claude', 'codex', 'gemini', 'self_hosted'])
});

export const ContentSelectionSchema = z.object({
  text: z.string().max(10000),
  x: z.number().min(0).max(10000),
  y: z.number().min(0).max(10000)
});

export const SearchExecuteSchema = z.object({
  query: z.string().min(1).max(2000),
  mode: z
    .enum([
      'web',
      'images',
      'videos',
      'maps',
      'shopping',
      'news',
      'docs',
      'research',
      'current_page',
      'cross_tab',
      'personal_knowledge'
    ])
    .optional(),
  filters: z
    .object({
      domains: z.array(z.string().max(255)).max(20).optional(),
      excludeDomains: z.array(z.string().max(255)).max(20).optional(),
      timeRange: z.enum(['any', 'day', 'week', 'month', 'year']).optional(),
      safeSearch: z.enum(['off', 'moderate', 'strict']).optional(),
      language: z.string().max(16).optional(),
      region: z.string().max(16).optional(),
      page: z.number().int().min(1).max(20).optional(),
      includeOpenTabs: z.boolean().optional(),
      includePersonalKnowledge: z.boolean().optional(),
      includeAiAnswer: z.boolean().optional(),
      disableTypoCorrection: z.boolean().optional(),
      limit: z.number().int().min(1).max(50).optional(),
      publicationYearFrom: z.number().int().min(1800).max(2100).optional(),
      publicationYearTo: z.number().int().min(1800).max(2100).optional(),
      openAccessOnly: z.boolean().optional(),
      peerReviewedOnly: z.boolean().optional(),
      author: z.string().max(200).optional(),
      venue: z.string().max(200).optional()
    })
    .optional(),
  selectedTabIds: z.array(z.string().min(1).max(128)).max(20).optional()
});

export const CloudAuthSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(256),
  displayName: z.string().min(1).max(120).optional()
});

export const CloudOAuthSchema = z.object({
  provider: z.enum(['google', 'microsoft', 'github'])
});

export const VpnConnectSchema = z.object({
  serverId: z.string().min(1).max(128).optional(),
  useFastest: z.boolean().optional()
});

export const VpnImportWireGuardSchema = z.object({
  configText: z.string().min(10).max(16_384),
  name: z.string().min(1).max(120).optional(),
  country: z.string().min(1).max(80).optional(),
  countryCode: z.string().min(2).max(4).optional(),
  city: z.string().min(1).max(80).optional()
});

export const VpnServerIdSchema = z.object({
  serverId: z.string().min(1).max(128)
});

export const VpnToggleFavoriteSchema = z.object({
  serverId: z.string().min(1).max(128),
  favorite: z.boolean()
});

export const VpnMacOsServiceSchema = z.object({
  serviceName: z.string().min(1).max(128),
  country: z.string().min(1).max(80).optional(),
  city: z.string().min(1).max(80).optional()
});

export const VpnSplitTunnelRuleSchema = z.object({
  id: z.string().min(1).max(64),
  pattern: z.string().min(1).max(255),
  kind: z.enum(['domain', 'cidr']),
  enabled: z.boolean()
});

export const VpnSettingsPatchSchema = z.object({
  autoConnectOnLaunch: z.boolean().optional(),
  autoConnectUntrustedWifi: z.boolean().optional(),
  trustedNetworkFingerprints: z.array(z.string().min(1).max(128)).max(50).optional(),
  fastestServerEnabled: z.boolean().optional(),
  preferredServerId: z.string().min(1).max(128).nullable().optional(),
  killSwitchEnabled: z.boolean().optional(),
  killSwitchMode: z.enum(['browser_only', 'browser_and_system_pf']).optional(),
  blockBeforeTunnel: z.boolean().optional(),
  dnsMode: z.enum(['tunnel_and_doh', 'doh_strict', 'tunnel_dns', 'system_default']).optional(),
  dohTemplateUrl: z
    .string()
    .url()
    .max(512)
    .refine((u) => u.startsWith('https://'), 'DoH server URL must use https://')
    .optional(),
  ipv6Mode: z.enum(['block_unrouted', 'allow_tunneled', 'system_default']).optional(),
  webrtcPolicy: z.enum(['disable_non_proxied_udp', 'default_public_interface_only', 'default']).optional(),
  splitTunnelMode: z.enum(['all', 'exclude_destinations', 'include_only']).optional(),
  splitTunnelRules: z.array(VpnSplitTunnelRuleSchema).max(100).optional(),
  autoReconnect: z.boolean().optional(),
  notificationsEnabled: z.boolean().optional()
});

export const VpnMultiHopConnectSchema = z.object({
  entryServerId: z.string().min(1).max(128),
  exitServerId: z.string().min(1).max(128)
});

export const VpnDedicatedIpIdSchema = z.object({
  dedicatedIpId: z.string().min(1).max(128)
});

export const VpnCloudServerIdSchema = z.object({
  cloudServerId: z.string().min(1).max(128)
});

export const VpnLeakAuditRequestSchema = z.object({
  checkPublicIp: z.boolean().optional()
});

export const SearchBackgroundPositionSchema = z.enum(['cover', 'contain', 'center']);

export const SearchBackgroundStageSchema = z.object({
  stageId: z
    .string()
    .regex(/^stage-[a-f0-9-]{8,40}\.(png|jpg|webp|gif|avif)$/, 'Invalid staged background identifier')
});

export const SearchBackgroundApplySchema = z.object({
  stageId: z
    .string()
    .regex(/^stage-[a-f0-9-]{8,40}\.(png|jpg|webp|gif|avif)$/, 'Invalid staged background identifier'),
  position: SearchBackgroundPositionSchema.optional(),
  dimming: z.number().min(0).max(70).optional(),
  blurPx: z.number().min(0).max(16).optional(),
  enabled: z.boolean().optional()
});

export const SearchBackgroundOptionsSchema = z.object({
  enabled: z.boolean().optional(),
  position: SearchBackgroundPositionSchema.optional(),
  dimming: z.number().min(0).max(70).optional(),
  blurPx: z.number().min(0).max(16).optional()
});

export const ProfileMigrationExecuteSchema = z.object({
  history: z.boolean().default(false),
  searchHistory: z.boolean().default(false),
  openTabs: z.boolean().default(false),
  bookmarks: z.boolean().default(false),
  tabGroups: z.boolean().default(false),
  closedTabs: z.boolean().default(false)
});

export const HistoryClearRangeSchema = z.object({
  sinceMs: z.number().int().min(0).optional(),
  scope: z.enum(['active', 'local', 'account', 'both']).default('active')
});

export const ExtensionStageIdSchema = z.object({
  stageId: z.string().regex(/^ext-stage-[a-f0-9-]{8,40}$/, 'Invalid extension stage ID')
});

export const ExtensionIdSchema = z.object({
  extensionId: z.string().min(1).max(128)
});

export const HistoryListSchema = z.object({
  query: z.string().max(500).optional(),
  limit: z.number().int().min(1).max(500).optional(),
  offset: z.number().int().min(0).max(100_000).optional(),
  sinceMs: z.number().int().min(0).optional(),
  domain: z.string().max(255).optional()
});

export const HistoryDeleteBatchSchema = z.object({
  ids: z.array(z.string().min(1).max(128)).max(500)
});

export const BookmarkAddSchema = z.object({
  url: z.string().min(1).max(4096),
  title: z.string().max(500),
  folderId: z.string().max(128).nullable().optional()
});

export const BookmarkUpdateSchema = z.object({
  id: z.string().min(1).max(128),
  title: z.string().max(500).optional(),
  url: z.string().min(1).max(4096).optional(),
  folderId: z.string().max(128).nullable().optional(),
  orderIndex: z.number().int().min(0).max(50_000).optional()
});

export const BookmarkFolderCreateSchema = z.object({
  name: z.string().min(1).max(200),
  parentId: z.string().max(128).nullable().optional()
});

export const BookmarkFolderUpdateSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(200).optional(),
  parentId: z.string().max(128).nullable().optional()
});

export const TabGroupCreateSchema = z.object({
  title: z.string().max(120).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()
});

export const TabGroupUpdateSchema = z.object({
  groupId: z.string().min(1).max(128),
  title: z.string().max(120).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  collapsed: z.boolean().optional()
});

export const TabGroupAssignSchema = z.object({
  tabId: z.string().min(1).max(128),
  groupId: z.string().min(1).max(128).nullable()
});
