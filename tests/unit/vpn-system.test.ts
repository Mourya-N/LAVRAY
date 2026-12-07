import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { LavrayDatabase } from '@main/db/database';
import { PlatformRepository } from '@main/db/repositories/platform-repo';
import { AuditLogger } from '@main/security/audit-logger';
import { SecretVault, redactObjectSecrets, redactSecrets } from '@main/security/secrets';
import { VpnLeakShield } from '@main/vpn/leak-shield';
import { parseScutilNcList, parseScutilNcStatus } from '@main/vpn/macos-ne-adapter';
import { VpnAdapterError, type VpnProviderAdapter } from '@main/vpn/provider';
import { VpnService } from '@main/vpn/vpn-service';
import {
  deriveWireGuardPublicKey,
  generateWireGuardKeyPair,
  isValidWireGuardKey,
  parseWireGuardConfig,
  renderCanonicalWireGuardConfig
} from '@main/vpn/wireguard-config';
import {
  VpnConnectSchema,
  VpnImportWireGuardSchema,
  VpnSettingsPatchSchema
} from '@shared/ipc-channels';

function makeEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-vpn-test-'));
  const db = new LavrayDatabase(':memory:');
  const platformRepo = new PlatformRepository(db.db);
  const vault = new SecretVault(dir);
  const auditLogger = new AuditLogger(platformRepo);
  const leakShield = new VpnLeakShield();
  return { dir, db, platformRepo, vault, auditLogger, leakShield };
}

describe('WireGuard Config Parser, Crypto & Security Hardening', () => {
  it('generates valid Curve25519 keypairs and derives matching public key', () => {
    const kp = generateWireGuardKeyPair();
    expect(isValidWireGuardKey(kp.privateKey)).toBe(true);
    expect(isValidWireGuardKey(kp.publicKey)).toBe(true);
    expect(deriveWireGuardPublicKey(kp.privateKey)).toBe(kp.publicKey);
  });

  it('parses valid WireGuard .conf and renders canonical hook-free config', () => {
    const clientKp = generateWireGuardKeyPair();
    const serverKp = generateWireGuardKeyPair();
    const raw = `
      [Interface]
      PrivateKey = ${clientKp.privateKey}
      Address = 10.66.0.2/32, fd66::2/128
      DNS = 1.1.1.1, 9.9.9.9
      MTU = 1420

      [Peer]
      PublicKey = ${serverKp.publicKey}
      Endpoint = vpn.example.com:51820
      AllowedIPs = 0.0.0.0/0, ::/0
      PersistentKeepalive = 25
    `;
    const parsed = parseWireGuardConfig(raw);
    expect(parsed.tunnelAddressV4).toBe('10.66.0.2/32');
    expect(parsed.tunnelAddressV6).toBe('fd66::2/128');
    expect(parsed.peer.endpointHost).toBe('vpn.example.com');
    expect(parsed.peer.endpointPort).toBe(51820);
    expect(parsed.routesAllIpv4).toBe(true);
    expect(parsed.routesAllIpv6).toBe(true);

    const rendered = renderCanonicalWireGuardConfig({
      privateKey: parsed.interface.privateKey,
      addresses: parsed.interface.addresses,
      dnsServers: parsed.interface.dnsServers,
      mtu: parsed.interface.mtu,
      peerPublicKey: parsed.peer.publicKey,
      endpointHost: parsed.peer.endpointHost,
      endpointPort: parsed.peer.endpointPort,
      allowedIps: parsed.peer.allowedIps,
      persistentKeepalive: parsed.peer.persistentKeepalive
    });
    expect(rendered).toContain(`PrivateKey = ${clientKp.privateKey}`);
    expect(rendered).toContain('Endpoint = vpn.example.com:51820');
  });

  it('rejects PostUp/PreUp/PostDown shell injection hooks and malformed keys/endpoints', () => {
    const kp1 = generateWireGuardKeyPair();
    const kp2 = generateWireGuardKeyPair();

    const withPostUp = `
      [Interface]
      PrivateKey = ${kp1.privateKey}
      Address = 10.66.0.2/32
      PostUp = touch /tmp/pwned
      [Peer]
      PublicKey = ${kp2.publicKey}
      Endpoint = 1.2.3.4:51820
      AllowedIPs = 0.0.0.0/0
    `;
    expect(() => parseWireGuardConfig(withPostUp)).toThrow(/blocked for security/i);

    const withZeroKey = `
      [Interface]
      PrivateKey = AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=
      Address = 10.66.0.2/32
      [Peer]
      PublicKey = ${kp2.publicKey}
      Endpoint = 1.2.3.4:51820
      AllowedIPs = 0.0.0.0/0
    `;
    expect(() => parseWireGuardConfig(withZeroKey)).toThrow(/PrivateKey/i);

    const withBadEndpoint = `
      [Interface]
      PrivateKey = ${kp1.privateKey}
      Address = 10.66.0.2/32
      [Peer]
      PublicKey = ${kp2.publicKey}
      Endpoint = 1.2.3.4;rm -rf /:51820
      AllowedIPs = 0.0.0.0/0
    `;
    expect(() => parseWireGuardConfig(withBadEndpoint)).toThrow(/Endpoint/i);
  });

  it('redacts WireGuard private keys from logs and diagnostic strings', () => {
    const kp = generateWireGuardKeyPair();
    const msg = `PrivateKey = ${kp.privateKey}\nPresharedKey = ${kp.publicKey}`;
    const redacted = redactSecrets(msg);
    expect(redacted).not.toContain(kp.privateKey);
    expect(redacted).not.toContain(kp.publicKey);

    const obj = redactObjectSecrets({ privateKey: kp.privateKey, presharedKey: kp.publicKey, name: 'ok' });
    expect(obj.privateKey).toBe('[REDACTED]');
    expect(obj.presharedKey).toBe('[REDACTED]');
    expect(obj.name).toBe('ok');
  });
});

describe('macOS scutil Parser & PF Rules', () => {
  it('parses scutil --nc list and status accurately', () => {
    const listOut = `* (Connected)      A1B2C3D4-1111-2222-3333-444455556666 IPSec              "Corporate VPN"\n* (Disconnected)   B1B2C3D4-1111-2222-3333-444455556667 com.wireguard.macos "WireGuard Home"`;
    const parsed = parseScutilNcList(listOut);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual({ status: 'Connected', type: 'IPSec', name: 'Corporate VPN' });
    expect(parsed[1]).toEqual({ status: 'Disconnected', type: 'com.wireguard.macos', name: 'WireGuard Home' });

    const statusOut = `Connected\n  Extended Status : {\n    IPv4 : {\n      InterfaceName : utun7\n    }\n    VPN : {\n      ServerAddress : 198.51.100.10\n      BytesIn : 12345\n      BytesOut : 6789\n    }\n  }`;
    const st = parseScutilNcStatus(statusOut);
    expect(st.connected).toBe(true);
    expect(st.interfaceName).toBe('utun7');
    expect(st.serverAddress).toBe('198.51.100.10');
    expect(st.bytesIn).toBe(12345);
    expect(st.bytesOut).toBe(6789);
  });

  it('builds safe macOS PF kill switch anchor rules', () => {
    const shield = new VpnLeakShield();
    const rules = shield.generateMacOsPfAnchorRules('198.51.100.25', 51820, 'utun5');
    expect(rules).toContain('pass quick on lo0 all');
    expect(rules).toContain('pass out quick proto udp to 198.51.100.25 port 51820');
    expect(rules).toContain('pass quick on utun5 all');
    expect(rules).toContain('block drop out all');
  });
});

describe('VpnService Connection Lifecycle, SecretVault & LeakShield', () => {
  it('never fakes connected state when zero servers exist and persists encrypted keys safely', async () => {
    const env = makeEnv();
    try {
      const svc = new VpnService({
        platformRepo: env.platformRepo,
        vault: env.vault,
        auditLogger: env.auditLogger,
        leakShield: env.leakShield,
        runtimeDir: path.join(env.dir, 'vpn-rt')
      });
      await svc.init();
      const res = await svc.connect();
      expect(res.state).toBe('configuration_required');
      expect(res.errorCode).toBe('NO_SERVERS_CONFIGURED');

      const clientKp = generateWireGuardKeyPair();
      const serverKp = generateWireGuardKeyPair();
      const imported = await svc.importWireGuardConfig(
        `[Interface]\nPrivateKey = ${clientKp.privateKey}\nAddress = 10.66.0.5/32\nDNS = 1.1.1.1\n\n[Peer]\nPublicKey = ${serverKp.publicKey}\nEndpoint = 203.0.113.9:51820\nAllowedIPs = 0.0.0.0/0`,
        { name: 'Zurich Node', country: 'Switzerland', countryCode: 'CH', city: 'Zurich' }
      );

      // Private key must never appear in profile or settings JSON in SQLite
      expect((imported as unknown as Record<string, unknown>).privateKey).toBeUndefined();
      const rawSetting = env.platformRepo.getSetting('vpn.servers', []);
      expect(JSON.stringify(rawSetting)).not.toContain(clientKp.privateKey);
      expect(env.vault.getVpnProfileSecrets(imported.id)?.privateKey).toBe(clientKp.privateKey);
      await svc.dispose();
    } finally {
      env.db.close();
      fs.rmSync(env.dir, { recursive: true, force: true });
    }
  });

  it('connects verified tunnel, engages Kill Switch on unexpected drop, reconnects cleanly, and restores network on disconnect', async () => {
    const env = makeEnv();
    let healthAlive = true;
    const closedSocketsCount = vi.fn();
    const webContentsPolicies: string[] = [];

    env.leakShield.bindRuntime({
      app: { isReady: () => false } as unknown as Electron.App,
      sessions: [
        {
          closeAllConnections: async () => {
            closedSocketsCount();
          }
        } as unknown as Electron.Session
      ],
      getWebContentsList: () => [
        {
          isDestroyed: () => false,
          setWebRTCIPHandlingPolicy: (p: string) => {
            webContentsPolicies.push(p);
          }
        } as unknown as Electron.WebContents
      ]
    });

    const mockAdapter: VpnProviderAdapter = {
      id: 'test_wg',
      protocol: 'wireguard',
      detectCapabilities: async () => ({
        platform: 'darwin',
        arch: 'arm64',
        wireguardCliAvailable: true,
        wgBinaryPath: '/opt/homebrew/bin/wg',
        wgQuickBinaryPath: '/opt/homebrew/bin/wg-quick',
        wireguardGoBinaryPath: '/opt/homebrew/bin/wireguard-go',
        macosScutilAvailable: true,
        macosPfctlAvailable: true,
        macosSystemServices: [],
        supportsSystemTunnel: true,
        supportsSystemKillSwitch: true,
        supportsBrowserKillSwitch: true,
        supportsDoH: true,
        supportsWebRtcLeakShield: true,
        summaryReason: null
      }),
      connect: async (srv, secrets) => {
        assert.ok(secrets?.privateKey);
        healthAlive = true;
        return {
          context: {
            serverId: srv.id,
            protocol: 'wireguard',
            interfaceName: 'lavraywg0',
            runtimeInterfaceName: 'utun9',
            configPath: null,
            endpointHost: srv.endpointHost,
            endpointPort: srv.endpointPort
          },
          assignedTunnelIpV4: '10.66.0.8',
          assignedTunnelIpV6: null,
          lastHandshakeAt: Date.now(),
          bytesRx: 1024,
          bytesTx: 2048
        };
      },
      disconnect: async () => {},
      pollHealth: async () =>
        healthAlive
          ? {
              alive: true,
              interfaceName: 'utun9',
              assignedTunnelIpV4: '10.66.0.8',
              assignedTunnelIpV6: null,
              lastHandshakeAt: Date.now(),
              bytesRx: 4096,
              bytesTx: 8192
            }
          : {
              alive: false,
              interfaceName: null,
              assignedTunnelIpV4: null,
              assignedTunnelIpV6: null,
              lastHandshakeAt: null,
              bytesRx: null,
              bytesTx: null,
              error: 'utun9 interface vanished'
            },
      probeLatency: async () => 18
    };

    try {
      const svc = new VpnService({
        platformRepo: env.platformRepo,
        vault: env.vault,
        auditLogger: env.auditLogger,
        leakShield: env.leakShield,
        runtimeDir: path.join(env.dir, 'vpn-rt'),
        wireguardAdapter: mockAdapter,
        egressIpFetcher: async () => '198.51.100.44'
      });

      await svc.init();
      const kp1 = generateWireGuardKeyPair();
      const kp2 = generateWireGuardKeyPair();
      const srv = await svc.importWireGuardConfig(
        `[Interface]\nPrivateKey = ${kp1.privateKey}\nAddress = 10.66.0.8/32\nDNS = 1.1.1.1\n\n[Peer]\nPublicKey = ${kp2.publicKey}\nEndpoint = 198.51.100.44:51820\nAllowedIPs = 0.0.0.0/0`,
        { name: 'Amsterdam #1', country: 'Netherlands', countryCode: 'NL', city: 'Amsterdam' }
      );

      const connected = await svc.connect({ serverId: srv.id });
      expect(connected.state).toBe('connected');
      expect(connected.publicEgressIp).toBe('198.51.100.44');
      expect(connected.assignedTunnelIpV4).toBe('10.66.0.8');
      expect(connected.interfaceName).toBe('utun9');
      expect(connected.trafficBlocked).toBe(false);
      expect(webContentsPolicies.at(-1)).toBe('disable_non_proxied_udp');

      // Direct literal IPv6 blocked while connected to IPv4-only tunnel
      expect(env.leakShield.shouldBlockRequest('http://[2001:4860:4860::8888]/').block).toBe(true);
      expect(env.leakShield.shouldBlockRequest('https://example.com').block).toBe(false);

      // Simulate unexpected tunnel failure -> Kill Switch MUST immediately engage!
      await svc.updateSettings({ autoReconnect: false, killSwitchEnabled: true });
      healthAlive = false;
      await svc.pollTunnelHealth();

      const afterDrop = svc.getStatus();
      expect(afterDrop.state).toBe('error');
      expect(afterDrop.trafficBlocked).toBe(true);
      expect(afterDrop.protectionScope).toBe('browser_guard_only');
      expect(closedSocketsCount).toHaveBeenCalled();

      // Outbound web requests must now fail closed, while local HAYA / lavray:// remain allowed
      expect(env.leakShield.shouldBlockRequest('https://example.com').block).toBe(true);
      expect(env.leakShield.shouldBlockRequest('wss://leak.example.org').block).toBe(true);
      expect(env.leakShield.shouldBlockRequest('http://127.0.0.1:11434/v1/models').block).toBe(false);
      expect(env.leakShield.shouldBlockRequest('lavray://newtab').block).toBe(false);

      // Leak audit reports tunnel fail & kill switch guard active
      const audit = await svc.runLeakAudit(true);
      expect(audit.tunnelVerified).toBe(false);
      expect(audit.checks.find((c) => c.id === 'egress')?.status).toBe('blocked');

      // Recover network / disconnect restores connectivity cleanly
      const recovered = await svc.recoverNetwork();
      expect(recovered.trafficBlocked).toBe(false);
      expect(env.leakShield.shouldBlockRequest('https://example.com').block).toBe(false);
      await svc.dispose();
    } finally {
      env.db.close();
      fs.rmSync(env.dir, { recursive: true, force: true });
    }
  });

  it('classifies OS permission denial into permission_required', async () => {
    const env = makeEnv();
    const deniedAdapter: VpnProviderAdapter = {
      id: 'denied',
      protocol: 'wireguard',
      detectCapabilities: async () => ({
        platform: 'darwin',
        arch: 'arm64',
        wireguardCliAvailable: true,
        wgBinaryPath: '/usr/local/bin/wg',
        wgQuickBinaryPath: '/usr/local/bin/wg-quick',
        wireguardGoBinaryPath: '/usr/local/bin/wireguard-go',
        macosScutilAvailable: true,
        macosPfctlAvailable: true,
        macosSystemServices: [],
        supportsSystemTunnel: true,
        supportsSystemKillSwitch: true,
        supportsBrowserKillSwitch: true,
        supportsDoH: true,
        supportsWebRtcLeakShield: true,
        summaryReason: null
      }),
      connect: async () => {
        throw new VpnAdapterError('User canceled authorization', 'PERMISSION_DENIED');
      },
      disconnect: async () => {},
      pollHealth: async () => ({
        alive: false,
        interfaceName: null,
        assignedTunnelIpV4: null,
        assignedTunnelIpV6: null,
        lastHandshakeAt: null,
        bytesRx: null,
        bytesTx: null
      }),
      probeLatency: async () => null
    };

    try {
      const svc = new VpnService({
        platformRepo: env.platformRepo,
        vault: env.vault,
        auditLogger: env.auditLogger,
        leakShield: env.leakShield,
        runtimeDir: path.join(env.dir, 'vpn-rt'),
        wireguardAdapter: deniedAdapter
      });
      await svc.init();
      const kp1 = generateWireGuardKeyPair();
      const kp2 = generateWireGuardKeyPair();
      const srv = await svc.importWireGuardConfig(
        `[Interface]\nPrivateKey = ${kp1.privateKey}\nAddress = 10.66.0.9/32\n\n[Peer]\nPublicKey = ${kp2.publicKey}\nEndpoint = 198.51.100.50:51820\nAllowedIPs = 0.0.0.0/0`
      );
      const st = await svc.connect({ serverId: srv.id });
      expect(st.state).toBe('permission_required');
      expect(st.errorCode).toBe('PERMISSION_DENIED');
      await svc.dispose();
    } finally {
      env.db.close();
      fs.rmSync(env.dir, { recursive: true, force: true });
    }
  });

  it('validates IPC schemas strictly against invalid DoH URLs and empty configs', () => {
    expect(VpnSettingsPatchSchema.safeParse({ dohTemplateUrl: 'http://insecure.dns/dns-query' }).success).toBe(false);
    expect(VpnSettingsPatchSchema.safeParse({ dohTemplateUrl: 'https://dns.quad9.net/dns-query' }).success).toBe(true);
    expect(VpnImportWireGuardSchema.safeParse({ configText: 'bad' }).success).toBe(false);
    expect(VpnConnectSchema.safeParse({ serverId: '' }).success).toBe(false);
  });
});
