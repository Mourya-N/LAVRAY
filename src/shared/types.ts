export * from './cloud-types';
export * from './vpn-types';
export * from './vpn-locations';
export * from './themes';
import type { CloudConsentSettings } from './cloud-types';
import type { AdaptiveThemePalette, ThemeMode } from './themes';

export type LiquidGlassPreset = 'extreme' | 'balanced' | 'minimal' | 'off';

export const LIQUID_GLASS_PRESET_INTENSITY: Record<LiquidGlassPreset, number> = {
  extreme: 100,
  balanced: 60,
  minimal: 25,
  off: 0
};

export type AgentMode = 'ask' | 'agent';

export type PermissionTier = 'read_only' | 'interact' | 'sensitive';

export type DomainPermissionMode = 'allow' | 'deny' | 'read_only' | 'interact';

export type SearchEngineId = 'lavray' | 'google' | 'duckduckgo' | 'bing' | 'brave' | 'startpage';

export interface TabGroup {
  id: string;
  title: string;
  color: string;
  collapsed: boolean;
  windowId?: number;
  orderIndex?: number;
  createdAt: number;
  updatedAt?: number;
}

export interface TabInfo {
  id: string;
  windowId: number;
  url: string;
  title: string;
  customTitle?: string | null;
  favicon?: string | null;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  isPinned: boolean;
  isMuted: boolean;
  isPrivate: boolean;
  groupId?: string | null;
  orderIndex: number;
  zoomFactor: number;
  crashed: boolean;
  securityState: 'secure' | 'insecure' | 'internal' | 'unknown';
  blockedCount: number;
  agentActive: boolean;
  lastActiveAt: number;
}

export interface ClosedTabRecord {
  id: string;
  url: string;
  title: string;
  favicon?: string | null;
  isPinned: boolean;
  groupId?: string | null;
  closedAt: number;
}

export interface HistoryEntry {
  id: string;
  url: string;
  title: string;
  domain?: string;
  searchQuery?: string | null;
  favicon?: string | null;
  visitCount: number;
  lastVisitedAt: number;
  firstVisitedAt: number;
  updatedAt?: number;
  sourceDeviceId?: string | null;
  profileScope?: string;
  syncState?: 'local' | 'pending' | 'synced';
}

export interface LocalSearchHistoryEntry {
  id: string;
  query: string;
  mode: string;
  resultCount: number;
  createdAt: number;
  updatedAt: number;
  profileScope?: string;
  syncState?: 'local' | 'pending' | 'synced';
}

export interface BookmarkFolder {
  id: string;
  name: string;
  parentId?: string | null;
  orderIndex?: number;
  createdAt: number;
  updatedAt?: number;
  profileScope?: string;
}

export interface BookmarkEntry {
  id: string;
  url: string;
  title: string;
  folderId?: string | null;
  favicon?: string | null;
  orderIndex?: number;
  createdAt: number;
  updatedAt: number;
  profileScope?: string;
}

export interface DownloadItem {
  id: string;
  url: string;
  filename: string;
  savePath: string;
  mimeType: string;
  totalBytes: number;
  receivedBytes: number;
  state: 'progressing' | 'paused' | 'completed' | 'cancelled' | 'interrupted' | 'pending_approval';
  isDangerous: boolean;
  startedAt: number;
  completedAt?: number | null;
  error?: string | null;
}

export interface ReaderArticle {
  url: string;
  title: string;
  byline: string | null;
  publishedTime: string | null;
  siteName: string | null;
  excerpt: string | null;
  contentHtml: string;
  textContent: string;
  length: number;
}

export interface ReadingListItem {
  id: string;
  url: string;
  title: string;
  siteName: string | null;
  excerpt: string | null;
  status: 'unread' | 'reading' | 'read';
  progress: number;
  savedAt: number;
  updatedAt: number;
}

export interface AdBlockSiteSetting {
  domain: string;
  enabled: boolean;
  blockedCount: number;
}

export interface FilterListStatus {
  id: string;
  name: string;
  category: 'advertising' | 'privacy' | 'malware';
  url: string;
  license: string;
  attribution: string;
  enabled: boolean;
  ruleCount: number;
  skippedCount?: number;
  skippedByReason?: {
    regex: number;
    extendedCosmetic: number;
    unsupportedModifier: number;
    invalidCss: number;
    tooLong: number;
    other: number;
  };
  lastUpdatedAt: number | null;
  lastError: string | null;
}

export interface AdBlockStats {
  globalEnabled: boolean;
  totalBlocked: number;
  adsBlocked?: number;
  trackersBlocked?: number;
  ruleCount: number;
  allowlistedDomains: string[];
  temporaryDisabledDomains?: string[];
  cosmeticEnabled?: boolean;
  cosmeticRuleCount?: number;
  cosmeticDisabledDomains?: string[];
  customRules?: string[];
  filterLists?: FilterListStatus[];
  brokenSiteReportsCount?: number;
}

export type AgentRunStatus =
  | 'planning'
  | 'running'
  | 'paused'
  | 'awaiting_confirmation'
  | 'awaiting_hitl'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'budget_exceeded';

export interface Subgoal {
  id: string;
  index: number;
  description: string;
  expectedEvidence: string;
  dependsOn?: string[];
  status: 'pending' | 'in_progress' | 'completed' | 'failed' | 'skipped';
  attempts: number;
}

export interface PageDiff {
  urlChanged: boolean;
  previousUrl: string;
  currentUrl: string;
  titleChanged: boolean;
  previousTitle: string;
  currentTitle: string;
  addedElementsCount: number;
  removedElementsCount: number;
  textDeltaSummary: string;
  scrollChanged: boolean;
}

export interface ToolExecutionRecord {
  id: string;
  runId: string;
  stepId: string;
  toolName: string;
  permissionTier: PermissionTier;
  args: Record<string, unknown>;
  validated: boolean;
  permissionDecision: 'allowed' | 'denied' | 'confirmed' | 'rejected';
  success: boolean;
  result?: unknown;
  error?: string | null;
  durationMs: number;
  pageDiff?: PageDiff | null;
  createdAt: number;
}

export interface AgentStep {
  id: string;
  runId: string;
  stepIndex: number;
  subgoalId?: string | null;
  phase: 'observe' | 'plan' | 'perceive' | 'execute' | 'verify' | 'recover' | 'hitl' | 'complete';
  summary: string;
  decisionExplanation: string;
  evidence?: string | null;
  verificationOutcome?: 'passed' | 'retry' | 'replan' | 'failed' | null;
  toolExecution?: ToolExecutionRecord | null;
  screenshotId?: string | null;
  screenshotPath?: string | null;
  injectionWarnings: InjectionWarning[];
  createdAt: number;
}

export interface AgentRun {
  id: string;
  conversationId: string;
  parentRunId?: string | null;
  tabId?: string | null;
  goal: string;
  mode: AgentMode;
  status: AgentRunStatus;
  planSummary?: string | null;
  domain?: string | null;
  selectedSkills?: string[];
  progressPct?: number;
  verificationStatus?:
    | 'planned'
    | 'authorized'
    | 'attempted'
    | 'executed'
    | 'verified'
    | 'partially_verified'
    | 'failed'
    | 'outcome_unknown';
  subgoals: Subgoal[];
  steps: AgentStep[];
  finalAnswer?: string | null;
  failureReason?: string | null;
  totalInputTokens: number;
  totalOutputTokens: number;
  estimatedCostUsd: number;
  isCostEstimated: boolean;
  model: string;
  provider: string;
  isPrivate: boolean;
  startedAt: number;
  endedAt?: number | null;
}

export interface AgentMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  runId?: string | null;
  createdAt: number;
}

export interface AgentConversation {
  id: string;
  title: string;
  isPrivate: boolean;
  mode?: AgentMode;
  titleLocked?: boolean;
  messageCount?: number;
  attachmentCount?: number;
  lastMessagePreview?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ConversationSearchResult {
  items: AgentConversation[];
  total: number;
  hasMore: boolean;
}

export type AgentAttachmentKind = 'image' | 'file' | 'folder';

export interface AgentAttachmentMetadata {
  extension?: string;
  fileCount?: number;
  skippedCount?: number;
  excludedDirs?: string[];
  truncated?: boolean;
  pageCount?: number;
  rowCount?: number;
  columns?: string[];
  files?: Array<{ relativePath: string; sizeBytes: number }>;
  error?: string;
}

export interface AgentAttachment {
  id: string;
  conversationId: string;
  kind: AgentAttachmentKind;
  name: string;
  mimeType: string;
  sizeBytes: number;
  fileCount: number;
  summary: string;
  extractedText: string;
  inlineDataB64?: string | null;
  metadata?: AgentAttachmentMetadata;
  createdAt: number;
}

export interface AttachmentIngestReport {
  added: AgentAttachment[];
  errors: Array<{ name: string; reason: string }>;
}

export interface ConfirmationRequest {
  id: string;
  runId: string;
  toolName: string;
  domain: string;
  currentUrl: string;
  actionSummary: string;
  targetDescription: string;
  submittedDataSummary: string;
  expectedConsequence: string;
  reversible: boolean;
  tier: PermissionTier;
  createdAt: number;
}

export interface ConfirmationResponse {
  requestId: string;
  approved: boolean;
  rememberForDomain?: boolean;
  domainRuleMode?: DomainPermissionMode;
}

export type HitlPauseReason =
  | 'captcha'
  | 'login_required'
  | 'payment_page'
  | 'unexpected_auth'
  | 'sensitive_action'
  | 'uncertain_high_impact'
  | 'user_takeover';

export interface HitlPauseState {
  runId: string;
  tabId: string;
  reason: HitlPauseReason;
  explanation: string;
  requestedAction: string;
  pausedAt: number;
}

export interface InjectionWarning {
  source: string;
  pattern: string;
  snippet: string;
  severity: 'low' | 'medium' | 'high';
}

export interface DomainRule {
  id: string;
  domain: string;
  mode: DomainPermissionMode;
  expiresAt?: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface AuditEvent {
  id: string;
  runId?: string | null;
  category:
    | 'agent_lifecycle'
    | 'tool_call'
    | 'permission'
    | 'confirmation'
    | 'injection_warning'
    | 'security'
    | 'kill_switch'
    | 'mcp'
    | 'skill'
    | 'scheduler'
    | 'scripting';
  action: string;
  actor: string;
  domain?: string | null;
  details: Record<string, unknown>;
  createdAt: number;
}

export interface AXNode {
  nodeId: string;
  role: string;
  name: string;
  value?: string;
  description?: string;
  focused?: boolean;
  disabled?: boolean;
  checked?: boolean | 'mixed';
  boundingBox?: { x: number; y: number; width: number; height: number };
  children?: AXNode[];
}

export interface DOMElementInfo {
  lavrayId: string;
  tag: string;
  role: string;
  type?: string;
  name: string;
  text: string;
  placeholder?: string;
  href?: string;
  value?: string;
  selector: string;
  xpath: string;
  frameId?: string;
  inShadowDom: boolean;
  visible: boolean;
  interactable: boolean;
  confidence?: number;
  boundingBox: { x: number; y: number; width: number; height: number };
  attributes: Record<string, string>;
}

export interface PagePerception {
  tabId: string;
  url: string;
  title: string;
  capturedAt: number;
  viewport: { width: number; height: number; scrollX: number; scrollY: number; scrollHeight: number };
  axSummary: string;
  interactiveElements: DOMElementInfo[];
  mainText: string;
  selectedText: string;
  headings: string[];
  tablesSummary: string[];
  screenshotBase64?: string;
  screenshotPath?: string;
  somTargets?: Array<{ lavrayId: string; label: number; box: { x: number; y: number; width: number; height: number } }>;
  injectionWarnings: InjectionWarning[];
  hitlSignals: HitlPauseReason[];
}

export interface SkillStep {
  index: number;
  description: string;
  toolName: string;
  argsTemplate: Record<string, unknown>;
  targetHints?: {
    role?: string;
    name?: string;
    selector?: string;
    text?: string;
  };
  expectedOutcome: string;
  verificationRule: {
    type: 'url_contains' | 'text_contains' | 'element_exists' | 'custom';
    value: string;
  };
  recoveryStrategy: 'retry' | 'ax_fallback' | 'llm_fallback' | 'abort';
  permissionTier: PermissionTier;
}

export interface SkillParameter {
  name: string;
  description: string;
  type: 'string' | 'number' | 'boolean';
  required: boolean;
  defaultValue?: string | number | boolean;
}

export interface Skill {
  id: string;
  name: string;
  description: string;
  version: number;
  parameters: SkillParameter[];
  preconditions: string[];
  triggerConditions?: string[];
  expectedOutput?: string;
  failureBehavior?: 'retry' | 'ax_fallback' | 'llm_fallback' | 'abort';
  requiredPermissions: PermissionTier[];
  allowedDomains: string[];
  steps: SkillStep[];
  createdAt: number;
  updatedAt: number;
  lastExecutedAt?: number | null;
  executionCount: number;
  successCount: number;
}

export interface SkillExecution {
  id: string;
  skillId: string;
  skillVersion: number;
  runId?: string | null;
  params: Record<string, unknown>;
  status: 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';
  usedLlmFallback: boolean;
  error?: string | null;
  startedAt: number;
  endedAt?: number | null;
}

export type MemoryCategory =
  | 'user_preference'
  | 'site_preference'
  | 'workflow_preference'
  | 'task_knowledge'
  | 'task_summary'
  | 'note'
  | 'approved_fact'
  | 'bookmark_summary'
  | 'research_collection'
  | 'conversation_summary';

export interface MemoryItem {
  id: string;
  profileId?: string;
  category: MemoryCategory;
  domain?: string | null;
  sourceUrl?: string | null;
  title: string;
  content: string;
  confidence: number;
  source: string;
  userApproved: boolean;
  useCount: number;
  expiresAt?: number | null;
  embedding?: number[];
  createdAt: number;
  lastUsedAt: number;
}

export interface ExtractionResult {
  id: string;
  url: string;
  schema: Record<string, unknown>;
  records: Array<Record<string, unknown>>;
  evidence: Array<{ field: string; sourceUrl: string; snippet: string }>;
  valid: boolean;
  validationErrors: string[];
  attempts: number;
  createdAt: number;
}

export type ScheduleTriggerType = 'once' | 'daily' | 'weekly' | 'cron' | 'event';

export interface ScheduledJob {
  id: string;
  name: string;
  skillId: string;
  params: Record<string, unknown>;
  triggerType: ScheduleTriggerType;
  cronExpression?: string | null;
  runAt?: number | null;
  timezone: string;
  enabled: boolean;
  paused: boolean;
  maxBudgetUsd: number;
  allowedDomains: string[];
  lastRunAt?: number | null;
  nextRunAt?: number | null;
  lastStatus?: 'completed' | 'failed' | 'paused_permission' | null;
  lastError?: string | null;
  createdAt: number;
}

export interface CostSummary {
  totalRuns: number;
  successfulRuns: number;
  failedRuns: number;
  avgDurationMs: number;
  avgSteps: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  todayCostUsd: number;
  byModel: Array<{ model: string; inputTokens: number; outputTokens: number; costUsd: number }>;
  bySkill: Array<{ skillId: string; skillName: string; runs: number; costUsd: number }>;
}

export interface BudgetConfig {
  maxStepsPerRun: number;
  maxWallTimeMs: number;
  maxTokensPerRun: number;
  maxModelCallsPerRun: number;
  maxVisionCallsPerRun: number;
  maxRetriesPerStep: number;
  maxConsecutiveFailures: number;
  maxParallelAgents: number;
  maxCostPerRunUsd: number;
  dailyCostBudgetUsd: number;
  warningRatio: number;
}

export interface McpConfig {
  enabled: boolean;
  port: number;
  allowedTools: string[];
  rateLimitPerMinute: number;
  allowNavigation?: boolean;
  allowAutomation?: boolean;
}

export interface McpServerStatus {
  running: boolean;
  port: number;
  boundHost: string;
  hasToken: boolean;
  maskedToken: string;
  requestCount: number;
  lastRequestAt?: number | null;
  allowedTools: string[];
  allowNavigation?: boolean;
  allowAutomation?: boolean;
}

export interface AppSettings {
  theme: ThemeMode;
  adaptiveThemePalette?: AdaptiveThemePalette | null;
  liquidGlassPreset?: LiquidGlassPreset;
  liquidGlassIntensity?: number;
  searchEngine: SearchEngineId;
  autoIndexVisitedPages?: boolean;
  searxngEndpointUrl?: string;
  homeUrl: string;
  downloadDir: string;
  verticalTabs: boolean;
  adBlockEnabled: boolean;
  restoreSessionOnStart: boolean;
  retainScreenshots: boolean;
  screenshotRetentionDays: number;
  experimentalScriptingEnabled: boolean;
  proactiveAssistanceEnabled: boolean;
  voiceSpokenResponsesEnabled: boolean;
  telemetryEnabled: boolean;
  activeProfileId: string;
  defaultProvider: 'gemini' | 'self_hosted' | 'custom_openai_compatible' | 'mock';
  defaultModel: string;
  customEndpointUrl: string;
  selfHostedEndpointUrl?: string;
  selfHostedModel?: string;
  hasGeminiApiKey: boolean;
  hasSelfHostedApiKey?: boolean;
  hasBraveSearchApiKey?: boolean;
  cloudModeEnabled?: boolean;
  cloudEndpointUrl?: string;
  cloudConsent?: CloudConsentSettings;
  includeLocalInSuggestions?: boolean;
  localProfileName?: string | null;
  localProfileAvatarUrl?: string | null;
  searchBackground?: SearchBackgroundSettings;
  searchBackgroundUrl?: string | null;
  searchBackgroundMissing?: boolean;
  newTabWidgets?: NewTabWidgetSettings;
  budgets: BudgetConfig;
  mcp: McpConfig;
}

export interface NewTabShortcutItem {
  id: string;
  title: string;
  url: string;
}

export interface NewTabWidgetSettings {
  showFrequentlyVisited: boolean;
  showWorkspaces: boolean;
  showAdTrackerStats: boolean;
  showShortcuts: boolean;
  shortcuts: NewTabShortcutItem[];
}

export const DEFAULT_NEW_TAB_WIDGETS: NewTabWidgetSettings = {
  showFrequentlyVisited: true,
  showWorkspaces: true,
  showAdTrackerStats: false,
  showShortcuts: false,
  shortcuts: [
    { id: 'sc-youtube', title: 'YouTube', url: 'https://www.youtube.com' },
    { id: 'sc-github', title: 'GitHub', url: 'https://github.com' },
    { id: 'sc-wikipedia', title: 'Wikipedia', url: 'https://www.wikipedia.org' },
    { id: 'sc-gmail', title: 'Gmail', url: 'https://mail.google.com' }
  ]
};

export type SearchBackgroundPosition = 'cover' | 'contain' | 'center';

export interface SearchBackgroundSettings {
  enabled: boolean;
  assetId: string | null;
  originalName: string | null;
  mimeType: string | null;
  fileSizeBytes: number | null;
  width?: number | null;
  height?: number | null;
  position: SearchBackgroundPosition;
  dimming: number;
  blurPx: number;
  updatedAt: number | null;
}

export interface SearchBackgroundPreview {
  stageId: string;
  previewUrl: string;
  originalName: string;
  mimeType: string;
  fileSizeBytes: number;
  width: number | null;
  height: number | null;
}

export const DEFAULT_SEARCH_BACKGROUND_SETTINGS: SearchBackgroundSettings = {
  enabled: false,
  assetId: null,
  originalName: null,
  mimeType: null,
  fileSizeBytes: null,
  width: null,
  height: null,
  position: 'cover',
  dimming: 24,
  blurPx: 0,
  updatedAt: null
};

export interface ProviderStatusInfo {
  activeProvider: 'gemini' | 'self_hosted' | 'custom_openai_compatible' | 'mock';
  model: string;
  endpointUrl?: string;
  isLive: boolean;
  hasGeminiKey: boolean;
  hasSelfHostedKey?: boolean;
  supportsVision: boolean;
  supportsTools: boolean;
  supportsStructuredOutput: boolean;
  warning?: string;
}

export interface ProviderTestResult {
  ok: boolean;
  provider: string;
  model: string;
  latencyMs: number;
  capabilities: {
    tools: boolean;
    structuredOutput: boolean;
    vision: boolean;
  };
  error?: string;
}

export interface TaskCheckpoint {
  runId: string;
  conversationId: string;
  goal: string;
  mode: AgentMode;
  subgoals: Subgoal[];
  currentSubgoalIdx: number;
  activeTabId: string | null;
  activeUrl: string | null;
  evidenceCollected: string[];
  stepCount: number;
  updatedAt: number;
}

export interface ResearchClaim {
  id: string;
  claim: string;
  kind: 'fact' | 'analysis';
  supportingQuote: string;
  sourceUrl: string;
  sourceTitle: string;
  confidence: number;
}

export interface ResearchConflict {
  topic: string;
  statementA: string;
  sourceA: string;
  statementB: string;
  sourceB: string;
}

export interface ResearchReport {
  id: string;
  query: string;
  summary: string;
  claims: ResearchClaim[];
  conflicts: ResearchConflict[];
  comparisonTable: { columns: string[]; rows: string[][] } | null;
  notes: string;
  sources: Array<{ url: string; title: string }>;
  createdAt: number;
}

export interface PageChangeResult {
  url: string;
  hasPrevious: boolean;
  previousVisitedAt?: number;
  summary: string;
  addedHeadings: string[];
  removedHeadings: string[];
  textLengthDelta: number;
}

export interface CrossTabAnalysis {
  tabs: Array<{ tabId: string; url: string; title: string; groupId?: string | null }>;
  duplicateGroups: Array<{ url: string; tabIds: string[] }>;
  relatedPairs: Array<{ tabA: string; tabB: string; overlapScore: number; sharedTopics: string[] }>;
  summary: string;
}

export interface SkillSuggestion {
  runId: string;
  suggestedName: string;
  description: string;
  stepsCount: number;
  domains: string[];
  requiredPermissions: PermissionTier[];
}

export interface ProactiveSuggestion {
  id: string;
  kind: 'long_article' | 'duplicate_tabs' | 'related_tabs' | 'interrupted_task' | 'save_research';
  title: string;
  description: string;
  actionLabel: string;
  payload: Record<string, unknown>;
}

export interface SubAgentProgress {
  subAgentId: string;
  parentRunId: string;
  tabId?: string | null;
  task: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  stepsTaken: number;
  resultSummary?: string;
  sources: string[];
  error?: string;
}

export interface OmniboxSuggestion {
  type: 'url' | 'history' | 'bookmark' | 'search' | 'search_history';
  title: string;
  url: string;
  subtitle?: string;
  sourceScope?: 'local' | 'account';
}

export interface BrowserExtensionInfo {
  id: string;
  runtimeId?: string | null;
  name: string;
  version: string;
  description: string;
  author: string;
  installSource: 'unpacked' | 'package' | 'developer';
  installPath: string;
  enabled: boolean;
  loaded: boolean;
  permissions: string[];
  hostPermissions: string[];
  manifestVersion: number;
  homepageUrl?: string | null;
  actionPopup?: string | null;
  actionTitle?: string | null;
  actionIconDataUrl?: string | null;
  errorMessage?: string | null;
  unsupportedApis?: string[];
  installedAt: number;
  updatedAt: number;
}

export interface ExtensionInstallPreview {
  stageId: string;
  name: string;
  version: string;
  description: string;
  author: string;
  manifestVersion: number;
  permissions: string[];
  hostPermissions: string[];
  installSource: 'unpacked' | 'package';
  warnings: string[];
  unsupportedApis: string[];
}
