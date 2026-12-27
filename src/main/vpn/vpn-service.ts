import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  VpnCloudDeviceRegistration,
  VpnCloudServerRecord,
  VpnConnectionState,
  VpnDedicatedIpRecord,
  VpnLeakAuditCheck,
  VpnLeakAuditResult,
  VpnProtectionScope,
  VpnRuntimeCapabilities,
  VpnServerProfile,
  VpnSessionRecord,
  VpnSettings,
  VpnSplitTunnelRule,
  VpnStatus
} from '@shared/types';
import { DEFAULT_VPN_SETTINGS } from '@shared/types';
import type { PlatformRepository } from '@main/db/repositories/platform-repo';
import type { AuditLogger } from '@main/security/audit-logger';
import type { SecretVault } from '@main/security/secrets';
import type { VpnLeakShield } from './leak-shield';
import { MacOsSystemVpnAdapter } from './macos-ne-adapter';
import {
  VpnAdapterError,
  type VpnActiveTunnelContext,
  type VpnProviderAdapter
} from './provider';
import { WireGuardCliAdapter, wipeAndRemoveFile } from './wireguard-adapter';
import {
  generateWireGuardKeyPair,
  isValidCidr,
  parseWireGuardConfig,
  renderCanonicalWireGuardConfig,
  sanitizeTunnelInterfaceName,
  subtractExcludedIpv4Cidrs
} from './wireguard-config';

const SETTING_VPN_SETTINGS = 'vpn.settings';
const SETTING_VPN_SERVERS = 'vpn.servers';
const SETTING_VPN_SESSIONS = 'vpn.sessions';
const SETTING_VPN_PF_LIFECYCLE = 'vpn.pf_lifecycle';

export interface VpnServiceOptions {
  platformRepo: PlatformRepository;
  vault: SecretVault;
  auditLogger: AuditLogger;
  leakShield: VpnLeakShield;
  runtimeDir: string;
  wireguardAdapter?: VpnProviderAdapter;
  macOsAdapter?: MacOsSystemVpnAdapter;
  egressIpFetcher?: () => Promise<string | null>;
}

function sanitizeServerProfile(profile: VpnServerProfile): VpnServerProfile {
  const sCount = Math.max(0, Number(profile.successCount ?? 0));
  const fCount = Math.max(0, Number(profile.failureCount ?? 0));
  const total = sCount + fCount;
  return {
    id: String(profile.id),
    name: String(profile.name),
    country: String(profile.country || 'Unknown'),
    countryCode: String(profile.countryCode || 'XX').toUpperCase().slice(0, 4),
    city: String(profile.city || ''),
    protocol: profile.protocol === 'macos_ne' ? 'macos_ne' : 'wireguard',
    source: profile.source,
    endpointHost: String(profile.endpointHost),
    endpointPort: profile.endpointPort ?? null,
    peerPublicKey: profile.peerPublicKey ?? null,
    tunnelAddressV4: profile.tunnelAddressV4 ?? null,
    tunnelAddressV6: profile.tunnelAddressV6 ?? null,
    dnsServers: Array.isArray(profile.dnsServers) ? [...profile.dnsServers] : [],
    allowedIps: Array.isArray(profile.allowedIps) ? [...profile.allowedIps] : [],
    mtu: profile.mtu ?? null,
    persistentKeepalive: profile.persistentKeepalive ?? null,
    hasPresharedKey: Boolean(profile.hasPresharedKey),
    hasPrivateKey: Boolean(profile.hasPrivateKey),
    systemServiceName: profile.systemServiceName ?? null,
    available: Boolean(profile.available),
    availabilityReason: profile.availabilityReason ?? null,
    latencyMs: typeof profile.latencyMs === 'number' ? profile.latencyMs : null,
    lastMeasuredAt: profile.lastMeasuredAt ?? null,
    successCount: sCount,
    failureCount: fCount,
    successRate: total > 0 ? Math.round((sCount / total) * 100) : null,
    lastBandwidthRxKbps: profile.lastBandwidthRxKbps ?? null,
    lastBandwidthTxKbps: profile.lastBandwidthTxKbps ?? null,
    favorite: Boolean(profile.favorite),
    lastUsedAt: profile.lastUsedAt ?? null,
    expiresAt: profile.expiresAt ?? null,
    cloudServerId: profile.cloudServerId ?? null,
    multiHopRole: profile.multiHopRole ?? null,
    multiHopPairedExitId: profile.multiHopPairedExitId ?? null,
    isDedicatedIp: Boolean(profile.isDedicatedIp)
  };
}

function validateSplitTunnelRules(rules: VpnSplitTunnelRule[] | undefined): VpnSplitTunnelRule[] {
  if (!Array.isArray(rules)) return [];
  const valid: VpnSplitTunnelRule[] = [];
  for (const r of rules) {
    if (!r || typeof r.pattern !== 'string') continue;
    const pat = r.pattern.trim();
    if (!pat || pat.length > 255) continue;
    if (r.kind === 'cidr') {
      if (!isValidCidr(pat).valid) continue;
    } else if (!/^(\*\.)?[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$/.test(pat)) {
      continue;
    }
    valid.push({
      id: String(r.id || randomUUID().slice(0, 8)),
      pattern: pat.toLowerCase(),
      kind: r.kind,
      enabled: Boolean(r.enabled)
    });
  }
  return valid.slice(0, 100);
}

export class VpnService {
  private readonly wgAdapter: VpnProviderAdapter;
  private readonly macOsAdapter: MacOsSystemVpnAdapter;
  private readonly runtimeDir: string;
  private readonly egressIpFetcher: () => Promise<string | null>;

  private settings: VpnSettings;
  private servers: VpnServerProfile[] = [];
  private capabilities: VpnRuntimeCapabilities;
  private state: VpnConnectionState = 'disconnected';
  private activeTunnel: VpnActiveTunnelContext | null = null;
  private activeServerId: string | null = null;
  private multiHopRoute: { entryServerName: string; exitServerName: string; verified: boolean } | null = null;
  private routedInterface: string | null = null;
  private routeVerified = false;
  private assignedTunnelIpV4: string | null = null;
  private assignedTunnelIpV6: string | null = null;
  private preConnectPublicIp: string | null = null;
  private publicEgressIp: string | null = null;
  private connectedAt: number | null = null;
  private lastHandshakeAt: number | null = null;
  private latencyMs: number | null = null;
  private bytesRx: number | null = null;
  private bytesTx: number | null = null;
  private lastSampleAt: number | null = null;
  private bandwidthRxKbps: number | null = null;
  private bandwidthTxKbps: number | null = null;
  private lastError: string | null = null;
  private errorCode: string | null = null;
  private lastLeakAudit: VpnLeakAuditResult | null = null;
  private recentSessions: VpnSessionRecord[] = [];

  private networkEnvironment: {
    online: boolean;
    trustStatus: 'unknown' | 'trusted' | 'untrusted';
    fingerprint: string | null;
    reason: string;
  } = {
    online: true,
    trustStatus: 'unknown',
    fingerprint: null,
    reason: 'Network fingerprint unprobed'
  };

  private healthTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private networkWatchTimer: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;
  private disposed = false;
  private operationSeq = 0;
  private operationQueue: Promise<unknown> = Promise.resolve();
  private stateListeners = new Set<(status: VpnStatus) => void>();

  constructor(private readonly opts: VpnServiceOptions) {
    this.wgAdapter = opts.wireguardAdapter ?? new WireGuardCliAdapter();
    this.macOsAdapter = opts.macOsAdapter ?? new MacOsSystemVpnAdapter();
    this.runtimeDir = opts.runtimeDir;
    this.egressIpFetcher = opts.egressIpFetcher ?? (() => this.defaultFetchEgressIp());

    const storedSettings = opts.platformRepo.getSetting<Partial<VpnSettings>>(SETTING_VPN_SETTINGS, {});
    this.settings = {
      ...DEFAULT_VPN_SETTINGS,
      ...storedSettings,
      trustedNetworkFingerprints: Array.isArray(storedSettings.trustedNetworkFingerprints)
        ? storedSettings.trustedNetworkFingerprints
        : [],
      splitTunnelRules: validateSplitTunnelRules(storedSettings.splitTunnelRules)
    };

    const storedServers = opts.platformRepo.getSetting<VpnServerProfile[]>(SETTING_VPN_SERVERS, []);
    this.servers = Array.isArray(storedServers) ? storedServers.map(sanitizeServerProfile) : [];

    const storedSessions = opts.platformRepo.getSetting<VpnSessionRecord[]>(SETTING_VPN_SESSIONS, []);
    this.recentSessions = Array.isArray(storedSessions) ? storedSessions.slice(0, 50) : [];

    this.capabilities = {
      platform: process.platform,
      arch: process.arch,
      wireguardCliAvailable: false,
      wgBinaryPath: null,
      wgQuickBinaryPath: null,
      wireguardGoBinaryPath: null,
      macosScutilAvailable: process.platform === 'darwin',
      macosPfctlAvailable: process.platform === 'darwin',
      macosSystemServices: [],
      supportsSystemTunnel: false,
      supportsSystemKillSwitch: false,
      supportsBrowserKillSwitch: true,
      supportsDoH: true,
      supportsWebRtcLeakShield: true,
      supportsNetworkTrustDetection: false,
      supportsMultiHop: false,
      supportsDedicatedIp: false,
      summaryReason: 'Initializing VPN capability probe...'
    };
  }

  public onStatusChanged(cb: (status: VpnStatus) => void): () => void {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  }

  private emitStatus(): void {
    const snap = this.getStatus();
    for (const cb of this.stateListeners) {
      try {
        cb(snap);
      } catch {
        // isolate subscriber failures
      }
    }
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.operationQueue.then(fn, fn);
    this.operationQueue = next.catch(() => {});
    return next;
  }

  private cleanupRuntimeDirectory(): void {
    try {
      if (!fs.existsSync(this.runtimeDir)) return;
      for (const file of fs.readdirSync(this.runtimeDir)) {
        if (file.endsWith('.conf')) {
          wipeAndRemoveFile(path.join(this.runtimeDir, file));
        }
      }
    } catch {
      // non-fatal
    }
  }

  public evaluateNetworkEnvironment(): {
    online: boolean;
    trustStatus: 'unknown' | 'trusted' | 'untrusted';
    fingerprint: string | null;
    reason: string;
  } {
    const ifaces = os.networkInterfaces();
    const physicalAddrs: string[] = [];
    for (const [name, entries] of Object.entries(ifaces)) {
      if (!entries || /^(lo|utun|wg|tun|tap|awdl|llw|bridge)\d*/i.test(name)) continue;
      for (const e of entries) {
        if (!e.internal && e.family === 'IPv4' && e.mac && e.mac !== '00:00:00:00:00:00') {
          physicalAddrs.push(`${name}:${e.mac}:${e.netmask}`);
        }
      }
    }

    if (physicalAddrs.length === 0) {
      this.networkEnvironment = {
        online: false,
        trustStatus: 'unknown',
        fingerprint: null,
        reason: 'No active physical IPv4 network interface detected'
      };
      return this.networkEnvironment;
    }

    physicalAddrs.sort();
    const fingerprint = createHash('sha256').update(physicalAddrs.join('|')).digest('hex').slice(0, 16);

    if (this.settings.trustedNetworkFingerprints.includes(fingerprint)) {
      this.networkEnvironment = {
        online: true,
        trustStatus: 'trusted',
        fingerprint,
        reason: 'Matched user-trusted local network interface fingerprint'
      };
    } else if (this.settings.trustedNetworkFingerprints.length > 0) {
      this.networkEnvironment = {
        online: true,
        trustStatus: 'untrusted',
        fingerprint,
        reason: 'Current interface fingerprint does not match trusted networks'
      };
    } else {
      this.networkEnvironment = {
        online: true,
        trustStatus: 'unknown',
        fingerprint,
        reason:
          'No trusted networks saved yet (macOS Wi-Fi SSID classification unavailable without Location permission; trust uses interface fingerprint).'
      };
    }
    return this.networkEnvironment;
  }

  public async trustCurrentNetwork(): Promise<VpnStatus> {
    const env = this.evaluateNetworkEnvironment();
    if (!env.fingerprint) {
      throw new Error('No active physical network interface found to mark trusted.');
    }
    if (!this.settings.trustedNetworkFingerprints.includes(env.fingerprint)) {
      this.settings.trustedNetworkFingerprints = [...this.settings.trustedNetworkFingerprints, env.fingerprint];
      this.persistSettings();
    }
    this.evaluateNetworkEnvironment();
    this.emitStatus();
    return this.getStatus();
  }

  public async init(): Promise<VpnStatus> {
    this.cleanupRuntimeDirectory();
    this.opts.leakShield.setPfLifecyclePersistence((record) => {
      this.opts.platformRepo.setSetting(SETTING_VPN_PF_LIFECYCLE, record);
    });
    const storedPf = this.opts.platformRepo.getSetting<{
      anchorPath?: string;
      token?: string | null;
      recoveryRequired?: boolean;
      lastError?: string | null;
      updatedAt?: number;
    } | null>(SETTING_VPN_PF_LIFECYCLE, null);
    if (storedPf && typeof storedPf === 'object') {
      this.opts.leakShield.restorePersistedPfLifecycle({
        anchorPath: storedPf.anchorPath || 'com.apple/com.lavray.vpn.killswitch',
        token: storedPf.token ?? null,
        recoveryRequired: Boolean(storedPf.recoveryRequired),
        lastError: storedPf.lastError ?? null,
        updatedAt: storedPf.updatedAt ?? Date.now()
      });
    }
    await this.refreshCapabilities();
    await this.opts.leakShield.probeMacOsPfAnchor();
    this.evaluateNetworkEnvironment();

    let trafficBlocked = false;
    let blockReason: string | null = null;
    // Security fix: if the previous session crashed/exited unexpectedly while Kill Switch was actively blocking,
    // keep protection fail-closed after restart until user reconnects or explicitly clicks Recover Network!
    if (this.settings.lastKillSwitchRecoveryPending && this.settings.killSwitchEnabled) {
      trafficBlocked = true;
      blockReason =
        'Previous session exited unexpectedly while Kill Switch was armed. Reconnect VPN or click Recover Network.';
      this.state = 'error';
      this.errorCode = 'CRASH_RECOVERY_LOCKED';
      this.lastError = blockReason;
    }

    await this.syncLeakShield({
      trafficBlocked,
      blockReason,
      closePooledSockets: trafficBlocked
    });
    this.emitStatus();

    if (this.settings.autoConnectUntrustedWifi && !this.networkWatchTimer) {
      this.startNetworkWatcher();
    }

    if (
      !this.disposed &&
      this.networkEnvironment.online &&
      (this.settings.autoConnectOnLaunch ||
        (this.settings.autoConnectUntrustedWifi && this.networkEnvironment.trustStatus === 'untrusted'))
    ) {
      const target = this.pickServerForConnect();
      if (target) {
        void this.connect({ serverId: target.id }).catch(() => {});
      }
    }

    return this.getStatus();
  }

  private startNetworkWatcher(): void {
    if (this.networkWatchTimer) clearInterval(this.networkWatchTimer);
    this.networkWatchTimer = setInterval(() => {
      if (this.disposed) return;
      const prevFp = this.networkEnvironment.fingerprint;
      const env = this.evaluateNetworkEnvironment();
      if (
        this.settings.autoConnectUntrustedWifi &&
        env.online &&
        env.trustStatus === 'untrusted' &&
        env.fingerprint !== prevFp &&
        this.state === 'disconnected'
      ) {
        const target = this.pickServerForConnect();
        if (target) {
          void this.connect({ serverId: target.id }).catch(() => {});
        }
      }
    }, 15_000);
  }

  public handleSystemSuspend(): void {
    if (this.state === 'connected') {
      this.opts.auditLogger.log({
        category: 'security',
        action: 'vpn_system_suspend',
        actor: 'system',
        details: { serverId: this.activeServerId }
      });
    }
  }

  public async handleSystemResume(): Promise<void> {
    if (this.disposed) return;
    this.evaluateNetworkEnvironment();
    if (this.state === 'connected' && this.activeTunnel) {
      await this.pollTunnelHealth();
    } else if (
      this.state === 'error' &&
      this.settings.autoReconnect &&
      this.networkEnvironment.online &&
      this.activeServerId
    ) {
      void this.connect({ serverId: this.activeServerId }).catch(() => {});
    }
  }

  public async refreshCapabilities(): Promise<VpnRuntimeCapabilities> {
    const [wgCaps, macCaps] = await Promise.all([
      this.wgAdapter.detectCapabilities(),
      this.macOsAdapter.detectCapabilities()
    ]);

    const supportsMultiHop = this.servers.some(
      (s) => s.multiHopRole === 'entry' && Boolean(s.multiHopPairedExitId)
    );
    const supportsDedicatedIp = this.servers.some((s) => Boolean(s.isDedicatedIp));

    const merged: VpnRuntimeCapabilities = {
      ...wgCaps,
      macosSystemServices: macCaps.macosSystemServices,
      supportsSystemTunnel: wgCaps.supportsSystemTunnel || macCaps.supportsSystemTunnel,
      supportsNetworkTrustDetection: true,
      supportsMultiHop,
      supportsDedicatedIp,
      summaryReason:
        wgCaps.supportsSystemTunnel || macCaps.supportsSystemTunnel
          ? null
          : wgCaps.summaryReason || macCaps.summaryReason
    };
    this.capabilities = merged;
    this.recomputeServerAvailability();
    return merged;
  }

  private recomputeServerAvailability(): void {
    const now = Date.now();
    for (const srv of this.servers) {
      if (srv.expiresAt && srv.expiresAt < now) {
        srv.available = false;
        srv.availabilityReason = 'Profile expired';
        continue;
      }
      if (srv.protocol === 'macos_ne') {
        const present = this.capabilities.macosSystemServices.some(
          (s) => s.name === (srv.systemServiceName || srv.name)
        );
        srv.available = present;
        srv.availabilityReason = present ? null : 'macOS VPN service not found in System Settings';
      } else {
        const hasKey = Boolean(this.opts.vault.getVpnProfileSecrets(srv.id)?.privateKey);
        srv.hasPrivateKey = hasKey;
        if (!hasKey) {
          srv.available = false;
          srv.availabilityReason = 'Missing WireGuard private key in OS keychain';
        } else if (!this.capabilities.wireguardCliAvailable) {
          srv.available = false;
          srv.availabilityReason = this.capabilities.summaryReason || 'WireGuard binaries missing';
        } else {
          srv.available = true;
          srv.availabilityReason = null;
        }
      }
    }
  }

  private persistSettings(): void {
    this.opts.platformRepo.setSetting(SETTING_VPN_SETTINGS, this.settings);
  }

  private persistServers(): void {
    this.opts.platformRepo.setSetting(
      SETTING_VPN_SERVERS,
      this.servers.map(sanitizeServerProfile)
    );
  }

  private getProtectionScope(): VpnProtectionScope {
    if (this.state === 'connected') {
      return this.opts.leakShield.isSystemPfArmed() ? 'system_pf_and_browser' : 'system_and_browser';
    }
    if (this.opts.leakShield.isTrafficBlocked()) {
      return this.opts.leakShield.isSystemPfArmed() ? 'system_pf_and_browser' : 'browser_guard_only';
    }
    return 'none';
  }

  private getAllowedCloudHost(): string | null {
    const cloudUrl = this.opts.platformRepo.getSetting<string>('cloud.endpointUrl', 'http://127.0.0.1:48080');
    try {
      return new URL(cloudUrl).hostname;
    } catch {
      return null;
    }
  }

  private async syncLeakShield(opts: {
    trafficBlocked: boolean;
    blockReason: string | null;
    closePooledSockets?: boolean;
  }): Promise<void> {
    const activeSrv = this.getActiveServer();
    const tunnelHasIpv6 = Boolean(
      this.assignedTunnelIpV6 ||
        (activeSrv?.tunnelAddressV6 && activeSrv.allowedIps.includes('::/0'))
    );
    await this.opts.leakShield.updatePolicy({
      settings: this.settings,
      tunnelState: this.state,
      tunnelHasIpv6,
      allowedEndpointHost: activeSrv?.endpointHost ?? null,
      allowedCloudHost: this.getAllowedCloudHost(),
      trafficBlocked: opts.trafficBlocked,
      blockReason: opts.blockReason,
      closePooledSockets: opts.closePooledSockets
    });
  }

  private getActiveServer(): VpnServerProfile | null {
    if (!this.activeServerId) return null;
    const found = this.servers.find((s) => s.id === this.activeServerId);
    return found ? { ...found } : null;
  }

  public getStatus(): VpnStatus {
    const activeServer = this.getActiveServer();
    const keyPair = this.opts.vault.getVpnDeviceKeyPair();
    return {
      state: this.state,
      protectionScope: this.getProtectionScope(),
      trafficBlocked: this.opts.leakShield.isTrafficBlocked(),
      blockReason: this.opts.leakShield.getBlockReason(),
      activeServer,
      multiHopRoute: this.multiHopRoute ? { ...this.multiHopRoute } : null,
      interfaceName: this.activeTunnel?.runtimeInterfaceName || this.activeTunnel?.interfaceName || null,
      routedInterface: this.routedInterface,
      routeVerified: this.routeVerified,
      assignedTunnelIpV4: this.assignedTunnelIpV4,
      assignedTunnelIpV6: this.assignedTunnelIpV6,
      preConnectPublicIp: this.preConnectPublicIp,
      publicEgressIp: this.publicEgressIp,
      connectedAt: this.connectedAt,
      lastHandshakeAt: this.lastHandshakeAt,
      reconnectAttempts: this.reconnectAttempts,
      latencyMs: this.latencyMs ?? activeServer?.latencyMs ?? null,
      bytesRx: this.bytesRx,
      bytesTx: this.bytesTx,
      bandwidthRxKbps: this.bandwidthRxKbps,
      bandwidthTxKbps: this.bandwidthTxKbps,
      devicePublicKey: keyPair.publicKey ?? null,
      cloudDeviceId: this.opts.vault.getOrCreateDeviceId(),
      cloudServerId: activeServer?.cloudServerId ?? null,
      networkEnvironment: { ...this.networkEnvironment },
      lastError: this.lastError,
      errorCode: this.errorCode,
      settings: {
        ...this.settings,
        trustedNetworkFingerprints: [...this.settings.trustedNetworkFingerprints],
        splitTunnelRules: this.settings.splitTunnelRules.map((r) => ({ ...r }))
      },
      capabilities: {
        ...this.capabilities,
        macosSystemServices: [...this.capabilities.macosSystemServices]
      },
      leakShield: this.opts.leakShield.getLeakShieldSummary(this.settings),
      lastLeakAudit: this.lastLeakAudit,
      recentSessions: [...this.recentSessions],
      updatedAt: Date.now()
    };
  }

  private recordSessionEnd(endReason: VpnSessionRecord['endReason']): void {
    if (!this.connectedAt || !this.activeServerId) return;
    const srv = this.servers.find((s) => s.id === this.activeServerId);
    const endedAt = Date.now();
    const record: VpnSessionRecord = {
      id: `vpnsess-${randomUUID().slice(0, 10)}`,
      serverId: this.activeServerId,
      serverName: srv?.name || this.activeServerId,
      countryCode: srv?.countryCode || 'XX',
      startedAt: this.connectedAt,
      endedAt,
      durationMs: Math.max(0, endedAt - this.connectedAt),
      bytesRx: this.bytesRx,
      bytesTx: this.bytesTx,
      endReason
    };
    this.recentSessions = [record, ...this.recentSessions].slice(0, 50);
    this.opts.platformRepo.setSetting(SETTING_VPN_SESSIONS, this.recentSessions);
  }

  public listServers(): VpnServerProfile[] {
    this.recomputeServerAvailability();
    return this.servers.map((s) => ({ ...s }));
  }

  public generateOrGetDeviceKeyPair(forceRotate = false): { publicKey: string } {
    const existing = this.opts.vault.getVpnDeviceKeyPair();
    if (!forceRotate && existing.privateKey && existing.publicKey) {
      return { publicKey: existing.publicKey };
    }
    const kp = generateWireGuardKeyPair();
    this.opts.vault.setVpnDeviceKeyPair(kp.privateKey, kp.publicKey);
    this.opts.auditLogger.log({
      category: 'security',
      action: forceRotate ? 'vpn_device_key_rotated' : 'vpn_device_key_generated',
      actor: 'user',
      details: { publicKey: kp.publicKey }
    });
    this.emitStatus();
    return { publicKey: kp.publicKey };
  }

  public async importWireGuardConfig(
    configText: string,
    metadata?: { name?: string; country?: string; countryCode?: string; city?: string }
  ): Promise<VpnServerProfile> {
    const parsed = parseWireGuardConfig(configText);
    const id = `wg-${randomUUID().slice(0, 12)}`;
    const profile: VpnServerProfile = sanitizeServerProfile({
      id,
      name: metadata?.name?.trim() || `WireGuard (${parsed.peer.endpointHost})`,
      country: metadata?.country?.trim() || 'Custom WireGuard',
      countryCode: metadata?.countryCode?.trim() || 'WG',
      city: metadata?.city?.trim() || parsed.peer.endpointHost,
      protocol: 'wireguard',
      source: 'imported_conf',
      endpointHost: parsed.peer.endpointHost,
      endpointPort: parsed.peer.endpointPort,
      peerPublicKey: parsed.peer.publicKey,
      tunnelAddressV4: parsed.tunnelAddressV4,
      tunnelAddressV6: parsed.tunnelAddressV6,
      dnsServers: parsed.interface.dnsServers,
      allowedIps: parsed.peer.allowedIps,
      mtu: parsed.interface.mtu,
      persistentKeepalive: parsed.peer.persistentKeepalive,
      hasPresharedKey: Boolean(parsed.peer.presharedKey),
      hasPrivateKey: true,
      available: this.capabilities.wireguardCliAvailable,
      availabilityReason: this.capabilities.wireguardCliAvailable
        ? null
        : this.capabilities.summaryReason || 'WireGuard binaries missing on this host',
      latencyMs: null,
      lastMeasuredAt: null,
      successCount: 0,
      failureCount: 0,
      favorite: false,
      lastUsedAt: null
    });

    this.opts.vault.setVpnProfileSecrets(id, {
      privateKey: parsed.interface.privateKey,
      ...(parsed.peer.presharedKey ? { presharedKey: parsed.peer.presharedKey } : {})
    });
    this.servers.unshift(profile);
    this.persistServers();
    if (!this.settings.preferredServerId) {
      this.settings.preferredServerId = id;
      this.persistSettings();
    }

    this.opts.auditLogger.log({
      category: 'security',
      action: 'vpn_profile_imported',
      actor: 'user',
      details: { serverId: id, endpointHost: parsed.peer.endpointHost, endpointPort: parsed.peer.endpointPort }
    });
    this.emitStatus();
    return { ...profile };
  }

  public exportWireGuardConfig(serverId: string): string {
    const srv = this.servers.find((s) => s.id === serverId);
    if (!srv) throw new Error('VPN server profile not found');
    if (srv.protocol !== 'wireguard') {
      throw new Error('Only WireGuard profiles can be exported as .conf');
    }
    const secrets = this.opts.vault.getVpnProfileSecrets(serverId);
    if (!secrets?.privateKey || !srv.peerPublicKey || !srv.endpointPort) {
      throw new Error('WireGuard profile keys are missing');
    }
    const addresses = [srv.tunnelAddressV4, srv.tunnelAddressV6].filter((v): v is string => Boolean(v));
    return renderCanonicalWireGuardConfig({
      privateKey: secrets.privateKey,
      addresses,
      dnsServers: srv.dnsServers,
      mtu: srv.mtu,
      peerPublicKey: srv.peerPublicKey,
      presharedKey: secrets.presharedKey,
      endpointHost: srv.endpointHost,
      endpointPort: srv.endpointPort,
      allowedIps: srv.allowedIps,
      persistentKeepalive: srv.persistentKeepalive ?? 25
    });
  }

  public async addMacOsSystemService(
    serviceName: string,
    metadata?: { country?: string; city?: string }
  ): Promise<VpnServerProfile> {
    await this.refreshCapabilities();
    const match = this.capabilities.macosSystemServices.find((s) => s.name === serviceName);
    if (!match) {
      throw new Error(`macOS VPN service "${serviceName}" was not found in System Settings.`);
    }
    const existing = this.servers.find(
      (s) => s.protocol === 'macos_ne' && (s.systemServiceName === serviceName || s.name === serviceName)
    );
    if (existing) return { ...existing };

    const profile: VpnServerProfile = sanitizeServerProfile({
      id: `macos-${randomUUID().slice(0, 10)}`,
      name: serviceName,
      country: metadata?.country?.trim() || 'macOS System VPN',
      countryCode: 'OS',
      city: metadata?.city?.trim() || match.type,
      protocol: 'macos_ne',
      source: 'macos_system_nc',
      endpointHost: serviceName,
      endpointPort: null,
      dnsServers: [],
      allowedIps: ['0.0.0.0/0'],
      systemServiceName: serviceName,
      available: true,
      latencyMs: null,
      favorite: false
    });
    this.servers.unshift(profile);
    this.persistServers();
    this.emitStatus();
    return { ...profile };
  }

  public async removeServer(serverId: string): Promise<VpnServerProfile[]> {
    if (this.activeServerId === serverId && this.activeTunnel) {
      await this.disconnect();
    }
    this.servers = this.servers.filter((s) => s.id !== serverId);
    this.opts.vault.deleteVpnProfileSecrets(serverId);
    if (this.settings.preferredServerId === serverId) {
      this.settings.preferredServerId = this.servers[0]?.id ?? null;
      this.persistSettings();
    }
    this.persistServers();
    this.emitStatus();
    return this.listServers();
  }

  public toggleFavorite(serverId: string, favorite: boolean): VpnServerProfile[] {
    const srv = this.servers.find((s) => s.id === serverId);
    if (srv) {
      srv.favorite = favorite;
      this.persistServers();
      this.emitStatus();
    }
    return this.listServers();
  }

  public async measureLatencies(): Promise<VpnServerProfile[]> {
    await Promise.all(
      this.servers.map(async (srv) => {
        if (srv.protocol === 'macos_ne') {
          srv.latencyMs = null;
          return;
        }
        const rtt = await this.wgAdapter.probeLatency(srv.endpointHost, srv.endpointPort, 2200);
        srv.latencyMs = rtt;
        srv.lastMeasuredAt = Date.now();
      })
    );
    this.persistServers();
    this.emitStatus();
    return this.listServers();
  }

  private pickServerForConnect(serverId?: string, useFastest?: boolean): VpnServerProfile | null {
    if (serverId) {
      return this.servers.find((s) => s.id === serverId) ?? null;
    }
    if (this.servers.length === 0) return null;

    if (useFastest || this.settings.fastestServerEnabled) {
      // Score using measured RTT adjusted by reliability rate
      const measured = this.servers
        .filter((s) => s.available && typeof s.latencyMs === 'number')
        .sort((a, b) => {
          const penaltyA = a.successRate !== null && a.successRate !== undefined ? (100 - a.successRate) * 2 : 0;
          const penaltyB = b.successRate !== null && b.successRate !== undefined ? (100 - b.successRate) * 2 : 0;
          return (a.latencyMs ?? 99999) + penaltyA - ((b.latencyMs ?? 99999) + penaltyB);
        });
      if (measured[0]) return measured[0];
    }

    if (this.settings.preferredServerId) {
      const pref = this.servers.find((s) => s.id === this.settings.preferredServerId);
      if (pref) return pref;
    }

    const recent = [...this.servers]
      .filter((s) => s.available)
      .sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0));
    return recent[0] ?? this.servers[0] ?? null;
  }

  private computeAllowedIpsOverride(server: VpnServerProfile): string[] | undefined {
    const cidrs = this.settings.splitTunnelRules
      .filter((r) => r.enabled && r.kind === 'cidr')
      .map((r) => r.pattern);
    if (cidrs.length === 0) return server.allowedIps;

    if (this.settings.splitTunnelMode === 'include_only') {
      return cidrs;
    }
    if (this.settings.splitTunnelMode === 'exclude_destinations') {
      const computed = subtractExcludedIpv4Cidrs(server.allowedIps, cidrs);
      if (computed.length > 0) return computed;
    }
    return server.allowedIps;
  }

  private pickFailoverServer(failedServerId: string): VpnServerProfile | null {
    const candidates = this.servers
      .filter((s) => s.id !== failedServerId && s.available && (!s.expiresAt || s.expiresAt > Date.now()))
      .sort((a, b) => {
        const penaltyA = a.successRate !== null && a.successRate !== undefined ? (100 - a.successRate) * 2 : 0;
        const penaltyB = b.successRate !== null && b.successRate !== undefined ? (100 - b.successRate) * 2 : 0;
        return (a.latencyMs ?? 99999) + penaltyA - ((b.latencyMs ?? 99999) + penaltyB);
      });
    return candidates[0] ?? null;
  }

  private stopTimers(): void {
    if (this.healthTimer) {
      clearInterval(this.healthTimer);
      this.healthTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  public async connectMultiHop(entryServerId: string, exitServerId: string): Promise<VpnStatus> {
    const entry = this.servers.find((s) => s.id === entryServerId);
    const exit = this.servers.find((s) => s.id === exitServerId);
    if (!entry || !exit) {
      this.state = 'configuration_required';
      this.errorCode = 'MULTIHOP_UNAVAILABLE';
      this.lastError = 'Selected entry or exit VPN server was not found.';
      this.emitStatus();
      return this.getStatus();
    }
    if (entry.multiHopRole !== 'entry' || entry.multiHopPairedExitId !== exit.id) {
      this.state = 'configuration_required';
      this.errorCode = 'MULTIHOP_INFRA_REQUIRED';
      this.lastError =
        'Multi-Hop routing requires a verified Entry → Exit WireGuard node pair provisioned on server infrastructure.';
      this.emitStatus();
      return this.getStatus();
    }
    const status = await this.connect({ serverId: entry.id });
    if (status.state === 'connected') {
      this.multiHopRoute = {
        entryServerName: entry.name,
        exitServerName: exit.name,
        verified: status.routeVerified
      };
      this.emitStatus();
    }
    return this.getStatus();
  }

  public async connect(
    options: { serverId?: string; useFastest?: boolean; isAutoReconnect?: boolean } = {}
  ): Promise<VpnStatus> {
    if (!options.isAutoReconnect) {
      this.reconnectAttempts = 0;
    }
    this.stopTimers();
    this.multiHopRoute = null;
    const mySeq = ++this.operationSeq;

    return this.enqueue(async () => {
      if (mySeq !== this.operationSeq || this.disposed) {
        return this.getStatus();
      }

      await this.refreshCapabilities();
      this.evaluateNetworkEnvironment();

      if ((options.useFastest || this.settings.fastestServerEnabled) && !options.serverId) {
        await this.measureLatencies();
      }

      const target = this.pickServerForConnect(options.serverId, options.useFastest);
      if (!target) {
        this.state = 'configuration_required';
        this.errorCode = 'NO_SERVERS_CONFIGURED';
        this.lastError =
          'No VPN servers are configured. Import a WireGuard (.conf) profile, connect LAVRAY Cloud VPN, or select a macOS System VPN profile.';
        this.emitStatus();
        return this.getStatus();
      }
      if (target.expiresAt && target.expiresAt < Date.now()) {
        this.state = 'configuration_required';
        this.errorCode = 'PROFILE_EXPIRED';
        this.lastError = `VPN profile "${target.name}" expired on ${new Date(target.expiresAt).toLocaleDateString()}.`;
        this.emitStatus();
        return this.getStatus();
      }

      this.activeServerId = target.id;
      this.settings.preferredServerId = target.id;
      this.persistSettings();

      const preBlock =
        this.settings.killSwitchEnabled && (this.settings.blockBeforeTunnel || Boolean(this.activeTunnel));

      if (!this.opts.leakShield.isTrafficBlocked() && this.state === 'disconnected' && !preBlock) {
        this.preConnectPublicIp = await this.egressIpFetcher().catch(() => null);
      }

      this.state = 'connecting';
      this.lastError = null;
      this.errorCode = null;
      this.publicEgressIp = null;
      this.routedInterface = null;
      this.routeVerified = false;
      this.bandwidthRxKbps = null;
      this.bandwidthTxKbps = null;
      this.lastSampleAt = null;
      await this.syncLeakShield({
        trafficBlocked: preBlock,
        blockReason: preBlock ? `Locking browser traffic while connecting to ${target.name}...` : null,
        closePooledSockets: preBlock
      });
      this.emitStatus();

      if (this.activeTunnel) {
        const prevAdapter =
          this.activeTunnel.protocol === 'macos_ne' ? this.macOsAdapter : this.wgAdapter;
        await prevAdapter.disconnect(this.activeTunnel).catch(() => {});
        this.activeTunnel = null;
      }

      const adapter = target.protocol === 'macos_ne' ? this.macOsAdapter : this.wgAdapter;
      const secrets =
        target.protocol === 'wireguard' ? this.opts.vault.getVpnProfileSecrets(target.id) : null;

      try {
        const result = await adapter.connect(target, secrets, {
          interfaceName: sanitizeTunnelInterfaceName('lavraywg0'),
          runtimeDir: this.runtimeDir,
          allowedIpsOverride: this.computeAllowedIpsOverride(target)
        });

        if (mySeq !== this.operationSeq || this.disposed) {
          await adapter.disconnect(result.context).catch(() => {});
          return this.getStatus();
        }

        this.activeTunnel = result.context;
        this.assignedTunnelIpV4 = result.assignedTunnelIpV4;
        this.assignedTunnelIpV6 = result.assignedTunnelIpV6;
        this.routedInterface = result.routedInterface;
        this.routeVerified = result.routeVerified;
        this.lastHandshakeAt = result.lastHandshakeAt;
        this.bytesRx = result.bytesRx;
        this.bytesTx = result.bytesTx;
        this.lastSampleAt = Date.now();
        this.connectedAt = Date.now();
        this.state = 'connected';
        this.lastError = null;
        this.errorCode = null;
        this.settings.lastKillSwitchRecoveryPending = false;
        this.persistSettings();

        target.lastUsedAt = Date.now();
        target.successCount = (target.successCount ?? 0) + 1;
        this.servers = this.servers.map((s) => (s.id === target.id ? sanitizeServerProfile(target) : s));
        this.persistServers();

        // Arm optional macOS PF System Kill Switch anchor if selected (never falsely report armed)
        if (
          this.settings.killSwitchEnabled &&
          this.settings.killSwitchMode === 'browser_and_system_pf' &&
          target.endpointPort
        ) {
          const pfRes = await this.opts.leakShield.armMacOsPfAnchor({
            runtimeDir: this.runtimeDir,
            endpointHost: target.endpointHost,
            endpointPort: target.endpointPort,
            ifaceName: result.context.runtimeInterfaceName || 'utun+',
            tunnelHasIpv6: Boolean(result.assignedTunnelIpV6)
          });
          if (!pfRes.armed) {
            this.opts.auditLogger.log({
              category: 'security',
              action: 'vpn_pf_arm_failed',
              actor: 'system',
              details: {
                status: pfRes.pfState.status,
                pfEnabled: pfRes.pfState.pfEnabled,
                parentAnchorEvaluated: pfRes.pfState.parentAnchorEvaluated,
                childAnchorAttached: pfRes.pfState.childAnchorAttached,
                rulesPresent: pfRes.pfState.rulesPresent,
                error: pfRes.error || 'PF verification failed'
              }
            });
          }
        }

        await this.syncLeakShield({
          trafficBlocked: false,
          blockReason: null,
          closePooledSockets: true
        });
        await this.opts.leakShield.closeAllPooledConnections();

        this.opts.auditLogger.log({
          category: 'security',
          action: 'vpn_connected',
          actor: 'user',
          details: {
            serverId: target.id,
            protocol: target.protocol,
            interfaceName: result.context.runtimeInterfaceName || result.context.interfaceName,
            routeVerified: result.routeVerified
          }
        });

        const [rtt, egress] = await Promise.all([
          target.protocol === 'wireguard'
            ? this.wgAdapter.probeLatency(target.endpointHost, target.endpointPort, 2000)
            : Promise.resolve(null),
          this.egressIpFetcher().catch(() => null)
        ]);
        if (mySeq === this.operationSeq && this.state === 'connected') {
          this.latencyMs = rtt;
          if (rtt !== null) {
            target.latencyMs = rtt;
            target.lastMeasuredAt = Date.now();
            this.persistServers();
          }
          this.publicEgressIp = egress;
          this.startHealthMonitor();
          this.emitStatus();
        }
        return this.getStatus();
      } catch (err) {
        const adapterErr = err instanceof VpnAdapterError ? err : null;
        this.lastError = err instanceof Error ? err.message : String(err);
        this.errorCode = adapterErr?.code || 'TUNNEL_FAILED';

        target.failureCount = (target.failureCount ?? 0) + 1;
        this.servers = this.servers.map((s) => (s.id === target.id ? sanitizeServerProfile(target) : s));
        this.persistServers();

        if (adapterErr?.code === 'PERMISSION_DENIED') {
          this.state = 'permission_required';
        } else if (adapterErr?.code === 'BINARY_MISSING' || adapterErr?.code === 'CONFIG_MISSING') {
          this.state = 'configuration_required';
        } else {
          this.state = 'error';
        }

        this.assignedTunnelIpV4 = null;
        this.assignedTunnelIpV6 = null;
        this.routedInterface = null;
        this.routeVerified = false;
        this.lastHandshakeAt = null;
        this.connectedAt = null;
        this.bytesRx = null;
        this.bytesTx = null;

        const keepBlocked = this.settings.killSwitchEnabled && this.settings.blockBeforeTunnel;
        if (keepBlocked) {
          this.settings.lastKillSwitchRecoveryPending = true;
          this.persistSettings();
        }
        await this.syncLeakShield({
          trafficBlocked: keepBlocked,
          blockReason: keepBlocked
            ? `VPN connection failed (${this.lastError}). Kill Switch is holding traffic blocked.`
            : null,
          closePooledSockets: keepBlocked
        });

        this.opts.auditLogger.log({
          category: 'security',
          action: 'vpn_connect_failed',
          actor: 'system',
          details: { serverId: target.id, state: this.state, code: this.errorCode }
        });
        this.emitStatus();
        return this.getStatus();
      }
    });
  }

  public async disconnect(): Promise<VpnStatus> {
    this.stopTimers();
    this.reconnectAttempts = 0;
    this.multiHopRoute = null;
    const mySeq = ++this.operationSeq;

    return this.enqueue(async () => {
      if (this.activeTunnel) {
        this.recordSessionEnd('disconnected');
        this.state = 'disconnecting';
        this.emitStatus();
        const adapter =
          this.activeTunnel.protocol === 'macos_ne' ? this.macOsAdapter : this.wgAdapter;
        await adapter.disconnect(this.activeTunnel).catch(() => {});
        this.activeTunnel = null;
      }

      if (mySeq !== this.operationSeq) return this.getStatus();

      await this.opts.leakShield.disarmMacOsPfAnchor().catch(() => {});

      this.state = 'disconnected';
      this.assignedTunnelIpV4 = null;
      this.assignedTunnelIpV6 = null;
      this.routedInterface = null;
      this.routeVerified = false;
      this.publicEgressIp = null;
      this.connectedAt = null;
      this.lastHandshakeAt = null;
      this.latencyMs = null;
      this.bytesRx = null;
      this.bytesTx = null;
      this.bandwidthRxKbps = null;
      this.bandwidthTxKbps = null;
      this.lastSampleAt = null;
      this.lastError = null;
      this.errorCode = null;
      this.settings.lastKillSwitchRecoveryPending = false;
      this.persistSettings();

      await this.syncLeakShield({
        trafficBlocked: false,
        blockReason: null,
        closePooledSockets: true
      });
      this.opts.auditLogger.log({
        category: 'security',
        action: 'vpn_disconnected',
        actor: 'user',
        details: {}
      });
      this.emitStatus();
      return this.getStatus();
    });
  }

  public async reconnect(): Promise<VpnStatus> {
    const targetId = this.activeServerId || this.settings.preferredServerId || undefined;
    return this.connect({ serverId: targetId });
  }

  public async recoverNetwork(): Promise<VpnStatus> {
    this.stopTimers();
    this.reconnectAttempts = 0;
    this.settings.lastKillSwitchRecoveryPending = false;
    this.persistSettings();
    await this.opts.leakShield.disarmMacOsPfAnchor().catch(() => {});
    if (!this.activeTunnel && (this.state === 'error' || this.state === 'reconnecting')) {
      this.state = 'disconnected';
      this.lastError = null;
      this.errorCode = null;
    }
    await this.syncLeakShield({
      trafficBlocked: false,
      blockReason: null,
      closePooledSockets: true
    });
    this.opts.auditLogger.log({
      category: 'security',
      action: 'vpn_kill_switch_recovered',
      actor: 'user',
      details: {}
    });
    this.emitStatus();
    return this.getStatus();
  }

  private startHealthMonitor(): void {
    if (this.healthTimer) clearInterval(this.healthTimer);
    this.healthTimer = setInterval(() => {
      void this.pollTunnelHealth();
    }, 5000);
  }

  public async pollTunnelHealth(): Promise<void> {
    if (!this.activeTunnel || this.state !== 'connected' || this.disposed) return;
    const ctx = this.activeTunnel;
    const adapter = ctx.protocol === 'macos_ne' ? this.macOsAdapter : this.wgAdapter;
    const snap = await adapter.pollHealth(ctx);

    if (this.activeTunnel !== ctx || this.state !== 'connected') return;

    const activeSrv = this.activeServerId
      ? this.servers.find((s) => s.id === this.activeServerId) ?? null
      : null;
    const expectsFullTunnel = Boolean(activeSrv?.allowedIps.includes('0.0.0.0/0'));
    const routeLostOnFullTunnel =
      snap.alive && expectsFullTunnel && snap.routeVerified === false && this.settings.killSwitchEnabled;

    if (snap.alive && !routeLostOnFullTunnel) {
      const now = Date.now();
      if (
        this.lastSampleAt &&
        now > this.lastSampleAt &&
        typeof snap.bytesRx === 'number' &&
        typeof this.bytesRx === 'number' &&
        typeof snap.bytesTx === 'number' &&
        typeof this.bytesTx === 'number'
      ) {
        const dtSec = (now - this.lastSampleAt) / 1000;
        const rxDelta = Math.max(0, snap.bytesRx - this.bytesRx);
        const txDelta = Math.max(0, snap.bytesTx - this.bytesTx);
        this.bandwidthRxKbps = Math.round(((rxDelta * 8) / 1000 / dtSec) * 10) / 10;
        this.bandwidthTxKbps = Math.round(((txDelta * 8) / 1000 / dtSec) * 10) / 10;
      }
      this.lastSampleAt = now;
      this.assignedTunnelIpV4 = snap.assignedTunnelIpV4 ?? this.assignedTunnelIpV4;
      this.assignedTunnelIpV6 = snap.assignedTunnelIpV6 ?? this.assignedTunnelIpV6;
      if (snap.routedInterface !== undefined) this.routedInterface = snap.routedInterface;
      if (snap.routeVerified !== undefined) this.routeVerified = snap.routeVerified;
      this.lastHandshakeAt = snap.lastHandshakeAt ?? this.lastHandshakeAt;
      this.bytesRx = snap.bytesRx ?? this.bytesRx;
      this.bytesTx = snap.bytesTx ?? this.bytesTx;
      this.emitStatus();
      return;
    }

    // Unexpected tunnel termination detected -> fail closed immediately if Kill Switch enabled!
    this.stopTimers();
    const failingServerId = this.activeServerId;
    const failoverTarget =
      failingServerId && this.reconnectAttempts >= 2 ? this.pickFailoverServer(failingServerId) : null;
    this.recordSessionEnd(failoverTarget ? 'failover' : 'unexpected_drop');

    if (failingServerId) {
      const failedSrv = this.servers.find((s) => s.id === failingServerId);
      if (failedSrv) {
        failedSrv.failureCount = (failedSrv.failureCount ?? 0) + 1;
        this.servers = this.servers.map((s) => (s.id === failingServerId ? sanitizeServerProfile(failedSrv) : s));
        this.persistServers();
      }
    }

    await adapter.disconnect(ctx).catch(() => {});
    this.activeTunnel = null;
    this.assignedTunnelIpV4 = null;
    this.assignedTunnelIpV6 = null;
    this.routedInterface = null;
    this.routeVerified = false;
    this.publicEgressIp = null;
    this.connectedAt = null;
    this.bandwidthRxKbps = null;
    this.bandwidthTxKbps = null;

    const killActive = this.settings.killSwitchEnabled;
    if (killActive) {
      this.settings.lastKillSwitchRecoveryPending = true;
      this.persistSettings();
    }

    const dropMsg = routeLostOnFullTunnel
      ? 'Full-tunnel default route no longer traverses VPN interface'
      : snap.error || 'VPN tunnel terminated unexpectedly';
    this.lastError = dropMsg;
    this.errorCode = 'UNEXPECTED_DISCONNECT';

    const env = this.evaluateNetworkEnvironment();

    if (this.settings.autoReconnect && env.online && (this.reconnectAttempts < 3 || Boolean(failoverTarget)) && failingServerId) {
      this.state = 'reconnecting';
      const targetId = failoverTarget ? failoverTarget.id : failingServerId;
      await this.syncLeakShield({
        trafficBlocked: killActive,
        blockReason: killActive
          ? failoverTarget
            ? `Tunnel dropped on primary node — Kill Switch active while failing over to ${failoverTarget.name}...`
            : 'Tunnel dropped unexpectedly — Kill Switch active while reconnecting...'
          : null,
        closePooledSockets: killActive
      });
      this.opts.auditLogger.log({
        category: 'security',
        action: failoverTarget ? 'vpn_failover_triggered' : 'vpn_unexpected_drop_reconnecting',
        actor: 'system',
        details: {
          killSwitchArmed: killActive,
          attempt: this.reconnectAttempts + 1,
          fromServerId: failingServerId,
          toServerId: targetId,
          reason: dropMsg
        }
      });
      this.emitStatus();

      const delayMs = failoverTarget ? 500 : 1000 * Math.pow(2, this.reconnectAttempts);
      this.reconnectAttempts += 1;
      this.reconnectTimer = setTimeout(() => {
        void this.connect({ serverId: targetId, isAutoReconnect: true });
      }, delayMs);
    } else {
      this.state = 'error';
      await this.syncLeakShield({
        trafficBlocked: killActive,
        blockReason: killActive
          ? env.online
            ? 'Tunnel dropped unexpectedly — Kill Switch blocked outbound traffic.'
            : 'Network offline after tunnel drop — Kill Switch holding traffic locked.'
          : null,
        closePooledSockets: killActive
      });
      this.opts.auditLogger.log({
        category: 'security',
        action: 'vpn_unexpected_drop',
        actor: 'system',
        details: { killSwitchArmed: killActive, reason: dropMsg }
      });
      this.emitStatus();
    }
  }

  public async updateSettings(patch: Partial<VpnSettings>): Promise<VpnStatus> {
    const cleanPatch = { ...patch };
    if (patch.splitTunnelRules !== undefined) {
      cleanPatch.splitTunnelRules = validateSplitTunnelRules(patch.splitTunnelRules);
    }
    this.settings = {
      ...this.settings,
      ...cleanPatch
    };
    this.persistSettings();

    if (this.settings.autoConnectUntrustedWifi && !this.networkWatchTimer) {
      this.startNetworkWatcher();
    } else if (!this.settings.autoConnectUntrustedWifi && this.networkWatchTimer) {
      clearInterval(this.networkWatchTimer);
      this.networkWatchTimer = null;
    }

    if (
      (!this.settings.killSwitchEnabled || this.settings.killSwitchMode !== 'browser_and_system_pf') &&
      this.opts.leakShield.isSystemPfArmed()
    ) {
      await this.opts.leakShield.disarmMacOsPfAnchor().catch(() => {});
    }

    const shouldRemainBlocked =
      this.settings.killSwitchEnabled &&
      ((this.state === 'error' || this.state === 'reconnecting') && Boolean(this.opts.leakShield.isTrafficBlocked()) ||
        (this.state === 'connecting' && this.settings.blockBeforeTunnel));

    await this.syncLeakShield({
      trafficBlocked: shouldRemainBlocked,
      blockReason: shouldRemainBlocked ? this.opts.leakShield.getBlockReason() : null
    });
    this.emitStatus();
    return this.getStatus();
  }

  private async defaultFetchEgressIp(): Promise<string | null> {
    try {
      const res = await fetch('https://api.ipify.org?format=json', {
        signal: AbortSignal.timeout(3500)
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { ip?: string };
      return typeof data.ip === 'string' && data.ip.trim() ? data.ip.trim() : null;
    } catch {
      return null;
    }
  }

  public async runLeakAudit(checkPublicIp = false): Promise<VpnLeakAuditResult> {
    await this.opts.leakShield.probeMacOsPfAnchor();
    const systemDns = await this.opts.leakShield.inspectSystemDnsServers();
    const nonTunnelIpv6 = this.opts.leakShield.inspectNonTunnelGlobalIpv6();
    const webrtcCheck = this.opts.leakShield.verifyWebRtcOnAllTabs();

    const checks: VpnLeakAuditCheck[] = [];
    const interfaces = os.networkInterfaces();
    const tunnelIfaces = Object.keys(interfaces).filter((name) =>
      /^(utun|wg|tun|tap)\d*/i.test(name)
    );

    const tunnelVerified =
      this.state === 'connected' &&
      Boolean(this.activeTunnel) &&
      (this.lastHandshakeAt !== null || this.activeTunnel?.protocol === 'macos_ne');

    checks.push({
      id: 'tunnel',
      category: 'tunnel',
      label: 'Encrypted Tunnel & Default Route',
      status: tunnelVerified ? (this.routeVerified ? 'pass' : 'warn') : 'fail',
      detail: tunnelVerified
        ? `Interface ${this.activeTunnel?.runtimeInterfaceName || this.activeTunnel?.interfaceName} (${this.assignedTunnelIpV4 || 'routed'}), route=${this.routedInterface || 'unverified'}.`
        : `No verified active VPN tunnel (state: ${this.state}).`
    });

    const hostResolver = this.opts.leakShield.getHostResolverState();
    checks.push({
      id: 'dns',
      category: 'dns',
      label: 'DNS Leak Protection & System Resolvers',
      status:
        hostResolver.secureDnsMode === 'secure' ||
        (this.settings.dnsMode === 'tunnel_dns' && tunnelVerified)
          ? 'pass'
          : this.opts.leakShield.isTrafficBlocked()
          ? 'pass'
          : 'warn',
      detail: `${
        this.opts.leakShield.isTrafficBlocked()
          ? 'External DoH halted under Kill Switch'
          : hostResolver.secureDnsMode === 'secure'
          ? `DoH active (${hostResolver.secureDnsServers.join(', ')})`
          : `DNS mode=${this.settings.dnsMode}`
      }; OS resolvers observed: ${systemDns.length > 0 ? systemDns.join(', ') : 'none'}.`
    });

    const shieldSummary = this.opts.leakShield.getLeakShieldSummary(this.settings);
    checks.push({
      id: 'ipv6',
      category: 'ipv6',
      label: 'IPv6 Leak Posture (OS + Browser)',
      status:
        this.assignedTunnelIpV6
          ? 'pass'
          : nonTunnelIpv6.length === 0 && shieldSummary.ipv6BlockedInBrowser
          ? 'pass'
          : shieldSummary.ipv6BlockedInBrowser
          ? 'warn'
          : 'fail',
      detail:
        nonTunnelIpv6.length > 0 && !this.assignedTunnelIpV6
          ? `Host has non-tunnel global IPv6 (${nonTunnelIpv6.join(', ')}); browser blocks IPv6 literals while OS lacks tunneled IPv6.`
          : shieldSummary.ipv6BlockedInBrowser
          ? 'No global non-tunnel IPv6 detected and browser blocks IPv6 literals.'
          : 'IPv6 literal blocking disabled.'
    });

    checks.push({
      id: 'webrtc',
      category: 'webrtc',
      label: 'WebRTC ICE IP Handling Policy',
      status: webrtcCheck.enforced ? 'pass' : 'warn',
      detail: `Verified policy "${webrtcCheck.policy}" applied across ${webrtcCheck.tabCount} open Chromium tab(s).`
    });

    const pfState = shieldSummary.pfState;
    const pfRequested = this.settings.killSwitchMode === 'browser_and_system_pf';
    const pfIssue =
      pfRequested &&
      (!shieldSummary.systemPfArmed || pfState?.recoveryRequired || pfState?.status === 'detached');

    checks.push({
      id: 'kill_switch',
      category: 'kill_switch',
      label: 'Kill Switch Fail-Closed Guard',
      status: !this.settings.killSwitchEnabled ? 'warn' : pfIssue ? 'warn' : 'pass',
      detail: this.settings.killSwitchEnabled
        ? `Armed policy: ${this.settings.killSwitchMode}${
            shieldSummary.systemPfArmed
              ? `; macOS PF anchor verified active (${pfState?.anchorPath || 'com.apple/com.lavray.vpn.killswitch'})`
              : pfRequested
              ? `; macOS PF unverified (status=${pfState?.status || 'unverified'}${
                  pfState?.lastError ? `: ${pfState.lastError}` : ''
                }); Browser-level traffic guard active`
              : '; Browser-level traffic guard active'
          }.`
        : 'Kill Switch is disabled.'
    });

    if (shieldSummary.splitTunnelActive) {
      checks.push({
        id: 'split_tunnel',
        category: 'split_tunnel',
        label: 'Split Tunneling Policy',
        status: 'warn',
        detail: `Mode "${this.settings.splitTunnelMode}" active (${
          this.settings.splitTunnelRules.filter((r) => r.enabled).length
        } rule(s)). Scope: Browser destinations + WireGuard CIDR AllowedIPs.`
      });
    }

    let observedEgressIp: string | null = this.publicEgressIp;
    if (checkPublicIp) {
      if (this.opts.leakShield.isTrafficBlocked()) {
        checks.push({
          id: 'egress',
          category: 'egress',
          label: 'Public Egress IP Probe',
          status: 'blocked',
          detail: 'Probe skipped because Kill Switch is actively blocking outbound traffic.'
        });
      } else {
        observedEgressIp = await this.egressIpFetcher().catch(() => null);
        if (tunnelVerified) this.publicEgressIp = observedEgressIp;
        const ipChanged =
          Boolean(tunnelVerified && observedEgressIp && this.preConnectPublicIp && observedEgressIp !== this.preConnectPublicIp);
        checks.push({
          id: 'egress',
          category: 'egress',
          label: 'Public Egress IP Probe',
          status: !observedEgressIp
            ? 'warn'
            : tunnelVerified
            ? ipChanged || !this.preConnectPublicIp
              ? 'pass'
              : 'fail'
            : 'warn',
          detail: observedEgressIp
            ? `Egress IP: ${observedEgressIp}${
                this.preConnectPublicIp ? ` (pre-connect IP: ${this.preConnectPublicIp})` : ''
              }${tunnelVerified && this.preConnectPublicIp && !ipChanged ? ' — WARNING: IP unchanged!' : ''}`
            : 'Egress IP check unreachable or blocked offline.'
        });
      }
    }

    const result: VpnLeakAuditResult = {
      checkedAt: Date.now(),
      connectionState: this.state,
      tunnelVerified,
      routeVerified: this.routeVerified,
      protectionScope: this.getProtectionScope(),
      checks,
      observedPreConnectIp: this.preConnectPublicIp,
      observedEgressIp,
      observedTunnelInterfaces: tunnelIfaces,
      observedSystemDnsServers: systemDns,
      observedNonTunnelGlobalIpv6: nonTunnelIpv6
    };
    this.lastLeakAudit = result;
    this.emitStatus();
    return result;
  }

  // --- LAVRAY Cloud Control Plane Integration ---
  private getCloudFetchContext(): { endpointUrl: string; accessToken?: string } {
    const endpointUrl = this.opts.platformRepo
      .getSetting<string>('cloud.endpointUrl', 'http://127.0.0.1:48080')
      .replace(/\/+$/, '');
    const tokens = this.opts.vault.getCloudTokens();
    return { endpointUrl, accessToken: tokens.accessToken };
  }

  public async refreshCloudServers(): Promise<VpnServerProfile[]> {
    const { endpointUrl } = this.getCloudFetchContext();
    const res = await fetch(`${endpointUrl}/api/v1/vpn/servers`, {
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) {
      throw new Error(`Cloud VPN server list returned HTTP ${res.status}`);
    }
    const body = (await res.json()) as {
      configured: boolean;
      supportsMultiHop?: boolean;
      servers: VpnCloudServerRecord[];
    };
    const existingByCloudId = new Map(
      this.servers
        .filter((s) => s.cloudServerId)
        .map((s) => [s.cloudServerId as string, s])
    );

    const nonCloudServers = this.servers.filter((s) => s.source !== 'lavray_cloud');
    const refreshedCloud: VpnServerProfile[] = [];
    for (const cs of body.servers || []) {
      const prev = existingByCloudId.get(cs.id);
      const id = prev?.id || `cloud-${cs.id}`;
      const secrets = this.opts.vault.getVpnProfileSecrets(id);
      refreshedCloud.push(
        sanitizeServerProfile({
          id,
          name: cs.name,
          country: cs.country,
          countryCode: cs.countryCode,
          city: cs.city,
          protocol: 'wireguard',
          source: 'lavray_cloud',
          endpointHost: cs.endpointHost,
          endpointPort: cs.endpointPort,
          peerPublicKey: cs.publicKey,
          tunnelAddressV4: prev?.tunnelAddressV4 ?? null,
          tunnelAddressV6: prev?.tunnelAddressV6 ?? null,
          dnsServers: cs.dnsServers,
          allowedIps: cs.allowedIps,
          mtu: cs.mtu,
          persistentKeepalive: 25,
          hasPrivateKey: Boolean(secrets?.privateKey),
          available: Boolean(cs.healthy && secrets?.privateKey && this.capabilities.wireguardCliAvailable),
          availabilityReason: !cs.healthy
            ? 'Server reported unhealthy'
            : !secrets?.privateKey
            ? 'Register device key with this LAVRAY Cloud node before connecting'
            : !this.capabilities.wireguardCliAvailable
            ? this.capabilities.summaryReason || 'WireGuard binaries missing on this host'
            : null,
          latencyMs: prev?.latencyMs ?? null,
          lastMeasuredAt: prev?.lastMeasuredAt ?? null,
          successCount: prev?.successCount ?? 0,
          failureCount: prev?.failureCount ?? 0,
          favorite: prev?.favorite ?? false,
          lastUsedAt: prev?.lastUsedAt ?? null,
          cloudServerId: cs.id,
          multiHopRole: cs.multiHopRole ?? 'standard',
          multiHopPairedExitId: cs.multiHopPairedExitId ?? null
        })
      );
    }

    this.servers = [...nonCloudServers, ...refreshedCloud];
    await this.refreshCapabilities();
    this.persistServers();
    this.emitStatus();
    return this.listServers();
  }

  public async registerCloudDevice(cloudServerId: string): Promise<VpnServerProfile> {
    const { endpointUrl, accessToken } = this.getCloudFetchContext();
    if (!accessToken) {
      throw new Error('Sign in to LAVRAY Cloud Account before registering a VPN device key.');
    }

    let keyPair = this.opts.vault.getVpnDeviceKeyPair();
    if (!keyPair.privateKey || !keyPair.publicKey) {
      const kp = generateWireGuardKeyPair();
      this.opts.vault.setVpnDeviceKeyPair(kp.privateKey, kp.publicKey);
      keyPair = kp;
    }

    const deviceId = this.opts.vault.getOrCreateDeviceId();
    const res = await fetch(`${endpointUrl}/api/v1/vpn/devices/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        deviceId,
        serverId: cloudServerId,
        publicKey: keyPair.publicKey
      }),
      signal: AbortSignal.timeout(6000)
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error((errBody as { error?: string }).error || `Device registration failed (HTTP ${res.status})`);
    }
    const body = (await res.json()) as { registration: VpnCloudDeviceRegistration };
    const reg = body.registration;

    await this.refreshCloudServers().catch(() => {});
    const target = this.servers.find((s) => s.cloudServerId === cloudServerId);
    if (!target) {
      throw new Error('Registered cloud server was not returned by server directory');
    }

    this.opts.vault.setVpnProfileSecrets(target.id, {
      privateKey: keyPair.privateKey!
    });
    target.tunnelAddressV4 = reg.assignedIpV4;
    target.tunnelAddressV6 = reg.assignedIpV6 ?? null;
    target.dnsServers = reg.dnsServers;
    target.allowedIps = reg.allowedIps;
    target.peerPublicKey = reg.serverPublicKey;
    target.endpointHost = reg.endpointHost;
    target.endpointPort = reg.endpointPort;
    target.mtu = reg.mtu;
    target.hasPrivateKey = true;
    this.recomputeServerAvailability();
    this.persistServers();
    this.emitStatus();
    return { ...target };
  }

  public async revokeCloudDevice(cloudServerId: string): Promise<VpnServerProfile[]> {
    const { endpointUrl, accessToken } = this.getCloudFetchContext();
    if (!accessToken) {
      throw new Error('Sign in to LAVRAY Cloud Account first.');
    }
    const deviceId = this.opts.vault.getOrCreateDeviceId();
    const res = await fetch(`${endpointUrl}/api/v1/vpn/devices/revoke`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({ deviceId, serverId: cloudServerId }),
      signal: AbortSignal.timeout(6000)
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error((errBody as { error?: string }).error || `Revocation failed (HTTP ${res.status})`);
    }

    const matching = this.servers.find((s) => s.cloudServerId === cloudServerId);
    if (matching) {
      if (this.activeServerId === matching.id && this.activeTunnel) {
        await this.disconnect();
      }
      this.opts.vault.deleteVpnProfileSecrets(matching.id);
      matching.hasPrivateKey = false;
      matching.tunnelAddressV4 = null;
      this.recomputeServerAvailability();
      this.persistServers();
    }
    this.emitStatus();
    return this.listServers();
  }

  public async listDedicatedIps(): Promise<{ configured: boolean; items: VpnDedicatedIpRecord[] }> {
    const { endpointUrl, accessToken } = this.getCloudFetchContext();
    if (!accessToken) {
      return { configured: false, items: [] };
    }
    const res = await fetch(`${endpointUrl}/api/v1/vpn/dedicated-ips`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) {
      throw new Error(`Dedicated IP lookup failed (HTTP ${res.status})`);
    }
    return (await res.json()) as { configured: boolean; items: VpnDedicatedIpRecord[] };
  }

  public async claimDedicatedIp(dedicatedIpId: string): Promise<VpnDedicatedIpRecord> {
    const { endpointUrl, accessToken } = this.getCloudFetchContext();
    if (!accessToken) throw new Error('Sign in to LAVRAY Cloud Account first.');
    const deviceId = this.opts.vault.getOrCreateDeviceId();
    const res = await fetch(`${endpointUrl}/api/v1/vpn/dedicated-ips/claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({ dedicatedIpId, deviceId }),
      signal: AbortSignal.timeout(5000)
    });
    const body = (await res.json()) as { item?: VpnDedicatedIpRecord; error?: string };
    if (!res.ok || !body.item) throw new Error(body.error || 'Failed to claim Dedicated IP');
    return body.item;
  }

  public async releaseDedicatedIp(dedicatedIpId: string): Promise<VpnDedicatedIpRecord> {
    const { endpointUrl, accessToken } = this.getCloudFetchContext();
    if (!accessToken) throw new Error('Sign in to LAVRAY Cloud Account first.');
    const res = await fetch(`${endpointUrl}/api/v1/vpn/dedicated-ips/release`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({ dedicatedIpId }),
      signal: AbortSignal.timeout(5000)
    });
    const body = (await res.json()) as { item?: VpnDedicatedIpRecord; error?: string };
    if (!res.ok || !body.item) throw new Error(body.error || 'Failed to release Dedicated IP');
    return body.item;
  }

  public async dispose(): Promise<void> {
    this.disposed = true;
    this.stopTimers();
    if (this.networkWatchTimer) {
      clearInterval(this.networkWatchTimer);
      this.networkWatchTimer = null;
    }
    if (this.activeTunnel) {
      this.recordSessionEnd('shutdown');
      const adapter =
        this.activeTunnel.protocol === 'macos_ne' ? this.macOsAdapter : this.wgAdapter;
      await adapter.disconnect(this.activeTunnel).catch(() => {});
      this.activeTunnel = null;
    }
    await this.opts.leakShield.disarmMacOsPfAnchor().catch(() => {});
    this.cleanupRuntimeDirectory();
    this.settings.lastKillSwitchRecoveryPending = false;
    this.persistSettings();
    await this.syncLeakShield({ trafficBlocked: false, blockReason: null }).catch(() => {});
  }
}
