import { execFile } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
import {
  isValidEndpointHost,
  renderCanonicalWireGuardConfig,
  sanitizeTunnelInterfaceName
} from './wireguard-config';

const execFileAsync = promisify(execFile);

function findExecutable(name: string): string | null {
  const candidates: string[] = [];
  const resourcesPath = (process as { resourcesPath?: string }).resourcesPath;
  if (resourcesPath) {
    candidates.push(path.join(resourcesPath, 'bin', name));
  }
  candidates.push(
    `/opt/homebrew/bin/${name}`,
    `/opt/homebrew/opt/wireguard-tools/bin/${name}`,
    `/usr/local/bin/${name}`,
    `/usr/local/opt/wireguard-tools/bin/${name}`,
    `/usr/bin/${name}`,
    `/usr/sbin/${name}`,
    `/sbin/${name}`
  );
  if (process.platform === 'darwin') {
    candidates.push(`/Applications/WireGuard.app/Contents/MacOS/${name}`);
  }
  if (process.platform === 'win32') {
    candidates.push(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'WireGuard', `${name}.exe`));
  }
  const envPaths = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of envPaths) {
    candidates.push(path.join(dir, process.platform === 'win32' ? `${name}.exe` : name));
  }

  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // continue scanning
    }
  }
  return null;
}

export function writeSecureFileNoFollow(filePath: string, content: string, mode = 0o600): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const dirStat = fs.lstatSync(dir);
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
    throw new Error('Refusing to write sensitive file inside a symlink or non-directory');
  }
  try {
    const existing = fs.lstatSync(filePath);
    if (existing.isSymbolicLink()) {
      throw new Error(`Refusing symlink escape at sensitive file path: ${filePath}`);
    }
    fs.unlinkSync(filePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      throw err;
    }
  }
  const flags =
    fs.constants.O_WRONLY |
    fs.constants.O_CREAT |
    fs.constants.O_EXCL |
    (typeof fs.constants.O_NOFOLLOW === 'number' ? fs.constants.O_NOFOLLOW : 0);
  const fd = fs.openSync(filePath, flags, mode);
  try {
    fs.writeFileSync(fd, content, { encoding: 'utf8' });
    fs.fchmodSync(fd, mode);
  } finally {
    fs.closeSync(fd);
  }
}

export function wipeAndRemoveFile(filePath: string | null): void {
  if (!filePath) return;
  try {
    const stat = fs.lstatSync(filePath);
    if (stat.isSymbolicLink()) {
      fs.unlinkSync(filePath);
      return;
    }
    if (stat.isFile() && stat.size > 0 && stat.size < 1_048_576) {
      fs.writeFileSync(filePath, Buffer.alloc(stat.size, 0), { mode: 0o600 });
    }
    fs.unlinkSync(filePath);
  } catch {
    // best-effort secure cleanup
  }
}

function getInterfaceAddresses(ifaceName: string): { ipv4: string | null; ipv6: string | null } {
  const ifaces = os.networkInterfaces();
  const entries = ifaces[ifaceName] || [];
  let ipv4: string | null = null;
  let ipv6: string | null = null;
  for (const entry of entries) {
    if (entry.family === 'IPv4' && !entry.internal && !ipv4) {
      ipv4 = entry.address;
    } else if (entry.family === 'IPv6' && !entry.internal && !entry.address.startsWith('fe80:') && !ipv6) {
      ipv6 = entry.address;
    }
  }
  return { ipv4, ipv6 };
}

function resolveMacOsUtunName(logicalIface: string): string | null {
  const nameFile = `/var/run/wireguard/${sanitizeTunnelInterfaceName(logicalIface)}.name`;
  try {
    if (fs.existsSync(nameFile)) {
      const utun = fs.readFileSync(nameFile, 'utf8').trim();
      if (/^utun\d+$/.test(utun)) return utun;
    }
  } catch {
    // ignore read error
  }
  return null;
}

function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export async function verifyDefaultRouteInterface(
  expectedIface: string,
  probeTargetIp = '1.1.1.1'
): Promise<{ routedInterface: string | null; routeVerified: boolean }> {
  try {
    if (process.platform === 'darwin') {
      const { stdout } = await execFileAsync('/sbin/route', ['-n', 'get', probeTargetIp], { timeout: 2500 });
      const match = /^\s*interface:\s*([a-z0-9._-]+)\s*$/im.exec(stdout);
      const routed = match ? match[1].trim() : null;
      return { routedInterface: routed, routeVerified: routed === expectedIface };
    }
    if (process.platform === 'linux') {
      const { stdout } = await execFileAsync('/sbin/ip', ['route', 'get', probeTargetIp], { timeout: 2500 });
      const match = /\bdev\s+([a-z0-9._-]+)\b/i.exec(stdout);
      const routed = match ? match[1].trim() : null;
      return { routedInterface: routed, routeVerified: routed === expectedIface };
    }
  } catch {
    // route lookup unavailable
  }
  return { routedInterface: null, routeVerified: false };
}

function promptTunnelHandshakePacket(targetIp = '1.1.1.1', port = 53): void {
  try {
    const sock = dgram.createSocket('udp4');
    const buf = Buffer.from([0x12, 0x34, 0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    sock.send(buf, port, targetIp, () => {
      try {
        sock.close();
      } catch {
        // ignore close error
      }
    });
    sock.on('error', () => {
      try {
        sock.close();
      } catch {
        // ignore
      }
    });
  } catch {
    // best-effort prompt
  }
}

export class WireGuardCliAdapter implements VpnProviderAdapter {
  public readonly id = 'wireguard_cli';
  public readonly protocol = 'wireguard' as const;

  public async detectCapabilities(): Promise<VpnRuntimeCapabilities> {
    const wgBinaryPath = findExecutable('wg');
    const wgQuickBinaryPath = findExecutable('wg-quick');
    const wireguardGoBinaryPath = findExecutable('wireguard-go');
    const macosScutilAvailable = process.platform === 'darwin' && fs.existsSync('/usr/sbin/scutil');
    const macosPfctlAvailable = process.platform === 'darwin' && fs.existsSync('/sbin/pfctl');

    const wireguardCliAvailable =
      process.platform === 'win32'
        ? Boolean(findExecutable('wireguard'))
        : process.platform === 'darwin'
        ? Boolean(wgBinaryPath && wgQuickBinaryPath && wireguardGoBinaryPath)
        : Boolean(wgBinaryPath && wgQuickBinaryPath);

    let summaryReason: string | null = null;
    if (!wireguardCliAvailable) {
      if (process.platform === 'darwin') {
        summaryReason =
          'WireGuard CLI binaries (wg, wg-quick, wireguard-go) are not installed on this Mac. Install wireguard-tools or configure a macOS VPN profile.';
      } else if (process.platform === 'linux') {
        summaryReason = 'WireGuard tools (wg, wg-quick) are not installed on this Linux system.';
      } else if (process.platform === 'win32') {
        summaryReason = 'WireGuard for Windows (wireguard.exe) is not installed on this system.';
      } else {
        summaryReason = `WireGuard CLI tunneling is not supported on ${process.platform}.`;
      }
    }

    return {
      platform: process.platform,
      arch: process.arch,
      wireguardCliAvailable,
      wgBinaryPath,
      wgQuickBinaryPath,
      wireguardGoBinaryPath,
      macosScutilAvailable,
      macosPfctlAvailable,
      macosSystemServices: [],
      supportsSystemTunnel: wireguardCliAvailable,
      supportsSystemKillSwitch: macosPfctlAvailable,
      supportsBrowserKillSwitch: true,
      supportsDoH: true,
      supportsWebRtcLeakShield: true,
      supportsNetworkTrustDetection: false,
      supportsMultiHop: false,
      supportsDedicatedIp: false,
      summaryReason
    };
  }

  private async runPrivilegedWgQuick(
    wgQuickPath: string,
    action: 'up' | 'down',
    confPath: string
  ): Promise<void> {
    if (!/^[a-zA-Z0-9/_.:-]+$/.test(wgQuickPath) || !/^[a-zA-Z0-9/_.:-]+$/.test(confPath)) {
      throw new VpnAdapterError('Unsafe WireGuard binary or configuration path rejected', 'CONFIG_MISSING');
    }

    const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
    const safePathEnv =
      '/opt/homebrew/bin:/opt/homebrew/opt/wireguard-tools/bin:/usr/local/bin:/usr/sbin:/sbin:/usr/bin:/bin';

    if (isRoot) {
      await execFileAsync(wgQuickPath, [action, confPath], {
        env: { ...process.env, PATH: safePathEnv },
        timeout: 25_000
      });
      return;
    }

    if (process.platform === 'darwin') {
      try {
        await execFileAsync('/usr/bin/sudo', ['-n', wgQuickPath, action, confPath], {
          env: { ...process.env, PATH: safePathEnv },
          timeout: 25_000
        });
        return;
      } catch {
        // Fall through to native macOS administrator authorization dialog
      }

      const cmd = `PATH=${shellSingleQuote(safePathEnv)} ${shellSingleQuote(wgQuickPath)} ${action} ${shellSingleQuote(confPath)}`;
      const script = `do shell script ${JSON.stringify(cmd)} with administrator privileges`;
      try {
        await execFileAsync('/usr/bin/osascript', ['-e', script], { timeout: 60_000 });
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/User canceled|-128|authorization|denied/i.test(msg)) {
          throw new VpnAdapterError(
            'Administrator permission required to establish WireGuard utun tunnel.',
            'PERMISSION_DENIED'
          );
        }
        throw new VpnAdapterError(`WireGuard ${action} failed: ${msg}`, 'TUNNEL_FAILED');
      }
    }

    if (process.platform === 'linux') {
      try {
        await execFileAsync('/usr/bin/sudo', ['-n', wgQuickPath, action, confPath], {
          env: { ...process.env, PATH: safePathEnv },
          timeout: 25_000
        });
        return;
      } catch {
        // Fall back to pkexec if available
      }
      const pkexec = findExecutable('pkexec');
      if (!pkexec) {
        throw new VpnAdapterError(
          'Elevated privileges (pkexec or passwordless sudo) are required to run wg-quick on Linux.',
          'PERMISSION_DENIED'
        );
      }
      try {
        await execFileAsync(pkexec, [wgQuickPath, action, confPath], {
          env: { ...process.env, PATH: safePathEnv },
          timeout: 60_000
        });
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/dismissed|not authorized|126|127/i.test(msg)) {
          throw new VpnAdapterError(
            'Administrator authorization declined for WireGuard tunnel.',
            'PERMISSION_DENIED'
          );
        }
        throw new VpnAdapterError(`WireGuard ${action} failed: ${msg}`, 'TUNNEL_FAILED');
      }
    }

    throw new VpnAdapterError(
      `Privileged WireGuard CLI execution not supported on ${process.platform}`,
      'BINARY_MISSING'
    );
  }

  private async readWgStats(wgPath: string, runtimeIface: string): Promise<{
    lastHandshakeAt: number | null;
    bytesRx: number | null;
    bytesTx: number | null;
  }> {
    const parseDump = (stdout: string) => {
      const lines = stdout.trim().split(/\r?\n/);
      if (lines.length < 2) {
        return { lastHandshakeAt: null, bytesRx: null, bytesTx: null };
      }
      const cols = lines[1].split('\t');
      const handshakeSec = Number(cols[4] || '0');
      const bytesRx = Number(cols[5] || '0');
      const bytesTx = Number(cols[6] || '0');
      return {
        lastHandshakeAt: Number.isFinite(handshakeSec) && handshakeSec > 0 ? handshakeSec * 1000 : null,
        bytesRx: Number.isFinite(bytesRx) ? bytesRx : null,
        bytesTx: Number.isFinite(bytesTx) ? bytesTx : null
      };
    };

    try {
      const { stdout } = await execFileAsync(wgPath, ['show', runtimeIface, 'dump'], { timeout: 3000 });
      return parseDump(stdout);
    } catch {
      try {
        const { stdout } = await execFileAsync('/usr/bin/sudo', ['-n', wgPath, 'show', runtimeIface, 'dump'], {
          timeout: 3000
        });
        return parseDump(stdout);
      } catch {
        return { lastHandshakeAt: null, bytesRx: null, bytesTx: null };
      }
    }
  }

  public async connect(
    server: VpnServerProfile,
    secrets: VpnTunnelSecretMaterial | null,
    options: { interfaceName: string; runtimeDir: string; allowedIpsOverride?: string[] }
  ): Promise<VpnAdapterConnectResult> {
    const caps = await this.detectCapabilities();
    if (!caps.wireguardCliAvailable || !caps.wgQuickBinaryPath || !caps.wgBinaryPath) {
      throw new VpnAdapterError(
        caps.summaryReason || 'WireGuard runtime binaries are missing on this system.',
        'BINARY_MISSING'
      );
    }

    if (!secrets?.privateKey || !server.peerPublicKey || !server.endpointPort) {
      throw new VpnAdapterError('Incomplete WireGuard key material or peer endpoint configuration.', 'CONFIG_MISSING');
    }

    const addresses = [server.tunnelAddressV4, server.tunnelAddressV6].filter((v): v is string => Boolean(v));
    const effectiveAllowedIps =
      options.allowedIpsOverride && options.allowedIpsOverride.length > 0
        ? options.allowedIpsOverride
        : server.allowedIps;

    const canonicalConf = renderCanonicalWireGuardConfig({
      privateKey: secrets.privateKey,
      addresses,
      dnsServers: server.dnsServers,
      mtu: server.mtu,
      peerPublicKey: server.peerPublicKey,
      presharedKey: secrets.presharedKey,
      endpointHost: server.endpointHost,
      endpointPort: server.endpointPort,
      allowedIps: effectiveAllowedIps,
      persistentKeepalive: server.persistentKeepalive ?? 25
    });

    const safeIface = sanitizeTunnelInterfaceName(options.interfaceName);
    try {
      fs.mkdirSync(options.runtimeDir, { recursive: true, mode: 0o700 });
      fs.chmodSync(options.runtimeDir, 0o700);
    } catch {
      // ignore chmod failures on non-POSIX FS
    }
    const confPath = path.join(options.runtimeDir, `${safeIface}.conf`);
    writeSecureFileNoFollow(confPath, canonicalConf, 0o600);

    try {
      if (process.platform === 'win32') {
        const wgExe = findExecutable('wireguard');
        if (!wgExe) throw new VpnAdapterError('wireguard.exe not found', 'BINARY_MISSING');
        await execFileAsync(wgExe, ['/installtunnelservice', confPath], { timeout: 25_000 });
      } else {
        await this.runPrivilegedWgQuick(caps.wgQuickBinaryPath, 'up', confPath);
      }

      const runtimeInterfaceName =
        process.platform === 'darwin' ? resolveMacOsUtunName(safeIface) || safeIface : safeIface;
      const ifaceAddrs = getInterfaceAddresses(runtimeInterfaceName);
      if (!ifaceAddrs.ipv4 && !ifaceAddrs.ipv6) {
        throw new VpnAdapterError(
          `WireGuard tunnel interface (${runtimeInterfaceName}) did not receive an active IP address.`,
          'INTERFACE_MISSING'
        );
      }

      const fullTunnelV4 = effectiveAllowedIps.includes('0.0.0.0/0');
      const probeTarget = fullTunnelV4 ? server.dnsServers[0] || '1.1.1.1' : '1.1.1.1';
      const routeCheck = fullTunnelV4
        ? await verifyDefaultRouteInterface(runtimeInterfaceName, probeTarget)
        : { routedInterface: runtimeInterfaceName, routeVerified: true };

      if (fullTunnelV4 && routeCheck.routedInterface && !routeCheck.routeVerified) {
        await this.disconnect({
          serverId: server.id,
          protocol: 'wireguard',
          interfaceName: safeIface,
          runtimeInterfaceName,
          configPath: confPath,
          endpointHost: server.endpointHost,
          endpointPort: server.endpointPort
        }).catch(() => {});
        throw new VpnAdapterError(
          `Route verification failed: traffic to ${probeTarget} routed via ${routeCheck.routedInterface} instead of ${runtimeInterfaceName}.`,
          'ROUTE_UNVERIFIED'
        );
      }

      promptTunnelHandshakePacket(probeTarget, 53);
      let stats = await this.readWgStats(caps.wgBinaryPath, runtimeInterfaceName);
      const deadline = Date.now() + 5000;
      while (!stats.lastHandshakeAt && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 450));
        promptTunnelHandshakePacket(probeTarget, 53);
        stats = await this.readWgStats(caps.wgBinaryPath, runtimeInterfaceName);
      }

      if (!stats.lastHandshakeAt) {
        await this.disconnect({
          serverId: server.id,
          protocol: 'wireguard',
          interfaceName: safeIface,
          runtimeInterfaceName,
          configPath: confPath,
          endpointHost: server.endpointHost,
          endpointPort: server.endpointPort
        }).catch(() => {});
        throw new VpnAdapterError(
          `WireGuard tunnel opened (${runtimeInterfaceName}), but remote peer ${server.endpointHost}:${server.endpointPort} did not complete a cryptographic handshake.`,
          'HANDSHAKE_TIMEOUT'
        );
      }

      return {
        context: {
          serverId: server.id,
          protocol: 'wireguard',
          interfaceName: safeIface,
          runtimeInterfaceName,
          routedInterface: routeCheck.routedInterface,
          routeVerified: routeCheck.routeVerified,
          configPath: confPath,
          endpointHost: server.endpointHost,
          endpointPort: server.endpointPort
        },
        assignedTunnelIpV4: ifaceAddrs.ipv4 || server.tunnelAddressV4 || null,
        assignedTunnelIpV6: ifaceAddrs.ipv6 || server.tunnelAddressV6 || null,
        routedInterface: routeCheck.routedInterface,
        routeVerified: routeCheck.routeVerified,
        lastHandshakeAt: stats.lastHandshakeAt,
        bytesRx: stats.bytesRx,
        bytesTx: stats.bytesTx
      };
    } catch (err) {
      wipeAndRemoveFile(confPath);
      if (err instanceof VpnAdapterError) throw err;
      throw new VpnAdapterError(err instanceof Error ? err.message : String(err), 'TUNNEL_FAILED');
    }
  }

  public async disconnect(ctx: VpnActiveTunnelContext): Promise<void> {
    try {
      const runtimeIface =
        process.platform === 'darwin'
          ? resolveMacOsUtunName(ctx.interfaceName) || ctx.runtimeInterfaceName || ctx.interfaceName
          : ctx.interfaceName;
      const ifaceAddrs = getInterfaceAddresses(runtimeIface);
      const interfaceExists = Boolean(ifaceAddrs.ipv4 || ifaceAddrs.ipv6);

      if (process.platform === 'win32') {
        const wgExe = findExecutable('wireguard');
        if (wgExe && interfaceExists) {
          await execFileAsync(wgExe, ['/uninstalltunnelservice', ctx.interfaceName], { timeout: 20_000 }).catch(
            () => {}
          );
        }
      } else if (interfaceExists) {
        const wgQuickPath = findExecutable('wg-quick');
        if (wgQuickPath && ctx.configPath && fs.existsSync(ctx.configPath)) {
          await this.runPrivilegedWgQuick(wgQuickPath, 'down', ctx.configPath).catch(() => {});
        }
      }
    } finally {
      wipeAndRemoveFile(ctx.configPath);
    }
  }

  public async pollHealth(ctx: VpnActiveTunnelContext): Promise<VpnTunnelHealthSnapshot> {
    const runtimeIface =
      process.platform === 'darwin'
        ? resolveMacOsUtunName(ctx.interfaceName) || ctx.runtimeInterfaceName || ctx.interfaceName
        : ctx.interfaceName;
    const addrs = getInterfaceAddresses(runtimeIface);
    if (!addrs.ipv4 && !addrs.ipv6) {
      return {
        alive: false,
        interfaceName: runtimeIface,
        assignedTunnelIpV4: null,
        assignedTunnelIpV6: null,
        routedInterface: null,
        routeVerified: false,
        lastHandshakeAt: null,
        bytesRx: null,
        bytesTx: null,
        error: `Tunnel interface ${runtimeIface} is no longer present`
      };
    }

    const wgPath = findExecutable('wg');
    const [stats, routeCheck] = await Promise.all([
      wgPath
        ? this.readWgStats(wgPath, runtimeIface)
        : Promise.resolve({ lastHandshakeAt: null, bytesRx: null, bytesTx: null }),
      verifyDefaultRouteInterface(runtimeIface)
    ]);

    const staleHandshake =
      stats.lastHandshakeAt !== null && Date.now() - stats.lastHandshakeAt > 210_000;

    return {
      alive: !staleHandshake,
      interfaceName: runtimeIface,
      assignedTunnelIpV4: addrs.ipv4,
      assignedTunnelIpV6: addrs.ipv6,
      routedInterface: routeCheck.routedInterface,
      routeVerified: routeCheck.routeVerified,
      lastHandshakeAt: stats.lastHandshakeAt,
      bytesRx: stats.bytesRx,
      bytesTx: stats.bytesTx,
      ...(staleHandshake ? { error: 'WireGuard peer handshake expired (>210s without rekey)' } : {})
    };
  }

  public async probeLatency(
    endpointHost: string,
    _endpointPort: number | null,
    timeoutMs = 2500
  ): Promise<number | null> {
    if (!isValidEndpointHost(endpointHost)) return null;
    try {
      const waitFlag = process.platform === 'darwin' ? ['-c', '1', '-W', String(timeoutMs)] : ['-c', '1', '-W', '2'];
      const start = Date.now();
      const { stdout } = await execFileAsync('ping', [...waitFlag, endpointHost], { timeout: timeoutMs + 500 });
      const elapsed = Date.now() - start;
      const match = /time[=<]\s*([\d.]+)\s*ms/i.exec(stdout);
      if (match) return Math.max(1, Math.round(Number(match[1])));
      return Math.max(1, elapsed);
    } catch {
      return null;
    }
  }
}
