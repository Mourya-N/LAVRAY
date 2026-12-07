import type {
  VpnProtocol,
  VpnRuntimeCapabilities,
  VpnServerProfile
} from '@shared/types';

export interface VpnTunnelSecretMaterial {
  privateKey: string;
  presharedKey?: string | null;
}

export interface VpnActiveTunnelContext {
  serverId: string;
  protocol: VpnProtocol;
  interfaceName: string;
  runtimeInterfaceName: string | null;
  routedInterface?: string | null;
  routeVerified?: boolean;
  configPath: string | null;
  endpointHost: string;
  endpointPort: number | null;
  systemServiceName?: string | null;
}

export interface VpnAdapterConnectResult {
  context: VpnActiveTunnelContext;
  assignedTunnelIpV4: string | null;
  assignedTunnelIpV6: string | null;
  routedInterface: string | null;
  routeVerified: boolean;
  lastHandshakeAt: number | null;
  bytesRx: number | null;
  bytesTx: number | null;
}

export interface VpnTunnelHealthSnapshot {
  alive: boolean;
  interfaceName: string | null;
  assignedTunnelIpV4: string | null;
  assignedTunnelIpV6: string | null;
  routedInterface?: string | null;
  routeVerified?: boolean;
  lastHandshakeAt: number | null;
  bytesRx: number | null;
  bytesTx: number | null;
  error?: string;
}

export type VpnAdapterErrorCode =
  | 'BINARY_MISSING'
  | 'PERMISSION_DENIED'
  | 'CONFIG_MISSING'
  | 'HANDSHAKE_TIMEOUT'
  | 'INTERFACE_MISSING'
  | 'ROUTE_UNVERIFIED'
  | 'TUNNEL_FAILED';

export class VpnAdapterError extends Error {
  constructor(
    message: string,
    public readonly code: VpnAdapterErrorCode
  ) {
    super(message);
    this.name = 'VpnAdapterError';
  }
}

export interface VpnProviderAdapter {
  readonly id: string;
  readonly protocol: VpnProtocol;
  detectCapabilities(): Promise<VpnRuntimeCapabilities>;
  connect(
    server: VpnServerProfile,
    secrets: VpnTunnelSecretMaterial | null,
    options: { interfaceName: string; runtimeDir: string; allowedIpsOverride?: string[] }
  ): Promise<VpnAdapterConnectResult>;
  disconnect(ctx: VpnActiveTunnelContext): Promise<void>;
  pollHealth(ctx: VpnActiveTunnelContext): Promise<VpnTunnelHealthSnapshot>;
  probeLatency(endpointHost: string, endpointPort: number | null, timeoutMs?: number): Promise<number | null>;
}
