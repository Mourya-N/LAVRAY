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
  VpnMacOsPfState,
  VpnPfStatus,
  VpnSettings,
  VpnSplitTunnelMode,
  VpnSplitTunnelRule,
  VpnWebRtcPolicy
} from '@shared/types';
import { wipeAndRemoveFile, writeSecureFileNoFollow } from './wireguard-adapter';
import { isValidCidr, isValidEndpointHost } from './wireguard-config';

const execFileAsync = promisify(execFile);

export const MACOS_PF_PARENT_ANCHOR = 'com.apple';
export const MACOS_PF_CHILD_LEAF = 'com.lavray.vpn.killswitch';
export const MACOS_PF_ANCHOR_PATH = `${MACOS_PF_PARENT_ANCHOR}/${MACOS_PF_CHILD_LEAF}`;

export interface PfCommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export type PfCommandRunner = (args: string[], opts?: { privileged?: boolean; timeoutMs?: number }) => Promise<PfCommandResult>;

export interface PersistedPfLifecycleRecord {
  anchorPath: string;
  token: string | null;
  recoveryRequired: boolean;
  lastError: string | null;
  updatedAt: number;
}

/**
 * Validates that a PF enable reference token is strictly digits (1..32 chars).
 * Prevents command injection and guarantees we never pass malformed tokens to `pfctl -X`.
 */
export function isValidPfToken(token: string | null | undefined): token is string {
  return typeof token === 'string' && /^\d{1,32}$/.test(token.trim());
}

/**
 * Parses the reference-counted token emitted by macOS `pfctl -E`.
 * Example: `Token : 1234567890123456789`
 */
export function parsePfEnableToken(output: string): string | null {
  if (!output) return null;
  const match = /^\s*Token\s*:\s*(\d{1,32})\s*$/im.exec(output);
  if (!match) return null;
  return isValidPfToken(match[1]) ? match[1] : null;
}

export function parsePfEnabled(infoOutput: string): boolean {
  if (!infoOutput) return false;
  return /^\s*Status:\s*Enabled\b/im.test(infoOutput);
}

/**
 * Confirms that an active main ruleset genuinely evaluates the LAVRAY parent anchor wildcard
 * (e.g. `anchor "com.apple/*" all`) or explicit LAVRAY child anchor path WITHOUT packet-filter
 * restrictions (e.g. rejects `anchor "com.apple/*" on lo0` or `proto tcp`).
 * Ignores commented lines.
 */
export function isParentAnchorEvaluated(
  mainRulesOutput: string,
  parentAnchor = MACOS_PF_PARENT_ANCHOR,
  childAnchorPath = MACOS_PF_ANCHOR_PATH
): boolean {
  if (!mainRulesOutput) return false;
  const escapeRe = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wildcardRe = new RegExp(`^anchor\\s+"${escapeRe(parentAnchor)}/\\*"(?:\\s+all)?$`, 'i');
  const exactParentRe = new RegExp(`^anchor\\s+"${escapeRe(parentAnchor)}"(?:\\s+all)?$`, 'i');
  const exactChildRe = new RegExp(`^anchor\\s+"${escapeRe(childAnchorPath)}"(?:\\s+all)?$`, 'i');

  for (const rawLine of mainRulesOutput.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (wildcardRe.test(line) || exactChildRe.test(line) || exactParentRe.test(line)) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether a persisted numeric PF enable token is still listed in `pfctl -s References`.
 * Exact digit-boundary matching prevents substring collisions against other applications' tokens.
 */
export function isPfTokenListedInReferences(refsOutput: string, token: string): boolean {
  if (!refsOutput || !isValidPfToken(token)) return false;
  const escaped = token.trim();
  const tokenRe = new RegExp(`(?:^|[^0-9])${escaped}(?:[^0-9]|$)`);
  return refsOutput
    .split(/\r?\n/)
    .some((line) => !line.trim().startsWith('#') && tokenRe.test(line));
}

/**
 * Confirms that LAVRAY's dedicated child anchor is actually attached under its parent anchor
 * in `pfctl -a com.apple -s Anchors` output.
 */
export function isChildAnchorAttached(
  childAnchorsOutput: string,
  childAnchorPath = MACOS_PF_ANCHOR_PATH,
  childLeaf = MACOS_PF_CHILD_LEAF
): boolean {
  if (!childAnchorsOutput) return false;
  const pathLower = childAnchorPath.toLowerCase();
  const leafLower = childLeaf.toLowerCase();
  for (const rawLine of childAnchorsOutput.split(/\r?\n/)) {
    const line = rawLine.trim().toLowerCase();
    if (!line) continue;
    if (line === pathLower || line === leafLower) return true;
  }
  return false;
}

/**
 * Verifies that LAVRAY's expected Kill Switch rules are genuinely present inside the anchor ruleset
 * (handles both raw rule text and macOS `pfctl -sr` normalized/expanded output where port 53/853
 * may display as `domain` / `domain-s`). Requires ALL THREE RFC1918 CIDRs to block DNS/DoT!
 */
export function hasExpectedLavrayPfRules(anchorRulesOutput: string, tunnelHasIpv6: boolean): boolean {
  if (!anchorRulesOutput || !anchorRulesOutput.trim()) return false;
  const lines = anchorRulesOutput
    .split(/\r?\n/)
    .map((l) => l.trim().toLowerCase())
    .filter((l) => l && !l.startsWith('#'));

  const hasDefaultBlock = lines.some((l) => /\bblock\s+drop\s+out\s+all\b/.test(l));
  const requiredCidrs = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'];
  const allRfc1918DnsBlocked = requiredCidrs.every((cidr) =>
    lines.some(
      (l) =>
        l.includes('block drop out quick') &&
        l.includes(cidr) &&
        (/\b53\b/.test(l) || /\bdomain\b/.test(l))
    )
  );
  const allRfc1918DotBlocked = requiredCidrs.every((cidr) =>
    lines.some(
      (l) =>
        l.includes('block drop out quick') &&
        l.includes(cidr) &&
        (/\b853\b/.test(l) || /\bdomain-s\b/.test(l))
    )
  );
  const hasIpv6Block = tunnelHasIpv6 || lines.some((l) => /\bblock\s+drop\s+out\s+quick\s+inet6\s+all\b/.test(l));

  return hasDefaultBlock && allRfc1918DnsBlocked && allRfc1918DotBlocked && hasIpv6Block;
}

function createInitialPfState(): VpnMacOsPfState {
  return {
    status: 'inactive',
    pfEnabled: false,
    anchorLoaded: false,
    parentAnchorEvaluated: false,
    childAnchorAttached: false,
    rulesPresent: false,
    tokenRetained: false,
    anchorPath: MACOS_PF_ANCHOR_PATH,
    parentAnchor: MACOS_PF_PARENT_ANCHOR,
    trafficEnforcementTested: false,
    recoveryRequired: false,
    lastError: null,
    checkedAt: null
  };
}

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
  private pfEnableToken: string | null = null;
  private pfState: VpnMacOsPfState = createInitialPfState();
  private pfTunnelHasIpv6 = false;
  private pfOperationQueue: Promise<unknown> = Promise.resolve();
  private pfCommandRunner: PfCommandRunner;
  private hasCustomPfRunner: boolean;
  private onPfLifecyclePersist: ((record: PersistedPfLifecycleRecord) => void) | null = null;
  private hostResolverState: VpnHostResolverState = {
    enableBuiltInResolver: true,
    secureDnsMode: 'automatic',
    secureDnsServers: []
  };

  private trackedSessions = new Set<Session>();
  private appRef: App | null = null;
  private getWebContentsList: (() => WebContents[]) | null = null;

  constructor(opts?: { pfCommandRunner?: PfCommandRunner }) {
    this.hasCustomPfRunner = Boolean(opts?.pfCommandRunner);
    this.pfCommandRunner = opts?.pfCommandRunner ?? ((args, runOpts) => this.defaultRunPfctl(args, runOpts));
  }

  private isPfBackendAvailable(): boolean {
    return this.hasCustomPfRunner || (process.platform === 'darwin' && fs.existsSync('/sbin/pfctl'));
  }

  public setPfLifecyclePersistence(cb: ((record: PersistedPfLifecycleRecord) => void) | null): void {
    this.onPfLifecyclePersist = cb;
  }

  public restorePersistedPfLifecycle(record: PersistedPfLifecycleRecord | null): void {
    if (!record) return;
    if (record.token && isValidPfToken(record.token)) {
      this.pfEnableToken = record.token;
    }
    this.pfState = {
      ...this.pfState,
      anchorPath: record.anchorPath || MACOS_PF_ANCHOR_PATH,
      tokenRetained: Boolean(this.pfEnableToken),
      recoveryRequired: Boolean(record.recoveryRequired || this.pfEnableToken),
      status: record.recoveryRequired || this.pfEnableToken ? 'recovery_required' : this.pfState.status,
      lastError: record.lastError ?? this.pfState.lastError
    };
  }

  public getPersistedPfLifecycle(): PersistedPfLifecycleRecord {
    return {
      anchorPath: this.pfState.anchorPath,
      token: this.pfEnableToken,
      recoveryRequired: this.pfState.recoveryRequired,
      lastError: this.pfState.lastError,
      updatedAt: Date.now()
    };
  }

  public getPfState(): VpnMacOsPfState {
    return { ...this.pfState };
  }

  public getPfEnableToken(): string | null {
    return this.pfEnableToken;
  }

  private persistPfLifecycle(): void {
    try {
      this.onPfLifecyclePersist?.(this.getPersistedPfLifecycle());
    } catch {
      // isolate persistence error
    }
  }

  private enqueuePf<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.pfOperationQueue.then(fn, fn);
    this.pfOperationQueue = next.catch(() => {});
    return next;
  }

  private async defaultRunPfctl(
    args: string[],
    opts?: { privileged?: boolean; timeoutMs?: number }
  ): Promise<PfCommandResult> {
    const timeout = opts?.timeoutMs ?? 5000;
    const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
    const run = async (bin: string, binArgs: string[]): Promise<PfCommandResult> => {
      try {
        const res = await execFileAsync(bin, binArgs, { timeout });
        return { stdout: res.stdout || '', stderr: res.stderr || '', exitCode: 0 };
      } catch (err) {
        const e = err as { stdout?: string; stderr?: string; code?: number; message?: string };
        return {
          stdout: e.stdout || '',
          stderr: e.stderr || e.message || '',
          exitCode: typeof e.code === 'number' ? e.code : 1
        };
      }
    };

    if (!opts?.privileged || isRoot) {
      return run('/sbin/pfctl', args);
    }

    const sudoRes = await run('/usr/bin/sudo', ['-n', '/sbin/pfctl', ...args]);
    if (sudoRes.exitCode === 0) return sudoRes;

    // Never prompt interactively inside automated disarm probes unless explicitly invoked interactively
    return sudoRes;
  }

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
      systemPfArmed: this.systemPfArmed,
      pfState: this.getPfState()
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
        // Security fix: never exempt allowedEndpointHost from browser HTTP/WS Kill Switch
        // (WireGuard peer traffic uses raw kernel/userspace UDP, not Chromium requests).
        const isCloudControlEndpoint = Boolean(this.allowedCloudHost && host === this.allowedCloudHost);
        if (!isCloudControlEndpoint) {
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

  private async verifyPfHierarchy(tunnelHasIpv6: boolean): Promise<VpnMacOsPfState> {
    const checkedAt = Date.now();
    if (!this.isPfBackendAvailable()) {
      this.systemPfArmed = false;
      this.pfState = {
        ...createInitialPfState(),
        status: 'unavailable',
        lastError: 'macOS pfctl unavailable on this platform',
        checkedAt
      };
      return this.getPfState();
    }

    const [infoRes, mainRulesRes, childAnchorsRes, anchorRulesRes, refsRes] = await Promise.all([
      this.pfCommandRunner(['-s', 'info'], { privileged: true, timeoutMs: 3000 }),
      this.pfCommandRunner(['-sr'], { privileged: true, timeoutMs: 3000 }),
      this.pfCommandRunner(['-a', MACOS_PF_PARENT_ANCHOR, '-s', 'Anchors'], { privileged: true, timeoutMs: 3000 }),
      this.pfCommandRunner(['-a', MACOS_PF_ANCHOR_PATH, '-sr'], { privileged: true, timeoutMs: 3000 }),
      this.pfEnableToken
        ? this.pfCommandRunner(['-s', 'References'], { privileged: true, timeoutMs: 3000 })
        : Promise.resolve({ stdout: '', stderr: '', exitCode: 0 })
    ]);

    const permissionDenied = [infoRes, mainRulesRes, childAnchorsRes, anchorRulesRes, refsRes].some(
      (r) => r.exitCode !== 0 && /permission denied|operation not permitted|password is required/i.test(r.stderr)
    );
    if (permissionDenied) {
      this.systemPfArmed = false;
      this.pfState = {
        ...this.pfState,
        status: this.pfEnableToken || this.pfState.recoveryRequired ? 'recovery_required' : 'unverified',
        pfEnabled: false,
        anchorLoaded: false,
        parentAnchorEvaluated: false,
        childAnchorAttached: false,
        rulesPresent: false,
        tokenRetained: Boolean(this.pfEnableToken),
        lastError: 'Administrator permission required to inspect active macOS PF hierarchy.',
        checkedAt
      };
      return this.getPfState();
    }

    const pfEnabled = infoRes.exitCode === 0 && parsePfEnabled(infoRes.stdout);
    const parentAnchorEvaluated =
      mainRulesRes.exitCode === 0 && isParentAnchorEvaluated(mainRulesRes.stdout);
    const childAnchorAttached =
      childAnchorsRes.exitCode === 0 && isChildAnchorAttached(childAnchorsRes.stdout);
    const anchorLoaded = anchorRulesRes.exitCode === 0 && anchorRulesRes.stdout.trim().length > 0;
    const rulesPresent =
      anchorLoaded && hasExpectedLavrayPfRules(anchorRulesRes.stdout, tunnelHasIpv6);

    // Reconcile persisted token against actual kernel References table when readable.
    // Never release or clear a token while kernel state is uncertain (exitCode !== 0) or rules remain loaded.
    if (this.pfEnableToken && refsRes.exitCode === 0) {
      const stillInKernel = isPfTokenListedInReferences(refsRes.stdout, this.pfEnableToken);
      if (!stillInKernel && !anchorLoaded) {
        this.pfEnableToken = null;
        this.persistPfLifecycle();
      }
    }

    const activeVerified =
      pfEnabled && parentAnchorEvaluated && childAnchorAttached && rulesPresent;

    let status: VpnPfStatus;
    let lastError: string | null = null;
    if (activeVerified) {
      status = 'active_verified';
    } else if (anchorLoaded && (!parentAnchorEvaluated || !childAnchorAttached)) {
      status = 'detached';
      lastError = !parentAnchorEvaluated
        ? `Active PF ruleset does not evaluate parent anchor "${MACOS_PF_PARENT_ANCHOR}/*".`
        : `LAVRAY anchor "${MACOS_PF_ANCHOR_PATH}" is not attached under "${MACOS_PF_PARENT_ANCHOR}".`;
    } else if (this.pfState.recoveryRequired) {
      status = 'recovery_required';
      lastError = this.pfState.lastError || 'Previous PF lifecycle requires recovery.';
    } else if (anchorLoaded && !rulesPresent) {
      status = 'unverified';
      lastError = 'LAVRAY PF anchor contains incomplete or unexpected Kill Switch rules.';
    } else if (anchorLoaded && !pfEnabled) {
      status = 'unverified';
      lastError = 'LAVRAY PF rules are loaded, but macOS PF packet filter is disabled.';
    } else {
      status = 'inactive';
    }

    this.systemPfArmed = activeVerified;
    this.pfState = {
      status,
      pfEnabled,
      anchorLoaded,
      parentAnchorEvaluated,
      childAnchorAttached,
      rulesPresent,
      tokenRetained: Boolean(this.pfEnableToken),
      anchorPath: MACOS_PF_ANCHOR_PATH,
      parentAnchor: MACOS_PF_PARENT_ANCHOR,
      trafficEnforcementTested: false,
      recoveryRequired: status === 'recovery_required' ? true : activeVerified ? false : this.pfState.recoveryRequired,
      lastError,
      checkedAt
    };
    return this.getPfState();
  }

  public async probeMacOsPfAnchor(): Promise<boolean> {
    return this.enqueuePf(async () => {
      const state = await this.verifyPfHierarchy(this.pfTunnelHasIpv6);
      return state.status === 'active_verified';
    });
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
      `# LAVRAY VPN System Kill Switch PF Anchor (${MACOS_PF_ANCHOR_PATH})`,
      'pass quick on lo0 all',
      `pass quick on ${safeIface} all`,
      `pass out quick proto udp to ${endpointHost} port ${safePort}`,
      ...(tunnelHasIpv6 ? [] : ['block drop out quick inet6 all']),
      '# Prevent DNS/DoT leaks to LAN/ISP RFC1918 resolvers on non-tunnel interfaces',
      'block drop out quick proto { tcp, udp } to { 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16 } port { 53, 853 }',
      'pass quick from any to 192.168.0.0/16',
      'pass quick from any to 10.0.0.0/8',
      'pass quick from any to 172.16.0.0/12',
      'block drop out all',
      ''
    ].join('\n');
  }

  private async releaseOwnedPfToken(): Promise<{ released: boolean; error?: string }> {
    const token = this.pfEnableToken;
    if (!token) return { released: true };
    if (!isValidPfToken(token)) {
      return { released: false, error: 'Refusing to release malformed PF enable token' };
    }
    const res = await this.pfCommandRunner(['-X', token], { privileged: true, timeoutMs: 5000 });
    if (res.exitCode !== 0) {
      return {
        released: false,
        error: res.stderr.trim() || `pfctl -X failed with exit code ${res.exitCode}`
      };
    }
    this.pfEnableToken = null;
    this.pfState.tokenRetained = false;
    this.persistPfLifecycle();
    return { released: true };
  }

  public async armMacOsPfAnchor(opts: {
    runtimeDir: string;
    endpointHost: string;
    endpointPort: number;
    ifaceName?: string;
    tunnelHasIpv6?: boolean;
  }): Promise<{ armed: boolean; error?: string; pfState: VpnMacOsPfState }> {
    return this.enqueuePf(async () => {
      if (!this.isPfBackendAvailable()) {
        this.systemPfArmed = false;
        this.pfState = {
          ...createInitialPfState(),
          status: 'unavailable',
          lastError: 'macOS pfctl unavailable on this platform',
          checkedAt: Date.now()
        };
        return { armed: false, error: this.pfState.lastError!, pfState: this.getPfState() };
      }

      this.pfTunnelHasIpv6 = Boolean(opts.tunnelHasIpv6);
      this.pfState = { ...this.pfState, status: 'arming', lastError: null };

      const rules = this.generateMacOsPfAnchorRules(
        opts.endpointHost,
        opts.endpointPort,
        opts.ifaceName,
        this.pfTunnelHasIpv6
      );
      const pfFile = path.join(opts.runtimeDir, 'lavray-pf.conf');
      writeSecureFileNoFollow(pfFile, rules, 0o600);
      this.pfAnchorFilePath = pfFile;

      let acquiredNewToken = false;
      try {
        // 1. Idempotent reference-counted PF enable (`pfctl -E`) — never bare `pfctl -e`
        if (!this.pfEnableToken) {
          const enableRes = await this.pfCommandRunner(['-E'], { privileged: true, timeoutMs: 5000 });
          if (enableRes.exitCode !== 0) {
            throw new Error(
              enableRes.stderr.trim() || `pfctl -E failed with exit code ${enableRes.exitCode}`
            );
          }
          const parsedToken = parsePfEnableToken(`${enableRes.stdout}\n${enableRes.stderr}`);
          if (!parsedToken) {
            this.systemPfArmed = false;
            this.pfState = {
              ...this.pfState,
              status: 'recovery_required',
              pfEnabled: true,
              recoveryRequired: true,
              tokenRetained: false,
              lastError: 'pfctl -E succeeded but reference token could not be parsed; manual review recommended.',
              checkedAt: Date.now()
            };
            this.persistPfLifecycle();
            wipeAndRemoveFile(pfFile);
            this.pfAnchorFilePath = null;
            return { armed: false, error: this.pfState.lastError!, pfState: this.getPfState() };
          }
          this.pfEnableToken = parsedToken;
          this.pfState.tokenRetained = true;
          this.pfState.pfEnabled = true;
          acquiredNewToken = true;
          this.persistPfLifecycle();
        }

        // 2. Load rules into LAVRAY's isolated child anchor under evaluated parent (`com.apple/*`)
        const loadRes = await this.pfCommandRunner(['-a', MACOS_PF_ANCHOR_PATH, '-f', pfFile], {
          privileged: true,
          timeoutMs: 5000
        });
        if (loadRes.exitCode !== 0) {
          throw new Error(
            loadRes.stderr.trim() || `pfctl anchor load failed with exit code ${loadRes.exitCode}`
          );
        }

        // 3. Independently verify complete active hierarchy (PF enabled + parent evaluated + child attached + rules present)
        const verifiedState = await this.verifyPfHierarchy(this.pfTunnelHasIpv6);
        if (verifiedState.status !== 'active_verified') {
          // Roll back ONLY LAVRAY's own rules & token so we never leave detached/broken state
          const flushRes = await this.pfCommandRunner(['-a', MACOS_PF_ANCHOR_PATH, '-F', 'rules'], {
            privileged: true,
            timeoutMs: 5000
          });
          const tokenRes = acquiredNewToken ? await this.releaseOwnedPfToken() : { released: true };
          const rollbackClean = flushRes.exitCode === 0 && tokenRes.released;
          this.systemPfArmed = false;
          this.pfState = {
            ...verifiedState,
            status: rollbackClean ? verifiedState.status : 'recovery_required',
            recoveryRequired: !rollbackClean,
            tokenRetained: Boolean(this.pfEnableToken),
            lastError:
              verifiedState.lastError ||
              'PF anchor loaded but failed active hierarchy verification; rolled back LAVRAY anchor.',
            checkedAt: Date.now()
          };
          this.persistPfLifecycle();
          wipeAndRemoveFile(pfFile);
          this.pfAnchorFilePath = null;
          return { armed: false, error: this.pfState.lastError!, pfState: this.getPfState() };
        }

        this.pfState.recoveryRequired = false;
        this.persistPfLifecycle();
        return { armed: true, pfState: this.getPfState() };
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Failed to arm macOS PF Kill Switch anchor';
        let recoveryRequired = false;
        if (acquiredNewToken && this.pfEnableToken) {
          const tokenRes = await this.releaseOwnedPfToken();
          if (!tokenRes.released) recoveryRequired = true;
        }
        wipeAndRemoveFile(pfFile);
        this.pfAnchorFilePath = null;
        this.systemPfArmed = false;
        this.pfState = {
          ...this.pfState,
          status: recoveryRequired ? 'recovery_required' : 'error',
          recoveryRequired,
          tokenRetained: Boolean(this.pfEnableToken),
          lastError: errMsg,
          checkedAt: Date.now()
        };
        this.persistPfLifecycle();
        return { armed: false, error: errMsg, pfState: this.getPfState() };
      }
    });
  }

  public async disarmMacOsPfAnchor(): Promise<{ disarmed: boolean; error?: string; pfState: VpnMacOsPfState }> {
    return this.enqueuePf(async () => {
      if (this.pfAnchorFilePath) {
        wipeAndRemoveFile(this.pfAnchorFilePath);
        this.pfAnchorFilePath = null;
      }

      if (!this.isPfBackendAvailable()) {
        this.systemPfArmed = false;
        this.pfState = { ...createInitialPfState(), status: 'unavailable', checkedAt: Date.now() };
        return { disarmed: true, pfState: this.getPfState() };
      }

      if (!this.systemPfArmed && !this.pfEnableToken && !this.pfState.recoveryRequired) {
        this.pfState = { ...this.pfState, status: 'inactive', lastError: null, checkedAt: Date.now() };
        return { disarmed: true, pfState: this.getPfState() };
      }

      this.pfState = { ...this.pfState, status: 'disarming' };

      // 1. Flush ONLY LAVRAY's own filter rules (NEVER `pfctl -F all`!)
      let flushOk = true;
      let flushErr: string | undefined;
      const flushRes = await this.pfCommandRunner(['-a', MACOS_PF_ANCHOR_PATH, '-F', 'rules'], {
        privileged: true,
        timeoutMs: 5000
      });
      if (flushRes.exitCode !== 0) {
        flushOk = false;
        flushErr = flushRes.stderr.trim() || `pfctl anchor flush failed (exit ${flushRes.exitCode})`;
      }

      // 2. Release ONLY LAVRAY's own reference-counted enable token (never disable PF globally!)
      const tokenRes = await this.releaseOwnedPfToken();
      if (!flushOk || !tokenRes.released) {
        const combinedErr = [flushErr, tokenRes.error].filter(Boolean).join('; ');
        // Do NOT falsely claim PF is disarmed/inactive when kernel state is uncertain
        this.pfState = {
          ...this.pfState,
          status: 'recovery_required',
          recoveryRequired: true,
          tokenRetained: Boolean(this.pfEnableToken),
          lastError: combinedErr || 'Failed to confirm PF cleanup',
          checkedAt: Date.now()
        };
        this.persistPfLifecycle();
        return { disarmed: false, error: this.pfState.lastError!, pfState: this.getPfState() };
      }

      this.systemPfArmed = false;
      this.pfState = {
        ...createInitialPfState(),
        status: 'inactive',
        checkedAt: Date.now()
      };
      this.persistPfLifecycle();
      return { disarmed: true, pfState: this.getPfState() };
    });
  }
}
