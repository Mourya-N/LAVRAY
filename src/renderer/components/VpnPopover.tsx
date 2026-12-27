import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Globe,
  Loader2,
  Lock,
  Power,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Star
} from 'lucide-react';
import type { VpnConnectionState, VpnServerProfile } from '@shared/types';
import {
  countryCodeToFlag,
  findGroupKeyForProfile,
  getDisplayCountryLabel,
  groupProfilesByCountry,
  isProfileConnectable,
  isVerifiedLocationMetadata,
  resolveSelectedProfile
} from '@shared/vpn-locations';
import { useLavrayStore } from '../store/useLavrayStore';
import { LavrayWordmark } from './BrandMarks';

interface Props {
  onClose: () => void;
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

const STATE_LABEL: Record<VpnConnectionState, string> = {
  disconnected: 'Disconnected',
  connecting: 'Connecting…',
  connected: 'Connected',
  reconnecting: 'Reconnecting…',
  disconnecting: 'Disconnecting…',
  error: 'Connection Failed',
  permission_required: 'Permission Required',
  configuration_required: 'Configuration Required'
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

  const [locationTab, setLocationTab] = useState<'all' | 'favorites' | 'recent'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
  const [expandedGroupKey, setExpandedGroupKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const inFlightRef = useRef(false);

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
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [vpnStatus?.state, vpnStatus?.connectedAt]);

  const locationGroups = useMemo(
    () => groupProfilesByCountry(vpnServers, { searchQuery, tab: locationTab }),
    [vpnServers, searchQuery, locationTab]
  );

  const selectedServer: VpnServerProfile | null = useMemo(() => {
    if (!vpnStatus) return null;
    if (vpnStatus.state === 'connected' && vpnStatus.activeServer) {
      return vpnStatus.activeServer;
    }
    if (selectedServerId) {
      const explicit = vpnServers.find((s) => s.id === selectedServerId);
      if (explicit) return explicit;
    }
    return resolveSelectedProfile(
      vpnServers,
      vpnStatus.settings.preferredServerId,
      vpnStatus.activeServer?.id
    );
  }, [vpnServers, vpnStatus, selectedServerId]);

  useEffect(() => {
    if (!expandedGroupKey && selectedServer && locationGroups.length > 0) {
      const key = findGroupKeyForProfile(locationGroups, selectedServer.id);
      const group = locationGroups.find((g) => g.key === key);
      if (group?.hasMultipleServers) {
        setExpandedGroupKey(group.key);
      }
    }
  }, [expandedGroupKey, selectedServer, locationGroups]);

  if (!vpnStatus) return null;

  const isConnected = vpnStatus.state === 'connected';
  const isTransitioning =
    vpnStatus.state === 'connecting' ||
    vpnStatus.state === 'reconnecting' ||
    vpnStatus.state === 'disconnecting';
  const hasServers = vpnServers.length > 0;
  const selectedConnectable = selectedServer ? isProfileConnectable(selectedServer) : false;
  const selectedFlag =
    selectedServer && isVerifiedLocationMetadata(selectedServer)
      ? countryCodeToFlag(selectedServer.countryCode)
      : '';
  const selectedCountryLabel = selectedServer ? getDisplayCountryLabel(selectedServer) : null;
  const selectedCity =
    selectedServer && isVerifiedLocationMetadata(selectedServer) && selectedServer.city?.trim()
      ? selectedServer.city.trim()
      : null;
  const selectedProtocolLabel = selectedServer
    ? selectedServer.protocol === 'macos_ne'
      ? 'macOS VPN'
      : 'WireGuard'
    : 'WireGuard';
  const ipv6Unprotected =
    isConnected &&
    !vpnStatus.assignedTunnelIpV6 &&
    vpnStatus.settings.ipv6Mode === 'system_default';

  const statusTone = isConnected
    ? 'text-lavray-success bg-lavray-success/12 border-lavray-success/35'
    : vpnStatus.trafficBlocked || vpnStatus.state === 'error'
    ? 'text-lavray-danger bg-lavray-danger/12 border-lavray-danger/35'
    : isTransitioning ||
      vpnStatus.state === 'permission_required' ||
      vpnStatus.state === 'configuration_required'
    ? 'text-lavray-warning bg-lavray-warning/12 border-lavray-warning/35'
    : 'text-lavray-muted bg-lavray-elevated/80 border-lavray-border';

  const heroRingTone = isConnected
    ? 'border-lavray-success/40 bg-lavray-success/10 text-lavray-success'
    : vpnStatus.trafficBlocked || vpnStatus.state === 'error'
    ? 'border-lavray-danger/40 bg-lavray-danger/10 text-lavray-danger'
    : isTransitioning
    ? 'border-lavray-accent/40 bg-lavray-accent/10 text-lavray-accent'
    : 'border-lavray-border-strong/70 bg-lavray-surface/90 text-lavray-secondary';

  const handleSelectProfile = async (profile: VpnServerProfile) => {
    if (!isProfileConnectable(profile)) return;
    setSelectedServerId(profile.id);
    if (!isConnected && !isTransitioning && profile.id !== vpnStatus.settings.preferredServerId) {
      try {
        const next = await window.lavray.updateVpnSettings({ preferredServerId: profile.id });
        setVpnStatus(next);
      } catch {
        // non-fatal preference persistence error
      }
    }
  };

  const handleConnect = async (serverId?: string) => {
    if (inFlightRef.current || busy || isTransitioning) return;
    const targetId = serverId ?? selectedServer?.id;
    if (!targetId) return;
    const targetProfile = vpnServers.find((s) => s.id === targetId);
    if (targetProfile && !isProfileConnectable(targetProfile)) {
      pushToast(
        targetProfile.availabilityReason || 'Selected location is currently unavailable.',
        'warning'
      );
      return;
    }

    inFlightRef.current = true;
    setBusy(true);
    try {
      const next = await window.lavray.connectVpn({ serverId: targetId });
      setVpnStatus(next);
      setVpnServers(await window.lavray.listVpnServers());
      if (next.state === 'connected') {
        pushToast(
          `Connected to ${next.activeServer ? getDisplayCountryLabel(next.activeServer) : 'VPN'}`,
          'success'
        );
      } else if (next.lastError) {
        pushToast(next.lastError, 'warning');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'VPN connection failed', 'danger');
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    if (inFlightRef.current || busy) return;
    inFlightRef.current = true;
    setBusy(true);
    try {
      const next = await window.lavray.disconnectVpn();
      setVpnStatus(next);
      pushToast('VPN disconnected', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to disconnect VPN', 'danger');
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  const openVpnSettings = () => {
    setSettingsSection('vpn');
    setOverlayView('settings');
    onClose();
  };

  const showLocationsTabs =
    vpnServers.some((s) => s.favorite) || vpnServers.some((s) => Boolean(s.lastUsedAt));

  return (
    <div
      data-testid="vpn-popover"
      className="glass-popover lavray-popover-enter w-[348px] max-w-[calc(100vw-24px)] rounded-2xl border p-4 text-xs text-lavray-text space-y-3.5 motion-reduce:animate-none"
    >
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <LavrayWordmark />
          <span className="text-[12.5px] font-semibold tracking-[-0.01em] text-lavray-text">
            VPN
          </span>
          <span
            data-testid="vpn-status-badge"
            role="status"
            aria-live="polite"
            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors motion-reduce:transition-none ${statusTone}`}
          >
            {STATE_LABEL[vpnStatus.state]}
          </span>
        </div>
        <button
          type="button"
          onClick={openVpnSettings}
          title="VPN Settings & Setup"
          aria-label="VPN Settings & Setup"
          className="rounded-lg p-1.5 text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lavray-accent/60"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Kill Switch Active Block Alert */}
      {vpnStatus.trafficBlocked && (
        <div
          data-testid="vpn-killswitch-alert"
          role="alert"
          className="rounded-xl border border-lavray-danger/40 bg-lavray-danger/10 p-3 text-[11px] text-lavray-danger space-y-2"
        >
          <div className="flex items-start gap-2 font-medium leading-snug">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              {vpnStatus.settings.lastKillSwitchRecoveryPending ? 'Recovery Lockdown: ' : ''}
              {vpnStatus.blockReason || 'Kill Switch is blocking outbound browser traffic.'}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {selectedServer && selectedConnectable && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConnect(selectedServer.id)}
                className="rounded-lg bg-lavray-accent px-2.5 py-1 text-[10.5px] font-semibold text-lavray-accent-fg hover:opacity-95 disabled:opacity-50"
              >
                Reconnect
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

      {/* Real Connection / Runtime Error Banner */}
      {vpnStatus.lastError && !vpnStatus.trafficBlocked && (
        <div
          data-testid="vpn-diagnostic-banner"
          role="alert"
          className="rounded-xl border border-lavray-warning/35 bg-lavray-warning/10 p-2.5 text-[11px] text-lavray-warning space-y-0.5"
        >
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{STATE_LABEL[vpnStatus.state]}</span>
          </div>
          <div className="leading-snug text-lavray-text/90">{vpnStatus.lastError}</div>
        </div>
      )}

      {/* Hero Connection Status & Primary CTA */}
      <div className="rounded-2xl border border-lavray-border/80 bg-lavray-bg/75 px-4 py-4 flex flex-col items-center text-center space-y-3 transition-colors motion-reduce:transition-none">
        <div
          className={`flex h-12 w-12 items-center justify-center rounded-full border-2 transition-colors duration-300 motion-reduce:transition-none ${heroRingTone}`}
        >
          {isTransitioning ? (
            <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" />
          ) : isConnected ? (
            <ShieldCheck className="h-5.5 w-5.5" strokeWidth={1.85} />
          ) : vpnStatus.trafficBlocked ? (
            <ShieldAlert className="h-5.5 w-5.5" strokeWidth={1.85} />
          ) : selectedFlag ? (
            <span className="text-2xl leading-none select-none" aria-hidden="true">
              {selectedFlag}
            </span>
          ) : (
            <Globe className="h-5 w-5" strokeWidth={1.7} />
          )}
        </div>

        <div className="space-y-0.5 max-w-full">
          <div className="text-[14px] font-semibold tracking-[-0.015em] text-lavray-text truncate">
            {isConnected && selectedCountryLabel
              ? `${selectedFlag ? `${selectedFlag} ` : ''}${selectedCountryLabel}`
              : selectedCountryLabel
              ? selectedCountryLabel
              : 'Not Protected'}
          </div>
          <div className="text-[11px] text-lavray-muted truncate">
            {isConnected
              ? [selectedCity || selectedServer?.name, selectedProtocolLabel]
                  .filter(Boolean)
                  .join(' · ')
              : selectedServer
              ? [
                  selectedCity || (isVerifiedLocationMetadata(selectedServer) ? selectedServer.name : null),
                  selectedProtocolLabel,
                  !selectedConnectable ? 'Unavailable' : null
                ]
                  .filter(Boolean)
                  .join(' · ')
              : 'Ready when your configuration is added'}
          </div>
        </div>

        {/* Real Connected Telemetry Strip (never fabricated) */}
        {isConnected && (
          <div className="w-full grid grid-cols-3 gap-1.5 pt-0.5 text-[10px]">
            <div className="rounded-lg border border-lavray-border/60 bg-lavray-surface/75 px-2 py-1.5">
              <div className="flex items-center justify-center gap-1 text-lavray-muted">
                <Clock className="h-2.5 w-2.5" />
                <span>Duration</span>
              </div>
              <div className="mt-0.5 font-mono font-semibold text-lavray-text">
                {formatDuration(vpnStatus.connectedAt, nowMs)}
              </div>
            </div>
            <div className="rounded-lg border border-lavray-border/60 bg-lavray-surface/75 px-2 py-1.5 min-w-0">
              <div className="text-lavray-muted">Public IP</div>
              <div
                className="mt-0.5 font-mono font-semibold text-lavray-text truncate"
                title={vpnStatus.publicEgressIp || 'Public IP not verified'}
              >
                {vpnStatus.publicEgressIp || 'Unverified'}
              </div>
            </div>
            <div className="rounded-lg border border-lavray-border/60 bg-lavray-surface/75 px-2 py-1.5">
              <div className="text-lavray-muted">Protocol</div>
              <div className="mt-0.5 font-semibold text-lavray-text truncate">
                {selectedProtocolLabel}
              </div>
            </div>
          </div>
        )}

        {ipv6Unprotected && (
          <div className="w-full rounded-lg border border-lavray-warning/30 bg-lavray-warning/10 px-2.5 py-1.5 text-[10px] text-lavray-warning text-left">
            IPv6 is using system routing because this profile has no IPv6 tunnel address.
          </div>
        )}

        {/* Primary Action Button */}
        {isConnected ? (
          <button
            type="button"
            data-testid="vpn-disconnect-btn"
            disabled={busy}
            onClick={() => void handleDisconnect()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-lavray-danger/35 bg-lavray-danger/12 px-4 py-2 text-[12.5px] font-semibold text-lavray-danger hover:bg-lavray-danger/18 disabled:opacity-50 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lavray-danger/50"
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
            ) : (
              <Power className="h-3.5 w-3.5" />
            )}
            Disconnect
          </button>
        ) : (
          <button
            type="button"
            data-testid="vpn-connect-btn"
            disabled={busy || isTransitioning || !selectedServer || !selectedConnectable}
            onClick={() => void handleConnect(selectedServer?.id)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-lavray-accent px-4 py-2 text-[12.5px] font-semibold text-lavray-accent-fg shadow-sm hover:opacity-95 disabled:opacity-45 transition-all motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lavray-accent/60 focus-visible:ring-offset-1 focus-visible:ring-offset-lavray-bg"
          >
            {busy || isTransitioning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
            ) : (
              <Power className="h-3.5 w-3.5" />
            )}
            {vpnStatus.state === 'reconnecting'
              ? 'Reconnecting…'
              : vpnStatus.state === 'disconnecting'
              ? 'Disconnecting…'
              : busy || vpnStatus.state === 'connecting'
              ? 'Connecting…'
              : 'Connect'}
          </button>
        )}
      </div>

      {/* Empty State vs Country Selection List */}
      {!hasServers ? (
        <div
          data-testid="vpn-empty-state"
          className="rounded-2xl border border-dashed border-lavray-border-strong/70 bg-lavray-surface/55 px-4 py-4 text-center space-y-2.5"
        >
          <div className="text-[12px] font-semibold text-lavray-text">
            No Configured VPN Servers
          </div>
          <p className="text-[11px] leading-relaxed text-lavray-muted">
            Connect your VPN configuration to explore available locations. Import your WireGuard
            configuration or add your own server.
          </p>
          <button
            type="button"
            data-testid="vpn-add-config-btn"
            onClick={openVpnSettings}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-lavray-accent/14 px-3.5 py-1.5 text-[11.5px] font-semibold text-lavray-accent hover:bg-lavray-accent/22 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lavray-accent/60"
          >
            Add VPN Configuration
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-lavray-muted">
              Locations
            </span>
            {showLocationsTabs && (
              <div className="flex items-center gap-0.5 rounded-lg border border-lavray-border/70 bg-lavray-bg/70 p-0.5">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'favorites', label: 'Saved' },
                    { id: 'recent', label: 'Recent' }
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setLocationTab(tab.id)}
                    className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition-colors motion-reduce:transition-none ${
                      locationTab === tab.id
                        ? 'bg-lavray-surface text-lavray-text shadow-sm'
                        : 'text-lavray-muted hover:text-lavray-text'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {vpnServers.length > 1 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-lavray-muted" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search countries or locations…"
                aria-label="Search countries or locations"
                className="w-full rounded-xl border border-lavray-border bg-lavray-bg/80 pl-8 pr-2.5 py-1.5 text-[11.5px] text-lavray-text placeholder:text-lavray-muted outline-none focus:border-lavray-accent transition-colors motion-reduce:transition-none"
              />
            </div>
          )}

          <div
            data-testid="vpn-location-list"
            className="max-h-48 overflow-y-auto space-y-1 pr-0.5"
          >
            {locationGroups.length === 0 ? (
              <div className="rounded-xl border border-lavray-border/60 bg-lavray-bg/60 px-3 py-3 text-center text-[11px] text-lavray-muted">
                No matching configured locations.
              </div>
            ) : (
              locationGroups.map((group) => {
                const isExpanded = group.hasMultipleServers && expandedGroupKey === group.key;
                const containsSelected = selectedServer
                  ? group.servers.some((s) => s.id === selectedServer.id)
                  : false;
                const containsActive =
                  isConnected && vpnStatus.activeServer
                    ? group.servers.some((s) => s.id === vpnStatus.activeServer!.id)
                    : false;
                const singleServer = !group.hasMultipleServers ? group.servers[0] : null;

                return (
                  <div key={group.key} className="space-y-1">
                    <div
                      className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 transition-colors motion-reduce:transition-none ${
                        containsActive
                          ? 'border-lavray-success/40 bg-lavray-success/10'
                          : containsSelected
                          ? 'border-lavray-accent/45 bg-lavray-accent/10'
                          : group.hasAvailable
                          ? 'border-lavray-border/60 bg-lavray-surface/55 hover:bg-lavray-elevated/70'
                          : 'border-lavray-border/40 bg-lavray-bg/40 opacity-65'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={!group.hasAvailable && !group.hasMultipleServers}
                        aria-expanded={group.hasMultipleServers ? isExpanded : undefined}
                        onClick={() => {
                          if (group.hasMultipleServers) {
                            setExpandedGroupKey(isExpanded ? null : group.key);
                          } else if (singleServer) {
                            void handleSelectProfile(singleServer);
                          }
                        }}
                        className="flex flex-1 min-w-0 items-center gap-2.5 text-left disabled:cursor-not-allowed focus-visible:outline-none"
                      >
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-lavray-border/60 bg-lavray-bg text-base leading-none">
                          {group.flag ? (
                            <span aria-hidden="true">{group.flag}</span>
                          ) : (
                            <Globe className="h-3.5 w-3.5 text-lavray-muted" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[12px] font-medium text-lavray-text">
                              {group.country}
                            </span>
                            {group.hasFavorite && (
                              <Star
                                className="h-2.5 w-2.5 shrink-0 text-lavray-warning"
                                fill="currentColor"
                              />
                            )}
                          </div>
                          <div className="truncate text-[10px] text-lavray-muted">
                            {group.hasAvailable
                              ? [
                                  group.totalCount > 1
                                    ? `${group.availableCount} ${group.availableCount === 1 ? 'location' : 'locations'}`
                                    : group.isVerifiedCountry && singleServer?.city?.trim()
                                    ? singleServer.city.trim()
                                    : 'Available',
                                  group.lowestLatencyMs !== null
                                    ? `${group.lowestLatencyMs} ms`
                                    : null
                                ]
                                  .filter(Boolean)
                                  .join(' · ')
                              : 'Unavailable'}
                          </div>
                        </div>
                      </button>

                      {group.hasMultipleServers ? (
                        <button
                          type="button"
                          onClick={() => setExpandedGroupKey(isExpanded ? null : group.key)}
                          aria-label={isExpanded ? `Collapse ${group.country}` : `Expand ${group.country}`}
                          className="rounded-lg p-1 text-lavray-muted hover:text-lavray-text"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                      ) : singleServer ? (
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              const next = await window.lavray.toggleVpnFavorite(
                                singleServer.id,
                                !singleServer.favorite
                              );
                              setVpnServers(next);
                            }}
                            aria-label={
                              singleServer.favorite ? 'Remove from saved locations' : 'Save location'
                            }
                            className={`rounded-md p-1 transition-colors motion-reduce:transition-none ${
                              singleServer.favorite
                                ? 'text-lavray-warning'
                                : 'text-lavray-muted/70 hover:text-lavray-text'
                            }`}
                          >
                            <Star
                              className="h-3 w-3"
                              fill={singleServer.favorite ? 'currentColor' : 'none'}
                            />
                          </button>
                          {containsActive ? (
                            <Check className="h-3.5 w-3.5 text-lavray-success mr-0.5" />
                          ) : containsSelected ? (
                            <Check className="h-3.5 w-3.5 text-lavray-accent mr-0.5" />
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    {/* Multi-server city/location picker */}
                    {isExpanded && (
                      <div className="ml-4 pl-2.5 border-l border-lavray-border/70 space-y-1">
                        {group.servers.map((srv) => {
                          const connectable = isProfileConnectable(srv);
                          const srvSelected = selectedServer?.id === srv.id;
                          const srvActive = isConnected && vpnStatus.activeServer?.id === srv.id;
                          return (
                            <div
                              key={srv.id}
                              className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 transition-colors motion-reduce:transition-none ${
                                srvActive
                                  ? 'border-lavray-success/40 bg-lavray-success/8'
                                  : srvSelected
                                  ? 'border-lavray-accent/40 bg-lavray-accent/8'
                                  : connectable
                                  ? 'border-lavray-border/50 bg-lavray-bg/70 hover:bg-lavray-elevated/60'
                                  : 'border-lavray-border/30 bg-lavray-bg/35 opacity-60'
                              }`}
                            >
                              <button
                                type="button"
                                disabled={!connectable}
                                onClick={() => void handleSelectProfile(srv)}
                                className="flex-1 min-w-0 text-left disabled:cursor-not-allowed"
                              >
                                <div className="truncate text-[11px] font-medium text-lavray-text">
                                  {srv.city?.trim() || srv.name}
                                </div>
                                <div className="truncate text-[9.5px] text-lavray-muted">
                                  {srv.city?.trim() ? `${srv.name} · ` : ''}
                                  {connectable
                                    ? srv.latencyMs !== null
                                      ? `${srv.latencyMs} ms`
                                      : 'Available'
                                    : srv.availabilityReason || 'Unavailable'}
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const next = await window.lavray.toggleVpnFavorite(
                                    srv.id,
                                    !srv.favorite
                                  );
                                  setVpnServers(next);
                                }}
                                aria-label={srv.favorite ? 'Remove favorite' : 'Add favorite'}
                                className={`rounded p-0.5 ${
                                  srv.favorite
                                    ? 'text-lavray-warning'
                                    : 'text-lavray-muted/70 hover:text-lavray-text'
                                }`}
                              >
                                <Star
                                  className="h-2.5 w-2.5"
                                  fill={srv.favorite ? 'currentColor' : 'none'}
                                />
                              </button>
                              {(srvActive || srvSelected) && (
                                <Check
                                  className={`h-3 w-3 shrink-0 ${
                                    srvActive ? 'text-lavray-success' : 'text-lavray-accent'
                                  }`}
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Footer: subtle Kill Switch status + secondary Advanced Configuration */}
      <div className="flex items-center justify-between gap-2 border-t border-lavray-border/70 pt-2.5">
        <span className="inline-flex items-center gap-1.5 text-[10.5px] text-lavray-muted">
          <Lock
            className={`h-3 w-3 ${
              vpnStatus.settings.killSwitchEnabled ? 'text-lavray-success' : 'text-lavray-muted'
            }`}
          />
          <span>
            Kill Switch {vpnStatus.settings.killSwitchEnabled ? 'On' : 'Off'}
          </span>
        </span>
        <button
          type="button"
          data-testid="vpn-advanced-config-btn"
          onClick={openVpnSettings}
          className="inline-flex items-center gap-1.5 rounded-lg border border-lavray-border bg-lavray-surface/75 px-2.5 py-1 text-[11px] font-medium text-lavray-secondary hover:bg-lavray-elevated hover:text-lavray-text transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lavray-accent/60"
        >
          <SlidersHorizontal className="h-3 w-3" />
          Advanced Configuration
        </button>
      </div>
    </div>
  );
};
