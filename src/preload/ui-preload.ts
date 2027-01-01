import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { IPC_CHANNELS } from '@shared/ipc-channels';
import type {
  AgentMode,
  AppSettings,
  ConfirmationResponse,
  DomainPermissionMode,
  McpConfig,
  MemoryCategory,
  ScheduleTriggerType,
  Skill
} from '@shared/types';

function invoke<T = unknown>(channel: string, payload?: unknown): Promise<T> {
  return ipcRenderer.invoke(channel, payload) as Promise<T>;
}

function subscribe<T = unknown>(channel: string, handler: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, data: T) => handler(data);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const lavrayApi = {
  // Tabs & Window
  listTabs: () => invoke(IPC_CHANNELS.TAB_LIST),
  createTab: (opts: { url?: string; activate?: boolean; groupId?: string | null } = {}) =>
    invoke(IPC_CHANNELS.TAB_CREATE, opts),
  closeTab: (tabId: string) => invoke(IPC_CHANNELS.TAB_CLOSE, { tabId }),
  activateTab: (tabId: string) => invoke(IPC_CHANNELS.TAB_ACTIVATE, { tabId }),
  reorderTab: (tabId: string, newIndex: number) => invoke(IPC_CHANNELS.TAB_REORDER, { tabId, newIndex }),
  duplicateTab: (tabId: string) => invoke(IPC_CHANNELS.TAB_DUPLICATE, { tabId }),
  pinTab: (tabId: string) => invoke(IPC_CHANNELS.TAB_PIN, { tabId }),
  muteTab: (tabId: string) => invoke(IPC_CHANNELS.TAB_MUTE, { tabId }),
  renameTab: (tabId: string, customTitle: string | null) =>
    invoke(IPC_CHANNELS.TAB_RENAME, { tabId, customTitle }),
  restoreClosedTab: () => invoke(IPC_CHANNELS.TAB_RESTORE_CLOSED),
  listTabGroups: () => invoke(IPC_CHANNELS.TAB_GROUPS_LIST),
  createTabGroup: (title: string, color?: string) => invoke(IPC_CHANNELS.TAB_GROUP_CREATE, { title, color }),
  updateTabGroup: (groupId: string, patch: { title?: string; color?: string; collapsed?: boolean }) =>
    invoke(IPC_CHANNELS.TAB_GROUP_UPDATE, { groupId, ...patch }),
  assignTabGroup: (tabId: string, groupId: string | null) =>
    invoke(IPC_CHANNELS.TAB_GROUP_ASSIGN, { tabId, groupId }),
  deleteTabGroup: (groupId: string) => invoke(IPC_CHANNELS.TAB_GROUP_DELETE, { groupId }),
  closeTabGroup: (groupId: string) => invoke(IPC_CHANNELS.TAB_GROUP_CLOSE, { groupId }),
  reopenClosedTabGroup: () => invoke(IPC_CHANNELS.TAB_GROUP_REOPEN_CLOSED),
  reorderTabGroup: (groupId: string, newIndex: number) =>
    invoke(IPC_CHANNELS.TAB_GROUP_REORDER, { groupId, newIndex }),
  moveTabToWindow: (tabId: string, targetWindowId?: number) =>
    invoke(IPC_CHANNELS.TAB_MOVE_TO_WINDOW, { tabId, targetWindowId }),
  newPrivateWindow: () => invoke(IPC_CHANNELS.WINDOW_NEW_PRIVATE),
  setLayout: (layout: { topInset: number; leftInset: number; rightInset: number; hideBrowserView: boolean }) =>
    invoke(IPC_CHANNELS.WINDOW_SET_LAYOUT, layout),
  onTabsChanged: (cb: (data: unknown) => void) => subscribe(IPC_CHANNELS.TAB_STATE_CHANGED, cb),

  // Navigation & Browser Controls
  navigate: (tabId: string, input: string) => invoke(IPC_CHANNELS.NAV_GO, { tabId, input }),
  goBack: (tabId: string) => invoke(IPC_CHANNELS.NAV_BACK, { tabId }),
  goForward: (tabId: string) => invoke(IPC_CHANNELS.NAV_FORWARD, { tabId }),
  reload: (tabId: string) => invoke(IPC_CHANNELS.NAV_RELOAD, { tabId }),
  stopLoading: (tabId: string) => invoke(IPC_CHANNELS.NAV_STOP, { tabId }),
  goHome: (tabId: string) => invoke(IPC_CHANNELS.NAV_HOME, { tabId }),
  getSuggestions: (query: string) => invoke(IPC_CHANNELS.NAV_SUGGESTIONS, { query }),
  setZoom: (tabId: string, mode: 'in' | 'out' | 'reset') => invoke(IPC_CHANNELS.BROWSER_ZOOM, { tabId, mode }),
  findInPage: (tabId: string, text: string, forward = true, findNext = false) =>
    invoke(IPC_CHANNELS.BROWSER_FIND, { tabId, text, forward, findNext }),
  stopFindInPage: (tabId: string) => invoke(IPC_CHANNELS.BROWSER_FIND_STOP, { tabId }),
  openDevTools: (tabId: string) => invoke(IPC_CHANNELS.BROWSER_DEVTOOLS, { tabId }),
  printPage: (tabId: string) => invoke(IPC_CHANNELS.BROWSER_PRINT, { tabId }),
  viewPageSource: (tabId: string) => invoke(IPC_CHANNELS.BROWSER_VIEW_SOURCE, { tabId }),
  toggleFullscreen: () => invoke(IPC_CHANNELS.BROWSER_FULLSCREEN),
  extractReaderArticle: (tabId: string) => invoke(IPC_CHANNELS.BROWSER_READER_EXTRACT, { tabId }),
  startDevInspector: (tabId: string) => invoke(IPC_CHANNELS.DEV_INSPECTOR_START, { tabId }),
  stopDevInspector: (tabId: string) => invoke(IPC_CHANNELS.DEV_INSPECTOR_STOP, { tabId }),
  getDevInspectorData: (tabId: string) => invoke(IPC_CHANNELS.DEV_INSPECTOR_GET, { tabId }),
  clearDevInspector: (tabId: string) => invoke(IPC_CHANNELS.DEV_INSPECTOR_CLEAR, { tabId }),
  exportDevInspectorHar: (tabId: string) => invoke(IPC_CHANNELS.DEV_INSPECTOR_HAR, { tabId }),
  inspectDom: (payload: { tabId: string; selector?: string; searchQuery?: string; backendNodeId?: number }) =>
    invoke(IPC_CHANNELS.DEV_INSPECTOR_DOM, payload),
  highlightDomNode: (tabId: string, backendNodeId?: number) =>
    invoke(IPC_CHANNELS.DEV_INSPECTOR_HIGHLIGHT, { tabId, backendNodeId }),
  startDomPicker: (tabId: string) => invoke(IPC_CHANNELS.DEV_INSPECTOR_PICK_START, { tabId }),
  stopDomPicker: (tabId: string) => invoke(IPC_CHANNELS.DEV_INSPECTOR_PICK_STOP, { tabId }),
  onDomNodePicked: (cb: (payload: { tabId: string; node: unknown }) => void) =>
    subscribe(IPC_CHANNELS.DEV_INSPECTOR_PICKED, cb),
  sendDevHttpRequest: (req: {
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
    url: string;
    headers?: Record<string, string>;
    secretHeaderRefs?: Record<string, string>;
    environmentName?: string;
    body?: string;
    timeoutMs?: number;
    maxResponseBytes?: number;
    allowLocalhost?: boolean;
  }) => invoke(IPC_CHANNELS.DEV_HTTP_REQUEST, req),
  getApiWorkbenchState: () => invoke(IPC_CHANNELS.DEV_API_STATE_GET),
  saveApiWorkbenchState: (patch: unknown) => invoke(IPC_CHANNELS.DEV_API_STATE_SAVE, patch),
  setApiSecret: (secretId: string, value: string) => invoke(IPC_CHANNELS.DEV_API_SECRET_SET, { secretId, value }),
  deleteApiSecret: (secretId: string) => invoke(IPC_CHANNELS.DEV_API_SECRET_DELETE, { secretId }),

  // History & Bookmarks
  listHistory: (query = '', opts?: { limit?: number; offset?: number; sinceMs?: number; domain?: string }) =>
    invoke(IPC_CHANNELS.HISTORY_LIST, { query, ...opts }),
  deleteHistory: (id: string) => invoke(IPC_CHANNELS.HISTORY_DELETE, { id }),
  deleteHistoryBatch: (ids: string[]) => invoke(IPC_CHANNELS.HISTORY_DELETE_BATCH, { ids }),
  clearHistory: () => invoke(IPC_CHANNELS.HISTORY_CLEAR),
  clearHistoryRange: (opts: { sinceMs?: number; scope?: 'active' | 'local' | 'account' | 'both' }) =>
    invoke(IPC_CHANNELS.HISTORY_CLEAR_RANGE, opts),
  getTopSites: () => invoke(IPC_CHANNELS.HISTORY_TOP_SITES),
  listLocalSearchHistory: (query = '', limit = 50) =>
    invoke(IPC_CHANNELS.SEARCH_HISTORY_LOCAL_LIST, { query, limit }),
  clearLocalSearchHistory: () => invoke(IPC_CHANNELS.SEARCH_HISTORY_LOCAL_CLEAR),
  listBookmarks: (query = '') => invoke(IPC_CHANNELS.BOOKMARK_LIST, { query }),
  addBookmark: (url: string, title: string, folderId?: string | null) =>
    invoke(IPC_CHANNELS.BOOKMARK_ADD, { url, title, folderId }),
  updateBookmark: (id: string, patch: { title?: string; url?: string; folderId?: string | null; orderIndex?: number }) =>
    invoke(IPC_CHANNELS.BOOKMARK_UPDATE, { id, ...patch }),
  deleteBookmark: (id: string) => invoke(IPC_CHANNELS.BOOKMARK_DELETE, { id }),
  reorderBookmarks: (orderedIds: string[]) => invoke(IPC_CHANNELS.BOOKMARK_REORDER, { orderedIds }),
  createBookmarkFolder: (name: string, parentId?: string | null) =>
    invoke(IPC_CHANNELS.BOOKMARK_FOLDER_CREATE, { name, parentId }),
  updateBookmarkFolder: (id: string, patch: { name?: string; parentId?: string | null }) =>
    invoke(IPC_CHANNELS.BOOKMARK_FOLDER_UPDATE, { id, ...patch }),
  deleteBookmarkFolder: (id: string) => invoke(IPC_CHANNELS.BOOKMARK_FOLDER_DELETE, { id }),
  importBookmarksHtml: () => invoke(IPC_CHANNELS.BOOKMARK_IMPORT_HTML),
  exportBookmarksHtml: () => invoke(IPC_CHANNELS.BOOKMARK_EXPORT_HTML),
  listReadingList: () => invoke(IPC_CHANNELS.READING_LIST_LIST),
  saveReadingListItem: (input: { tabId?: string; url: string; title: string; siteName?: string | null; excerpt?: string | null; progress?: number }) =>
    invoke(IPC_CHANNELS.READING_LIST_SAVE, input),
  updateReadingListStatus: (id: string, patch: { status?: 'unread' | 'reading' | 'read'; progress?: number }) =>
    invoke(IPC_CHANNELS.READING_LIST_UPDATE, { id, ...patch }),
  deleteReadingListItem: (id: string) => invoke(IPC_CHANNELS.READING_LIST_DELETE, { id }),

  // Downloads & AdBlocker
  listDownloads: () => invoke(IPC_CHANNELS.DOWNLOAD_LIST),
  downloadAction: (id: string, action: 'pause' | 'resume' | 'cancel' | 'open' | 'reveal') =>
    invoke(IPC_CHANNELS.DOWNLOAD_ACTION, { id, action }),
  onDownloadUpdated: (cb: (item: unknown) => void) => subscribe(IPC_CHANNELS.DOWNLOAD_UPDATED, cb),
  getAdBlockStats: () => invoke(IPC_CHANNELS.ADBLOCK_STATS),
  toggleAdBlockGlobal: (enabled: boolean) => invoke(IPC_CHANNELS.ADBLOCK_TOGGLE_GLOBAL, { enabled }),
  toggleAdBlockDomain: (domain: string, allow: boolean) =>
    invoke(IPC_CHANNELS.ADBLOCK_TOGGLE_DOMAIN, { domain, allow }),
  toggleAdBlockTempDomain: (domain: string, disabled: boolean) =>
    invoke(IPC_CHANNELS.ADBLOCK_TOGGLE_TEMP_DOMAIN, { domain, disabled }),
  toggleAdBlockCosmetic: (enabled: boolean) => invoke(IPC_CHANNELS.ADBLOCK_TOGGLE_COSMETIC, { enabled }),
  toggleAdBlockCosmeticDomain: (domain: string, disabled: boolean) =>
    invoke(IPC_CHANNELS.ADBLOCK_TOGGLE_COSMETIC_DOMAIN, { domain, disabled }),
  addAdBlockRule: (rule: string) => invoke(IPC_CHANNELS.ADBLOCK_ADD_RULE, { rule }),
  removeAdBlockRule: (rule: string) => invoke(IPC_CHANNELS.ADBLOCK_REMOVE_RULE, { rule }),
  updateAdBlockFilterLists: () => invoke(IPC_CHANNELS.ADBLOCK_UPDATE_LISTS),
  toggleAdBlockFilterList: (listId: string, enabled: boolean) =>
    invoke(IPC_CHANNELS.ADBLOCK_TOGGLE_LIST, { listId, enabled }),
  reportAdBlockBrokenSite: (url: string, reason?: string) =>
    invoke(IPC_CHANNELS.ADBLOCK_REPORT_BROKEN, { url, reason }),
  analyzePageTrust: (tabId: string) =>
    invoke(IPC_CHANNELS.SECURITY_ANALYZE_TRUST, { tabId }),

  // Agent
  listConversations: () => invoke(IPC_CHANNELS.AGENT_LIST_CONVERSATIONS),
  searchConversations: (query?: string, limit = 20, offset = 0) =>
    invoke(IPC_CHANNELS.AGENT_SEARCH_CONVERSATIONS, { query, limit, offset }),
  createConversation: (title?: string) => invoke(IPC_CHANNELS.AGENT_CREATE_CONVERSATION, { title }),
  renameConversation: (conversationId: string, title: string) =>
    invoke(IPC_CHANNELS.AGENT_RENAME_CONVERSATION, { conversationId, title }),
  setConversationMode: (conversationId: string, mode: AgentMode) =>
    invoke(IPC_CHANNELS.AGENT_SET_CONVERSATION_MODE, { conversationId, mode }),
  getMessages: (conversationId: string) => invoke(IPC_CHANNELS.AGENT_GET_MESSAGES, { conversationId }),
  clearConversation: (conversationId: string) =>
    invoke(IPC_CHANNELS.AGENT_CLEAR_CONVERSATION, { conversationId }),
  listAttachments: (conversationId: string) =>
    invoke(IPC_CHANNELS.AGENT_ATTACHMENTS_LIST, { conversationId }),
  pickAttachments: (conversationId: string, kind: 'image' | 'file' | 'folder') =>
    invoke(IPC_CHANNELS.AGENT_ATTACHMENTS_PICK, { conversationId, kind }),
  ingestAttachmentPaths: (conversationId: string, paths: string[]) =>
    invoke(IPC_CHANNELS.AGENT_ATTACHMENTS_INGEST_PATHS, { conversationId, paths }),
  ingestAttachmentBuffer: (
    conversationId: string,
    payload: { name: string; mimeType: string; dataBase64: string }
  ) => invoke(IPC_CHANNELS.AGENT_ATTACHMENTS_INGEST_BUFFER, { conversationId, ...payload }),
  removeAttachment: (conversationId: string, attachmentId: string) =>
    invoke(IPC_CHANNELS.AGENT_ATTACHMENTS_REMOVE, { conversationId, attachmentId }),
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  startAgentRun: (payload: {
    conversationId: string;
    tabId?: string | null;
    goal: string;
    mode: AgentMode;
    selectedText?: string;
    selectedTabIds?: string[];
  }) => invoke(IPC_CHANNELS.AGENT_START_RUN, payload),
  pauseAgentRun: (runId: string) => invoke(IPC_CHANNELS.AGENT_PAUSE_RUN, { runId }),
  resumeAgentRun: (runId: string) => invoke(IPC_CHANNELS.AGENT_RESUME_RUN, { runId }),
  stopAgentRun: (runId: string) => invoke(IPC_CHANNELS.AGENT_STOP_RUN, { runId }),
  takeoverAgentRun: (runId: string) => invoke(IPC_CHANNELS.AGENT_TAKEOVER, { runId }),
  setAgentMode: (runId: string, mode: AgentMode) => invoke(IPC_CHANNELS.AGENT_SET_MODE, { runId, mode }),
  listRuns: () => invoke(IPC_CHANNELS.AGENT_LIST_RUNS),
  getRun: (runId: string) => invoke(IPC_CHANNELS.AGENT_GET_RUN, { runId }),
  readScreenshotDataUrl: (filePath: string) => invoke(IPC_CHANNELS.AGENT_READ_SCREENSHOT, { filePath }),
  respondConfirmation: (response: ConfirmationResponse) =>
    invoke(IPC_CHANNELS.AGENT_CONFIRMATION_RESPOND, response),
  resumeHitl: (runId: string) => invoke(IPC_CHANNELS.AGENT_HITL_RESUME, { runId }),
  onAgentEvent: (cb: (event: unknown) => void) => subscribe(IPC_CHANNELS.AGENT_RUN_EVENT, cb),
  onConfirmationRequest: (cb: (req: unknown) => void) =>
    subscribe(IPC_CHANNELS.AGENT_CONFIRMATION_REQUEST, cb),
  onHitlPause: (cb: (pause: unknown) => void) => subscribe(IPC_CHANNELS.AGENT_HITL_PAUSE, cb),

  // Safety & Audit
  triggerKillSwitch: () => invoke(IPC_CHANNELS.KILL_SWITCH_TRIGGER),
  listDomainRules: () => invoke(IPC_CHANNELS.DOMAIN_RULES_LIST),
  setDomainRule: (domain: string, mode: DomainPermissionMode, expiresAt?: number | null) =>
    invoke(IPC_CHANNELS.DOMAIN_RULES_SET, { domain, mode, expiresAt }),
  deleteDomainRule: (id: string) => invoke(IPC_CHANNELS.DOMAIN_RULES_DELETE, { id }),
  listAuditEvents: (query = '', category?: string) => invoke(IPC_CHANNELS.AUDIT_LIST, { query, category }),
  deleteAuditEvents: (id?: string) => invoke(IPC_CHANNELS.AUDIT_DELETE, { id }),
  exportAuditEvents: () => invoke(IPC_CHANNELS.AUDIT_EXPORT),

  // Skills, Memory, Extraction, Scheduler
  listSkills: () => invoke(IPC_CHANNELS.SKILL_LIST),
  recordSkillFromRun: (runId: string, name?: string, description?: string) =>
    invoke(IPC_CHANNELS.SKILL_RECORD_FROM_RUN, { runId, name, description }),
  saveSkill: (skill: Skill) => invoke(IPC_CHANNELS.SKILL_SAVE, { skill }),
  deleteSkill: (id: string) => invoke(IPC_CHANNELS.SKILL_DELETE, { id }),
  duplicateSkill: (id: string) => invoke(IPC_CHANNELS.SKILL_DUPLICATE, { id }),
  runSkill: (skillId: string, params: Record<string, unknown>, tabId?: string | null) =>
    invoke(IPC_CHANNELS.SKILL_RUN, { skillId, params, tabId }),
  importSkill: (json: string) => invoke(IPC_CHANNELS.SKILL_IMPORT, { json }),
  exportSkill: (skillId: string) => invoke(IPC_CHANNELS.SKILL_EXPORT, { skillId }),
  listSkillExecutions: (skillId: string) => invoke(IPC_CHANNELS.SKILL_EXECUTIONS, { skillId }),

  listMemory: (category?: MemoryCategory) => invoke(IPC_CHANNELS.MEMORY_LIST, { category }),
  searchMemory: (query: string) => invoke(IPC_CHANNELS.MEMORY_SEARCH, { query }),
  saveMemory: (item: {
    id?: string;
    category: MemoryCategory;
    domain?: string | null;
    title: string;
    content: string;
    confidence?: number;
  }) => invoke(IPC_CHANNELS.MEMORY_SAVE, item),
  deleteMemory: (id: string) => invoke(IPC_CHANNELS.MEMORY_DELETE, { id }),
  clearMemory: () => invoke(IPC_CHANNELS.MEMORY_CLEAR),
  exportMemory: () => invoke(IPC_CHANNELS.MEMORY_EXPORT),

  extractStructured: (tabId: string, schemaJson: string, instructions: string) =>
    invoke(IPC_CHANNELS.EXTRACT_STRUCTURED, { tabId, schemaJson, instructions }),
  exportCsv: (records: Array<Record<string, unknown>>) =>
    invoke(IPC_CHANNELS.EXTRACT_EXPORT_CSV, { records }),

  listScheduledJobs: () => invoke(IPC_CHANNELS.SCHEDULER_LIST),
  saveScheduledJob: (job: {
    id?: string;
    name: string;
    skillId: string;
    triggerType: ScheduleTriggerType;
    cronExpression?: string | null;
    runAt?: number | null;
    timezone?: string;
    maxBudgetUsd?: number;
    allowedDomains?: string[];
  }) => invoke(IPC_CHANNELS.SCHEDULER_SAVE, job),
  deleteScheduledJob: (id: string) => invoke(IPC_CHANNELS.SCHEDULER_DELETE, { id }),
  toggleScheduledJob: (id: string, patch: { enabled?: boolean; paused?: boolean }) =>
    invoke(IPC_CHANNELS.SCHEDULER_TOGGLE, { id, ...patch }),
  runScheduledJobNow: (id: string) => invoke(IPC_CHANNELS.SCHEDULER_RUN_NOW, { id }),

  // Stats, MCP, Settings
  getStatsSummary: () => invoke(IPC_CHANNELS.STATS_SUMMARY),
  getMcpStatus: () => invoke(IPC_CHANNELS.MCP_STATUS),
  configureMcp: (patch: Partial<McpConfig>) => invoke(IPC_CHANNELS.MCP_CONFIGURE, patch),
  rotateMcpToken: () => invoke(IPC_CHANNELS.MCP_ROTATE_TOKEN),
  getMcpToken: () => invoke(IPC_CHANNELS.MCP_GET_TOKEN),
  getMcpClientConfigs: (opts?: { slimMode?: boolean; includeToken?: boolean }) =>
    invoke(IPC_CHANNELS.MCP_CLIENT_CONFIGS, opts ?? {}),
  fastFetch: (url: string, opts?: { skipCache?: boolean; timeoutMs?: number }) =>
    invoke(IPC_CHANNELS.FAST_FETCH, { url, ...opts }),
  fastFetchPrefetch: (url: string) => invoke(IPC_CHANNELS.FAST_FETCH_PREFETCH, { url }),

  getSettings: () => invoke<AppSettings>(IPC_CHANNELS.SETTINGS_GET),
  updateSettings: (patch: Partial<AppSettings>) => invoke<AppSettings>(IPC_CHANNELS.SETTINGS_UPDATE, patch),
  onSettingsChanged: (cb: (settings: AppSettings) => void) => subscribe(IPC_CHANNELS.SETTINGS_CHANGED, cb),
  pickSearchBackgroundImage: () => invoke(IPC_CHANNELS.SEARCH_BG_PICK),
  applyStagedSearchBackground: (payload: {
    stageId: string;
    position?: 'cover' | 'contain' | 'center';
    dimming?: number;
    blurPx?: number;
    enabled?: boolean;
  }) => invoke<AppSettings>(IPC_CHANNELS.SEARCH_BG_APPLY, payload),
  discardStagedSearchBackground: (stageId: string) =>
    invoke(IPC_CHANNELS.SEARCH_BG_DISCARD_STAGE, { stageId }),
  updateSearchBackgroundOptions: (patch: {
    enabled?: boolean;
    position?: 'cover' | 'contain' | 'center';
    dimming?: number;
    blurPx?: number;
  }) => invoke<AppSettings>(IPC_CHANNELS.SEARCH_BG_UPDATE_OPTIONS, patch),
  resetSearchBackground: () => invoke<AppSettings>(IPC_CHANNELS.SEARCH_BG_RESET),
  setApiKey: (
    provider: 'gemini' | 'claude' | 'codex' | 'self_hosted' | 'custom_openai_compatible' | 'brave_search',
    apiKey: string
  ) => invoke(IPC_CHANNELS.SETTINGS_SET_API_KEY, { provider, apiKey }),
  clearExternalKey: (provider: 'claude' | 'codex' | 'gemini' | 'self_hosted') =>
    invoke(IPC_CHANNELS.SETTINGS_CLEAR_EXTERNAL_KEY, { provider }),
  getExternalKeyStatus: () => invoke(IPC_CHANNELS.SETTINGS_EXTERNAL_KEYS_STATUS),
  clearApiKey: () => invoke(IPC_CHANNELS.SETTINGS_CLEAR_API_KEY),
  getProviderStatus: () => invoke(IPC_CHANNELS.SETTINGS_PROVIDER_STATUS),
  testProvider: (model?: string) => invoke(IPC_CHANNELS.SETTINGS_TEST_PROVIDER, { model }),
  discoverSelfHostedModels: () => invoke(IPC_CHANNELS.SETTINGS_DISCOVER_MODELS),

  // Advanced Intelligence
  listInterruptedRuns: () => invoke(IPC_CHANNELS.AGENT_LIST_INTERRUPTED),
  resumeCheckpoint: (runId: string) => invoke(IPC_CHANNELS.AGENT_RESUME_CHECKPOINT, { runId }),
  runResearch: (query: string, tabIds?: string[]) => invoke(IPC_CHANNELS.RESEARCH_RUN, { query, tabIds }),
  listResearchReports: () => invoke(IPC_CHANNELS.RESEARCH_LIST),
  exportResearchMarkdown: (reportId: string) => invoke(IPC_CHANNELS.RESEARCH_EXPORT_MD, { reportId }),
  understandPage: (tabId: string, question: string) => invoke(IPC_CHANNELS.PAGE_UNDERSTAND, { tabId, question }),
  semanticSearchPage: (tabId: string, query: string) =>
    invoke(IPC_CHANNELS.PAGE_SEMANTIC_SEARCH, { tabId, query }),
  checkPageChanges: (tabId: string) => invoke(IPC_CHANNELS.PAGE_CHECK_CHANGES, { tabId }),
  analyzeCrossTabs: (tabIds?: string[]) => invoke(IPC_CHANNELS.CROSSTAB_ANALYZE, { tabIds }),
  compareCrossTabs: (criteria: string, tabIds?: string[]) =>
    invoke(IPC_CHANNELS.CROSSTAB_COMPARE, { criteria, tabIds }),
  testSkill: (skillId: string, params: Record<string, unknown>, tabId?: string | null) =>
    invoke(IPC_CHANNELS.SKILL_TEST, { skillId, params, tabId }),
  checkProactiveSuggestions: (tabId?: string | null) => invoke(IPC_CHANNELS.PROACTIVE_CHECK, { tabId }),

  // LAVRAY Search & Cloud
  executeSearch: (payload: {
    query: string;
    mode?: string;
    filters?: Record<string, unknown>;
    selectedTabIds?: string[];
  }) => invoke(IPC_CHANNELS.SEARCH_EXECUTE, payload),
  openSearchGroup: (title: string, urls: string[]) =>
    invoke(IPC_CHANNELS.SEARCH_OPEN_GROUP, { title, urls }),
  saveSearchToResearch: (
    query: string,
    sources: Array<{ url: string; title: string; snippet?: string }>
  ) => invoke(IPC_CHANNELS.SEARCH_SAVE_TO_RESEARCH, { query, sources }),
  listSearchHistory: () => invoke(IPC_CHANNELS.SEARCH_HISTORY_LIST),
  clearSearchHistory: () => invoke(IPC_CHANNELS.SEARCH_HISTORY_CLEAR),
  getIndexStats: () => invoke(IPC_CHANNELS.INDEX_STATS),
  crawlIndexSeeds: (config: {
    seedUrls: string[];
    allowedDomains: string[];
    maxDepth?: number;
    maxPages?: number;
  }) => invoke(IPC_CHANNELS.INDEX_CRAWL, config),
  getCloudStatus: () => invoke(IPC_CHANNELS.CLOUD_STATUS),
  cloudRegister: (payload: { email: string; password: string; displayName?: string }) =>
    invoke(IPC_CHANNELS.CLOUD_REGISTER, payload),
  cloudLogin: (payload: { email: string; password: string }) =>
    invoke(IPC_CHANNELS.CLOUD_LOGIN, payload),
  getCloudOAuthProviders: () => invoke(IPC_CHANNELS.CLOUD_OAUTH_PROVIDERS),
  cloudOAuthLogin: (provider: 'google' | 'microsoft' | 'github') =>
    invoke(IPC_CHANNELS.CLOUD_OAUTH_LOGIN, { provider }),
  cloudLogout: () => invoke(IPC_CHANNELS.CLOUD_LOGOUT),
  updateCloudConsent: (patch: Record<string, boolean>) =>
    invoke(IPC_CHANNELS.CLOUD_UPDATE_CONSENT, patch),
  syncCloudNow: () => invoke(IPC_CHANNELS.CLOUD_SYNC_NOW),
  exportCloudData: () => invoke(IPC_CHANNELS.CLOUD_EXPORT_DATA),
  deleteCloudAccount: () => invoke(IPC_CHANNELS.CLOUD_DELETE_ACCOUNT_DATA),
  listCloudNotes: () => invoke(IPC_CHANNELS.CLOUD_NOTES_LIST),
  saveCloudNote: (note: { title: string; content: string; sourceUrl?: string | null; tags?: string[] }) =>
    invoke(IPC_CHANNELS.CLOUD_NOTES_SAVE, note),
  updateCloudProfile: (patch: { displayName?: string; avatarUrl?: string | null }) =>
    invoke(IPC_CHANNELS.CLOUD_UPDATE_PROFILE, patch),
  requestEmailVerification: () => invoke(IPC_CHANNELS.CLOUD_REQUEST_VERIFICATION),
  verifyCloudEmail: (token: string) => invoke(IPC_CHANNELS.CLOUD_VERIFY_EMAIL, token),
  forgotCloudPassword: (email: string) => invoke(IPC_CHANNELS.CLOUD_FORGOT_PASSWORD, email),
  resetCloudPassword: (payload: { token: string; newPassword: string }) =>
    invoke(IPC_CHANNELS.CLOUD_RESET_PASSWORD, payload),
  changeCloudPassword: (payload: { currentPassword: string; newPassword: string }) =>
    invoke(IPC_CHANNELS.CLOUD_CHANGE_PASSWORD, payload),
  listCloudDevices: () => invoke(IPC_CHANNELS.CLOUD_LIST_DEVICES),
  revokeCloudDevice: (deviceId: string) => invoke(IPC_CHANNELS.CLOUD_REVOKE_DEVICE, deviceId),
  revokeOtherCloudSessions: () => invoke(IPC_CHANNELS.CLOUD_REVOKE_OTHER_SESSIONS),
  setupCloudE2ee: (customRecoveryKey?: string) => invoke(IPC_CHANNELS.CLOUD_SETUP_E2EE, customRecoveryKey),
  unlockCloudE2ee: (recoveryKey: string) => invoke(IPC_CHANNELS.CLOUD_UNLOCK_E2EE, recoveryKey),
  transcribeVoice: (audioBase64: string, mimeType: string) =>
    invoke(IPC_CHANNELS.VOICE_TRANSCRIBE, { audioBase64, mimeType }),

  // VPN & Tunnel Security
  getVpnStatus: () => invoke(IPC_CHANNELS.VPN_STATUS),
  listVpnServers: () => invoke(IPC_CHANNELS.VPN_LIST_SERVERS),
  importWireGuardConfig: (payload: {
    configText: string;
    name?: string;
    country?: string;
    countryCode?: string;
    city?: string;
  }) => invoke(IPC_CHANNELS.VPN_IMPORT_WIREGUARD_CONFIG, payload),
  pickWireGuardConfigFile: () => invoke(IPC_CHANNELS.VPN_PICK_WIREGUARD_FILE),
  addMacOsVpnService: (payload: { serviceName: string; country?: string; city?: string }) =>
    invoke(IPC_CHANNELS.VPN_ADD_MACOS_SYSTEM_SERVICE, payload),
  removeVpnServer: (serverId: string) => invoke(IPC_CHANNELS.VPN_REMOVE_SERVER, { serverId }),
  toggleVpnFavorite: (serverId: string, favorite: boolean) =>
    invoke(IPC_CHANNELS.VPN_TOGGLE_FAVORITE, { serverId, favorite }),
  connectVpn: (opts?: { serverId?: string; useFastest?: boolean }) => invoke(IPC_CHANNELS.VPN_CONNECT, opts ?? {}),
  disconnectVpn: () => invoke(IPC_CHANNELS.VPN_DISCONNECT),
  reconnectVpn: () => invoke(IPC_CHANNELS.VPN_RECONNECT),
  measureVpnLatencies: () => invoke(IPC_CHANNELS.VPN_MEASURE_LATENCY),
  updateVpnSettings: (patch: Record<string, unknown>) => invoke(IPC_CHANNELS.VPN_UPDATE_SETTINGS, patch),
  runVpnLeakAudit: (checkPublicIp = false) => invoke(IPC_CHANNELS.VPN_RUN_LEAK_AUDIT, { checkPublicIp }),
  recoverVpnNetwork: () => invoke(IPC_CHANNELS.VPN_RECOVER_NETWORK),
  generateVpnKeyPair: (rotate = false) => invoke(IPC_CHANNELS.VPN_GENERATE_KEYPAIR, { rotate }),
  refreshCloudVpnServers: () => invoke(IPC_CHANNELS.VPN_CLOUD_REFRESH_SERVERS),
  registerCloudVpnDevice: (cloudServerId: string) =>
    invoke(IPC_CHANNELS.VPN_CLOUD_REGISTER_DEVICE, { cloudServerId }),
  revokeCloudVpnDevice: (cloudServerId: string) =>
    invoke(IPC_CHANNELS.VPN_CLOUD_REVOKE_DEVICE, { cloudServerId }),
  exportVpnProfile: (serverId: string) => invoke(IPC_CHANNELS.VPN_EXPORT_PROFILE, { serverId }),
  trustCurrentVpnNetwork: () => invoke(IPC_CHANNELS.VPN_TRUST_CURRENT_NETWORK),
  listDedicatedVpnIps: () => invoke(IPC_CHANNELS.VPN_CLOUD_LIST_DEDICATED_IPS),
  claimDedicatedVpnIp: (dedicatedIpId: string) =>
    invoke(IPC_CHANNELS.VPN_CLOUD_CLAIM_DEDICATED_IP, { dedicatedIpId }),
  releaseDedicatedVpnIp: (dedicatedIpId: string) =>
    invoke(IPC_CHANNELS.VPN_CLOUD_RELEASE_DEDICATED_IP, { dedicatedIpId }),
  connectMultiHopVpn: (entryServerId: string, exitServerId: string) =>
    invoke(IPC_CHANNELS.VPN_CONNECT_MULTIHOP, { entryServerId, exitServerId }),
  onVpnStatusChanged: (cb: (status: unknown) => void) => subscribe(IPC_CHANNELS.VPN_STATE_CHANGED, cb),

  // Profile Context, Migration, Synced Tabs & Extensions
  getProfileContext: () => invoke(IPC_CHANNELS.PROFILE_CONTEXT_GET),
  onProfileContextChanged: (cb: (ctx: unknown) => void) => subscribe(IPC_CHANNELS.PROFILE_CONTEXT_CHANGED, cb),
  checkPendingMigration: () => invoke(IPC_CHANNELS.PROFILE_MIGRATION_CHECK),
  executeMigration: (selection: {
    history: boolean;
    searchHistory: boolean;
    openTabs: boolean;
    bookmarks: boolean;
    tabGroups: boolean;
    closedTabs: boolean;
  }) => invoke(IPC_CHANNELS.PROFILE_MIGRATION_EXECUTE, selection),
  dismissMigration: (permanently = false) => invoke(IPC_CHANNELS.PROFILE_MIGRATION_DISMISS, { permanently }),
  listSyncedDeviceTabs: () => invoke(IPC_CHANNELS.CLOUD_SYNCED_TABS_LIST),

  listExtensions: () => invoke(IPC_CHANNELS.EXTENSIONS_LIST),
  pickUnpackedExtension: () => invoke(IPC_CHANNELS.EXTENSION_PICK_UNPACKED),
  pickExtensionPackage: () => invoke(IPC_CHANNELS.EXTENSION_PICK_PACKAGE),
  confirmExtensionInstall: (stageId: string) => invoke(IPC_CHANNELS.EXTENSION_INSTALL_CONFIRM, { stageId }),
  discardExtensionStage: (stageId: string) => invoke(IPC_CHANNELS.EXTENSION_DISCARD_STAGE, { stageId }),
  setExtensionEnabled: (extensionId: string, enabled: boolean) =>
    invoke(IPC_CHANNELS.EXTENSION_SET_ENABLED, { extensionId, enabled }),
  removeExtension: (extensionId: string) => invoke(IPC_CHANNELS.EXTENSION_REMOVE, { extensionId }),
  reloadExtension: (extensionId: string) => invoke(IPC_CHANNELS.EXTENSION_RELOAD, { extensionId }),
  openExtensionPopup: (extensionId: string) => invoke(IPC_CHANNELS.EXTENSION_OPEN_POPUP, { extensionId }),

  // Page selection / context menu actions
  onContentSelection: (cb: (data: { tabId: string; text: string; x: number; y: number }) => void) =>
    subscribe(IPC_CHANNELS.CONTENT_SELECTION, cb),
  onContentContextAction: (
    cb: (data: { action: string; tabId: string; url: string; selectedText?: string }) => void
  ) => subscribe(IPC_CHANNELS.CONTENT_CONTEXT_ACTION, cb)
};

contextBridge.exposeInMainWorld('lavray', lavrayApi);
