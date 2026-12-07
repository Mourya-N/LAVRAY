import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cloud,
  KeyRound,
  Lock,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle
} from 'lucide-react';
import {
  DEFAULT_DOH_PROVIDERS,
  type VpnDnsMode,
  type VpnIpv6Mode,
  type VpnKillSwitchMode,
  type VpnLeakAuditResult,
  type VpnWebRtcPolicy
} from '@shared/types';
import { useLavrayStore } from '../../store/useLavrayStore';

export const VpnSettingsSection: React.FC = () => {
  const { vpnStatus, setVpnStatus, vpnServers, setVpnServers, pushToast } = useLavrayStore();

  const [confText, setConfText] = useState('');
  const [confName, setConfName] = useState('');
  const [confCountry, setConfCountry] = useState('');
  const [confCity, setConfCity] = useState('');
  const [showPasteConf, setShowPasteConf] = useState(false);
  const [busy, setBusy] = useState(false);
  const [auditResult, setAuditResult] = useState<VpnLeakAuditResult | null>(null);
  const [dohUrlDraft, setDohUrlDraft] = useState(vpnStatus?.settings.dohTemplateUrl || DEFAULT_DOH_PROVIDERS[0].template);

  useEffect(() => {
    void Promise.all([window.lavray.getVpnStatus(), window.lavray.listVpnServers()])
      .then(([st, srvs]) => {
        setVpnStatus(st);
        setVpnServers(srvs);
        setDohUrlDraft(st.settings.dohTemplateUrl);
      })
      .catch(() => {});
  }, [setVpnStatus, setVpnServers]);

  if (!vpnStatus) {
    return (
      <div className="rounded-xl border border-lavray-border bg-lavray-surface p-4 text-xs text-lavray-muted">
        Loading VPN runtime diagnostics...
      </div>
    );
  }

  const updateVpn = async (patch: Record<string, unknown>, msg = 'VPN preference updated') => {
    try {
      const next = await window.lavray.updateVpnSettings(patch);
      setVpnStatus(next);
      pushToast(msg, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to update VPN setting', 'danger');
    }
  };

  const caps = vpnStatus.capabilities;
  const st = vpnStatus.settings;

  return (
    <div data-testid="vpn-settings-section" className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold tracking-[-0.01em]">
            LAVRAY VPN &amp; Encrypted Tunnel
          </h2>
          <p className="mt-0.5 text-[12px] text-lavray-muted">
            WireGuard OS-level encrypted tunneling paired with Chromium DoH, IPv6, WebRTC, and Kill Switch leak protection.
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
            vpnStatus.state === 'connected'
              ? 'border-lavray-success/35 bg-lavray-success/12 text-lavray-success'
              : vpnStatus.trafficBlocked || vpnStatus.state === 'error'
              ? 'border-lavray-danger/35 bg-lavray-danger/12 text-lavray-danger'
              : 'border-lavray-border bg-lavray-surface text-lavray-muted'
          }`}
        >
          {vpnStatus.state.replace(/_/g, ' ')}
        </span>
      </div>

      {/* Platform Runtime & Capability Verification */}
      <div className="rounded-xl border border-lavray-border bg-lavray-surface p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-[12.5px] text-lavray-text">
            <ShieldCheck className="h-4 w-4 text-lavray-accent" />
            Platform Tunnel Runtime Diagnostics
          </div>
          <span className="font-mono text-[11px] text-lavray-muted">
            {caps.platform} / {caps.arch}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11.5px]">
          <div className="rounded-lg border border-lavray-border/70 bg-lavray-bg px-3 py-2">
            <div className="text-lavray-muted">WireGuard CLI Runtime</div>
            <div className="font-medium mt-0.5 text-lavray-text">
              {caps.wireguardCliAvailable ? (
                <span className="text-lavray-success">Available ({caps.wgQuickBinaryPath})</span>
              ) : (
                <span className="text-lavray-warning">Not installed on host</span>
              )}
            </div>
          </div>
          <div className="rounded-lg border border-lavray-border/70 bg-lavray-bg px-3 py-2">
            <div className="text-lavray-muted">Current Protection Scope</div>
            <div className="font-medium mt-0.5 text-lavray-text">
              {vpnStatus.protectionScope === 'system_pf_and_browser'
                ? 'System + macOS PF + Browser'
                : vpnStatus.protectionScope === 'system_and_browser'
                ? 'System Tunnel + Browser Leak Shield'
                : vpnStatus.protectionScope === 'browser_guard_only'
                ? 'LAVRAY Browser Kill Switch Only'
                : 'Unprotected (VPN Disconnected)'}
            </div>
          </div>
        </div>

        {caps.summaryReason && (
          <div className="rounded-lg border border-lavray-warning/35 bg-lavray-warning/10 px-3 py-2 text-[11.5px] text-lavray-text">
            <span className="font-semibold text-lavray-warning">Setup Notice: </span>
            {caps.summaryReason}
          </div>
        )}

        {caps.macosSystemServices.length > 0 && (
          <div className="pt-1 space-y-1.5">
            <div className="text-[11px] font-medium text-lavray-muted">
              Detected macOS System VPN Profiles (`scutil --nc`):
            </div>
            <div className="flex flex-wrap gap-1.5">
              {caps.macosSystemServices.map((svc) => (
                <button
                  key={svc.name}
                  type="button"
                  onClick={async () => {
                    const added = await window.lavray.addMacOsVpnService({ serviceName: svc.name });
                    setVpnServers(await window.lavray.listVpnServers());
                    pushToast(`Added macOS VPN profile: ${added.name}`, 'success');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-lavray-border bg-lavray-bg px-2.5 py-1 text-[11px] font-medium hover:border-lavray-accent"
                >
                  <Plus className="h-3 w-3" />
                  {svc.name} ({svc.status})
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Curve25519 Device Identity Keypair (Private key stays in SecretVault) */}
      <div className="rounded-xl border border-lavray-border bg-lavray-surface p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-lavray-text">
              <KeyRound className="h-4 w-4 text-lavray-accent" />
              Device WireGuard Keypair (Curve25519)
            </div>
            <p className="text-[11px] text-lavray-muted mt-0.5">
              Private key is sealed in OS keychain (`safeStorage`) and never exposed to the UI or server. Share only your Public Key.
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              const kp = await window.lavray.generateVpnKeyPair(Boolean(vpnStatus.devicePublicKey));
              setVpnStatus(await window.lavray.getVpnStatus());
              pushToast(`Generated Curve25519 key: ${kp.publicKey.slice(0, 12)}...`, 'success');
            }}
            className="shrink-0 rounded-lg border border-lavray-border bg-lavray-bg px-3 py-1.5 text-[11.5px] font-medium hover:bg-lavray-elevated"
          >
            {vpnStatus.devicePublicKey ? 'Rotate Keypair' : 'Generate Keypair'}
          </button>
        </div>
        <div className="rounded-lg border border-lavray-border/70 bg-lavray-bg px-3 py-2 font-mono text-[11px] text-lavray-text break-all">
          {vpnStatus.devicePublicKey || 'Not generated yet'}
        </div>
      </div>

      {/* Configured Servers & Cloud Control Plane */}
      <div className="rounded-xl border border-lavray-border bg-lavray-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[12.5px] font-semibold text-lavray-text">VPN Servers &amp; Profiles</div>
            <div className="text-[11px] text-lavray-muted">
              Only genuinely imported WireGuard configurations, macOS VPN services, or registered LAVRAY Cloud nodes appear here.
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await window.lavray.pickWireGuardConfigFile();
                  if (res) {
                    setVpnServers(await window.lavray.listVpnServers());
                    setVpnStatus(await window.lavray.getVpnStatus());
                    pushToast(`Imported ${res.name}`, 'success');
                  }
                } catch (err) {
                  pushToast(err instanceof Error ? err.message : 'Import failed', 'danger');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-lavray-accent px-2.5 py-1.5 text-[11.5px] font-medium text-lavray-accent-fg"
            >
              <Plus className="h-3.5 w-3.5" />
              Import .conf File
            </button>
            <button
              type="button"
              onClick={() => setShowPasteConf((v) => !v)}
              className="rounded-lg border border-lavray-border bg-lavray-bg px-2.5 py-1.5 text-[11.5px] font-medium hover:bg-lavray-elevated"
            >
              Paste .conf
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const srvs = await window.lavray.refreshCloudVpnServers();
                  setVpnServers(srvs);
                  pushToast(
                    srvs.some((s) => s.source === 'lavray_cloud')
                      ? 'Synced LAVRAY Cloud VPN nodes'
                      : 'Cloud reachable, but no VPN server nodes are deployed on backend',
                    'info'
                  );
                } catch (err) {
                  pushToast(err instanceof Error ? err.message : 'Cloud VPN sync failed', 'danger');
                } finally {
                  setBusy(false);
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-lavray-border bg-lavray-bg px-2.5 py-1.5 text-[11.5px] font-medium hover:bg-lavray-elevated"
            >
              <Cloud className="h-3.5 w-3.5 text-lavray-accent" />
              Sync Cloud Nodes
            </button>
          </div>
        </div>

        {showPasteConf && (
          <div className="rounded-xl border border-lavray-border bg-lavray-bg p-3 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                value={confName}
                onChange={(e) => setConfName(e.target.value)}
                placeholder="Label (e.g. Frankfurt WG)"
                className="rounded-lg border border-lavray-border bg-lavray-surface px-2.5 py-1.5 text-[12px] outline-none focus:border-lavray-accent"
              />
              <input
                value={confCountry}
                onChange={(e) => setConfCountry(e.target.value)}
                placeholder="Country (e.g. Germany)"
                className="rounded-lg border border-lavray-border bg-lavray-surface px-2.5 py-1.5 text-[12px] outline-none focus:border-lavray-accent"
              />
              <input
                value={confCity}
                onChange={(e) => setConfCity(e.target.value)}
                placeholder="City (e.g. Frankfurt)"
                className="rounded-lg border border-lavray-border bg-lavray-surface px-2.5 py-1.5 text-[12px] outline-none focus:border-lavray-accent"
              />
            </div>
            <textarea
              rows={6}
              value={confText}
              onChange={(e) => setConfText(e.target.value)}
              placeholder={'[Interface]\nPrivateKey = ...\nAddress = 10.66.0.2/32\nDNS = 1.1.1.1\n\n[Peer]\nPublicKey = ...\nEndpoint = vpn.example.com:51820\nAllowedIPs = 0.0.0.0/0'}
              className="w-full rounded-lg border border-lavray-border bg-lavray-surface p-2.5 font-mono text-[11.5px] outline-none focus:border-lavray-accent"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPasteConf(false)}
                className="rounded-lg border border-lavray-border px-3 py-1 text-[11.5px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const added = await window.lavray.importWireGuardConfig({
                      configText: confText,
                      ...(confName.trim() ? { name: confName.trim() } : {}),
                      ...(confCountry.trim() ? { country: confCountry.trim() } : {}),
                      ...(confCity.trim() ? { city: confCity.trim() } : {})
                    });
                    setVpnServers(await window.lavray.listVpnServers());
                    setVpnStatus(await window.lavray.getVpnStatus());
                    setConfText('');
                    setConfName('');
                    setShowPasteConf(false);
                    pushToast(`Imported & sealed keys for ${added.name}`, 'success');
                  } catch (err) {
                    pushToast(err instanceof Error ? err.message : 'Invalid WireGuard config', 'danger');
                  }
                }}
                className="rounded-lg bg-lavray-accent px-3 py-1 text-[11.5px] font-medium text-lavray-accent-fg"
              >
                Validate &amp; Save
              </button>
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          {vpnServers.length === 0 ? (
            <div className="rounded-lg border border-dashed border-lavray-border bg-lavray-bg px-3 py-4 text-center text-[11.5px] text-lavray-muted">
              No VPN profiles configured yet. Import a WireGuard `.conf` or deploy a node from{' '}
              <code className="font-mono">deploy/wireguard/</code>.
            </div>
          ) : (
            vpnServers.map((srv) => {
              const active = vpnStatus.activeServer?.id === srv.id && vpnStatus.state === 'connected';
              const needsCloudReg = srv.source === 'lavray_cloud' && !srv.hasPrivateKey;
              return (
                <div
                  key={srv.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-lavray-border bg-lavray-bg px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 font-medium text-lavray-text">
                      <span className="rounded bg-lavray-elevated px-1.5 py-0.5 text-[10px] font-bold">
                        {srv.countryCode}
                      </span>
                      <span className="truncate">{srv.name}</span>
                      <span className="text-[10.5px] text-lavray-muted">({srv.protocol})</span>
                    </div>
                    <div className="text-[11px] text-lavray-muted truncate">
                      {srv.endpointHost}
                      {srv.endpointPort ? `:${srv.endpointPort}` : ''} ·{' '}
                      {srv.tunnelAddressV4 || 'Unassigned IP'} ·{' '}
                      {srv.latencyMs !== null ? `${srv.latencyMs}ms` : 'Unmeasured'}
                      {srv.availabilityReason ? ` · ${srv.availabilityReason}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {needsCloudReg && srv.cloudServerId && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await window.lavray.registerCloudVpnDevice(srv.cloudServerId!);
                            setVpnServers(await window.lavray.listVpnServers());
                            pushToast('Device public key registered with Cloud node', 'success');
                          } catch (err) {
                            pushToast(err instanceof Error ? err.message : 'Registration failed', 'danger');
                          }
                        }}
                        className="rounded-lg border border-lavray-accent/40 bg-lavray-accent/10 px-2.5 py-1 text-[11px] font-medium text-lavray-accent"
                      >
                        Register Key
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        const next = active
                          ? await window.lavray.disconnectVpn()
                          : await window.lavray.connectVpn({ serverId: srv.id });
                        setVpnStatus(next);
                        setVpnServers(await window.lavray.listVpnServers());
                      }}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                        active
                          ? 'bg-lavray-danger/15 text-lavray-danger'
                          : 'bg-lavray-surface border border-lavray-border hover:border-lavray-accent'
                      }`}
                    >
                      {active ? 'Disconnect' : 'Connect'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        setVpnServers(await window.lavray.removeVpnServer(srv.id));
                        setVpnStatus(await window.lavray.getVpnStatus());
                      }}
                      title="Delete VPN Profile"
                      className="rounded-lg p-1.5 text-lavray-muted hover:text-lavray-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Connection & Leak Prevention Controls */}
      <div className="rounded-xl border border-lavray-border bg-lavray-surface p-4 space-y-3">
        <div className="flex items-center gap-2 text-[12.5px] font-semibold text-lavray-text">
          <Lock className="h-4 w-4 text-lavray-accent" />
          Kill Switch, DNS, IPv6 &amp; WebRTC Leak Shield
        </div>

        <div className="space-y-1 border-b border-lavray-border pb-3">
          <VpnToggleRow
            label="Kill Switch (Fail-Closed Traffic Block)"
            description="Automatically severs pooled sockets and blocks outbound browser traffic if the VPN tunnel drops unexpectedly or switches servers."
            checked={st.killSwitchEnabled}
            onChange={(v) => void updateVpn({ killSwitchEnabled: v })}
          />
          <VpnToggleRow
            label="Block browser traffic during connection handshake"
            description="Locks outbound HTTP/WebSocket traffic immediately while establishing tunnel."
            checked={st.blockBeforeTunnel}
            onChange={(v) => void updateVpn({ blockBeforeTunnel: v })}
          />
          <VpnToggleRow
            label="Auto-connect on browser launch"
            description="Starts preferred or fastest configured VPN server automatically without blocking window startup."
            checked={st.autoConnectOnLaunch}
            onChange={(v) => void updateVpn({ autoConnectOnLaunch: v })}
          />
          <VpnToggleRow
            label="Prefer Fastest Server (measured RTT)"
            description="Automatically selects the available server with lowest measured latency."
            checked={st.fastestServerEnabled}
            onChange={(v) => void updateVpn({ fastestServerEnabled: v })}
          />
          <VpnToggleRow
            label="Auto-reconnect after unexpected tunnel drop"
            description="Retries connection with exponential backoff while Kill Switch holds traffic blocked."
            checked={st.autoReconnect}
            onChange={(v) => void updateVpn({ autoReconnect: v })}
          />
          <VpnToggleRow
            label="Connection & drop notifications"
            checked={st.notificationsEnabled}
            onChange={(v) => void updateVpn({ notificationsEnabled: v })}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div>
            <label className="block text-[11.5px] font-medium text-lavray-secondary mb-1">
              Kill Switch Scope Mode
            </label>
            <select
              value={st.killSwitchMode}
              onChange={(e) => void updateVpn({ killSwitchMode: e.target.value as VpnKillSwitchMode })}
              className="w-full rounded-lg border border-lavray-border bg-lavray-bg px-2.5 py-1.5 text-[12px] outline-none focus:border-lavray-accent"
            >
              <option value="browser_only">LAVRAY Browser Traffic Guard (No root required)</option>
              <option value="browser_and_system_pf" disabled={!caps.supportsSystemKillSwitch}>
                Browser + macOS PF Anchor (Requires root PF rules)
              </option>
            </select>
          </div>

          <div>
            <label className="block text-[11.5px] font-medium text-lavray-secondary mb-1">
              WebRTC IP Leak Policy
            </label>
            <select
              value={st.webrtcPolicy}
              onChange={(e) => void updateVpn({ webrtcPolicy: e.target.value as VpnWebRtcPolicy })}
              className="w-full rounded-lg border border-lavray-border bg-lavray-bg px-2.5 py-1.5 text-[12px] outline-none focus:border-lavray-accent"
            >
              <option value="disable_non_proxied_udp">Disable Non-Proxied UDP (Strongest Protection)</option>
              <option value="default_public_interface_only">Default Public Interface Only</option>
              <option value="default">Chromium Default</option>
            </select>
          </div>

          <div>
            <label className="block text-[11.5px] font-medium text-lavray-secondary mb-1">
              DNS Leak Protection
            </label>
            <select
              value={st.dnsMode}
              onChange={(e) => void updateVpn({ dnsMode: e.target.value as VpnDnsMode })}
              className="w-full rounded-lg border border-lavray-border bg-lavray-bg px-2.5 py-1.5 text-[12px] outline-none focus:border-lavray-accent"
            >
              <option value="tunnel_and_doh">Secure DoH inside Active Tunnel</option>
              <option value="doh_strict">Strict DoH Always On</option>
              <option value="tunnel_dns">Tunnel-Pushed DNS Only (WireGuard DNS)</option>
              <option value="system_default">System Automatic DNS</option>
            </select>
          </div>

          <div>
            <label className="block text-[11.5px] font-medium text-lavray-secondary mb-1">
              IPv6 Leak Policy
            </label>
            <select
              value={st.ipv6Mode}
              onChange={(e) => void updateVpn({ ipv6Mode: e.target.value as VpnIpv6Mode })}
              className="w-full rounded-lg border border-lavray-border bg-lavray-bg px-2.5 py-1.5 text-[12px] outline-none focus:border-lavray-accent"
            >
              <option value="block_unrouted">Block Unrouted IPv6 in Browser</option>
              <option value="allow_tunneled">Allow Tunneled IPv6 Only</option>
              <option value="system_default">System Default</option>
            </select>
          </div>
        </div>

        <div className="pt-1">
          <label className="block text-[11.5px] font-medium text-lavray-secondary mb-1">
            DNS-over-HTTPS Resolver Template (RFC 8484 HTTPS)
          </label>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {DEFAULT_DOH_PROVIDERS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setDohUrlDraft(p.template);
                  void updateVpn({ dohTemplateUrl: p.template });
                }}
                className={`rounded-md border px-2 py-0.5 text-[11px] ${
                  st.dohTemplateUrl === p.template
                    ? 'border-lavray-accent bg-lavray-accent/12 text-lavray-accent'
                    : 'border-lavray-border bg-lavray-bg text-lavray-muted'
                }`}
              >
                {p.name}
              </button>
            ))}
          </div>
          <input
            value={dohUrlDraft}
            onChange={(e) => setDohUrlDraft(e.target.value)}
            onBlur={() => {
              if (dohUrlDraft.trim() && dohUrlDraft.trim() !== st.dohTemplateUrl) {
                void updateVpn({ dohTemplateUrl: dohUrlDraft.trim() });
              }
            }}
            className="w-full rounded-lg border border-lavray-border bg-lavray-bg px-3 py-1.5 font-mono text-[11.5px] outline-none focus:border-lavray-accent"
          />
        </div>
      </div>

      {/* Live Leak & Security Audit */}
      <div className="rounded-xl border border-lavray-border bg-lavray-surface p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-lavray-text">
              <Activity className="h-4 w-4 text-lavray-accent" />
              Live Tunnel &amp; Leak Audit
            </div>
            <p className="text-[11px] text-lavray-muted">
              Verifies tunnel interface state, WireGuard handshake, Chromium DNS-over-HTTPS, WebRTC policy, IPv6 guard, and Kill Switch.
            </p>
          </div>
          <div className="flex gap-2">
            {vpnStatus.trafficBlocked && (
              <button
                type="button"
                onClick={async () => {
                  setVpnStatus(await window.lavray.recoverVpnNetwork());
                  pushToast('Kill switch block cleared safely', 'warning');
                }}
                className="rounded-lg border border-lavray-danger/40 bg-lavray-danger/10 px-3 py-1.5 text-[11.5px] font-medium text-lavray-danger"
              >
                Recover Network
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                setAuditResult(await window.lavray.runVpnLeakAudit(true));
              }}
              className="rounded-lg bg-lavray-accent px-3 py-1.5 text-[11.5px] font-medium text-lavray-accent-fg"
            >
              Run Audit Now
            </button>
          </div>
        </div>

        {auditResult && (
          <div className="space-y-1.5 rounded-lg border border-lavray-border bg-lavray-bg p-3 text-[11.5px]">
            {auditResult.checks.map((c) => (
              <div key={c.id} className="flex items-start gap-2">
                {c.status === 'pass' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-lavray-success mt-0.5" />
                ) : c.status === 'warn' ? (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-lavray-warning mt-0.5" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-lavray-danger mt-0.5" />
                )}
                <div>
                  <span className="font-semibold text-lavray-text">{c.label}: </span>
                  <span className="text-lavray-muted">{c.detail}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Honest Privacy Notice */}
      <div className="rounded-xl border border-lavray-border bg-lavray-bg p-3.5 text-[11.5px] text-lavray-muted space-y-1">
        <div className="flex items-center gap-1.5 font-semibold text-lavray-text">
          <ShieldAlert className="h-3.5 w-3.5 text-lavray-accent" />
          VPN Privacy &amp; Logging Disclosure
        </div>
        <p>
          LAVRAY does not record browsing history, visited URLs, or DNS query logs in the local VPN manager or LAVRAY Cloud VPN control plane. Private WireGuard keys are encrypted via OS keychain (`safeStorage`) and never transmitted to backend services or UI renderers.
        </p>
        <p>
          Note: The remote WireGuard server or third-party VPN provider you connect to handles your encrypted tunnel exit packets; LAVRAY cannot guarantee "zero logs" on external or third-party server infrastructure.
        </p>
      </div>
    </div>
  );
};

const VpnToggleRow: React.FC<{
  label: string;
  description?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}> = ({ label, description, checked, onChange }) => (
  <label className="flex items-start justify-between gap-4 rounded-lg py-1.5 px-1 cursor-pointer hover:bg-lavray-bg/60 transition-colors">
    <div className="min-w-0">
      <div className="text-[12px] font-medium text-lavray-text">{label}</div>
      {description && <div className="text-[11px] text-lavray-muted mt-0.5">{description}</div>}
    </div>
    <input
      type="checkbox"
      {...({ switch: '' } as Record<string, string>)}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="mt-0.5 h-4 w-4 rounded border-lavray-border accent-lavray-accent cursor-pointer"
    />
  </label>
);
