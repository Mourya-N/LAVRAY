import { execFile } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import { promisify } from 'node:util';
import type { App, Session, WebContents } from 'electron';
import type {
  VpnConnectionState,
  VpnDnsMode,
  VpnIpv6Mode,
  VpnSettings,
  VpnWebRtcPolicy
} from '@shared/types';
import { isValidEndpointHost } from './wireguard-config';

const execFileAsync = promisify(execFile);

export interface VpnHostResolverState {
  enableBuiltInResolver: boolean;
  secureDnsMode: 'off' | 'automatic' | 'secure';
  secureDnsServers: string[];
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
  private systemPfArmed = false;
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

  public getLeakShieldSummary(settings: VpnSettings) {
    const dohEnabled =
      settings.dnsMode === 'doh_strict' ||
      (settings.dnsMode === 'tunnel_and_doh' &&
        (this.tunnelState === 'connected' || this.tunnelState === 'connecting' || this.tunnelState === 'reconnecting'));
    return {
      dnsMode: this.dnsMode,
      dohEnabled,
      webrtcPolicy: this.getEffectiveWebRtcPolicy(),
      ipv6BlockedInBrowser:
        this.ipv6Mode === 'block_unrouted' && !this.tunnelHasIpv6,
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
    if (this.dnsMode === 'doh_strict' || (this.dnsMode === 'tunnel_and_doh' && tunnelOrActive)) {
      nextState = {
        enableBuiltInResolver: true,
        secureDnsMode: 'secure',
        secureDnsServers: [this.dohTemplateUrl]
      };
    } else if (this.dnsMode === 'tunnel_dns' && tunnelOrActive) {
      // Let traffic inside the WireGuard utun interface use tunnel-pushed DNS without external DoH bypass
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
   * Evaluates whether an outbound HTTP/HTTPS/WS/FTP URL must be blocked due to Kill Switch
   * or unrouted IPv6 leak policy.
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
    // Keep loopback exempt so local HAYA Ollama / local search backend & E2E fixtures can remain explicit or testable
    const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';

    if (!isLoopback) {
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
    }

    return { block: false };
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
      this.systemPfArmed = stdout.trim().length > 0;
      return this.systemPfArmed;
    } catch {
      this.systemPfArmed = false;
      return false;
    }
  }

  public generateMacOsPfAnchorRules(endpointHost: string, endpointPort: number, ifaceName = 'utun+'): string {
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
      `pass out quick proto udp to ${endpointHost} port ${safePort}`,
      `pass quick on ${safeIface} all`,
      'block drop out all'
    ].join('\n');
  }
}
