import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { promisify } from 'node:util';
import type { VpnRuntimeCapabilities, VpnServerProfile } from '@shared/types';
import {
  VpnAdapterError,
  type VpnActiveTunnelContext,
  type VpnAdapterConnectResult,
  type VpnProviderAdapter,
  type VpnTunnelHealthSnapshot,
  type VpnTunnelSecretMaterial
} from './provider';
import { verifyDefaultRouteInterface } from './wireguard-adapter';
import { isValidEndpointHost } from './wireguard-config';

const execFileAsync = promisify(execFile);

export interface MacOsVpnServiceInfo {
  name: string;
  status: string;
  type: string;
}

export function parseScutilNcList(stdout: string): MacOsVpnServiceInfo[] {
  const results: MacOsVpnServiceInfo[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const m = /^\*\s+\(([^)]+)\)\s+[A-Fa-f0-9-]+\s+([^\s"]+)\s+"([^"]+)"/i.exec(line.trim());
    if (m) {
      results.push({
        status: m[1].trim(),
        type: m[2].trim(),
        name: m[3].trim()
      });
    }
  }
  return results;
}

export function parseScutilNcStatus(stdout: string): {
  connected: boolean;
  statusWord: string;
  interfaceName: string | null;
  serverAddress: string | null;
  connectTimeSec: number | null;
  bytesIn: number | null;
  bytesOut: number | null;
} {
  const lines = stdout.split(/\r?\n/);
  const statusWord = (lines[0] || '').trim();
  const connected = statusWord === 'Connected';

  const ifaceMatch = /InterfaceName\s*:\s*([a-z0-9]+)/i.exec(stdout);
  const addrMatch = /ServerAddress\s*:\s*([^\s\n]+)/i.exec(stdout);
  const bytesInMatch = /BytesIn\s*:\s*(\d+)/i.exec(stdout);
  const bytesOutMatch = /BytesOut\s*:\s*(\d+)/i.exec(stdout);
  const connectTimeMatch = /ConnectTime\s*:\s*(\d+)/i.exec(stdout);

  return {
    connected,
    statusWord,
    interfaceName: ifaceMatch ? ifaceMatch[1] : null,
    serverAddress: addrMatch ? addrMatch[1] : null,
    connectTimeSec: connectTimeMatch ? Number(connectTimeMatch[1]) : null,
    bytesIn: bytesInMatch ? Number(bytesInMatch[1]) : null,
    bytesOut: bytesOutMatch ? Number(bytesOutMatch[1]) : null
  };
}

function getUtunIps(ifaceName: string | null): { ipv4: string | null; ipv6: string | null } {
  if (!ifaceName) return { ipv4: null, ipv6: null };
  const entries = os.networkInterfaces()[ifaceName] || [];
  let ipv4: string | null = null;
  let ipv6: string | null = null;
  for (const e of entries) {
    if (e.family === 'IPv4' && !e.internal && !ipv4) ipv4 = e.address;
    if (e.family === 'IPv6' && !e.internal && !e.address.startsWith('fe80:') && !ipv6) ipv6 = e.address;
  }
  return { ipv4, ipv6 };
}

export class MacOsSystemVpnAdapter implements VpnProviderAdapter {
  public readonly id = 'macos_system_nc';
  public readonly protocol = 'macos_ne' as const;

  public async listServices(): Promise<MacOsVpnServiceInfo[]> {
    if (process.platform !== 'darwin' || !fs.existsSync('/usr/sbin/scutil')) return [];
    try {
      const { stdout } = await execFileAsync('/usr/sbin/scutil', ['--nc', 'list'], { timeout: 3000 });
      return parseScutilNcList(stdout);
    } catch {
      return [];
    }
  }

  public async detectCapabilities(): Promise<VpnRuntimeCapabilities> {
    const macosScutilAvailable = process.platform === 'darwin' && fs.existsSync('/usr/sbin/scutil');
    const macosPfctlAvailable = process.platform === 'darwin' && fs.existsSync('/sbin/pfctl');
    const macosSystemServices = await this.listServices();
    return {
      platform: process.platform,
      arch: process.arch,
      wireguardCliAvailable: false,
      wgBinaryPath: null,
      wgQuickBinaryPath: null,
      wireguardGoBinaryPath: null,
      macosScutilAvailable,
      macosPfctlAvailable,
      macosSystemServices,
      supportsSystemTunnel: macosSystemServices.length > 0,
      supportsSystemKillSwitch: macosPfctlAvailable,
      supportsBrowserKillSwitch: true,
      supportsDoH: true,
      supportsWebRtcLeakShield: true,
      supportsNetworkTrustDetection: false,
      supportsMultiHop: false,
      supportsDedicatedIp: false,
      summaryReason:
        macosSystemServices.length === 0
          ? 'No macOS NetworkExtension/System VPN services found in System Settings.'
          : null
    };
  }

  private async ensureValidService(serviceName: string): Promise<void> {
    const services = await this.listServices();
    if (!services.some((s) => s.name === serviceName)) {
      throw new VpnAdapterError(
        `macOS VPN service "${serviceName}" does not exist in System Settings.`,
        'CONFIG_MISSING'
      );
    }
  }

  public async connect(
    server: VpnServerProfile,
    _secrets: VpnTunnelSecretMaterial | null,
    _options: { interfaceName: string; runtimeDir: string }
  ): Promise<VpnAdapterConnectResult> {
    if (process.platform !== 'darwin') {
      throw new VpnAdapterError('macOS scutil VPN adapter is only supported on macOS.', 'BINARY_MISSING');
    }
    const serviceName = server.systemServiceName || server.name;
    await this.ensureValidService(serviceName);

    await execFileAsync('/usr/sbin/scutil', ['--nc', 'start', serviceName], { timeout: 10_000 }).catch((err) => {
      throw new VpnAdapterError(
        `Failed to start macOS VPN service "${serviceName}": ${err instanceof Error ? err.message : String(err)}`,
        'TUNNEL_FAILED'
      );
    });

    const deadline = Date.now() + 12_000;
    while (Date.now() < deadline) {
      const { stdout } = await execFileAsync('/usr/sbin/scutil', ['--nc', 'status', serviceName], {
        timeout: 3000
      });
      const parsed = parseScutilNcStatus(stdout);
      if (parsed.connected) {
        const ips = getUtunIps(parsed.interfaceName);
        if (!parsed.interfaceName || (!ips.ipv4 && !ips.ipv6)) {
          continue;
        }
        const routeCheck = await verifyDefaultRouteInterface(parsed.interfaceName, '1.1.1.1');
        return {
          context: {
            serverId: server.id,
            protocol: 'macos_ne',
            interfaceName: parsed.interfaceName || serviceName,
            runtimeInterfaceName: parsed.interfaceName,
            routedInterface: routeCheck.routedInterface,
            routeVerified: routeCheck.routeVerified,
            configPath: null,
            endpointHost: parsed.serverAddress || server.endpointHost,
            endpointPort: server.endpointPort,
            systemServiceName: serviceName
          },
          assignedTunnelIpV4: ips.ipv4,
          assignedTunnelIpV6: ips.ipv6,
          routedInterface: routeCheck.routedInterface,
          routeVerified: routeCheck.routeVerified,
          lastHandshakeAt: Date.now(),
          bytesRx: parsed.bytesIn,
          bytesTx: parsed.bytesOut
        };
      }
      await new Promise((r) => setTimeout(r, 400));
    }

    await execFileAsync('/usr/sbin/scutil', ['--nc', 'stop', serviceName], { timeout: 5000 }).catch(() => {});
    throw new VpnAdapterError(
      `Timed out waiting for macOS VPN service "${serviceName}" to reach Connected state.`,
      'HANDSHAKE_TIMEOUT'
    );
  }

  public async disconnect(ctx: VpnActiveTunnelContext): Promise<void> {
    if (process.platform !== 'darwin' || !ctx.systemServiceName) return;
    await execFileAsync('/usr/sbin/scutil', ['--nc', 'stop', ctx.systemServiceName], {
      timeout: 8000
    }).catch(() => {});
  }

  public async pollHealth(ctx: VpnActiveTunnelContext): Promise<VpnTunnelHealthSnapshot> {
    if (process.platform !== 'darwin' || !ctx.systemServiceName) {
      return {
        alive: false,
        interfaceName: null,
        assignedTunnelIpV4: null,
        assignedTunnelIpV6: null,
        lastHandshakeAt: null,
        bytesRx: null,
        bytesTx: null,
        error: 'macOS system VPN context unavailable'
      };
    }
    try {
      const { stdout } = await execFileAsync('/usr/sbin/scutil', ['--nc', 'status', ctx.systemServiceName], {
        timeout: 3000
      });
      const parsed = parseScutilNcStatus(stdout);
      const ips = getUtunIps(parsed.interfaceName);
      const interfaceUp = Boolean(parsed.connected && parsed.interfaceName && (ips.ipv4 || ips.ipv6));
      const routeCheck =
        interfaceUp && parsed.interfaceName
          ? await verifyDefaultRouteInterface(parsed.interfaceName, '1.1.1.1')
          : { routedInterface: null, routeVerified: false };
      return {
        alive: interfaceUp,
        interfaceName: parsed.interfaceName,
        assignedTunnelIpV4: ips.ipv4,
        assignedTunnelIpV6: ips.ipv6,
        routedInterface: routeCheck.routedInterface,
        routeVerified: routeCheck.routeVerified,
        lastHandshakeAt: interfaceUp ? Date.now() : null,
        bytesRx: parsed.bytesIn,
        bytesTx: parsed.bytesOut,
        ...(interfaceUp ? {} : { error: `macOS VPN status: ${parsed.statusWord || 'Disconnected'}` })
      };
    } catch (err) {
      return {
        alive: false,
        interfaceName: null,
        assignedTunnelIpV4: null,
        assignedTunnelIpV6: null,
        lastHandshakeAt: null,
        bytesRx: null,
        bytesTx: null,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  public async probeLatency(endpointHost: string): Promise<number | null> {
    if (!isValidEndpointHost(endpointHost)) return null;
    try {
      const start = Date.now();
      const { stdout } = await execFileAsync('ping', ['-c', '1', '-W', '2000', endpointHost], { timeout: 2500 });
      const match = /time[=<]\s*([\d.]+)\s*ms/i.exec(stdout);
      return match ? Math.max(1, Math.round(Number(match[1]))) : Math.max(1, Date.now() - start);
    } catch {
      return null;
    }
  }
}
