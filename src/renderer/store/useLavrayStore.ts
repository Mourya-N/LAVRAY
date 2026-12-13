import { create } from 'zustand';
import type {
  AdBlockStats,
  AgentAttachment,
  AgentConversation,
  AgentMessage,
  AgentMode,
  AgentRun,
  AppSettings,
  BrowserExtensionInfo,
  ConfirmationRequest,
  DownloadItem,
  HitlPauseState,
  PendingMigrationStatus,
  ProactiveSuggestion,
  ProfileActiveContext,
  ProviderStatusInfo,
  SkillSuggestion,
  SubAgentProgress,
  TabGroup,
  TabInfo,
  VpnServerProfile,
  VpnStatus
} from '@shared/types';

export type SettingsSection =
  | 'appearance'
  | 'browser'
  | 'privacy'
  | 'vpn'
  | 'adblock'
  | 'ai'
  | 'research'
  | 'advanced';

export type OverlayView =
  | null
  | 'history'
  | 'bookmarks'
  | 'extensions'
  | 'downloads'
  | 'skills'
  | 'memory'
  | 'runs'
  | 'dashboard'
  | 'settings'
  | 'account'
  | 'devworkbench'
  | 'reader'
  | 'extract'
  | 'scheduler'
  | 'mcp'
  | 'audit'
  | 'intelligence'
  | 'search';

export interface ToastItem {
  id: string;
  title: string;
  tone: 'info' | 'success' | 'warning' | 'danger';
}

interface LavrayState {
  tabs: TabInfo[];
  activeTabId: string | null;
  groups: TabGroup[];
  isPrivateWindow: boolean;
  verticalTabs: boolean;
  sidebarOpen: boolean;
  agentPanelOpen: boolean;
  agentPanelWidth: number;
  activeOverlayView: OverlayView;
  replayRunId: string | null;
  searchInitialQuery: string;
  findBarOpen: boolean;
  tabSearchOpen: boolean;
  adBlockPopoverOpen: boolean;
  vpnPopoverOpen: boolean;
  settingsSection: SettingsSection;

  vpnStatus: VpnStatus | null;
  vpnServers: VpnServerProfile[];

  conversations: AgentConversation[];
  activeConversationId: string | null;
  messages: AgentMessage[];
  attachments: AgentAttachment[];
  activeRun: AgentRun | null;
  agentMode: AgentMode;
  streamBuffer: string;
  subAgents: Record<string, SubAgentProgress>;
  confirmationQueue: ConfirmationRequest[];
  hitlPause: HitlPauseState | null;
  selectionOverlay: { tabId: string; text: string; x: number; y: number } | null;
  selectedContextTabIds: string[];
  skillSuggestion: SkillSuggestion | null;
  proactiveSuggestions: ProactiveSuggestion[];
  providerStatus: ProviderStatusInfo | null;

  downloads: DownloadItem[];
  adBlockStats: AdBlockStats | null;
  settings: AppSettings | null;
  profileContext: ProfileActiveContext | null;
  pendingMigration: PendingMigrationStatus | null;
  migrationModalOpen: boolean;
  extensions: BrowserExtensionInfo[];
  toasts: ToastItem[];

  setTabsState: (payload: { tabs: TabInfo[]; activeTabId: string | null; groups: TabGroup[]; isPrivate?: boolean }) => void;
  setVerticalTabs: (v: boolean) => void;
  setSidebarOpen: (open: boolean) => void;
  setAgentPanelOpen: (open: boolean) => void;
  setOverlayView: (view: OverlayView, replayRunId?: string | null) => void;
  openLavraySearch: (initialQuery?: string) => void;
  setFindBarOpen: (open: boolean) => void;
  setTabSearchOpen: (open: boolean) => void;
  setAdBlockPopoverOpen: (open: boolean) => void;
  setVpnPopoverOpen: (open: boolean) => void;
  setSettingsSection: (section: SettingsSection) => void;
  setVpnStatus: (status: VpnStatus) => void;
  setVpnServers: (servers: VpnServerProfile[]) => void;
  profilePopoverOpen: boolean;
  setProfilePopoverOpen: (open: boolean) => void;
  floatingMenuOpen: boolean;
  setFloatingMenuOpen: (open: boolean) => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  setConversations: (c: AgentConversation[]) => void;
  upsertConversation: (c: AgentConversation) => void;
  setActiveConversationId: (id: string | null) => void;
  setMessages: (m: AgentMessage[]) => void;
  setAttachments: (a: AgentAttachment[]) => void;
  setActiveRun: (r: AgentRun | null) => void;
  setAgentMode: (m: AgentMode) => void;
  appendStreamDelta: (delta: string) => void;
  clearStreamBuffer: () => void;
  upsertSubAgent: (p: SubAgentProgress) => void;
  pushConfirmation: (req: ConfirmationRequest) => void;
  shiftConfirmation: () => void;
  setHitlPause: (p: HitlPauseState | null) => void;
  setSelectionOverlay: (s: { tabId: string; text: string; x: number; y: number } | null) => void;
  setSelectedContextTabIds: (ids: string[]) => void;
  setSkillSuggestion: (s: SkillSuggestion | null) => void;
  setProactiveSuggestions: (p: ProactiveSuggestion[]) => void;
  setProviderStatus: (s: ProviderStatusInfo | null) => void;
  upsertDownload: (d: DownloadItem) => void;
  setDownloads: (d: DownloadItem[]) => void;
  setAdBlockStats: (s: AdBlockStats) => void;
  setSettings: (s: AppSettings) => void;
  setProfileContext: (ctx: ProfileActiveContext | null) => void;
  setPendingMigration: (m: PendingMigrationStatus | null) => void;
  setMigrationModalOpen: (open: boolean) => void;
  setExtensions: (exts: BrowserExtensionInfo[]) => void;
  pushToast: (title: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;
}

export const useLavrayStore = create<LavrayState>((set) => ({
  tabs: [],
  activeTabId: null,
  groups: [],
  isPrivateWindow: false,
  verticalTabs: false,
  sidebarOpen: false,
  agentPanelOpen: false,
  agentPanelWidth: 372,
  activeOverlayView: null,
  replayRunId: null,
  searchInitialQuery: '',
  findBarOpen: false,
  tabSearchOpen: false,
  adBlockPopoverOpen: false,
  vpnPopoverOpen: false,
  settingsSection: 'appearance',
  profilePopoverOpen: false,
  floatingMenuOpen: false,
  commandPaletteOpen: false,

  vpnStatus: null,
  vpnServers: [],

  conversations: [],
  activeConversationId: null,
  messages: [],
  attachments: [],
  activeRun: null,
  agentMode: 'ask',
  streamBuffer: '',
  subAgents: {},
  confirmationQueue: [],
  hitlPause: null,
  selectionOverlay: null,
  selectedContextTabIds: [],
  skillSuggestion: null,
  proactiveSuggestions: [],
  providerStatus: null,

  downloads: [],
  adBlockStats: null,
  settings: null,
  profileContext: null,
  pendingMigration: null,
  migrationModalOpen: false,
  extensions: [],
  toasts: [],

  setTabsState: (payload) =>
    set((s) => {
      const nextActiveTab = payload.tabs.find((t) => t.id === payload.activeTabId);
      const switchedToNewTab =
        payload.activeTabId !== s.activeTabId &&
        (nextActiveTab?.url === 'lavray://newtab' || payload.tabs.length > s.tabs.length);
      return {
        tabs: payload.tabs,
        activeTabId: payload.activeTabId,
        groups: payload.groups,
        isPrivateWindow: payload.isPrivate ?? s.isPrivateWindow,
        activeOverlayView: switchedToNewTab ? null : s.activeOverlayView
      };
    }),
  setVerticalTabs: (verticalTabs) => set({ verticalTabs }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  setAgentPanelOpen: (agentPanelOpen) => set({ agentPanelOpen }),
  setOverlayView: (activeOverlayView, replayRunId = null) =>
    set({ activeOverlayView, replayRunId }),
  openLavraySearch: (initialQuery = '') =>
    set({ activeOverlayView: 'search', searchInitialQuery: initialQuery }),
  setFindBarOpen: (findBarOpen) => set({ findBarOpen }),
  setTabSearchOpen: (tabSearchOpen) => set({ tabSearchOpen }),
  setAdBlockPopoverOpen: (adBlockPopoverOpen) => set({ adBlockPopoverOpen }),
  setVpnPopoverOpen: (vpnPopoverOpen) => set({ vpnPopoverOpen }),
  setSettingsSection: (settingsSection) => set({ settingsSection }),
  setVpnStatus: (vpnStatus) => set({ vpnStatus }),
  setVpnServers: (vpnServers) => set({ vpnServers }),
  setProfilePopoverOpen: (profilePopoverOpen) => set({ profilePopoverOpen }),
  setFloatingMenuOpen: (floatingMenuOpen) => set({ floatingMenuOpen }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setConversations: (conversations) => set({ conversations }),
  upsertConversation: (conv) =>
    set((s) => {
      const idx = s.conversations.findIndex((c) => c.id === conv.id);
      if (idx === -1) return { conversations: [conv, ...s.conversations] };
      const next = [...s.conversations];
      next[idx] = { ...next[idx], ...conv };
      return { conversations: next };
    }),
  setActiveConversationId: (activeConversationId) => set({ activeConversationId }),
  setMessages: (messages) => set({ messages }),
  setAttachments: (attachments) => set({ attachments }),
  setActiveRun: (activeRun) => set({ activeRun }),
  setAgentMode: (agentMode) => set({ agentMode }),
  appendStreamDelta: (delta) => set((s) => ({ streamBuffer: s.streamBuffer + delta })),
  clearStreamBuffer: () => set({ streamBuffer: '' }),
  upsertSubAgent: (p) =>
    set((s) => ({ subAgents: { ...s.subAgents, [p.subAgentId]: p } })),
  pushConfirmation: (req) =>
    set((s) => ({ confirmationQueue: [...s.confirmationQueue, req] })),
  shiftConfirmation: () =>
    set((s) => ({ confirmationQueue: s.confirmationQueue.slice(1) })),
  setHitlPause: (hitlPause) => set({ hitlPause }),
  setSelectionOverlay: (selectionOverlay) => set({ selectionOverlay }),
  setSelectedContextTabIds: (selectedContextTabIds) => set({ selectedContextTabIds }),
  setSkillSuggestion: (skillSuggestion) => set({ skillSuggestion }),
  setProactiveSuggestions: (proactiveSuggestions) => set({ proactiveSuggestions }),
  setProviderStatus: (providerStatus) => set({ providerStatus }),
  upsertDownload: (d) =>
    set((s) => {
      const idx = s.downloads.findIndex((x) => x.id === d.id);
      if (idx === -1) return { downloads: [d, ...s.downloads] };
      const next = [...s.downloads];
      next[idx] = d;
      return { downloads: next };
    }),
  setDownloads: (downloads) => set({ downloads }),
  setAdBlockStats: (adBlockStats) => set({ adBlockStats }),
  setSettings: (settings) => set({ settings, verticalTabs: settings.verticalTabs }),
  setProfileContext: (profileContext) => set({ profileContext }),
  setPendingMigration: (pendingMigration) => set({ pendingMigration }),
  setMigrationModalOpen: (migrationModalOpen) => set({ migrationModalOpen }),
  setExtensions: (extensions) => set({ extensions }),
  pushToast: (title, tone = 'info') =>
    set((s) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setTimeout(() => {
        useLavrayStore.getState().dismissToast(id);
      }, 4500);
      const deduped = s.toasts.filter((t) => t.title !== title);
      return { toasts: [...deduped.slice(-3), { id, title, tone }] };
    }),
  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
}));
