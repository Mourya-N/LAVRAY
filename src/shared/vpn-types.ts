export type VpnConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnecting'
  | 'error'
  | 'permission_required'
  | 'configuration_required';

export type VpnProtocol = 'wireguard' | 'macos_ne';

export type VpnPfStatus =
  | 'inactive'
  | 'unavailable'
  | 'arming'
  | 'active_verified'
  | 'detached'
  | 'unverified'
  | 'disarming'
  | 'recovery_required'
  | 'error';

export interface VpnMacOsPfState {
  status: VpnPfStatus;
  pfEnabled: boolean;
  anchorLoaded: boolean;
  parentAnchorEvaluated: boolean;
  childAnchorAttached: boolean;
  rulesPresent: boolean;
  tokenRetained: boolean;
  anchorPath: string;
  parentAnchor: string;
  trafficEnforcementTested: boolean;
  recoveryRequired: boolean;
  lastError: string | null;
  checkedAt: number | null;
}

export type VpnProtectionScope =
  | 'none'
  | 'browser_guard_only'
  | 'system_and_browser'
  | 'system_pf_and_browser';

export type VpnDnsMode = 'tunnel_and_doh' | 'doh_strict' | 'tunnel_dns' | 'system_default';

export type VpnIpv6Mode = 'block_unrouted' | 'allow_tunneled' | 'system_default';

export type VpnWebRtcPolicy =
  | 'disable_non_proxied_udp'
  | 'default_public_interface_only'
  | 'default';

export type VpnKillSwitchMode = 'browser_only' | 'browser_and_system_pf';

export type VpnSplitTunnelMode = 'all' | 'exclude_destinations' | 'include_only';

export interface VpnSplitTunnelRule {
  id: string;
  pattern: string;
  kind: 'domain' | 'cidr';
  enabled: boolean;
}

export type VpnServerSource = 'imported_conf' | 'lavray_cloud' | 'macos_system_nc';

export interface VpnServerProfile {
  id: string;
  name: string;
  country: string;
  countryCode: string;
  city: string;
  protocol: VpnProtocol;
  source: VpnServerSource;
  endpointHost: string;
  endpointPort: number | null;
  peerPublicKey?: string | null;
  tunnelAddressV4?: string | null;
  tunnelAddressV6?: string | null;
  dnsServers: string[];
  allowedIps: string[];
  mtu?: number | null;
  persistentKeepalive?: number | null;
  hasPresharedKey?: boolean;
  hasPrivateKey?: boolean;
  systemServiceName?: string | null;
  available: boolean;
  availabilityReason?: string | null;
  latencyMs: number | null;
  lastMeasuredAt?: number | null;
  successCount?: number;
  failureCount?: number;
  successRate?: number | null;
  lastBandwidthRxKbps?: number | null;
  lastBandwidthTxKbps?: number | null;
  favorite: boolean;
  lastUsedAt?: number | null;
  expiresAt?: number | null;
  cloudServerId?: string | null;
  multiHopRole?: 'standard' | 'entry' | 'exit' | null;
  multiHopPairedExitId?: string | null;
  isDedicatedIp?: boolean;
}

export interface VpnRuntimeCapabilities {
  platform: NodeJS.Platform;
  arch: string;
  wireguardCliAvailable: boolean;
  wgBinaryPath: string | null;
  wgQuickBinaryPath: string | null;
  wireguardGoBinaryPath: string | null;
  macosScutilAvailable: boolean;
  macosPfctlAvailable: boolean;
  macosSystemServices: Array<{ name: string; status: string; type: string }>;
  supportsSystemTunnel: boolean;
  supportsSystemKillSwitch: boolean;
  supportsBrowserKillSwitch: boolean;
  supportsDoH: boolean;
  supportsWebRtcLeakShield: boolean;
  supportsNetworkTrustDetection: boolean;
  supportsMultiHop: boolean;
  supportsDedicatedIp: boolean;
  summaryReason: string | null;
}

export interface VpnSettings {
  autoConnectOnLaunch: boolean;
  autoConnectUntrustedWifi: boolean;
  trustedNetworkFingerprints: string[];
  fastestServerEnabled: boolean;
  preferredServerId: string | null;
  killSwitchEnabled: boolean;
  killSwitchMode: VpnKillSwitchMode;
  blockBeforeTunnel: boolean;
  dnsMode: VpnDnsMode;
  dohTemplateUrl: string;
  ipv6Mode: VpnIpv6Mode;
  webrtcPolicy: VpnWebRtcPolicy;
  splitTunnelMode: VpnSplitTunnelMode;
  splitTunnelRules: VpnSplitTunnelRule[];
  autoReconnect: boolean;
  notificationsEnabled: boolean;
  lastKillSwitchRecoveryPending?: boolean;
}

export interface VpnStatus {
  state: VpnConnectionState;
  protectionScope: VpnProtectionScope;
  trafficBlocked: boolean;
  blockReason: string | null;
  activeServer: VpnServerProfile | null;
  multiHopRoute: { entryServerName: string; exitServerName: string; verified: boolean } | null;
  interfaceName: string | null;
  routedInterface: string | null;
  routeVerified: boolean;
  assignedTunnelIpV4: string | null;
  assignedTunnelIpV6: string | null;
  preConnectPublicIp: string | null;
  publicEgressIp: string | null;
  connectedAt: number | null;
  lastHandshakeAt: number | null;
  reconnectAttempts: number;
  latencyMs: number | null;
  bytesRx: number | null;
  bytesTx: number | null;
  bandwidthRxKbps: number | null;
  bandwidthTxKbps: number | null;
  devicePublicKey: string | null;
  cloudDeviceId: string | null;
  cloudServerId: string | null;
  networkEnvironment: {
    online: boolean;
    trustStatus: 'unknown' | 'trusted' | 'untrusted';
    fingerprint: string | null;
    reason: string;
  };
  lastError: string | null;
  errorCode: string | null;
  settings: VpnSettings;
  capabilities: VpnRuntimeCapabilities;
  leakShield: {
    dnsMode: VpnDnsMode;
    dohEnabled: boolean;
    webrtcPolicy: VpnWebRtcPolicy;
    ipv6BlockedInBrowser: boolean;
    splitTunnelActive: boolean;
    systemPfArmed: boolean;
    pfState?: VpnMacOsPfState;
  };
  lastLeakAudit: VpnLeakAuditResult | null;
  recentSessions: VpnSessionRecord[];
  updatedAt: number;
}

export interface VpnSessionRecord {
  id: string;
  serverId: string;
  serverName: string;
  countryCode: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  bytesRx: number | null;
  bytesTx: number | null;
  endReason: 'disconnected' | 'unexpected_drop' | 'failover' | 'shutdown';
}

export interface VpnLeakAuditCheck {
  id: string;
  category: 'tunnel' | 'dns' | 'ipv6' | 'webrtc' | 'kill_switch' | 'egress' | 'split_tunnel';
  label: string;
  status: 'pass' | 'warn' | 'fail' | 'blocked';
  detail: string;
}

export interface VpnLeakAuditResult {
  checkedAt: number;
  connectionState: VpnConnectionState;
  tunnelVerified: boolean;
  routeVerified: boolean;
  protectionScope: VpnProtectionScope;
  checks: VpnLeakAuditCheck[];
  observedPreConnectIp: string | null;
  observedEgressIp: string | null;
  observedTunnelInterfaces: string[];
  observedSystemDnsServers: string[];
  observedNonTunnelGlobalIpv6: string[];
}

export interface VpnCloudServerRecord {
  id: string;
  name: string;
  country: string;
  countryCode: string;
  city: string;
  endpointHost: string;
  endpointPort: number;
  publicKey: string;
  tunnelCidrV4: string;
  tunnelCidrV6?: string | null;
  dnsServers: string[];
  allowedIps: string[];
  mtu: number;
  maxPeers: number;
  activePeers: number;
  healthy: boolean;
  lastHealthCheckAt: number;
  multiHopRole?: 'standard' | 'entry' | 'exit' | null;
  multiHopPairedExitId?: string | null;
}

export interface VpnCloudDeviceRegistration {
  id: string;
  userId: string;
  deviceId: string;
  serverId: string;
  publicKey: string;
  assignedIpV4: string;
  assignedIpV6?: string | null;
  dnsServers: string[];
  allowedIps: string[];
  endpointHost: string;
  endpointPort: number;
  serverPublicKey: string;
  mtu: number;
  revokedAt?: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface VpnDedicatedIpRecord {
  id: string;
  serverId: string;
  country: string;
  city: string;
  ipAddress: string;
  assignedUserId: string | null;
  assignedDeviceId: string | null;
  assignedAt: number | null;
  revokedAt: number | null;
  available: boolean;
}

export const DEFAULT_DOH_PROVIDERS: Array<{ id: string; name: string; template: string }> = [
  { id: 'quad9', name: 'Quad9 Malware-Blocking DoH', template: 'https://dns.quad9.net/dns-query' },
  { id: 'mullvad', name: 'Mullvad Privacy DoH (No Logs)', template: 'https://dns.mullvad.net/dns-query' },
  { id: 'cloudflare', name: 'Cloudflare 1.1.1.1 DoH', template: 'https://cloudflare-dns.com/dns-query' }
];

export const DEFAULT_VPN_SETTINGS: VpnSettings = {
  autoConnectOnLaunch: false,
  autoConnectUntrustedWifi: false,
  trustedNetworkFingerprints: [],
  fastestServerEnabled: false,
  preferredServerId: null,
  killSwitchEnabled: true,
  killSwitchMode: 'browser_only',
  blockBeforeTunnel: false,
  dnsMode: 'tunnel_and_doh',
  dohTemplateUrl: 'https://dns.quad9.net/dns-query',
  ipv6Mode: 'block_unrouted',
  webrtcPolicy: 'disable_non_proxied_udp',
  splitTunnelMode: 'all',
  splitTunnelRules: [],
  autoReconnect: true,
  notificationsEnabled: true,
  lastKillSwitchRecoveryPending: false
};
