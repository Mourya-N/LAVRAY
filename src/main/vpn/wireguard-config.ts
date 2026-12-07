import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import net from 'node:net';

export interface ParsedWireGuardConfig {
  interface: {
    privateKey: string;
    addresses: string[];
    dnsServers: string[];
    mtu: number | null;
  };
  peer: {
    publicKey: string;
    presharedKey: string | null;
    endpointHost: string;
    endpointPort: number;
    allowedIps: string[];
    persistentKeepalive: number | null;
  };
  tunnelAddressV4: string | null;
  tunnelAddressV6: string | null;
  routesAllIpv4: boolean;
  routesAllIpv6: boolean;
}

const DISALLOWED_HOOK_KEYS = new Set(['preup', 'postup', 'predown', 'postdown', 'saveconfig', 'table']);
const ALLOWED_INTERFACE_KEYS = new Set(['privatekey', 'address', 'dns', 'mtu', 'listenport']);
const ALLOWED_PEER_KEYS = new Set(['publickey', 'presharedkey', 'endpoint', 'allowedips', 'persistentkeepalive']);

// Standard ASN.1 PKCS#8 header for Curve25519 private key (16 bytes before 32-byte scalar)
const X25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b656e04220420', 'hex');

/**
 * Generates a real Curve25519 WireGuard keypair using Node's native OpenSSL X25519 implementation.
 */
export function generateWireGuardKeyPair(): { privateKey: string; publicKey: string } {
  const { privateKey, publicKey } = generateKeyPairSync('x25519');
  const privDer = privateKey.export({ format: 'der', type: 'pkcs8' });
  const pubDer = publicKey.export({ format: 'der', type: 'spki' });
  const rawPriv = privDer.subarray(privDer.length - 32);
  const rawPub = pubDer.subarray(pubDer.length - 32);
  return {
    privateKey: rawPriv.toString('base64'),
    publicKey: rawPub.toString('base64')
  };
}

/**
 * Derives the matching 32-byte Curve25519 WireGuard public key from a base64 private key.
 */
export function deriveWireGuardPublicKey(privateKeyB64: string): string {
  const raw = Buffer.from(privateKeyB64.trim(), 'base64');
  if (raw.length !== 32) {
    throw new Error('WireGuard private key must decode to 32 bytes');
  }
  const pkcs8 = Buffer.concat([X25519_PKCS8_PREFIX, raw]);
  const privObj = createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' });
  const pubObj = createPublicKey(privObj);
  const pubDer = pubObj.export({ format: 'der', type: 'spki' });
  return pubDer.subarray(pubDer.length - 32).toString('base64');
}

export function isValidWireGuardKey(value: string): boolean {
  const trimmed = value.trim();
  if (!/^[A-Za-z0-9+/]{42,43}=$/.test(trimmed)) return false;
  const buf = Buffer.from(trimmed, 'base64');
  if (buf.length !== 32) return false;
  // Reject all-zero keys
  return buf.some((b) => b !== 0);
}

export function isValidCidr(raw: string): { valid: boolean; family: 4 | 6 | 0 } {
  const trimmed = raw.trim();
  const slashIdx = trimmed.indexOf('/');
  const ipPart = slashIdx === -1 ? trimmed : trimmed.slice(0, slashIdx);
  const prefixPart = slashIdx === -1 ? null : trimmed.slice(slashIdx + 1);
  const ipVersion = net.isIP(ipPart);
  if (ipVersion !== 4 && ipVersion !== 6) {
    return { valid: false, family: 0 };
  }
  if (prefixPart === null) {
    return { valid: true, family: ipVersion };
  }
  if (!/^\d{1,3}$/.test(prefixPart)) {
    return { valid: false, family: 0 };
  }
  const prefix = Number(prefixPart);
  const maxPrefix = ipVersion === 4 ? 32 : 128;
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > maxPrefix) {
    return { valid: false, family: 0 };
  }
  return { valid: true, family: ipVersion };
}

export function isValidEndpointHost(host: string): boolean {
  const clean = host.trim();
  if (!clean || clean.length > 253) return false;
  if (net.isIP(clean) !== 0) return true;
  // Strict RFC-style hostname (no whitespace, quotes, semicolons, backticks, slashes)
  return /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/.test(clean) ||
    /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(clean);
}

export function parseEndpoint(raw: string): { host: string; port: number } {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) {
    throw new Error('Invalid WireGuard Endpoint syntax');
  }
  let host = '';
  let portStr = '';
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']:');
    if (closeIdx === -1) throw new Error('Invalid bracketed IPv6 WireGuard Endpoint');
    host = trimmed.slice(1, closeIdx);
    portStr = trimmed.slice(closeIdx + 2);
  } else {
    const lastColon = trimmed.lastIndexOf(':');
    if (lastColon <= 0) throw new Error('WireGuard Endpoint must include host:port');
    host = trimmed.slice(0, lastColon);
    portStr = trimmed.slice(lastColon + 1);
  }
  if (!isValidEndpointHost(host)) {
    throw new Error(`Invalid WireGuard Endpoint host: ${host}`);
  }
  if (!/^\d{1,5}$/.test(portStr)) {
    throw new Error(`Invalid WireGuard Endpoint port: ${portStr}`);
  }
  const port = Number(portStr);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`WireGuard Endpoint port out of range: ${port}`);
  }
  return { host, port };
}

/**
 * Parses and strictly validates a WireGuard `.conf` file.
 * Intentionally rejects shell hook directives (`PreUp`, `PostUp`, `PreDown`, `PostDown`, `SaveConfig`, `Table`)
 * so untrusted `.conf` profiles can never trigger arbitrary command execution in `wg-quick`.
 */
export function parseWireGuardConfig(configText: string): ParsedWireGuardConfig {
  if (typeof configText !== 'string' || configText.trim().length === 0) {
    throw new Error('WireGuard configuration is empty');
  }
  if (Buffer.byteLength(configText, 'utf8') > 16_384) {
    throw new Error('WireGuard configuration exceeds 16 KB limit');
  }

  let currentSection: 'interface' | 'peer' | null = null;
  let interfaceCount = 0;
  let peerCount = 0;
  const ifaceData: Record<string, string> = {};
  const peerData: Record<string, string> = {};

  const lines = configText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const withoutComment = lines[i].replace(/#.*$/, '').replace(/;.*$/, '').trim();
    if (!withoutComment) continue;

    if (withoutComment.startsWith('[') && withoutComment.endsWith(']')) {
      const sec = withoutComment.slice(1, -1).trim().toLowerCase();
      if (sec === 'interface') {
        interfaceCount += 1;
        if (interfaceCount > 1) throw new Error('Multiple [Interface] sections are not allowed');
        currentSection = 'interface';
      } else if (sec === 'peer') {
        peerCount += 1;
        if (peerCount > 1) throw new Error('Multiple [Peer] sections in one profile are not supported');
        currentSection = 'peer';
      } else {
        throw new Error(`Unsupported WireGuard section [${withoutComment.slice(1, -1)}]`);
      }
      continue;
    }

    if (!currentSection) {
      throw new Error(`Unexpected directive outside section at line ${i + 1}`);
    }

    const eqIdx = withoutComment.indexOf('=');
    if (eqIdx <= 0) {
      throw new Error(`Invalid key = value syntax at line ${i + 1}`);
    }
    const key = withoutComment.slice(0, eqIdx).trim();
    const keyLower = key.toLowerCase();
    const val = withoutComment.slice(eqIdx + 1).trim();

    if (DISALLOWED_HOOK_KEYS.has(keyLower)) {
      throw new Error(
        `Directive "${key}" is blocked for security (wg-quick shell hooks and custom routing tables are disallowed)`
      );
    }

    if (currentSection === 'interface') {
      if (!ALLOWED_INTERFACE_KEYS.has(keyLower)) {
        throw new Error(`Unsupported [Interface] directive "${key}"`);
      }
      ifaceData[keyLower] = val;
    } else {
      if (!ALLOWED_PEER_KEYS.has(keyLower)) {
        throw new Error(`Unsupported [Peer] directive "${key}"`);
      }
      peerData[keyLower] = val;
    }
  }

  if (interfaceCount !== 1 || peerCount !== 1) {
    throw new Error('WireGuard config must contain exactly one [Interface] and one [Peer] section');
  }

  const privateKey = ifaceData['privatekey'] || '';
  if (!isValidWireGuardKey(privateKey)) {
    throw new Error('Invalid or missing [Interface] PrivateKey (must be valid 32-byte Curve25519 base64)');
  }

  const rawAddresses = (ifaceData['address'] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (rawAddresses.length === 0) {
    throw new Error('[Interface] Address is required');
  }
  let tunnelAddressV4: string | null = null;
  let tunnelAddressV6: string | null = null;
  for (const addr of rawAddresses) {
    const check = isValidCidr(addr);
    if (!check.valid) {
      throw new Error(`Invalid [Interface] Address CIDR: ${addr}`);
    }
    if (check.family === 4 && !tunnelAddressV4) tunnelAddressV4 = addr;
    if (check.family === 6 && !tunnelAddressV6) tunnelAddressV6 = addr;
  }

  const dnsServers = (ifaceData['dns'] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const dns of dnsServers) {
    if (net.isIP(dns) === 0) {
      throw new Error(`Invalid [Interface] DNS IP address: ${dns}`);
    }
  }

  let mtu: number | null = null;
  if (ifaceData['mtu']) {
    if (!/^\d{3,4}$/.test(ifaceData['mtu'])) {
      throw new Error(`Invalid [Interface] MTU: ${ifaceData['mtu']}`);
    }
    const parsedMtu = Number(ifaceData['mtu']);
    if (parsedMtu < 576 || parsedMtu > 9000) {
      throw new Error(`MTU must be between 576 and 9000 (got ${parsedMtu})`);
    }
    mtu = parsedMtu;
  }

  const peerPublicKey = peerData['publickey'] || '';
  if (!isValidWireGuardKey(peerPublicKey)) {
    throw new Error('Invalid or missing [Peer] PublicKey (must be valid 32-byte Curve25519 base64)');
  }

  let presharedKey: string | null = null;
  if (peerData['presharedkey']) {
    if (!isValidWireGuardKey(peerData['presharedkey'])) {
      throw new Error('Invalid [Peer] PresharedKey');
    }
    presharedKey = peerData['presharedkey'];
  }

  if (!peerData['endpoint']) {
    throw new Error('[Peer] Endpoint is required');
  }
  const { host: endpointHost, port: endpointPort } = parseEndpoint(peerData['endpoint']);

  const allowedIps = (peerData['allowedips'] || '0.0.0.0/0, ::/0')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowedIps.length === 0) {
    throw new Error('[Peer] AllowedIPs cannot be empty');
  }
  for (const cidr of allowedIps) {
    if (!isValidCidr(cidr).valid) {
      throw new Error(`Invalid [Peer] AllowedIPs CIDR: ${cidr}`);
    }
  }

  let persistentKeepalive: number | null = 25;
  if (peerData['persistentkeepalive'] !== undefined) {
    if (!/^\d{1,5}$/.test(peerData['persistentkeepalive'])) {
      throw new Error(`Invalid [Peer] PersistentKeepalive: ${peerData['persistentkeepalive']}`);
    }
    const val = Number(peerData['persistentkeepalive']);
    if (val < 0 || val > 65535) {
      throw new Error('PersistentKeepalive must be between 0 and 65535');
    }
    persistentKeepalive = val;
  }

  return {
    interface: {
      privateKey,
      addresses: rawAddresses,
      dnsServers,
      mtu
    },
    peer: {
      publicKey: peerPublicKey,
      presharedKey,
      endpointHost,
      endpointPort,
      allowedIps,
      persistentKeepalive
    },
    tunnelAddressV4,
    tunnelAddressV6,
    routesAllIpv4: allowedIps.includes('0.0.0.0/0'),
    routesAllIpv6: allowedIps.includes('::/0')
  };
}

/**
 * Reconstructs a clean canonical WireGuard `.conf` strictly from validated fields.
 */
export function renderCanonicalWireGuardConfig(opts: {
  privateKey: string;
  addresses: string[];
  dnsServers?: string[];
  mtu?: number | null;
  peerPublicKey: string;
  presharedKey?: string | null;
  endpointHost: string;
  endpointPort: number;
  allowedIps: string[];
  persistentKeepalive?: number | null;
}): string {
  if (!isValidWireGuardKey(opts.privateKey)) {
    throw new Error('Cannot render config with invalid PrivateKey');
  }
  if (!isValidWireGuardKey(opts.peerPublicKey)) {
    throw new Error('Cannot render config with invalid Peer PublicKey');
  }
  if (!isValidEndpointHost(opts.endpointHost)) {
    throw new Error('Cannot render config with invalid Endpoint host');
  }
  if (!Number.isInteger(opts.endpointPort) || opts.endpointPort < 1 || opts.endpointPort > 65535) {
    throw new Error('Cannot render config with invalid Endpoint port');
  }

  const lines: string[] = ['[Interface]', `PrivateKey = ${opts.privateKey.trim()}`];
  const validAddrs = opts.addresses.filter((a) => isValidCidr(a).valid);
  if (validAddrs.length === 0) {
    throw new Error('At least one valid tunnel address CIDR is required');
  }
  lines.push(`Address = ${validAddrs.join(', ')}`);

  const validDns = (opts.dnsServers ?? []).filter((d) => net.isIP(d) !== 0);
  if (validDns.length > 0) {
    lines.push(`DNS = ${validDns.join(', ')}`);
  }
  if (opts.mtu && opts.mtu >= 576 && opts.mtu <= 9000) {
    lines.push(`MTU = ${Math.round(opts.mtu)}`);
  }

  lines.push('', '[Peer]', `PublicKey = ${opts.peerPublicKey.trim()}`);
  if (opts.presharedKey && isValidWireGuardKey(opts.presharedKey)) {
    lines.push(`PresharedKey = ${opts.presharedKey.trim()}`);
  }
  const formattedHost = net.isIPv6(opts.endpointHost) ? `[${opts.endpointHost}]` : opts.endpointHost;
  lines.push(`Endpoint = ${formattedHost}:${opts.endpointPort}`);

  const validAllowed = opts.allowedIps.filter((a) => isValidCidr(a).valid);
  if (validAllowed.length === 0) {
    throw new Error('At least one valid AllowedIPs CIDR is required');
  }
  lines.push(`AllowedIPs = ${validAllowed.join(', ')}`);
  if (opts.persistentKeepalive && opts.persistentKeepalive > 0) {
    lines.push(`PersistentKeepalive = ${Math.round(opts.persistentKeepalive)}`);
  }
  lines.push('');
  return lines.join('\n');
}

export function sanitizeTunnelInterfaceName(raw = 'lavraywg0'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12);
  return cleaned || 'lavraywg0';
}

function ipv4ToUint(ip: string): number {
  const parts = ip.split('.').map(Number);
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function uintToIpv4(num: number): string {
  return [(num >>> 24) & 255, (num >>> 16) & 255, (num >>> 8) & 255, num & 255].join('.');
}

function parseIpv4Range(cidr: string): { start: number; end: number } | null {
  const check = isValidCidr(cidr);
  if (!check.valid || check.family !== 4) return null;
  const [ipPart, prefixStr] = cidr.trim().split('/');
  const prefix = prefixStr === undefined ? 32 : Number(prefixStr);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const start = (ipv4ToUint(ipPart) & mask) >>> 0;
  const size = 2 ** (32 - prefix);
  const end = start + size - 1;
  return { start, end };
}

function rangeToCidrs(start: number, end: number): string[] {
  const out: string[] = [];
  let cur = start;
  while (cur <= end) {
    let maxShift = 0;
    while (maxShift < 32) {
      const step = 2 ** (maxShift + 1);
      if (cur % step !== 0 || cur + step - 1 > end) break;
      maxShift += 1;
    }
    const prefix = 32 - maxShift;
    out.push(`${uintToIpv4(cur >>> 0)}/${prefix}`);
    cur += 2 ** maxShift;
  }
  return out;
}

/**
 * Computes exact IPv4 AllowedIPs CIDR prefixes when subtracting excluded IPv4 CIDRs
 * from base AllowedIPs (preserving valid IPv6 entries unchanged).
 */
export function subtractExcludedIpv4Cidrs(baseCidrs: string[], excludedCidrs: string[]): string[] {
  const v6Entries = baseCidrs.filter((c) => isValidCidr(c).family === 6);
  let ranges = baseCidrs
    .map(parseIpv4Range)
    .filter((r): r is { start: number; end: number } => Boolean(r));

  for (const ex of excludedCidrs) {
    const exRange = parseIpv4Range(ex);
    if (!exRange) continue;
    const nextRanges: Array<{ start: number; end: number }> = [];
    for (const r of ranges) {
      if (exRange.end < r.start || exRange.start > r.end) {
        nextRanges.push(r);
      } else {
        if (exRange.start > r.start) {
          nextRanges.push({ start: r.start, end: exRange.start - 1 });
        }
        if (exRange.end < r.end) {
          nextRanges.push({ start: exRange.end + 1, end: r.end });
        }
      }
    }
    ranges = nextRanges;
  }

  const ipv4Out = ranges.flatMap((r) => rangeToCidrs(r.start, r.end));
  return [...ipv4Out, ...v6Entries];
}
