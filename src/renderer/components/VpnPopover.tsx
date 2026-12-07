import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownUp,
  CheckCircle2,
  Clock,
  Download,
  Globe,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Star,
  Unlock,
  Wifi,
  XCircle,
  Zap
} from 'lucide-react';
import type { VpnConnectionState, VpnLeakAuditResult, VpnServerProfile } from '@shared/types';
import { useLavrayStore } from '../store/useLavrayStore';
import { LavrayWordmark } from './BrandMarks';

interface Props {
  onClose: () => void;
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDuration(connectedAt: number | null, nowMs: number): string {
  if (!connectedAt) return '00:00';
  const totalSec = Math.max(0, Math.floor((nowMs - connectedAt) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function formatKbps(kbps: number | null): string {
  if (kbps === null || !Number.isFinite(kbps)) return '—';
  if (kbps >= 1000) return `${(kbps / 1000).toFixed(2)} Mbps`;
  return `${kbps.toFixed(1)} Kbps`;
}

const STATE_LABEL: Record<VpnConnectionState, string> = {
  disconnected: 'Disconnected',
  connecting: 'Connecting...',
  connected: 'Connected',
  reconnecting: 'Reconnecting...',
  disconnecting: 'Disconnecting...',
  error: 'Connection Error',
  permission_required: 'Permission Required',
  configuration_required: 'Setup Required'
};

export const VpnPopover: React.FC<Props> = ({ onClose }) => {
  const {
    vpnStatus,
    setVpnStatus,
    vpnServers,
    setVpnServers,
    setOverlayView,
    setSettingsSection,
    pushToast
  } = useLavrayStore();

  const [serverTab, setServerTab] = useState<'all' | 'favorites' | 'recent'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [probingLatency, setProbingLatency] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [auditResult, setAuditResult] = useState<VpnLeakAuditResult | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    void Promise.all([window.lavray.getVpnStatus(), window.lavray.listVpnServers()])
      .then(([st, srvs]) => {
        setVpnStatus(st);
        setVpnServers(srvs);
      })
      .catch(() => {});
  }, [setVpnStatus, setVpnServers]);

  useEffect(() => {
    if (vpnStatus?.state !== 'connected' || !vpnStatus.connectedAt) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [vpnStatus?.state, vpnStatus?.connectedAt]);

  const filteredServers = useMemo(() => {
    let list = vpnServers;
    if (serverTab === 'favorites') {
      list = list.filter((s) => s.favorite);
    } else if (serverTab === 'recent') {
      list = [...list]
        .filter((s) => Boolean(s.lastUsedAt))
        .sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0));
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.country.toLowerCase().includes(q) ||
          s.city.toLowerCase().includes(q) ||
          s.endpointHost.toLowerCase().includes(q)
      );
    }
    return list;
  }, [vpnServers, serverTab, searchQuery]);

  if (!vpnStatus) return null;

  const isConnected = vpnStatus.state === 'connected';
  const isTransitioning =
    vpnStatus.state === 'connecting' ||
    vpnStatus.state === 'reconnecting' ||
    vpnStatus.state === 'disconnecting';
  const hasMeasurableFastest = vpnServers.some((s) => s.available && typeof s.latencyMs === 'number');
  const selectedServer: VpnServerProfile | null =
    vpnStatus.activeServer ||
    vpnServers.find((s) => s.id === vpnStatus.settings.preferredServerId) ||
    vpnServers[0] ||
    null;

  const statusTone =
    isConnected
      ? 'text-lavray-success bg-lavray-success/12 border-lavray-success/35'
      : vpnStatus.trafficBlocked || vpnStatus.state === 'error'
      ? 'text-lavray-danger bg-lavray-danger/12 border-lavray-danger/35'
      : isTransitioning ||
        vpnStatus.state === 'permission_required' ||
        vpnStatus.state === 'configuration_required'
      ? 'text-lavray-warning bg-lavray-warning/12 border-lavray-warning/35'
      : 'text-lavray-muted bg-lavray-elevated/80 border-lavray-border';

  const scopeBadge =
    vpnStatus.protectionScope === 'system_pf_and_browser'
      ? 'System + PF + Browser'
      : vpnStatus.protectionScope === 'system_and_browser'
      ? 'System + Browser Tunnel'
      : vpnStatus.protectionScope === 'browser_guard_only'
      ? 'Browser Kill Switch Only'
      : 'No Active Tunnel';

  const handleConnect = async (serverId?: string, useFastest = false) => {
    setBusy(true);
    try {
      const next = await window.lavray.connectVpn({ serverId, useFastest });
      setVpnStatus(next);
      setVpnServers(await window.lavray.listVpnServers());
      if (next.state === 'connected') {
        pushToast(`VPN connected (${next.activeServer?.name || 'Tunnel'})`, 'success');
      } else if (next.lastError) {
        pushToast(next.lastError, 'warning');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'VPN connection failed', 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    try {
      const next = await window.lavray.disconnectVpn();
      setVpnStatus(next);
      pushToast('VPN disconnected cleanly', 'info');
    } finally {
      setBusy(false);
    }
  };

  const openVpnSettings = () => {
    setSettingsSection('vpn');
    setOverlayView('settings');
    onClose();
  };

  return (
    <div
      data-testid="vpn-popover"
      className="glass-popover lavray-popover-enter w-[360px] rounded-2xl border p-3.5 text-xs text-lavray-text space-y-3"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-lavray-border pb-2.5">
        <div className="flex items-center gap-2">
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-xl border ${statusTone}`}
          >
            {isConnected ? (
              <ShieldCheck className="h-4 w-4" />
            ) : vpnStatus.trafficBlocked ? (
              <ShieldAlert className="h-4 w-4" />
            ) : isTransitioning ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Shield className="h-4 w-4" />
            )}
          </span>
          <div>
            <div className="flex items-center gap-1.5 font-bold text-lavray-text">
              <LavrayWordmark /> <span>VPN</span>
              <span
                data-testid="vpn-status-badge"
                className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${statusTone}`}
              >
                {STATE_LABEL[vpnStatus.state]}
              </span>
            </div>
            <div className="text-[10.5px] text-lavray-muted">
              Scope: {scopeBadge}
              {vpnStatus.leakShield.splitTunnelActive ? ' · Split Tunnel Active' : ''}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={openVpnSettings}
          title="VPN Settings & Setup"
          aria-label="VPN Settings & Setup"
          className="rounded-lg p-1.5 text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text transition-colors"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Kill Switch Active Block Alert */}
      {vpnStatus.trafficBlocked && (
        <div
          data-testid="vpn-killswitch-alert"
          className="rounded-xl border border-lavray-danger/40 bg-lavray-danger/10 p-2.5 text-[11px] text-lavray-danger space-y-2"
        >
          <div className="flex items-start gap-1.5 font-medium">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span>
              {vpnStatus.settings.lastKillSwitchRecoveryPending ? 'Recovery Lockdown: ' : ''}
              {vpnStatus.blockReason || 'Kill Switch is blocking outbound browser traffic.'}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {selectedServer && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConnect(selectedServer.id)}
                className="rounded-lg bg-lavray-accent px-2.5 py-1 text-[10.5px] font-semibold text-lavray-accent-fg"
              >
                Reconnect VPN
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                const next = await window.lavray.recoverVpnNetwork();
                setVpnStatus(next);
                pushToast('Browser network traffic restored', 'warning');
              }}
              className="rounded-lg border border-lavray-danger/40 bg-lavray-surface px-2.5 py-1 text-[10.5px] font-semibold text-lavray-danger hover:bg-lavray-danger/10"
            >
              Recover Network
            </button>
          </div>
        </div>
      )}

      {/* Diagnostic / Error / Missing Runtime Notice */}
      {(vpnStatus.lastError ||
        (!isConnected &&
          !vpnStatus.capabilities.supportsSystemTunnel &&
          vpnServers.length === 0)) && (
        <div
          data-testid="vpn-diagnostic-banner"
          className="rounded-xl border border-lavray-warning/35 bg-lavray-warning/10 p-2.5 text-[11px] text-lavray-warning space-y-1"
        >
          <div className="font-semibold">
            {vpnStatus.state === 'permission_required'
              ? 'OS Authorization Required'
              : vpnStatus.state === 'configuration_required'
              ? 'Configuration Required'
              : vpnStatus.state === 'error'
              ? 'Tunnel Error'
              : 'Local Tunnel Setup Notice'}
          </div>
          <div className="leading-snug text-lavray-text/90">
            {vpnStatus.lastError || vpnStatus.capabilities.summaryReason}
          </div>
        </div>
      )}

      {/* Active Connection Telemetry & Primary Action */}
      <div className="rounded-xl border border-lavray-border bg-lavray-bg/80 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10.5px] uppercase tracking-wider text-lavray-muted">
              {isConnected ? 'Active Encrypted Tunnel' : 'Selected Server'}
            </div>
            <div className="truncate text-[12.5px] font-semibold text-lavray-text">
              {selectedServer ? `${selectedServer.name} (${selectedServer.country})` : 'No server selected'}
            </div>
            {selectedServer && (
              <div className="truncate text-[10.5px] text-lavray-muted">
                {selectedServer.endpointHost}
                {selectedServer.endpointPort ? `:${selectedServer.endpointPort}` : ''} ·{' '}
                {selectedServer.protocol === 'macos_ne' ? 'macOS System VPN' : 'WireGuard'}
                {vpnStatus.multiHopRoute
                  ? ` · Multi-Hop (${vpnStatus.multiHopRoute.entryServerName} → ${vpnStatus.multiHopRoute.exitServerName})`
                  : ''}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {selectedServer?.protocol === 'wireguard' && (
              <button
                type="button"
                title="Export WireGuard .conf profile"
                aria-label="Export WireGuard .conf profile"
                onClick={async () => {
                  try {
                    const res = await window.lavray.exportVpnProfile(selectedServer.id);
                    if (res.saved) pushToast('Exported WireGuard .conf profile', 'success');
                  } catch (err) {
                    pushToast(err instanceof Error ? err.message : 'Export failed', 'danger');
                  }
                }}
                className="rounded-lg border border-lavray-border bg-lavray-surface p-1.5 text-lavray-muted hover:text-lavray-text"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            )}
            {isConnected ? (
              <button
                type="button"
                data-testid="vpn-disconnect-btn"
                disabled={busy}
                onClick={() => void handleDisconnect()}
                className="shrink-0 rounded-xl bg-lavray-danger/15 border border-lavray-danger/35 px-3 py-1.5 text-[11.5px] font-semibold text-lavray-danger hover:bg-lavray-danger/22 disabled:opacity-50"
              >
                Disconnect
              </button>
            ) : (
              <button
                type="button"
                data-testid="vpn-connect-btn"
                disabled={busy || isTransitioning || !selectedServer}
                onClick={() => void handleConnect(selectedServer?.id)}
                className="shrink-0 rounded-xl bg-lavray-accent px-3 py-1.5 text-[11.5px] font-semibold text-lavray-accent-fg disabled:opacity-45"
              >
                {isTransitioning ? 'Working...' : 'Connect'}
              </button>
            )}
          </div>
        </div>

        {/* Real Metrics Grid (no fake telemetry) */}
        <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
          <div className="rounded-lg border border-lavray-border/70 bg-lavray-surface/70 px-2 py-1.5">
            <div className="text-lavray-muted flex items-center gap-1">
              <Globe className="h-3 w-3" /> Egress / Pre-VPN IP
            </div>
            <div className="font-mono font-medium text-lavray-text truncate mt-0.5">
              {vpnStatus.publicEgressIp || vpnStatus.assignedTunnelIpV4 || 'Not verified'}
            </div>
            {vpnStatus.preConnectPublicIp && (
              <div className="font-mono text-[9.5px] text-lavray-muted truncate">
                Pre-VPN: {vpnStatus.preConnectPublicIp}
              </div>
            )}
          </div>
          <div className="rounded-lg border border-lavray-border/70 bg-lavray-surface/70 px-2 py-1.5">
            <div className="text-lavray-muted flex items-center gap-1">
              <Clock className="h-3 w-3" /> Duration / RTT
            </div>
            <div className="font-mono font-medium text-lavray-text mt-0.5">
              {isConnected ? formatDuration(vpnStatus.connectedAt, nowMs) : '00:00'} ·{' '}
              {vpnStatus.latencyMs !== null ? `${vpnStatus.latencyMs}ms` : '—'}
            </div>
            <div className="text-[9.5px] text-lavray-muted truncate">
              {vpnStatus.lastHandshakeAt
                ? `HS: ${Math.max(0, Math.round((nowMs - vpnStatus.lastHandshakeAt) / 1000))}s ago`
                : vpnStatus.reconnectAttempts > 0
                ? `Retries: ${vpnStatus.reconnectAttempts}`
                : 'No handshake yet'}
            </div>
          </div>
          <div className="rounded-lg border border-lavray-border/70 bg-lavray-surface/70 px-2 py-1.5">
            <div className="text-lavray-muted flex items-center gap-1">
              <ArrowDownUp className="h-3 w-3" /> Transfer / Rate
            </div>
            <div className="font-mono font-medium text-lavray-text mt-0.5">
              {formatBytes(vpnStatus.bytesRx)} / {formatBytes(vpnStatus.bytesTx)}
            </div>
            <div className="font-mono text-[9.5px] text-lavray-muted truncate">
              ↓ {formatKbps(vpnStatus.bandwidthRxKbps)} · ↑ {formatKbps(vpnStatus.bandwidthTxKbps)}
            </div>
          </div>
          <div className="rounded-lg border border-lavray-border/70 bg-lavray-surface/70 px-2 py-1.5">
            <div className="text-lavray-muted flex items-center gap-1">
              <Wifi className="h-3 w-3" /> Route &amp; Network
            </div>
            <div className="font-mono font-medium text-lavray-text truncate mt-0.5">
              {vpnStatus.interfaceName || 'Inactive'}
              {vpnStatus.routeVerified ? ' (routed)' : ''}
            </div>
            <div className="text-[9.5px] text-lavray-muted truncate">
              Net: {vpnStatus.networkEnvironment.trustStatus}
              {vpnStatus.networkEnvironment.trustStatus !== 'trusted' &&
              vpnStatus.networkEnvironment.fingerprint ? (
                <button
                  type="button"
                  onClick={async () => {
                    const next = await window.lavray.trustCurrentVpnNetwork();
                    setVpnStatus(next);
                    pushToast('Current network fingerprint trusted', 'success');
                  }}
                  className="ml-1 underline text-lavray-accent hover:text-lavray-text"
                >
                  Trust
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Server Selection */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1 rounded-lg bg-lavray-bg p-0.5 border border-lavray-border/70">
            {(['all', 'favorites', 'recent'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setServerTab(tab)}
                className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium capitalize transition-colors ${
                  serverTab === tab
                    ? 'bg-lavray-surface text-lavray-text shadow-sm'
                    : 'text-lavray-muted hover:text-lavray-text'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={!hasMeasurableFastest || busy}
              onClick={() => void handleConnect(undefined, true)}
              title={
                hasMeasurableFastest
                  ? 'Connect to server with lowest measured latency'
                  : 'Measure latency on at least one available server first'
              }
              className="inline-flex items-center gap-1 rounded-md border border-lavray-border bg-lavray-bg px-2 py-0.5 text-[10.5px] font-medium hover:bg-lavray-elevated disabled:opacity-40"
            >
              <Zap className="h-3 w-3 text-lavray-accent" />
              Fastest
            </button>
            <button
              type="button"
              disabled={probingLatency || vpnServers.length === 0}
              onClick={async () => {
                setProbingLatency(true);
                try {
                  setVpnServers(await window.lavray.measureVpnLatencies());
                } finally {
                  setProbingLatency(false);
                }
              }}
              title="Measure real server latency"
              className="rounded-md border border-lavray-border bg-lavray-bg p-1 text-lavray-muted hover:text-lavray-text disabled:opacity-40"
            >
              <RefreshCw className={`h-3 w-3 ${probingLatency ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  const imported = await window.lavray.pickWireGuardConfigFile();
                  if (imported) {
                    setVpnServers(await window.lavray.listVpnServers());
                    setVpnStatus(await window.lavray.getVpnStatus());
                    pushToast(`Imported ${imported.name}`, 'success');
                  }
                } catch (err) {
                  pushToast(err instanceof Error ? err.message : 'Failed to import config', 'danger');
                }
              }}
              title="Import WireGuard .conf file"
              className="inline-flex items-center gap-0.5 rounded-md border border-lavray-border bg-lavray-bg px-1.5 py-0.5 text-[10.5px] font-medium hover:bg-lavray-elevated"
            >
              <Plus className="h-3 w-3" />
              .conf
            </button>
          </div>
        </div>

        {vpnServers.length > 0 && (
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter configured servers..."
            className="w-full rounded-lg border border-lavray-border bg-lavray-bg px-2.5 py-1 text-[11px] outline-none focus:border-lavray-accent"
          />
        )}

        <div className="max-h-36 overflow-y-auto space-y-1">
          {filteredServers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-lavray-border bg-lavray-bg/60 p-3 text-center space-y-1.5">
              <div className="font-medium text-lavray-text">No Configured VPN Servers</div>
              <div className="text-[10.5px] text-lavray-muted">
                Import a WireGuard `.conf` profile, sync from LAVRAY Cloud VPN, or add a macOS System VPN service.
              </div>
              <button
                type="button"
                onClick={openVpnSettings}
                className="inline-flex items-center gap-1 rounded-lg bg-lavray-accent/15 px-2.5 py-1 text-[11px] font-semibold text-lavray-accent hover:bg-lavray-accent/25"
              >
                Open VPN Setup
              </button>
            </div>
          ) : (
            filteredServers.map((srv) => {
              const active = vpnStatus.activeServer?.id === srv.id && isConnected;
              return (
                <div
                  key={srv.id}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-2 py-1.5 transition-colors ${
                    active
                      ? 'border-lavray-success/40 bg-lavray-success/8'
                      : 'border-lavray-border/60 bg-lavray-bg/70 hover:bg-lavray-elevated/60'
                  }`}
                >
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConnect(srv.id)}
                    className="flex-1 min-w-0 text-left"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-lavray-elevated px-1 py-0.2 text-[9.5px] font-bold text-lavray-secondary">
                        {srv.countryCode}
                      </span>
                      <span className="truncate font-medium text-lavray-text">{srv.name}</span>
                      {!srv.available && (
                        <span className="shrink-0 text-[9.5px] text-lavray-warning">Unavailable</span>
                      )}
                    </div>
                    <div className="truncate text-[10px] text-lavray-muted">
                      {srv.city || srv.endpointHost} ·{' '}
                      {srv.latencyMs !== null ? `${srv.latencyMs}ms` : 'Unmeasured'}
                      {typeof srv.successRate === 'number' ? ` · ${srv.successRate}% ok` : ''}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const next = await window.lavray.toggleVpnFavorite(srv.id, !srv.favorite);
                      setVpnServers(next);
                    }}
                    title={srv.favorite ? 'Remove from favorites' : 'Add to favorites'}
                    className={`p-1 rounded ${
                      srv.favorite ? 'text-lavray-warning' : 'text-lavray-muted hover:text-lavray-text'
                    }`}
                  >
                    <Star className="h-3 w-3" fill={srv.favorite ? 'currentColor' : 'none'} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Leak & Kill Switch Controls */}
      <div className="grid grid-cols-2 gap-1.5 border-t border-lavray-border pt-2.5 text-[11px]">
        <label className="flex items-center justify-between rounded-lg border border-lavray-border/70 bg-lavray-bg/60 px-2 py-1.5 cursor-pointer">
          <span className="flex items-center gap-1 font-medium text-lavray-text">
            {vpnStatus.settings.killSwitchEnabled ? (
              <Lock className="h-3 w-3 text-lavray-accent" />
            ) : (
              <Unlock className="h-3 w-3 text-lavray-muted" />
            )}
            Kill Switch
          </span>
          <input
            type="checkbox"
            {...({ switch: '' } as Record<string, string>)}
            checked={vpnStatus.settings.killSwitchEnabled}
            onChange={async (e) => {
              const next = await window.lavray.updateVpnSettings({ killSwitchEnabled: e.target.checked });
              setVpnStatus(next);
            }}
            className="h-3.5 w-3.5 accent-lavray-accent"
          />
        </label>

        <label className="flex items-center justify-between rounded-lg border border-lavray-border/70 bg-lavray-bg/60 px-2 py-1.5 cursor-pointer">
          <span className="font-medium text-lavray-text">WebRTC Shield</span>
          <input
            type="checkbox"
            {...({ switch: '' } as Record<string, string>)}
            checked={vpnStatus.settings.webrtcPolicy === 'disable_non_proxied_udp'}
            onChange={async (e) => {
              const next = await window.lavray.updateVpnSettings({
                webrtcPolicy: e.target.checked ? 'disable_non_proxied_udp' : 'default_public_interface_only'
              });
              setVpnStatus(next);
            }}
            className="h-3.5 w-3.5 accent-lavray-accent"
          />
        </label>
      </div>

      {/* Leak Audit Output */}
      {auditResult && (
        <div className="rounded-xl border border-lavray-border bg-lavray-bg p-2 space-y-1 text-[10.5px]">
          <div className="font-semibold text-lavray-text flex items-center justify-between">
            <span>Leak &amp; Tunnel Audit</span>
            <span className="text-lavray-muted">
              {new Date(auditResult.checkedAt).toLocaleTimeString()}
            </span>
          </div>
          {auditResult.observedSystemDnsServers.length > 0 && (
            <div className="text-[10px] text-lavray-muted truncate">
              OS DNS: <span className="font-mono">{auditResult.observedSystemDnsServers.join(', ')}</span>
            </div>
          )}
          {auditResult.observedNonTunnelGlobalIpv6.length > 0 && (
            <div className="text-[10px] text-lavray-warning truncate">
              Non-tunnel IPv6: <span className="font-mono">{auditResult.observedNonTunnelGlobalIpv6.join(', ')}</span>
            </div>
          )}
          {auditResult.checks.map((c) => (
            <div key={c.id} className="flex items-start gap-1.5">
              {c.status === 'pass' ? (
                <CheckCircle2 className="h-3 w-3 shrink-0 text-lavray-success mt-0.5" />
              ) : c.status === 'warn' ? (
                <AlertTriangle className="h-3 w-3 shrink-0 text-lavray-warning mt-0.5" />
              ) : (
                <XCircle className="h-3 w-3 shrink-0 text-lavray-danger mt-0.5" />
              )}
              <div className="min-w-0">
                <span className="font-medium text-lavray-text">{c.label}: </span>
                <span className="text-lavray-muted">{c.detail}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Footer */}
      <div className="flex items-center justify-between border-t border-lavray-border pt-2">
        <button
          type="button"
          disabled={auditing}
          onClick={async () => {
            setAuditing(true);
            try {
              setAuditResult(await window.lavray.runVpnLeakAudit(true));
            } finally {
              setAuditing(false);
            }
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-lavray-border bg-lavray-bg px-2.5 py-1 text-[11px] font-medium hover:bg-lavray-elevated"
        >
          <Activity className="h-3 w-3 text-lavray-accent" />
          {auditing ? 'Auditing...' : 'Leak Audit'}
        </button>
        <button
          type="button"
          onClick={openVpnSettings}
          className="inline-flex items-center gap-1 rounded-lg bg-lavray-elevated px-2.5 py-1 text-[11px] font-medium text-lavray-text hover:bg-lavray-hover"
        >
          VPN Settings &amp; Setup
        </button>
      </div>
    </div>
  );
};
