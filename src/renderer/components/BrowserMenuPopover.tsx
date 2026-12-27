import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bookmark,
  BookOpen,
  Bot,
  ChevronDown,
  ChevronRight,
  Code2,
  Command,
  Database,
  Download,
  EyeOff,
  History,
  Maximize2,
  Minus,
  OctagonAlert,
  Plus,
  PlusCircle,
  Printer,
  Puzzle,
  RotateCw,
  Search,
  Server,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench
} from 'lucide-react';
import type { CloudConnectionStatus, TabInfo } from '@shared/types';
import { useLavrayStore } from '../store/useLavrayStore';
import { HayaMark } from './BrandMarks';

interface Props {
  activeTab: TabInfo | null;
  isNewTab: boolean;
  agentBusy: boolean;
  onKillSwitch: () => void;
  onClose: () => void;
}

const IS_MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);
const MOD = IS_MAC ? '⌘' : 'Ctrl+';

export const BrowserMenuPopover: React.FC<Props> = ({
  activeTab,
  isNewTab,
  agentBusy,
  onKillSwitch,
  onClose
}) => {
  const {
    setOverlayView,
    setSettingsSection,
    setFindBarOpen,
    setCommandPaletteOpen,
    setAgentPanelOpen,
    openLavraySearch,
    extensions,
    settings,
    vpnStatus
  } = useLavrayStore();

  const [cloudStatus, setCloudStatus] = useState<CloudConnectionStatus | null>(null);
  const [studioOpen, setStudioOpen] = useState(false);

  useEffect(() => {
    void window.lavray
      .getCloudStatus()
      .then((s) => setCloudStatus(s))
      .catch(() => {});
  }, []);

  const enabledExtCount = extensions.filter((e) => e.enabled).length;
  const zoomPct = Math.round((activeTab?.zoomFactor ?? 1) * 100);
  const avatarSrc = cloudStatus?.authenticated
    ? cloudStatus.avatarUrl || settings?.localProfileAvatarUrl || null
    : settings?.localProfileAvatarUrl || null;
  const displayName = cloudStatus?.authenticated
    ? cloudStatus.displayName || cloudStatus.userEmail?.split('@')[0] || 'LAVRAY Member'
    : settings?.localProfileName || 'Local Profile';
  const accountBadge = cloudStatus?.authenticated ? 'Synced' : 'Local';
  const initial = displayName.slice(0, 1).toUpperCase();

  const vpnPill =
    vpnStatus?.state === 'connected'
      ? { label: 'On', tone: 'bg-lavray-success/15 text-lavray-success border-lavray-success/30' }
      : vpnStatus?.trafficBlocked
      ? { label: 'Blocked', tone: 'bg-lavray-danger/15 text-lavray-danger border-lavray-danger/30' }
      : { label: 'Off', tone: 'bg-lavray-elevated text-lavray-muted border-lavray-border/70' };

  const runAndClose = (fn: () => void) => {
    fn();
    onClose();
  };

  return (
    <div
      data-testid="browser-menu-popover"
      className="glass-popover lavray-popover-enter w-[296px] max-w-[calc(100vw-24px)] max-h-[calc(100vh-76px)] overflow-y-auto rounded-2xl border p-2.5 text-[12px] text-lavray-text space-y-2.5 motion-reduce:animate-none"
    >
      {/* Profile & Account Header Strip (original LAVRAY layout) */}
      <button
        type="button"
        onClick={() => runAndClose(() => setOverlayView('account'))}
        className="flex w-full items-center gap-2.5 rounded-xl border border-lavray-border/70 bg-lavray-surface/70 px-2.5 py-2 text-left hover:bg-lavray-elevated/80 transition-colors motion-reduce:transition-none"
      >
        {avatarSrc ? (
          <img
            src={avatarSrc}
            alt={displayName}
            className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-lavray-border-strong/60"
          />
        ) : (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-lavray-accent/18 text-[12.5px] font-semibold text-lavray-accent ring-1 ring-lavray-accent/30">
            {initial}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-[12.5px] text-lavray-text leading-tight">
            {displayName}
          </div>
          <div className="truncate text-[10.5px] text-lavray-muted leading-tight mt-0.5">
            {cloudStatus?.authenticated ? cloudStatus.userEmail : 'On-device private storage'}
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full border px-2 py-0.5 text-[9.5px] font-semibold ${
            cloudStatus?.authenticated
              ? 'border-lavray-accent/35 bg-lavray-accent/12 text-lavray-accent'
              : 'border-lavray-border/70 bg-lavray-bg/80 text-lavray-muted'
          }`}
        >
          {accountBadge}
        </span>
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-lavray-muted" />
      </button>

      {/* 3-Column Quick Launch Bar (LAVRAY-specific: New Tab, Private, Ask HAYA) */}
      <div className="grid grid-cols-3 gap-1.5">
        <QuickTile
          icon={<PlusCircle className="h-4 w-4" strokeWidth={1.75} />}
          label="New Tab"
          hint={`${MOD}T`}
          onClick={() => runAndClose(() => void window.lavray.createTab({ activate: true }))}
        />
        <QuickTile
          icon={<EyeOff className="h-4 w-4" strokeWidth={1.75} />}
          label="Private"
          onClick={() => runAndClose(() => void window.lavray.newPrivateWindow())}
        />
        <QuickTile
          icon={<HayaMark className="h-4 w-4" />}
          label="Ask HAYA"
          accent
          onClick={() => runAndClose(() => setAgentPanelOpen(true))}
        />
      </div>

      {/* Browsing Space Card */}
      <MenuSectionCard label="Workspace">
        <MenuRow
          icon={<History className="h-3.5 w-3.5" />}
          label="History"
          shortcut={`${MOD}Y`}
          onClick={() => runAndClose(() => setOverlayView('history'))}
        />
        <MenuRow
          icon={<Bookmark className="h-3.5 w-3.5" />}
          label="Bookmarks"
          shortcut={`${MOD}B`}
          onClick={() => runAndClose(() => setOverlayView('bookmarks'))}
        />
        <MenuRow
          icon={<Download className="h-3.5 w-3.5" />}
          label="Downloads"
          shortcut={`${MOD}J`}
          onClick={() => runAndClose(() => setOverlayView('downloads'))}
        />
        <MenuRow
          icon={<Puzzle className="h-3.5 w-3.5" />}
          label="Extensions"
          badge={
            enabledExtCount > 0 ? (
              <span className="rounded-full bg-lavray-elevated px-1.5 py-0.5 text-[9.5px] font-semibold text-lavray-secondary">
                {enabledExtCount} on
              </span>
            ) : undefined
          }
          onClick={() => runAndClose(() => setOverlayView('extensions'))}
        />
        <MenuRow
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
          label="VPN & Shield"
          badge={
            <span className={`rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold ${vpnPill.tone}`}>
              {vpnPill.label}
            </span>
          }
          onClick={() =>
            runAndClose(() => {
              setSettingsSection('vpn');
              setOverlayView('settings');
            })
          }
        />
      </MenuSectionCard>

      {/* Inline Display Control (Zoom + Fullscreen) */}
      <div className="flex items-center justify-between gap-2 rounded-xl border border-lavray-border/70 bg-lavray-surface/65 px-2.5 py-1.5">
        <span className="text-[11px] font-medium text-lavray-muted pl-0.5">Display</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!activeTab || isNewTab}
            onClick={() => {
              if (activeTab && !isNewTab) void window.lavray.setZoom(activeTab.id, 'out');
            }}
            aria-label="Zoom out"
            className="flex h-6 w-6 items-center justify-center rounded-lg border border-lavray-border/60 bg-lavray-bg/80 text-lavray-text hover:bg-lavray-elevated disabled:opacity-40 transition-colors motion-reduce:transition-none"
          >
            <Minus className="h-3 w-3" />
          </button>
          <button
            type="button"
            disabled={!activeTab || isNewTab}
            onClick={() => {
              if (activeTab && !isNewTab) void window.lavray.setZoom(activeTab.id, 'reset');
            }}
            title="Reset zoom to 100%"
            className="min-w-[44px] rounded-lg px-1.5 py-0.5 text-center font-mono text-[11px] font-semibold text-lavray-text hover:bg-lavray-elevated disabled:opacity-40 transition-colors motion-reduce:transition-none"
          >
            {zoomPct}%
          </button>
          <button
            type="button"
            disabled={!activeTab || isNewTab}
            onClick={() => {
              if (activeTab && !isNewTab) void window.lavray.setZoom(activeTab.id, 'in');
            }}
            aria-label="Zoom in"
            className="flex h-6 w-6 items-center justify-center rounded-lg border border-lavray-border/60 bg-lavray-bg/80 text-lavray-text hover:bg-lavray-elevated disabled:opacity-40 transition-colors motion-reduce:transition-none"
          >
            <Plus className="h-3 w-3" />
          </button>
          <span className="mx-1 h-4 w-px bg-lavray-border/80" />
          <button
            type="button"
            onClick={() => runAndClose(() => void window.lavray.toggleFullscreen())}
            title="Toggle fullscreen"
            aria-label="Toggle fullscreen"
            className="flex h-6 w-6 items-center justify-center rounded-lg border border-lavray-border/60 bg-lavray-bg/80 text-lavray-text hover:bg-lavray-elevated transition-colors motion-reduce:transition-none"
          >
            <Maximize2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Actions & Developer Tools Card */}
      <MenuSectionCard label="Tools">
        <MenuRow
          icon={<Search className="h-3.5 w-3.5" />}
          label="Find on Page"
          shortcut={`${MOD}F`}
          disabled={!activeTab || isNewTab}
          onClick={() => runAndClose(() => setFindBarOpen(true))}
        />
        <MenuRow
          icon={<Printer className="h-3.5 w-3.5" />}
          label="Print Page"
          shortcut={`${MOD}P`}
          disabled={!activeTab || isNewTab}
          onClick={() => runAndClose(() => { if (activeTab && !isNewTab) void window.lavray.printPage(activeTab.id); })}
        />
        <MenuRow
          icon={<Sparkles className="h-3.5 w-3.5" />}
          label="Intelligent Search"
          onClick={() => runAndClose(() => openLavraySearch(''))}
        />
        <MenuRow
          icon={<Command className="h-3.5 w-3.5" />}
          label="Command Palette"
          shortcut={`${MOD}K`}
          onClick={() => runAndClose(() => setCommandPaletteOpen(true))}
        />
        {/* Direct buttons preserved for instant access & E2E compatibility */}
        <MenuRow
          icon={<Wrench className="h-3.5 w-3.5" />}
          label="Developer Workbench"
          onClick={() => runAndClose(() => setOverlayView('devworkbench'))}
        />
        <MenuRow
          icon={<Server className="h-3.5 w-3.5" />}
          label="Local MCP Server"
          onClick={() => runAndClose(() => setOverlayView('mcp'))}
        />
        <MenuRow
          icon={<Code2 className="h-3.5 w-3.5" />}
          label="Developer Tools"
          disabled={!activeTab || isNewTab}
          onClick={() => runAndClose(() => { if (activeTab && !isNewTab) void window.lavray.openDevTools(activeTab.id); })}
        />

        {/* Expandable HAYA Studio Drawer */}
        <button
          type="button"
          aria-expanded={studioOpen}
          onClick={() => setStudioOpen((v) => !v)}
          className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-lavray-text hover:bg-lavray-elevated/80 transition-colors motion-reduce:transition-none"
        >
          <span className="flex items-center gap-2.5">
            <Bot className="h-3.5 w-3.5 text-lavray-accent" />
            <span className="font-medium">HAYA Studio</span>
          </span>
          {studioOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-lavray-muted" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-lavray-muted" />
          )}
        </button>

        {studioOpen && (
          <div className="ml-3 pl-2 border-l border-lavray-border/70 space-y-0.5 py-0.5">
            <MenuRow
              compact
              icon={<Sparkles className="h-3 w-3" />}
              label="Research Workspace"
              onClick={() => runAndClose(() => setOverlayView('intelligence'))}
            />
            <MenuRow
              compact
              icon={<Database className="h-3 w-3" />}
              label="Structured Extraction"
              onClick={() => runAndClose(() => setOverlayView('extract'))}
            />
            <MenuRow
              compact
              icon={<Bot className="h-3 w-3" />}
              label="Skills Library"
              onClick={() => runAndClose(() => setOverlayView('skills'))}
            />
            <MenuRow
              compact
              icon={<BookOpen className="h-3 w-3" />}
              label="Local Memory"
              onClick={() => runAndClose(() => setOverlayView('memory'))}
            />
            <MenuRow
              compact
              icon={<RotateCw className="h-3 w-3" />}
              label="Run History & Replay"
              onClick={() => runAndClose(() => setOverlayView('runs'))}
            />
            <MenuRow
              compact
              icon={<Shield className="h-3 w-3" />}
              label="Scheduled Tasks"
              onClick={() => runAndClose(() => setOverlayView('scheduler'))}
            />
            <MenuRow
              compact
              icon={<Activity className="h-3 w-3" />}
              label="Observability & Costs"
              onClick={() => runAndClose(() => setOverlayView('dashboard'))}
            />
          </div>
        )}
      </MenuSectionCard>

      {/* Footer Bar */}
      <div className="flex items-center justify-between gap-1.5 pt-0.5">
        <button
          type="button"
          onClick={() => runAndClose(() => setOverlayView('settings'))}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-lavray-border/70 bg-lavray-surface/70 px-2.5 py-1.5 text-[11.5px] font-medium text-lavray-text hover:bg-lavray-elevated/80 transition-colors motion-reduce:transition-none"
        >
          <Settings className="h-3.5 w-3.5 text-lavray-muted" />
          Settings
        </button>
        {agentBusy ? (
          <button
            type="button"
            onClick={() => runAndClose(onKillSwitch)}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-lavray-danger/40 bg-lavray-danger/12 px-2.5 py-1.5 text-[11.5px] font-semibold text-lavray-danger hover:bg-lavray-danger/18 transition-colors motion-reduce:transition-none"
          >
            <OctagonAlert className="h-3.5 w-3.5" />
            Stop HAYA
          </button>
        ) : (
          <button
            type="button"
            onClick={() => runAndClose(() => setOverlayView('audit'))}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-lavray-border/70 bg-lavray-surface/70 px-2.5 py-1.5 text-[11.5px] font-medium text-lavray-text hover:bg-lavray-elevated/80 transition-colors motion-reduce:transition-none"
          >
            <ShieldAlert className="h-3.5 w-3.5 text-lavray-muted" />
            Audit &amp; Rules
          </button>
        )}
      </div>
    </div>
  );
};

const QuickTile: React.FC<{
  icon: React.ReactNode;
  label: string;
  hint?: string;
  accent?: boolean;
  onClick: () => void;
}> = ({ icon, label, hint, accent, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    title={hint ? `${label} (${hint})` : label}
    className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-center transition-colors motion-reduce:transition-none ${
      accent
        ? 'border-lavray-accent/35 bg-lavray-accent/12 text-lavray-accent hover:bg-lavray-accent/18'
        : 'border-lavray-border/70 bg-lavray-surface/65 text-lavray-text hover:bg-lavray-elevated/80'
    }`}
  >
    <span>{icon}</span>
    <span className="text-[10.5px] font-medium leading-none">{label}</span>
  </button>
);

const MenuSectionCard: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children
}) => (
  <div className="rounded-xl border border-lavray-border/70 bg-lavray-surface/60 p-1 space-y-0.5">
    <div className="px-2 pt-1 pb-0.5 text-[9.5px] font-semibold uppercase tracking-[0.06em] text-lavray-muted">
      {label}
    </div>
    {children}
  </div>
);

const MenuRow: React.FC<{
  icon: React.ReactNode;
  label: string;
  shortcut?: string;
  badge?: React.ReactNode;
  disabled?: boolean;
  compact?: boolean;
  onClick: () => void;
}> = ({ icon, label, shortcut, badge, disabled, compact, onClick }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className={`flex w-full items-center justify-between gap-2 rounded-lg text-left text-lavray-text hover:bg-lavray-elevated/80 disabled:opacity-40 disabled:hover:bg-transparent transition-colors motion-reduce:transition-none ${
      compact ? 'px-2 py-1 text-[11px]' : 'px-2 py-1.5 text-[12px]'
    }`}
  >
    <span className="flex items-center gap-2.5 min-w-0">
      <span className="shrink-0 text-lavray-muted">{icon}</span>
      <span className="truncate">{label}</span>
    </span>
    <span className="flex items-center gap-1.5 shrink-0">
      {badge}
      {shortcut && <span className="font-mono text-[10px] text-lavray-muted">{shortcut}</span>}
    </span>
  </button>
);
