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
  favorite: boolean;
  lastUsedAt?: number | null;
  cloudServerId?: string | null;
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
  summaryReason: string | null;
}

export interface VpnSettings {
  autoConnectOnLaunch: boolean;
  autoConnectUntrustedWifi: boolean;
  fastestServerEnabled: boolean;
  preferredServerId: string | null;
  killSwitchEnabled: boolean;
  killSwitchMode: VpnKillSwitchMode;
  blockBeforeTunnel: boolean;
  dnsMode: VpnDnsMode;
  dohTemplateUrl: string;
  ipv6Mode: VpnIpv6Mode;
  webrtcPolicy: VpnWebRtcPolicy;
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
  interfaceName: string | null;
  assignedTunnelIpV4: string | null;
  assignedTunnelIpV6: string | null;
  publicEgressIp: string | null;
  connectedAt: number | null;
  lastHandshakeAt: number | null;
  latencyMs: number | null;
  bytesRx: number | null;
  bytesTx: number | null;
  devicePublicKey: string | null;
  cloudDeviceId: string | null;
  cloudServerId: string | null;
  lastError: string | null;
  errorCode: string | null;
  settings: VpnSettings;
  capabilities: VpnRuntimeCapabilities;
  leakShield: {
    dnsMode: VpnDnsMode;
    dohEnabled: boolean;
    webrtcPolicy: VpnWebRtcPolicy;
    ipv6BlockedInBrowser: boolean;
    systemPfArmed: boolean;
  };
  updatedAt: number;
}

export interface VpnLeakAuditCheck {
  id: string;
  category: 'tunnel' | 'dns' | 'ipv6' | 'webrtc' | 'kill_switch' | 'egress';
  label: string;
  status: 'pass' | 'warn' | 'fail' | 'blocked';
  detail: string;
}

export interface VpnLeakAuditResult {
  checkedAt: number;
  connectionState: VpnConnectionState;
  tunnelVerified: boolean;
  protectionScope: VpnProtectionScope;
  checks: VpnLeakAuditCheck[];
  observedEgressIp: string | null;
  observedTunnelInterfaces: string[];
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

export const DEFAULT_DOH_PROVIDERS: Array<{ id: string; name: string; template: string }> = [
  { id: 'quad9', name: 'Quad9 Malware-Blocking DoH', template: 'https://dns.quad9.net/dns-query' },
  { id: 'mullvad', name: 'Mullvad Privacy DoH (No Logs)', template: 'https://dns.mullvad.net/dns-query' },
  { id: 'cloudflare', name: 'Cloudflare 1.1.1.1 DoH', template: 'https://cloudflare-dns.com/dns-query' }
];

export const DEFAULT_VPN_SETTINGS: VpnSettings = {
  autoConnectOnLaunch: false,
  autoConnectUntrustedWifi: false,
  fastestServerEnabled: false,
  preferredServerId: null,
  killSwitchEnabled: true,
  killSwitchMode: 'browser_only',
  blockBeforeTunnel: false,
  dnsMode: 'tunnel_and_doh',
  dohTemplateUrl: 'https://dns.quad9.net/dns-query',
  ipv6Mode: 'block_unrouted',
  webrtcPolicy: 'disable_non_proxied_udp',
  autoReconnect: true,
  notificationsEnabled: true,
  lastKillSwitchRecoveryPending: false
};
