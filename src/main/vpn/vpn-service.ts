import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  VpnCloudDeviceRegistration,
  VpnCloudServerRecord,
  VpnConnectionState,
  VpnLeakAuditCheck,
  VpnLeakAuditResult,
  VpnProtectionScope,
  VpnRuntimeCapabilities,
  VpnServerProfile,
  VpnSettings,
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
  parseWireGuardConfig,
  sanitizeTunnelInterfaceName
} from './wireguard-config';

const SETTING_VPN_SETTINGS = 'vpn.settings';
const SETTING_VPN_SERVERS = 'vpn.servers';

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
    favorite: Boolean(profile.favorite),
    lastUsedAt: profile.lastUsedAt ?? null,
    cloudServerId: profile.cloudServerId ?? null
  };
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
  private assignedTunnelIpV4: string | null = null;
  private assignedTunnelIpV6: string | null = null;
  private publicEgressIp: string | null = null;
  private connectedAt: number | null = null;
  private lastHandshakeAt: number | null = null;
  private latencyMs: number | null = null;
  private bytesRx: number | null = null;
  private bytesTx: number | null = null;
  private lastError: string | null = null;
  private errorCode: string | null = null;

  private healthTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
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
    this.settings = { ...DEFAULT_VPN_SETTINGS, ...storedSettings };

    const storedServers = opts.platformRepo.getSetting<VpnServerProfile[]>(SETTING_VPN_SERVERS, []);
    this.servers = Array.isArray(storedServers) ? storedServers.map(sanitizeServerProfile) : [];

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

  public async init(): Promise<VpnStatus> {
    this.cleanupRuntimeDirectory();
    await this.refreshCapabilities();
    await this.opts.leakShield.probeMacOsPfAnchor();

    let trafficBlocked = false;
    let blockReason: string | null = null;
    if (this.settings.lastKillSwitchRecoveryPending && this.settings.killSwitchEnabled) {
      this.settings.lastKillSwitchRecoveryPending = false;
      this.persistSettings();
      // If user explicitly enabled fail-closed startup lock, hold traffic blocked until reconnect or recovery
      if (this.settings.blockBeforeTunnel) {
        trafficBlocked = true;
        blockReason = 'Previous session exited while Kill Switch was armed. Connect VPN or click Recover Network.';
      }
    }

    await this.syncLeakShield({
      trafficBlocked,
      blockReason,
      closePooledSockets: trafficBlocked
    });
    this.emitStatus();

    if (this.settings.autoConnectOnLaunch && !this.disposed) {
      const target = this.pickServerForConnect();
      if (target) {
        void this.connect({ serverId: target.id }).catch(() => {});
      }
    }

    return this.getStatus();
  }

  public async refreshCapabilities(): Promise<VpnRuntimeCapabilities> {
    const [wgCaps, macCaps] = await Promise.all([
      this.wgAdapter.detectCapabilities(),
      this.macOsAdapter.detectCapabilities()
    ]);

    const merged: VpnRuntimeCapabilities = {
      ...wgCaps,
      macosSystemServices: macCaps.macosSystemServices,
      supportsSystemTunnel: wgCaps.supportsSystemTunnel || macCaps.supportsSystemTunnel,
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
    for (const srv of this.servers) {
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
      interfaceName: this.activeTunnel?.runtimeInterfaceName || this.activeTunnel?.interfaceName || null,
      assignedTunnelIpV4: this.assignedTunnelIpV4,
      assignedTunnelIpV6: this.assignedTunnelIpV6,
      publicEgressIp: this.publicEgressIp,
      connectedAt: this.connectedAt,
      lastHandshakeAt: this.lastHandshakeAt,
      latencyMs: this.latencyMs ?? activeServer?.latencyMs ?? null,
      bytesRx: this.bytesRx,
      bytesTx: this.bytesTx,
      devicePublicKey: keyPair.publicKey ?? null,
      cloudDeviceId: this.opts.vault.getOrCreateDeviceId(),
      cloudServerId: activeServer?.cloudServerId ?? null,
      lastError: this.lastError,
      errorCode: this.errorCode,
      settings: { ...this.settings },
      capabilities: {
        ...this.capabilities,
        macosSystemServices: [...this.capabilities.macosSystemServices]
      },
      leakShield: this.opts.leakShield.getLeakShieldSummary(this.settings),
      updatedAt: Date.now()
    };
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
      const measured = this.servers
        .filter((s) => s.available && typeof s.latencyMs === 'number')
        .sort((a, b) => (a.latencyMs ?? 99999) - (b.latencyMs ?? 99999));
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

  public async connect(options: { serverId?: string; useFastest?: boolean } = {}): Promise<VpnStatus> {
    this.reconnectAttempts = 0;
    this.stopTimers();
    const mySeq = ++this.operationSeq;

    return this.enqueue(async () => {
      if (mySeq !== this.operationSeq || this.disposed) {
        return this.getStatus();
      }

      await this.refreshCapabilities();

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

      this.activeServerId = target.id;
      this.settings.preferredServerId = target.id;
      this.persistSettings();

      const preBlock =
        this.settings.killSwitchEnabled && (this.settings.blockBeforeTunnel || Boolean(this.activeTunnel));

      this.state = 'connecting';
      this.lastError = null;
      this.errorCode = null;
      this.publicEgressIp = null;
      await this.syncLeakShield({
        trafficBlocked: preBlock,
        blockReason: preBlock ? `Locking browser traffic while connecting to ${target.name}...` : null,
        closePooledSockets: preBlock
      });
      this.emitStatus();

      // Cleanly disconnect existing tunnel before activating the target tunnel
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
          runtimeDir: this.runtimeDir
        });

        if (mySeq !== this.operationSeq || this.disposed) {
          await adapter.disconnect(result.context).catch(() => {});
          return this.getStatus();
        }

        this.activeTunnel = result.context;
        this.assignedTunnelIpV4 = result.assignedTunnelIpV4;
        this.assignedTunnelIpV6 = result.assignedTunnelIpV6;
        this.lastHandshakeAt = result.lastHandshakeAt;
        this.bytesRx = result.bytesRx;
        this.bytesTx = result.bytesTx;
        this.connectedAt = Date.now();
        this.state = 'connected';
        this.lastError = null;
        this.errorCode = null;
        this.settings.lastKillSwitchRecoveryPending = false;
        this.persistSettings();

        target.lastUsedAt = Date.now();
        this.persistServers();

        // Disarm pre-tunnel block now that the verified tunnel is up, and flush old pre-VPN sockets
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
            interfaceName: result.context.runtimeInterfaceName || result.context.interfaceName
          }
        });

        // Probe real latency and egress IP asynchronously without blocking IPC return, or quick probe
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

        if (adapterErr?.code === 'PERMISSION_DENIED') {
          this.state = 'permission_required';
        } else if (adapterErr?.code === 'BINARY_MISSING' || adapterErr?.code === 'CONFIG_MISSING') {
          this.state = 'configuration_required';
        } else {
          this.state = 'error';
        }

        this.assignedTunnelIpV4 = null;
        this.assignedTunnelIpV6 = null;
        this.lastHandshakeAt = null;
        this.connectedAt = null;
        this.bytesRx = null;
        this.bytesTx = null;

        const keepBlocked = this.settings.killSwitchEnabled && this.settings.blockBeforeTunnel;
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
    const mySeq = ++this.operationSeq;

    return this.enqueue(async () => {
      if (this.activeTunnel) {
        this.state = 'disconnecting';
        this.emitStatus();
        const adapter =
          this.activeTunnel.protocol === 'macos_ne' ? this.macOsAdapter : this.wgAdapter;
        await adapter.disconnect(this.activeTunnel).catch(() => {});
        this.activeTunnel = null;
      }

      if (mySeq !== this.operationSeq) return this.getStatus();

      this.state = 'disconnected';
      this.assignedTunnelIpV4 = null;
      this.assignedTunnelIpV6 = null;
      this.publicEgressIp = null;
      this.connectedAt = null;
      this.lastHandshakeAt = null;
      this.latencyMs = null;
      this.bytesRx = null;
      this.bytesTx = null;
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
    this.settings.lastKillSwitchRecoveryPending = false;
    this.persistSettings();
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

    if (snap.alive) {
      this.assignedTunnelIpV4 = snap.assignedTunnelIpV4 ?? this.assignedTunnelIpV4;
      this.assignedTunnelIpV6 = snap.assignedTunnelIpV6 ?? this.assignedTunnelIpV6;
      this.lastHandshakeAt = snap.lastHandshakeAt ?? this.lastHandshakeAt;
      this.bytesRx = snap.bytesRx ?? this.bytesRx;
      this.bytesTx = snap.bytesTx ?? this.bytesTx;
      this.emitStatus();
      return;
    }

    // Unexpected tunnel termination detected! Fail closed immediately if Kill Switch is active.
    this.stopTimers();
    await adapter.disconnect(ctx).catch(() => {});
    this.activeTunnel = null;
    this.assignedTunnelIpV4 = null;
    this.assignedTunnelIpV6 = null;
    this.publicEgressIp = null;
    this.connectedAt = null;

    const killActive = this.settings.killSwitchEnabled;
    if (killActive) {
      this.settings.lastKillSwitchRecoveryPending = true;
      this.persistSettings();
    }

    const dropMsg = snap.error || 'VPN tunnel terminated unexpectedly';
    this.lastError = dropMsg;
    this.errorCode = 'UNEXPECTED_DISCONNECT';

    if (this.settings.autoReconnect && this.reconnectAttempts < 3 && this.activeServerId) {
      this.state = 'reconnecting';
      await this.syncLeakShield({
        trafficBlocked: killActive,
        blockReason: killActive
          ? 'Tunnel dropped unexpectedly — Kill Switch active while reconnecting...'
          : null,
        closePooledSockets: killActive
      });
      this.opts.auditLogger.log({
        category: 'security',
        action: 'vpn_unexpected_drop_reconnecting',
        actor: 'system',
        details: { killSwitchArmed: killActive, attempt: this.reconnectAttempts + 1, reason: dropMsg }
      });
      this.emitStatus();

      const delayMs = 1000 * Math.pow(2, this.reconnectAttempts);
      this.reconnectAttempts += 1;
      const targetId = this.activeServerId;
      this.reconnectTimer = setTimeout(() => {
        void this.connect({ serverId: targetId });
      }, delayMs);
    } else {
      this.state = 'error';
      await this.syncLeakShield({
        trafficBlocked: killActive,
        blockReason: killActive
          ? 'Tunnel dropped unexpectedly — Kill Switch blocked outbound traffic.'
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
    this.settings = {
      ...this.settings,
      ...patch
    };
    this.persistSettings();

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
      label: 'Encrypted Tunnel Interface',
      status: tunnelVerified ? 'pass' : 'fail',
      detail: tunnelVerified
        ? `Active tunnel interface ${this.activeTunnel?.runtimeInterfaceName || this.activeTunnel?.interfaceName} (${this.assignedTunnelIpV4 || 'routed'}) verified.`
        : `No verified active VPN tunnel (state: ${this.state}).`
    });

    const hostResolver = this.opts.leakShield.getHostResolverState();
    checks.push({
      id: 'dns',
      category: 'dns',
      label: 'DNS Leak Protection (Host Resolver)',
      status:
        hostResolver.secureDnsMode === 'secure' ||
        (this.settings.dnsMode === 'tunnel_dns' && tunnelVerified)
          ? 'pass'
          : 'warn',
      detail:
        hostResolver.secureDnsMode === 'secure'
          ? `Chromium Secure DNS-over-HTTPS active (${hostResolver.secureDnsServers.join(', ')})`
          : this.settings.dnsMode === 'tunnel_dns' && tunnelVerified
          ? 'Tunnel-local DNS active with DoH bypass disabled.'
          : 'System default / automatic DNS fallback active.'
    });

    const shieldSummary = this.opts.leakShield.getLeakShieldSummary(this.settings);
    checks.push({
      id: 'ipv6',
      category: 'ipv6',
      label: 'IPv6 Tunnel / Unrouted Leak Policy',
      status: shieldSummary.ipv6BlockedInBrowser || Boolean(this.assignedTunnelIpV6) ? 'pass' : 'warn',
      detail: this.assignedTunnelIpV6
        ? `IPv6 routed through tunnel (${this.assignedTunnelIpV6}).`
        : shieldSummary.ipv6BlockedInBrowser
        ? 'Direct literal IPv6 connections are blocked in LAVRAY to prevent IPv4 tunnel bypass.'
        : 'IPv6 policy is set to system default.'
    });

    checks.push({
      id: 'webrtc',
      category: 'webrtc',
      label: 'WebRTC ICE IP Handling Policy',
      status: shieldSummary.webrtcPolicy === 'disable_non_proxied_udp' ? 'pass' : 'warn',
      detail: `Active Chromium policy on all tabs: ${shieldSummary.webrtcPolicy}.`
    });

    checks.push({
      id: 'kill_switch',
      category: 'kill_switch',
      label: 'Kill Switch Fail-Closed Guard',
      status: this.settings.killSwitchEnabled ? 'pass' : 'warn',
      detail: this.settings.killSwitchEnabled
        ? `Browser traffic Kill Switch enabled (${this.settings.killSwitchMode}${
            shieldSummary.systemPfArmed ? '; macOS PF anchor armed' : '; macOS PF system anchor not armed'
          }).`
        : 'Kill Switch is currently disabled.'
    });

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
        checks.push({
          id: 'egress',
          category: 'egress',
          label: 'Public Egress IP Probe',
          status: observedEgressIp ? (tunnelVerified ? 'pass' : 'warn') : 'warn',
          detail: observedEgressIp
            ? `Observed egress IP: ${observedEgressIp}${tunnelVerified ? '' : ' (VPN disconnected — direct ISP IP)'}.`
            : 'Egress IP check unreachable or blocked offline.'
        });
      }
    }

    return {
      checkedAt: Date.now(),
      connectionState: this.state,
      tunnelVerified,
      protectionScope: this.getProtectionScope(),
      checks,
      observedEgressIp,
      observedTunnelInterfaces: tunnelIfaces
    };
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
    const body = (await res.json()) as { configured: boolean; servers: VpnCloudServerRecord[] };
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
          favorite: prev?.favorite ?? false,
          lastUsedAt: prev?.lastUsedAt ?? null,
          cloudServerId: cs.id
        })
      );
    }

    this.servers = [...nonCloudServers, ...refreshedCloud];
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

  public async dispose(): Promise<void> {
    this.disposed = true;
    this.stopTimers();
    if (this.activeTunnel) {
      const adapter =
        this.activeTunnel.protocol === 'macos_ne' ? this.macOsAdapter : this.wgAdapter;
      await adapter.disconnect(this.activeTunnel).catch(() => {});
      this.activeTunnel = null;
    }
    this.cleanupRuntimeDirectory();
    this.settings.lastKillSwitchRecoveryPending = false;
    this.persistSettings();
    await this.syncLeakShield({ trafficBlocked: false, blockReason: null }).catch(() => {});
  }
}
