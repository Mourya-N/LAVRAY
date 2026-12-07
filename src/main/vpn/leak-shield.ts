import { execFile } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { App, Session, WebContents } from 'electron';
import type {
  VpnConnectionState,
  VpnDnsMode,
  VpnIpv6Mode,
  VpnSettings,
  VpnSplitTunnelMode,
  VpnSplitTunnelRule,
  VpnWebRtcPolicy
} from '@shared/types';
import { wipeAndRemoveFile, writeSecureFileNoFollow } from './wireguard-adapter';
import { isValidCidr, isValidEndpointHost } from './wireguard-config';

const execFileAsync = promisify(execFile);

export interface VpnHostResolverState {
  enableBuiltInResolver: boolean;
  secureDnsMode: 'off' | 'automatic' | 'secure';
  secureDnsServers: string[];
}

function ip4ToNum(ip: string): number {
  const p = ip.split('.').map(Number);
  return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
}

export function hostMatchesRule(host: string, rule: VpnSplitTunnelRule): boolean {
  const cleanHost = host.toLowerCase().trim();
  const pat = rule.pattern.toLowerCase().trim();
  if (!cleanHost || !pat) return false;

  if (rule.kind === 'domain') {
    const normalized = pat.replace(/^\*\./, '').replace(/^\./, '');
    return cleanHost === normalized || cleanHost.endsWith(`.${normalized}`);
  }

  if (rule.kind === 'cidr') {
    const check = isValidCidr(pat);
    if (!check.valid || check.family !== 4 || !net.isIPv4(cleanHost)) return false;
    const [base, prefixStr] = pat.split('/');
    const prefix = prefixStr !== undefined ? Number(prefixStr) : 32;
    const mask = prefix === 0 ? 0 : (~((1 << (32 - prefix)) - 1)) >>> 0;
    return (ip4ToNum(cleanHost) & mask) === (ip4ToNum(base) & mask);
  }
  return false;
}

export class VpnLeakShield {
  private trafficBlocked = false;
  private blockReason: string | null = null;
  private tunnelState: VpnConnectionState = 'disconnected';
  private tunnelHasIpv6 = false;
  private allowedEndpointHost: string | null = null;
  private allowedCloudHost: string | null = null;
  private dnsMode: VpnDnsMode = 'tunnel_and_doh';
  private dohTemplateUrl = 'https://dns.quad9.net/dns-query';
  private ipv6Mode: VpnIpv6Mode = 'block_unrouted';
  private webrtcPolicy: VpnWebRtcPolicy = 'disable_non_proxied_udp';
  private splitTunnelMode: VpnSplitTunnelMode = 'all';
  private splitTunnelRules: VpnSplitTunnelRule[] = [];
  private systemPfArmed = false;
  private pfAnchorFilePath: string | null = null;
  private hostResolverState: VpnHostResolverState = {
    enableBuiltInResolver: true,
    secureDnsMode: 'automatic',
    secureDnsServers: []
  };

  private trackedSessions = new Set<Session>();
  private appRef: App | null = null;
  private getWebContentsList: (() => WebContents[]) | null = null;

  public bindRuntime(opts: {
    app: App;
    sessions?: Session[];
    getWebContentsList: () => WebContents[];
  }): void {
    this.appRef = opts.app;
    this.getWebContentsList = opts.getWebContentsList;
    for (const s of opts.sessions ?? []) {
      this.trackedSessions.add(s);
    }
  }

  public registerSession(sess: Session): void {
    this.trackedSessions.add(sess);
  }

  public unregisterSession(sess: Session): void {
    this.trackedSessions.delete(sess);
  }

  public isTrafficBlocked(): boolean {
    return this.trafficBlocked;
  }

  public getBlockReason(): string | null {
    return this.blockReason;
  }

  public isSystemPfArmed(): boolean {
    return this.systemPfArmed;
  }

  public getHostResolverState(): VpnHostResolverState {
    return { ...this.hostResolverState, secureDnsServers: [...this.hostResolverState.secureDnsServers] };
  }

  public getEffectiveWebRtcPolicy(): VpnWebRtcPolicy {
    if (
      this.tunnelState === 'connected' ||
      this.tunnelState === 'connecting' ||
      this.tunnelState === 'reconnecting' ||
      this.trafficBlocked
    ) {
      return this.webrtcPolicy === 'default' ? 'default_public_interface_only' : this.webrtcPolicy;
    }
    return this.webrtcPolicy;
  }

  public verifyWebRtcOnAllTabs(): { tabCount: number; policy: VpnWebRtcPolicy; enforced: boolean } {
    const tabs = this.getWebContentsList ? this.getWebContentsList() : [];
    const policy = this.getEffectiveWebRtcPolicy();
    for (const wc of tabs) {
      this.applyWebRtcToWebContents(wc);
    }
    return {
      tabCount: tabs.length,
      policy,
      enforced: policy === 'disable_non_proxied_udp' || policy === 'default_public_interface_only'
    };
  }

  public getLeakShieldSummary(settings: VpnSettings) {
    const dohEnabled =
      !this.trafficBlocked &&
      (settings.dnsMode === 'doh_strict' ||
        (settings.dnsMode === 'tunnel_and_doh' &&
          (this.tunnelState === 'connected' ||
            this.tunnelState === 'connecting' ||
            this.tunnelState === 'reconnecting')));
    return {
      dnsMode: this.dnsMode,
      dohEnabled,
      webrtcPolicy: this.getEffectiveWebRtcPolicy(),
      ipv6BlockedInBrowser: this.ipv6Mode === 'block_unrouted' && !this.tunnelHasIpv6,
      splitTunnelActive:
        this.splitTunnelMode !== 'all' && this.splitTunnelRules.some((r) => r.enabled),
      systemPfArmed: this.systemPfArmed
    };
  }

  public async updatePolicy(params: {
    settings: VpnSettings;
    tunnelState: VpnConnectionState;
    tunnelHasIpv6: boolean;
    allowedEndpointHost?: string | null;
    allowedCloudHost?: string | null;
    trafficBlocked: boolean;
    blockReason: string | null;
    closePooledSockets?: boolean;
  }): Promise<void> {
    const wasBlocked = this.trafficBlocked;
    const prevEndpoint = this.allowedEndpointHost;

    this.tunnelState = params.tunnelState;
    this.tunnelHasIpv6 = params.tunnelHasIpv6;
    this.allowedEndpointHost = params.allowedEndpointHost?.toLowerCase() ?? null;
    this.allowedCloudHost = params.allowedCloudHost?.toLowerCase() ?? null;
    this.dnsMode = params.settings.dnsMode;
    this.dohTemplateUrl = params.settings.dohTemplateUrl;
    this.ipv6Mode = params.settings.ipv6Mode;
    this.webrtcPolicy = params.settings.webrtcPolicy;
    this.splitTunnelMode = params.settings.splitTunnelMode;
    this.splitTunnelRules = Array.isArray(params.settings.splitTunnelRules)
      ? params.settings.splitTunnelRules.map((r) => ({ ...r }))
      : [];
    this.trafficBlocked = params.trafficBlocked;
    this.blockReason = params.blockReason;

    this.applyHostResolver();
    this.applyWebRtcToAllTabs();

    if (
      params.closePooledSockets ||
      (!wasBlocked && this.trafficBlocked) ||
      (prevEndpoint && this.allowedEndpointHost && prevEndpoint !== this.allowedEndpointHost)
    ) {
      await this.closeAllPooledConnections();
    }
  }

  public async closeAllPooledConnections(): Promise<void> {
    for (const sess of this.trackedSessions) {
      try {
        if (typeof sess.closeAllConnections === 'function') {
          await sess.closeAllConnections();
        }
      } catch {
        // non-fatal during shutdown
      }
    }
  }

  public applyWebRtcToWebContents(wc: WebContents): void {
    try {
      if (!wc.isDestroyed() && typeof wc.setWebRTCIPHandlingPolicy === 'function') {
        wc.setWebRTCIPHandlingPolicy(this.getEffectiveWebRtcPolicy());
      }
    } catch {
      // ignore on destroyed webContents
    }
  }

  public applyWebRtcToAllTabs(): void {
    if (!this.getWebContentsList) return;
    for (const wc of this.getWebContentsList()) {
      this.applyWebRtcToWebContents(wc);
    }
  }

  private applyHostResolver(): void {
    const tunnelOrActive =
      this.tunnelState === 'connected' ||
      this.tunnelState === 'connecting' ||
      this.tunnelState === 'reconnecting';

    let nextState: VpnHostResolverState;
    if (this.trafficBlocked) {
      // Fail closed on Chromium HostResolver DoH servers so blocked destinations aren't pre-resolved externally
      nextState = {
        enableBuiltInResolver: true,
        secureDnsMode: 'off',
        secureDnsServers: []
      };
    } else if (this.dnsMode === 'doh_strict' || (this.dnsMode === 'tunnel_and_doh' && tunnelOrActive)) {
      nextState = {
        enableBuiltInResolver: true,
        secureDnsMode: 'secure',
        secureDnsServers: [this.dohTemplateUrl]
      };
    } else if (this.dnsMode === 'tunnel_dns' && tunnelOrActive) {
      nextState = {
        enableBuiltInResolver: true,
        secureDnsMode: 'off',
        secureDnsServers: []
      };
    } else {
      nextState = {
        enableBuiltInResolver: true,
        secureDnsMode: 'automatic',
        secureDnsServers: []
      };
    }

    this.hostResolverState = nextState;
    try {
      if (this.appRef && typeof this.appRef.configureHostResolver === 'function' && this.appRef.isReady()) {
        this.appRef.configureHostResolver({
          enableBuiltInResolver: nextState.enableBuiltInResolver,
          enableHappyEyeballs: true,
          secureDnsMode: nextState.secureDnsMode,
          ...(nextState.secureDnsServers.length > 0 ? { secureDnsServers: nextState.secureDnsServers } : {}),
          enableAdditionalDnsQueryTypes: true
        });
      }
    } catch {
      // ignore in unit/headless test context
    }
  }

  /**
   * Evaluates split-tunneling route classification for a destination hostname/IP.
   * NOTE: Does NOT permit bypassing an engaged Kill Switch!
   */
  public classifyDestinationRouting(host: string): 'vpn' | 'direct_split' {
    const activeRules = this.splitTunnelRules.filter((r) => r.enabled);
    if (this.splitTunnelMode === 'all' || activeRules.length === 0) return 'vpn';

    const matched = activeRules.some((r) => hostMatchesRule(host, r));
    if (this.splitTunnelMode === 'exclude_destinations') {
      return matched ? 'direct_split' : 'vpn';
    }
    if (this.splitTunnelMode === 'include_only') {
      return matched ? 'vpn' : 'direct_split';
    }
    return 'vpn';
  }

  /**
   * Evaluates whether an outbound HTTP/HTTPS/WS/FTP URL must be blocked due to Kill Switch,
   * unrouted IPv6 leak policy, or strict split-tunnel protection.
   */
  public shouldBlockRequest(requestUrl: string): { block: boolean; reason?: string } {
    if (!requestUrl) return { block: false };

    const lower = requestUrl.toLowerCase();
    if (
      lower.startsWith('lavray://') ||
      lower.startsWith('about:') ||
      lower.startsWith('file://') ||
      lower.startsWith('data:') ||
      lower.startsWith('blob:') ||
      lower.startsWith('devtools://')
    ) {
      return { block: false };
    }

    let parsed: URL;
    try {
      parsed = new URL(requestUrl);
    } catch {
      return this.trafficBlocked
        ? { block: true, reason: 'Blocked malformed outbound URL while VPN Kill Switch is engaged' }
        : { block: false };
    }

    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';

    if (!isLoopback) {
      if (this.trafficBlocked) {
        const isVpnControlEndpoint =
          (this.allowedEndpointHost && host === this.allowedEndpointHost) ||
          (this.allowedCloudHost && host === this.allowedCloudHost);
        if (!isVpnControlEndpoint) {
          return {
            block: true,
            reason: this.blockReason || 'VPN Kill Switch engaged — outbound browser traffic blocked'
          };
        }
      }

      if (
        this.ipv6Mode === 'block_unrouted' &&
        !this.tunnelHasIpv6 &&
        (this.trafficBlocked ||
          this.tunnelState === 'connected' ||
          this.tunnelState === 'connecting' ||
          this.tunnelState === 'reconnecting') &&
        net.isIPv6(host)
      ) {
        return {
          block: true,
          reason: 'Blocked direct IPv6 literal connection to prevent IPv6 tunnel bypass'
        };
      }
    }

    return { block: false };
  }

  public async inspectSystemDnsServers(): Promise<string[]> {
    const servers = new Set<string>();
    try {
      if (process.platform === 'darwin' && fs.existsSync('/usr/sbin/scutil')) {
        const { stdout } = await execFileAsync('/usr/sbin/scutil', ['--dns'], { timeout: 2500 });
        for (const line of stdout.split(/\r?\n/)) {
          const m = /^\s*nameserver\[\d+\]\s*:\s*([^\s]+)/i.exec(line);
          if (m) servers.add(m[1].trim());
        }
      } else if (fs.existsSync('/etc/resolv.conf')) {
        const raw = fs.readFileSync('/etc/resolv.conf', 'utf8');
        for (const line of raw.split(/\r?\n/)) {
          const m = /^\s*nameserver\s+([^\s#]+)/i.exec(line);
          if (m) servers.add(m[1].trim());
        }
      }
    } catch {
      // best effort
    }
    return Array.from(servers);
  }

  public inspectNonTunnelGlobalIpv6(): string[] {
    const found: string[] = [];
    const ifaces = os.networkInterfaces();
    for (const [name, entries] of Object.entries(ifaces)) {
      if (!entries || /^(lo|utun|wg|tun|tap)\d*/i.test(name)) continue;
      for (const e of entries) {
        if (e.family === 'IPv6' && !e.internal && !e.address.toLowerCase().startsWith('fe80:')) {
          found.push(`${name}:${e.address}`);
        }
      }
    }
    return found;
  }

  public async probeMacOsPfAnchor(): Promise<boolean> {
    if (process.platform !== 'darwin' || !fs.existsSync('/sbin/pfctl')) {
      this.systemPfArmed = false;
      return false;
    }
    try {
      const { stdout } = await execFileAsync('/sbin/pfctl', ['-a', 'com.lavray.vpn.killswitch', '-sr'], {
        timeout: 2000
      });
      this.systemPfArmed = stdout.includes('block drop out all');
      return this.systemPfArmed;
    } catch {
      this.systemPfArmed = false;
      return false;
    }
  }

  public generateMacOsPfAnchorRules(
    endpointHost: string,
    endpointPort: number,
    ifaceName = 'utun+',
    tunnelHasIpv6 = false
  ): string {
    if (!isValidEndpointHost(endpointHost)) {
      throw new Error('Invalid endpoint host for PF rule generation');
    }
    const safePort = Math.max(1, Math.min(65535, Math.round(endpointPort)));
    const safeIface = ifaceName.replace(/[^a-zA-Z0-9+]/g, '') || 'utun+';
    return [
      '# LAVRAY VPN System Kill Switch PF Anchor (com.lavray.vpn.killswitch)',
      'pass quick on lo0 all',
      'pass quick from any to 192.168.0.0/16',
      'pass quick from any to 10.0.0.0/8',
      'pass quick from any to 172.16.0.0/12',
      ...(tunnelHasIpv6 ? [] : ['block drop out quick inet6 all']),
      `pass out quick proto udp to ${endpointHost} port ${safePort}`,
      `pass quick on ${safeIface} all`,
      'block drop out all',
      ''
    ].join('\n');
  }

  public async armMacOsPfAnchor(opts: {
    runtimeDir: string;
    endpointHost: string;
    endpointPort: number;
    ifaceName?: string;
    tunnelHasIpv6?: boolean;
  }): Promise<{ armed: boolean; error?: string }> {
    if (process.platform !== 'darwin' || !fs.existsSync('/sbin/pfctl')) {
      return { armed: false, error: 'macOS pfctl unavailable on this platform' };
    }
    const rules = this.generateMacOsPfAnchorRules(
      opts.endpointHost,
      opts.endpointPort,
      opts.ifaceName,
      Boolean(opts.tunnelHasIpv6)
    );
    const pfFile = path.join(opts.runtimeDir, 'lavray-pf.conf');
    writeSecureFileNoFollow(pfFile, rules, 0o600);
    this.pfAnchorFilePath = pfFile;

    const sq = (v: string) => `'${v.replace(/'/g, "'\\''")}'`;
    const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
    try {
      if (isRoot) {
        await execFileAsync('/sbin/pfctl', ['-a', 'com.lavray.vpn.killswitch', '-f', pfFile], { timeout: 5000 });
        await execFileAsync('/sbin/pfctl', ['-e'], { timeout: 5000 }).catch(() => {});
      } else {
        try {
          await execFileAsync('/usr/bin/sudo', ['-n', '/sbin/pfctl', '-a', 'com.lavray.vpn.killswitch', '-f', pfFile], {
            timeout: 5000
          });
        } catch {
          const cmd = `/sbin/pfctl -a com.lavray.vpn.killswitch -f ${sq(pfFile)} && (/sbin/pfctl -e || true)`;
          await execFileAsync('/usr/bin/osascript', ['-e', `do shell script ${JSON.stringify(cmd)} with administrator privileges`], {
            timeout: 30_000
          });
        }
      }
      const verified = await this.probeMacOsPfAnchor();
      return { armed: verified, ...(verified ? {} : { error: 'PF anchor loaded but rule verification returned empty' }) };
    } catch (err) {
      this.systemPfArmed = false;
      wipeAndRemoveFile(pfFile);
      return {
        armed: false,
        error: err instanceof Error ? err.message : 'Failed to arm macOS PF Kill Switch anchor'
      };
    }
  }

  public async disarmMacOsPfAnchor(): Promise<void> {
    if (this.pfAnchorFilePath) {
      wipeAndRemoveFile(this.pfAnchorFilePath);
      this.pfAnchorFilePath = null;
    }
    if (process.platform !== 'darwin' || !this.systemPfArmed) {
      this.systemPfArmed = false;
      return;
    }
    try {
      const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
      if (isRoot) {
        await execFileAsync('/sbin/pfctl', ['-a', 'com.lavray.vpn.killswitch', '-F', 'all'], { timeout: 5000 });
      } else {
        await execFileAsync('/usr/bin/sudo', ['-n', '/sbin/pfctl', '-a', 'com.lavray.vpn.killswitch', '-F', 'all'], {
          timeout: 5000
        }).catch(() => {});
      }
    } finally {
      this.systemPfArmed = false;
    }
  }
}
