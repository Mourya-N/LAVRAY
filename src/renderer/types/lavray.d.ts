import type {
  AdBlockStats,
  AgentAttachment,
  AgentConversation,
  AgentMessage,
  AgentMode,
  AgentRun,
  AppSettings,
  AttachmentIngestReport,
  LavrayIndexStats,
  AuditEvent,
  BookmarkEntry,
  BookmarkFolder,
  CloudConnectionStatus,
  CloudConsentSettings,
  CloudNoteRecord,
  CloudOAuthProvider,
  CloudOAuthProviderInfo,
  CloudSearchHistoryRecord,
  ConfirmationRequest,
  ConfirmationResponse,
  ConversationSearchResult,
  CostSummary,
  CrawlCheckpoint,
  CrawlSeedConfig,
  CrossTabAnalysis,
  DomainPermissionMode,
  DomainRule,
  DownloadItem,
  ExtractionResult,
  HistoryEntry,
  HitlPauseState,
  McpConfig,
  McpServerStatus,
  MemoryCategory,
  MemoryItem,
  OmniboxSuggestion,
  PageChangeResult,
  ProactiveSuggestion,
  ProviderStatusInfo,
  ProviderTestResult,
  ReaderArticle,
  ResearchReport,
  ScheduledJob,
  ScheduleTriggerType,
  SearchFilterOptions,
  SearchMode,
  SearchResponse,
  SelfHostedRuntimeStatus,
  Skill,
  SkillExecution,
  TabGroup,
  TabInfo,
  TaskCheckpoint
} from '@shared/types';

export interface LavrayBridge {
  listTabs: () => Promise<{ tabs: TabInfo[]; activeTabId: string | null; groups: TabGroup[]; isPrivate: boolean }>;
  createTab: (opts?: { url?: string; activate?: boolean; groupId?: string | null }) => Promise<TabInfo>;
  closeTab: (tabId: string) => Promise<boolean>;
  activateTab: (tabId: string) => Promise<boolean>;
  reorderTab: (tabId: string, newIndex: number) => Promise<boolean>;
  duplicateTab: (tabId: string) => Promise<TabInfo | null>;
  pinTab: (tabId: string) => Promise<TabInfo | null>;
  muteTab: (tabId: string) => Promise<TabInfo | null>;
  renameTab: (tabId: string, customTitle: string | null) => Promise<TabInfo | null>;
  restoreClosedTab: () => Promise<TabInfo | null>;
  listTabGroups: () => Promise<TabGroup[]>;
  createTabGroup: (title: string, color?: string) => Promise<TabGroup>;
  updateTabGroup: (groupId: string, patch: { title?: string; color?: string; collapsed?: boolean }) => Promise<TabGroup | null>;
  assignTabGroup: (tabId: string, groupId: string | null) => Promise<boolean>;
  deleteTabGroup: (groupId: string) => Promise<boolean>;
  closeTabGroup: (groupId: string) => Promise<boolean>;
  reopenClosedTabGroup: () => Promise<TabGroup | null>;
  reorderTabGroup: (groupId: string, newIndex: number) => Promise<TabGroup[]>;
  moveTabToWindow: (tabId: string, targetWindowId?: number) => Promise<boolean>;
  newPrivateWindow: () => Promise<{ windowId: number }>;
  setLayout: (layout: { topInset: number; leftInset: number; rightInset: number; hideBrowserView: boolean }) => Promise<boolean>;
  onTabsChanged: (cb: (data: { tabs: TabInfo[]; activeTabId: string | null; groups: TabGroup[] }) => void) => () => void;

  navigate: (tabId: string, input: string) => Promise<string>;
  goBack: (tabId: string) => Promise<boolean>;
  goForward: (tabId: string) => Promise<boolean>;
  reload: (tabId: string) => Promise<void>;
  stopLoading: (tabId: string) => Promise<void>;
  goHome: (tabId: string) => Promise<string>;
  getSuggestions: (query: string) => Promise<OmniboxSuggestion[]>;
  setZoom: (tabId: string, mode: 'in' | 'out' | 'reset') => Promise<number>;
  findInPage: (tabId: string, text: string, forward?: boolean, findNext?: boolean) => Promise<void>;
  stopFindInPage: (tabId: string) => Promise<void>;
  openDevTools: (tabId: string) => Promise<void>;
  printPage: (tabId: string) => Promise<void>;
  viewPageSource: (tabId: string) => Promise<TabInfo | null>;
  toggleFullscreen: () => Promise<boolean>;
  extractReaderArticle: (tabId: string) => Promise<ReaderArticle | null>;
  startDevInspector: (tabId: string) => Promise<{ started: boolean }>;
  stopDevInspector: (tabId: string) => Promise<{ stopped: boolean }>;
  getDevInspectorData: (tabId: string) => Promise<{
    network: Array<{
      requestId: string;
      method: string;
      url: string;
      resourceType: string;
      status: number | null;
      statusText: string;
      mimeType: string;
      requestHeaders: Record<string, string>;
      responseHeaders: Record<string, string>;
      durationMs: number | null;
      failed: boolean;
      errorText?: string;
      timestamp: number;
    }>;
    console: Array<{
      level: 'log' | 'info' | 'warn' | 'error' | 'debug';
      text: string;
      sourceUrl?: string;
      lineNumber?: number;
      stackTrace?: string;
      timestamp: number;
    }>;
  }>;
  clearDevInspector: (tabId: string) => Promise<{ cleared: boolean }>;
  exportDevInspectorHar: (tabId: string) => Promise<Record<string, unknown>>;
  inspectDom: (payload: { tabId: string; selector?: string; searchQuery?: string; backendNodeId?: number }) => Promise<{
    node?: {
      backendNodeId: number;
      tag: string;
      id: string;
      classes: string[];
      attributes: Record<string, string>;
      childCount: number;
      cssSelector: string;
      xpath: string;
      outerHtml: string;
      boxModel: { width: number; height: number; content: number[]; padding: number[]; margin: number[] } | null;
      computedStyles: Record<string, string>;
      accessibility: { role?: string; name?: string } | null;
    };
    matches?: Array<{ backendNodeId: number; tag: string; id: string; classes: string[] }>;
  }>;
  highlightDomNode: (tabId: string, backendNodeId?: number) => Promise<{ ok: boolean }>;
  startDomPicker: (tabId: string) => Promise<{ picking: boolean }>;
  stopDomPicker: (tabId: string) => Promise<{ picking: boolean }>;
  onDomNodePicked: (
    cb: (payload: {
      tabId: string;
      node: {
        backendNodeId: number;
        tag: string;
        id: string;
        classes: string[];
        attributes: Record<string, string>;
        childCount: number;
        cssSelector: string;
        xpath: string;
        outerHtml: string;
        boxModel: { width: number; height: number; content: number[]; padding: number[]; margin: number[] } | null;
        computedStyles: Record<string, string>;
        accessibility: { role?: string; name?: string } | null;
      };
    }) => void
  ) => () => void;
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
  }) => Promise<{
    ok: boolean;
    status: number;
    statusText: string;
    finalUrl: string;
    redirectCount: number;
    durationMs: number;
    sizeBytes: number;
    headers: Record<string, string>;
    body: string;
    truncated: boolean;
  }>;
  getApiWorkbenchState: () => Promise<{
    collections: Array<{
      id: string;
      name: string;
      requests: Array<{
        id: string;
        name: string;
        description?: string;
        method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
        url: string;
        headers: Record<string, string>;
        body?: string;
        authPreset?: 'none' | 'bearer' | 'basic';
        secretRefId?: string;
        updatedAt: number;
      }>;
    }>;
    environments: Record<string, Record<string, string>>;
    history: Array<{
      id: string;
      method: string;
      url: string;
      status: number;
      durationMs: number;
      sizeBytes: number;
      timestamp: number;
    }>;
    secretIds: string[];
  }>;
  saveApiWorkbenchState: (patch: {
    collections?: unknown[];
    environments?: Record<string, Record<string, string>>;
    history?: unknown[];
  }) => Promise<unknown>;
  setApiSecret: (secretId: string, value: string) => Promise<{ secretIds: string[] }>;
  deleteApiSecret: (secretId: string) => Promise<{ secretIds: string[] }>;

  listHistory: (
    query?: string,
    opts?: { limit?: number; offset?: number; sinceMs?: number; domain?: string }
  ) => Promise<HistoryEntry[]>;
  deleteHistory: (id: string) => Promise<boolean>;
  deleteHistoryBatch: (ids: string[]) => Promise<boolean>;
  clearHistory: () => Promise<string[]>;
  clearHistoryRange: (opts: { sinceMs?: number; scope?: 'active' | 'local' | 'account' | 'both' }) => Promise<boolean>;
  getTopSites: () => Promise<HistoryEntry[]>;
  listLocalSearchHistory: (query?: string, limit?: number) => Promise<import('@shared/types').LocalSearchHistoryEntry[]>;
  clearLocalSearchHistory: () => Promise<string[]>;
  listBookmarks: (query?: string) => Promise<{ bookmarks: BookmarkEntry[]; folders: BookmarkFolder[] }>;
  addBookmark: (url: string, title: string, folderId?: string | null) => Promise<BookmarkEntry>;
  updateBookmark: (
    id: string,
    patch: { title?: string; url?: string; folderId?: string | null; orderIndex?: number }
  ) => Promise<BookmarkEntry | null>;
  deleteBookmark: (id: string) => Promise<void>;
  reorderBookmarks: (orderedIds: string[]) => Promise<boolean>;
  createBookmarkFolder: (name: string, parentId?: string | null) => Promise<BookmarkFolder>;
  updateBookmarkFolder: (
    id: string,
    patch: { name?: string; parentId?: string | null }
  ) => Promise<BookmarkFolder | null>;
  deleteBookmarkFolder: (id: string) => Promise<boolean>;
  importBookmarksHtml: () => Promise<{ imported: number }>;
  exportBookmarksHtml: () => Promise<{ exported: boolean; count: number; filePath?: string }>;
  listReadingList: () => Promise<import('@shared/types').ReadingListItem[]>;
  saveReadingListItem: (input: { tabId?: string; url: string; title: string; siteName?: string | null; excerpt?: string | null; progress?: number }) => Promise<import('@shared/types').ReadingListItem>;
  updateReadingListStatus: (id: string, patch: { status?: 'unread' | 'reading' | 'read'; progress?: number }) => Promise<void>;
  deleteReadingListItem: (id: string) => Promise<void>;

  listDownloads: () => Promise<DownloadItem[]>;
  downloadAction: (id: string, action: 'pause' | 'resume' | 'cancel' | 'open' | 'reveal') => Promise<boolean>;
  onDownloadUpdated: (cb: (item: DownloadItem) => void) => () => void;
  getAdBlockStats: () => Promise<AdBlockStats>;
  toggleAdBlockGlobal: (enabled: boolean) => Promise<AdBlockStats>;
  toggleAdBlockDomain: (domain: string, allow: boolean) => Promise<AdBlockStats>;
  toggleAdBlockTempDomain: (domain: string, disabled: boolean) => Promise<AdBlockStats>;
  toggleAdBlockCosmetic: (enabled: boolean) => Promise<AdBlockStats>;
  toggleAdBlockCosmeticDomain: (domain: string, disabled: boolean) => Promise<AdBlockStats>;
  addAdBlockRule: (rule: string) => Promise<{ added: boolean; stats: AdBlockStats }>;
  removeAdBlockRule: (rule: string) => Promise<AdBlockStats>;
  updateAdBlockFilterLists: () => Promise<AdBlockStats>;
  toggleAdBlockFilterList: (listId: string, enabled: boolean) => Promise<AdBlockStats>;
  reportAdBlockBrokenSite: (url: string, reason?: string) => Promise<AdBlockStats>;
  analyzePageTrust: (tabId: string) => Promise<{
    url: string;
    hostname: string;
    level: 'trusted' | 'caution' | 'warning';
    signals: Array<{ id: string; severity: 'info' | 'caution' | 'warning'; title: string; detail: string }>;
    checkedAt: number;
    deterministicOnly: true;
  }>;

  listConversations: () => Promise<AgentConversation[]>;
  searchConversations: (query?: string, limit?: number, offset?: number) => Promise<ConversationSearchResult>;
  createConversation: (title?: string) => Promise<AgentConversation>;
  renameConversation: (conversationId: string, title: string) => Promise<AgentConversation | null>;
  setConversationMode: (conversationId: string, mode: AgentMode) => Promise<boolean>;
  getMessages: (conversationId: string) => Promise<AgentMessage[]>;
  clearConversation: (conversationId: string) => Promise<void>;
  listAttachments: (conversationId: string) => Promise<AgentAttachment[]>;
  pickAttachments: (conversationId: string, kind: 'image' | 'file' | 'folder') => Promise<AttachmentIngestReport>;
  ingestAttachmentPaths: (conversationId: string, paths: string[]) => Promise<AttachmentIngestReport>;
  ingestAttachmentBuffer: (
    conversationId: string,
    payload: { name: string; mimeType: string; dataBase64: string }
  ) => Promise<AttachmentIngestReport>;
  removeAttachment: (conversationId: string, attachmentId: string) => Promise<boolean>;
  getPathForFile: (file: File) => string;
  startAgentRun: (payload: {
    conversationId: string;
    tabId?: string | null;
    goal: string;
    mode: AgentMode;
    selectedText?: string;
    selectedTabIds?: string[];
  }) => Promise<AgentRun>;
  pauseAgentRun: (runId: string) => Promise<boolean>;
  resumeAgentRun: (runId: string) => Promise<boolean>;
  stopAgentRun: (runId: string) => Promise<boolean>;
  takeoverAgentRun: (runId: string) => Promise<boolean>;
  setAgentMode: (runId: string, mode: AgentMode) => Promise<boolean>;
  listRuns: () => Promise<AgentRun[]>;
  getRun: (runId: string) => Promise<AgentRun | null>;
  readScreenshotDataUrl: (filePath: string) => Promise<string | null>;
  respondConfirmation: (response: ConfirmationResponse) => Promise<boolean>;
  resumeHitl: (runId: string) => Promise<boolean>;
  onAgentEvent: (cb: (event: any) => void) => () => void;
  onConfirmationRequest: (cb: (req: ConfirmationRequest) => void) => () => void;
  onHitlPause: (cb: (pause: HitlPauseState) => void) => () => void;

  triggerKillSwitch: () => Promise<boolean>;
  listDomainRules: () => Promise<DomainRule[]>;
  setDomainRule: (domain: string, mode: DomainPermissionMode, expiresAt?: number | null) => Promise<DomainRule>;
  deleteDomainRule: (id: string) => Promise<void>;
  listAuditEvents: (query?: string, category?: string) => Promise<AuditEvent[]>;
  deleteAuditEvents: (id?: string) => Promise<void>;
  exportAuditEvents: () => Promise<string>;

  listSkills: () => Promise<Skill[]>;
  recordSkillFromRun: (runId: string, name?: string, description?: string) => Promise<Skill>;
  saveSkill: (skill: Skill) => Promise<Skill>;
  deleteSkill: (id: string) => Promise<void>;
  duplicateSkill: (id: string) => Promise<Skill>;
  runSkill: (skillId: string, params: Record<string, unknown>, tabId?: string | null) => Promise<SkillExecution>;
  importSkill: (json: string) => Promise<Skill>;
  exportSkill: (skillId: string) => Promise<string>;
  listSkillExecutions: (skillId: string) => Promise<SkillExecution[]>;

  listMemory: (category?: MemoryCategory) => Promise<MemoryItem[]>;
  searchMemory: (query: string) => Promise<MemoryItem[]>;
  saveMemory: (item: {
    id?: string;
    category: MemoryCategory;
    domain?: string | null;
    title: string;
    content: string;
    confidence?: number;
  }) => Promise<MemoryItem>;
  deleteMemory: (id: string) => Promise<void>;
  clearMemory: () => Promise<void>;
  exportMemory: () => Promise<string>;

  extractStructured: (tabId: string, schemaJson: string, instructions: string) => Promise<ExtractionResult>;
  exportCsv: (records: Array<Record<string, unknown>>) => Promise<string>;

  listScheduledJobs: () => Promise<ScheduledJob[]>;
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
  }) => Promise<ScheduledJob>;
  deleteScheduledJob: (id: string) => Promise<void>;
  toggleScheduledJob: (id: string, patch: { enabled?: boolean; paused?: boolean }) => Promise<ScheduledJob | null>;
  runScheduledJobNow: (id: string) => Promise<ScheduledJob>;

  getStatsSummary: () => Promise<CostSummary>;
  getMcpStatus: () => Promise<McpServerStatus>;
  configureMcp: (patch: Partial<McpConfig>) => Promise<McpServerStatus>;
  rotateMcpToken: () => Promise<McpServerStatus>;
  getMcpToken: () => Promise<string>;

  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  onSettingsChanged: (cb: (settings: AppSettings) => void) => () => void;
  pickSearchBackgroundImage: () => Promise<import('@shared/types').SearchBackgroundPreview | null>;
  applyStagedSearchBackground: (payload: {
    stageId: string;
    position?: import('@shared/types').SearchBackgroundPosition;
    dimming?: number;
    blurPx?: number;
    enabled?: boolean;
  }) => Promise<AppSettings>;
  discardStagedSearchBackground: (stageId: string) => Promise<boolean>;
  updateSearchBackgroundOptions: (patch: {
    enabled?: boolean;
    position?: import('@shared/types').SearchBackgroundPosition;
    dimming?: number;
    blurPx?: number;
  }) => Promise<AppSettings>;
  resetSearchBackground: () => Promise<AppSettings>;
  setApiKey: (
    provider: 'gemini' | 'claude' | 'codex' | 'self_hosted' | 'custom_openai_compatible' | 'brave_search',
    apiKey: string
  ) => Promise<AppSettings>;
  clearExternalKey: (provider: 'claude' | 'codex' | 'gemini' | 'self_hosted') => Promise<{
    hasClaudeKey: boolean;
    hasCodexKey: boolean;
    hasGeminiKey: boolean;
    hasSelfHostedKey: boolean;
  }>;
  getExternalKeyStatus: () => Promise<{
    hasClaudeKey: boolean;
    hasCodexKey: boolean;
    hasGeminiKey: boolean;
    hasSelfHostedKey: boolean;
  }>;
  getMcpClientConfigs: (opts?: { slimMode?: boolean; includeToken?: boolean }) => Promise<{
    endpointUrl: string;
    slimMode: boolean;
    claudeDesktopJson: string;
    claudeCodeCli: string;
    codexToml: string;
    advertisedTools: string[];
  }>;
  fastFetch: (url: string, opts?: { skipCache?: boolean; timeoutMs?: number }) => Promise<{
    url: string;
    finalUrl: string;
    statusCode: number;
    title: string;
    markdown: string;
    text: string;
    links: Array<{ text: string; href: string }>;
    wordCount: number;
    byteLength: number;
    durationMs: number;
    cached: boolean;
  }>;
  fastFetchPrefetch: (url: string) => Promise<void>;
  clearApiKey: () => Promise<AppSettings>;
  getProviderStatus: () => Promise<ProviderStatusInfo>;
  testProvider: (model?: string) => Promise<ProviderTestResult>;
  discoverSelfHostedModels: () => Promise<SelfHostedRuntimeStatus>;

  listInterruptedRuns: () => Promise<Array<{ run: AgentRun; checkpoint: TaskCheckpoint }>>;
  resumeCheckpoint: (runId: string) => Promise<AgentRun | null>;
  runResearch: (query: string, tabIds?: string[]) => Promise<ResearchReport>;
  listResearchReports: () => Promise<ResearchReport[]>;
  exportResearchMarkdown: (reportId: string) => Promise<string>;
  understandPage: (
    tabId: string,
    question: string
  ) => Promise<{
    url: string;
    title: string;
    answer: string;
    entities: Array<{ name: string; type: string; relationship?: string }>;
    unavailableNotes: string[];
    relevantChunks: Array<{ index: number; heading: string; text: string; score: number }>;
  }>;
  semanticSearchPage: (
    tabId: string,
    query: string
  ) => Promise<Array<{ index: number; heading: string; text: string; score: number }>>;
  checkPageChanges: (tabId: string) => Promise<PageChangeResult>;
  analyzeCrossTabs: (tabIds?: string[]) => Promise<CrossTabAnalysis>;
  compareCrossTabs: (criteria: string, tabIds?: string[]) => Promise<string>;
  testSkill: (skillId: string, params: Record<string, unknown>, tabId?: string | null) => Promise<SkillExecution>;
  checkProactiveSuggestions: (tabId?: string | null) => Promise<ProactiveSuggestion[]>;

  executeSearch: (payload: {
    query: string;
    mode?: SearchMode;
    filters?: SearchFilterOptions;
    selectedTabIds?: string[];
  }) => Promise<SearchResponse>;
  openSearchGroup: (title: string, urls: string[]) => Promise<{ group: TabGroup; tabs: TabInfo[] }>;
  saveSearchToResearch: (
    query: string,
    sources: Array<{ url: string; title: string; snippet?: string }>
  ) => Promise<ResearchReport>;
  listSearchHistory: () => Promise<CloudSearchHistoryRecord[]>;
  clearSearchHistory: () => Promise<boolean>;
  getIndexStats: () => Promise<LavrayIndexStats>;
  crawlIndexSeeds: (config: CrawlSeedConfig) => Promise<CrawlCheckpoint>;
  getCloudStatus: () => Promise<CloudConnectionStatus>;
  cloudRegister: (payload: {
    email: string;
    password: string;
    displayName?: string;
  }) => Promise<CloudConnectionStatus & { devVerificationToken?: string | null }>;
  cloudLogin: (payload: { email: string; password: string }) => Promise<CloudConnectionStatus>;
  getCloudOAuthProviders: () => Promise<CloudOAuthProviderInfo[]>;
  cloudOAuthLogin: (provider: CloudOAuthProvider) => Promise<CloudConnectionStatus>;
  cloudLogout: () => Promise<CloudConnectionStatus>;
  updateCloudConsent: (patch: Partial<CloudConsentSettings>) => Promise<CloudConnectionStatus>;
  syncCloudNow: () => Promise<{
    synced: Record<string, number>;
    pulled?: number;
    conflictsResolved?: number;
    skipped: string[];
  }>;
  exportCloudData: () => Promise<string>;
  deleteCloudAccount: () => Promise<CloudConnectionStatus>;
  listCloudNotes: () => Promise<CloudNoteRecord[]>;
  saveCloudNote: (note: {
    title: string;
    content: string;
    sourceUrl?: string | null;
    tags?: string[];
  }) => Promise<CloudNoteRecord>;
  updateCloudProfile: (patch: { displayName?: string; avatarUrl?: string | null }) => Promise<CloudConnectionStatus>;
  requestEmailVerification: () => Promise<{ sent: boolean; devToken?: string | null }>;
  verifyCloudEmail: (token: string) => Promise<CloudConnectionStatus>;
  forgotCloudPassword: (email: string) => Promise<{ accepted: boolean; devResetToken?: string | null }>;
  resetCloudPassword: (payload: { token: string; newPassword: string }) => Promise<{ ok: boolean }>;
  changeCloudPassword: (payload: { currentPassword: string; newPassword: string }) => Promise<{ ok: boolean }>;
  listCloudDevices: () => Promise<import('@shared/types').CloudDevice[]>;
  revokeCloudDevice: (deviceId: string) => Promise<{ revoked: boolean }>;
  revokeOtherCloudSessions: () => Promise<{ ok: boolean }>;
  setupCloudE2ee: (customRecoveryKey?: string) => Promise<{ recoveryKey: string; keyVersion: number }>;
  unlockCloudE2ee: (recoveryKey: string) => Promise<CloudConnectionStatus>;
  transcribeVoice: (
    audioBase64: string,
    mimeType: string
  ) => Promise<{ ok: boolean; text?: string; error?: string }>;

  getVpnStatus: () => Promise<import('@shared/types').VpnStatus>;
  listVpnServers: () => Promise<import('@shared/types').VpnServerProfile[]>;
  importWireGuardConfig: (payload: {
    configText: string;
    name?: string;
    country?: string;
    countryCode?: string;
    city?: string;
  }) => Promise<import('@shared/types').VpnServerProfile>;
  pickWireGuardConfigFile: () => Promise<import('@shared/types').VpnServerProfile | null>;
  addMacOsVpnService: (payload: {
    serviceName: string;
    country?: string;
    city?: string;
  }) => Promise<import('@shared/types').VpnServerProfile>;
  removeVpnServer: (serverId: string) => Promise<import('@shared/types').VpnServerProfile[]>;
  toggleVpnFavorite: (serverId: string, favorite: boolean) => Promise<import('@shared/types').VpnServerProfile[]>;
  connectVpn: (opts?: { serverId?: string; useFastest?: boolean }) => Promise<import('@shared/types').VpnStatus>;
  disconnectVpn: () => Promise<import('@shared/types').VpnStatus>;
  reconnectVpn: () => Promise<import('@shared/types').VpnStatus>;
  measureVpnLatencies: () => Promise<import('@shared/types').VpnServerProfile[]>;
  updateVpnSettings: (
    patch: Partial<import('@shared/types').VpnSettings>
  ) => Promise<import('@shared/types').VpnStatus>;
  runVpnLeakAudit: (checkPublicIp?: boolean) => Promise<import('@shared/types').VpnLeakAuditResult>;
  recoverVpnNetwork: () => Promise<import('@shared/types').VpnStatus>;
  generateVpnKeyPair: (rotate?: boolean) => Promise<{ publicKey: string }>;
  refreshCloudVpnServers: () => Promise<import('@shared/types').VpnServerProfile[]>;
  registerCloudVpnDevice: (cloudServerId: string) => Promise<import('@shared/types').VpnServerProfile>;
  revokeCloudVpnDevice: (cloudServerId: string) => Promise<import('@shared/types').VpnServerProfile[]>;
  exportVpnProfile: (serverId: string) => Promise<{ saved: boolean; filePath?: string }>;
  trustCurrentVpnNetwork: () => Promise<import('@shared/types').VpnStatus>;
  listDedicatedVpnIps: () => Promise<{ configured: boolean; items: import('@shared/types').VpnDedicatedIpRecord[] }>;
  claimDedicatedVpnIp: (dedicatedIpId: string) => Promise<import('@shared/types').VpnDedicatedIpRecord>;
  releaseDedicatedVpnIp: (dedicatedIpId: string) => Promise<import('@shared/types').VpnDedicatedIpRecord>;
  connectMultiHopVpn: (entryServerId: string, exitServerId: string) => Promise<import('@shared/types').VpnStatus>;
  onVpnStatusChanged: (cb: (status: import('@shared/types').VpnStatus) => void) => () => void;

  getProfileContext: () => Promise<import('@shared/types').ProfileActiveContext>;
  onProfileContextChanged: (cb: (ctx: import('@shared/types').ProfileActiveContext) => void) => () => void;
  checkPendingMigration: () => Promise<import('@shared/types').PendingMigrationStatus>;
  executeMigration: (
    selection: import('@shared/types').MigrationSelection
  ) => Promise<{
    migrated: Record<string, number>;
    syncResult?: { synced: Record<string, number>; pulled: number; conflictsResolved: number; skipped: string[] } | null;
  }>;
  dismissMigration: (permanently?: boolean) => Promise<void>;
  listSyncedDeviceTabs: () => Promise<import('@shared/types').SyncedDeviceSession[]>;

  listExtensions: () => Promise<import('@shared/types').BrowserExtensionInfo[]>;
  pickUnpackedExtension: () => Promise<import('@shared/types').ExtensionInstallPreview | null>;
  pickExtensionPackage: () => Promise<import('@shared/types').ExtensionInstallPreview | null>;
  confirmExtensionInstall: (stageId: string) => Promise<import('@shared/types').BrowserExtensionInfo>;
  discardExtensionStage: (stageId: string) => Promise<void>;
  setExtensionEnabled: (extensionId: string, enabled: boolean) => Promise<import('@shared/types').BrowserExtensionInfo[]>;
  removeExtension: (extensionId: string) => Promise<import('@shared/types').BrowserExtensionInfo[]>;
  reloadExtension: (extensionId: string) => Promise<import('@shared/types').BrowserExtensionInfo[]>;
  openExtensionPopup: (extensionId: string) => Promise<TabInfo | null>;

  onContentSelection: (cb: (data: { tabId: string; text: string; x: number; y: number }) => void) => () => void;
  onContentContextAction: (
    cb: (data: { action: string; tabId: string; url: string; selectedText?: string }) => void
  ) => () => void;
}

declare module '*.png' {
  const src: string;
  export default src;
}

declare global {
  interface Window {
    lavray: LavrayBridge;
  }
}
