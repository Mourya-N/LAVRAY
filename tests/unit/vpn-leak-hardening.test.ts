import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LavrayDatabase } from '@main/db/database';
import { PlatformRepository } from '@main/db/repositories/platform-repo';
import { AuditLogger } from '@main/security/audit-logger';
import { SecretVault } from '@main/security/secrets';
import { VpnLeakShield } from '@main/vpn/leak-shield';
import type { VpnProviderAdapter } from '@main/vpn/provider';
import { VpnService } from '@main/vpn/vpn-service';
import { generateWireGuardKeyPair } from '@main/vpn/wireguard-config';
import { DEFAULT_VPN_SETTINGS } from '@shared/types';

function makeEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-vpn-hardening-'));
  const db = new LavrayDatabase(':memory:');
  const platformRepo = new PlatformRepository(db.db);
  const vault = new SecretVault(dir);
  const auditLogger = new AuditLogger(platformRepo);
  const leakShield = new VpnLeakShield();
  return { dir, db, platformRepo, vault, auditLogger, leakShield };
}

function makeFakeAdapter(routeVerifiedRef: { value: boolean }): VpnProviderAdapter {
  return {
    id: 'test_wg_route',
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
      supportsNetworkTrustDetection: true,
      supportsMultiHop: false,
      supportsDedicatedIp: false,
      summaryReason: null
    }),
    connect: async (srv) => ({
      context: {
        serverId: srv.id,
        protocol: 'wireguard',
        interfaceName: 'lavraywg0',
        runtimeInterfaceName: 'utun9',
        routedInterface: 'utun9',
        routeVerified: routeVerifiedRef.value,
        configPath: null,
        endpointHost: srv.endpointHost,
        endpointPort: srv.endpointPort
      },
      routedInterface: 'utun9',
      routeVerified: routeVerifiedRef.value,
      assignedTunnelIpV4: '10.66.0.10',
      assignedTunnelIpV6: null,
      lastHandshakeAt: Date.now(),
      bytesRx: 256,
      bytesTx: 512
    }),
    disconnect: async () => {},
    pollHealth: async () => ({
      alive: true,
      interfaceName: 'utun9',
      assignedTunnelIpV4: '10.66.0.10',
      assignedTunnelIpV6: null,
      routedInterface: routeVerifiedRef.value ? 'utun9' : 'en0',
      routeVerified: routeVerifiedRef.value,
      lastHandshakeAt: Date.now(),
      bytesRx: 512,
      bytesTx: 1024
    }),
    probeLatency: async () => 18
  };
}

describe('VPN Leak Hardening & Kill Switch Regression Suite', () => {
  it('orders macOS PF anchor rules to allow tunnel first and block RFC1918 DNS/DoT leaks on LAN', () => {
    const shield = new VpnLeakShield();
    const rules = shield.generateMacOsPfAnchorRules('198.51.100.25', 51820, 'utun5', false);
    const lines = rules.split('\n');

    const tunnelAllowIdx = lines.indexOf('pass quick on utun5 all');
    const dnsBlockIdx = lines.findIndex((l) => l.includes('block drop out quick proto { tcp, udp }') && l.includes('port { 53, 853 }'));
    const lanPassIdx = lines.indexOf('pass quick from any to 10.0.0.0/8');
    const v6BlockIdx = lines.indexOf('block drop out quick inet6 all');
    const defaultBlockIdx = lines.indexOf('block drop out all');

    expect(tunnelAllowIdx).toBeGreaterThan(0);
    expect(dnsBlockIdx).toBeGreaterThan(tunnelAllowIdx);
    expect(lanPassIdx).toBeGreaterThan(dnsBlockIdx);
    expect(v6BlockIdx).toBeGreaterThan(tunnelAllowIdx);
    expect(defaultBlockIdx).toBeGreaterThan(lanPassIdx);

    // When tunnel carries IPv6, inet6 should NOT be unconditionally dropped
    const v6Rules = shield.generateMacOsPfAnchorRules('198.51.100.25', 51820, 'utun5', true);
    expect(v6Rules).not.toContain('block drop out quick inet6 all');
  });

  it('blocks browser HTTP/WS requests to allowedEndpointHost when Kill Switch is armed while allowing loopback & cloud control', async () => {
    const shield = new VpnLeakShield();
    await shield.updatePolicy({
      settings: DEFAULT_VPN_SETTINGS,
      tunnelState: 'error',
      tunnelHasIpv6: false,
      allowedEndpointHost: '198.51.100.42',
      allowedCloudHost: '127.0.0.1',
      trafficBlocked: true,
      blockReason: 'Tunnel dropped'
    });

    // Security regression: endpoint host must NOT be exempted for browser HTTP/WS traffic
    expect(shield.shouldBlockRequest('https://198.51.100.42/').block).toBe(true);
    expect(shield.shouldBlockRequest('wss://198.51.100.42/ws').block).toBe(true);
    expect(shield.shouldBlockRequest('https://example.com/').block).toBe(true);
    expect(shield.shouldBlockRequest('http://[2606:4700:4700::1111]/').block).toBe(true);

    // Loopback remains reachable for local UI / backend
    expect(shield.shouldBlockRequest('http://127.0.0.1:48080/health').block).toBe(false);
    expect(shield.shouldBlockRequest('http://localhost:3000/').block).toBe(false);
    expect(shield.shouldBlockRequest('http://[::1]:8080/').block).toBe(false);
  });

  it('blocks unrouted IPv6 literals and IPv6-mapped IPv4 literals while connected without IPv6 tunnel', async () => {
    const shield = new VpnLeakShield();
    await shield.updatePolicy({
      settings: { ...DEFAULT_VPN_SETTINGS, ipv6Mode: 'block_unrouted' },
      tunnelState: 'connected',
      tunnelHasIpv6: false,
      trafficBlocked: false,
      blockReason: null
    });

    expect(shield.shouldBlockRequest('https://[2606:4700:4700::1111]/').block).toBe(true);
    expect(shield.shouldBlockRequest('http://[::ffff:198.51.100.1]/').block).toBe(true);
    expect(shield.shouldBlockRequest('https://example.com/').block).toBe(false);
    expect(shield.getHostResolverState().secureDnsMode).toBe('secure');
  });

  it('transitions HostResolver DoH cleanly across disconnected, connected, and Kill Switch states', async () => {
    const shield = new VpnLeakShield();
    await shield.updatePolicy({
      settings: { ...DEFAULT_VPN_SETTINGS, dnsMode: 'tunnel_and_doh' },
      tunnelState: 'disconnected',
      tunnelHasIpv6: false,
      trafficBlocked: false,
      blockReason: null
    });
    expect(shield.getHostResolverState().secureDnsMode).toBe('automatic');

    await shield.updatePolicy({
      settings: { ...DEFAULT_VPN_SETTINGS, dnsMode: 'tunnel_and_doh' },
      tunnelState: 'connected',
      tunnelHasIpv6: false,
      trafficBlocked: false,
      blockReason: null
    });
    expect(shield.getHostResolverState().secureDnsMode).toBe('secure');

    await shield.updatePolicy({
      settings: { ...DEFAULT_VPN_SETTINGS, dnsMode: 'tunnel_and_doh' },
      tunnelState: 'error',
      tunnelHasIpv6: false,
      trafficBlocked: true,
      blockReason: 'Kill Switch engaged'
    });
    expect(shield.getHostResolverState().secureDnsMode).toBe('off');
    expect(shield.getHostResolverState().secureDnsServers).toEqual([]);
  });

  it('engages Kill Switch when a full-tunnel interface loses its default route (route hijack / roam)', async () => {
    const env = makeEnv();
    const routeRef = { value: true };
    try {
      const svc = new VpnService({
        platformRepo: env.platformRepo,
        vault: env.vault,
        auditLogger: env.auditLogger,
        leakShield: env.leakShield,
        runtimeDir: path.join(env.dir, 'rt'),
        wireguardAdapter: makeFakeAdapter(routeRef),
        egressIpFetcher: async () => '198.51.100.77'
      });
      await svc.init();
      const cKp = generateWireGuardKeyPair();
      const sKp = generateWireGuardKeyPair();
      const srv = await svc.importWireGuardConfig(
        `[Interface]\nPrivateKey = ${cKp.privateKey}\nAddress = 10.66.0.10/32\nDNS = 1.1.1.1\n\n[Peer]\nPublicKey = ${sKp.publicKey}\nEndpoint = 198.51.100.77:51820\nAllowedIPs = 0.0.0.0/0`,
        { name: 'Full Tunnel CH', country: 'Switzerland', countryCode: 'CH', city: 'Zurich' }
      );
      const connected = await svc.connect({ serverId: srv.id });
      expect(connected.state).toBe('connected');
      expect(connected.trafficBlocked).toBe(false);

      // Simulate default route hijacked back to en0 while utun9 stays alive
      routeRef.value = false;
      await svc.pollTunnelHealth();
      const afterRouteLoss = svc.getStatus();
      expect(afterRouteLoss.trafficBlocked).toBe(true);
      expect(afterRouteLoss.state === 'reconnecting' || afterRouteLoss.state === 'error').toBe(true);
      expect(afterRouteLoss.lastError).toMatch(/default route/i);

      await svc.dispose();
    } finally {
      env.db.close();
      fs.rmSync(env.dir, { recursive: true, force: true });
    }
  });

  it('does NOT falsely trigger Kill Switch on split-tunnel profile when default route stays on physical NIC', async () => {
    const env = makeEnv();
    const routeRef = { value: false };
    try {
      const svc = new VpnService({
        platformRepo: env.platformRepo,
        vault: env.vault,
        auditLogger: env.auditLogger,
        leakShield: env.leakShield,
        runtimeDir: path.join(env.dir, 'rt'),
        wireguardAdapter: makeFakeAdapter(routeRef),
        egressIpFetcher: async () => null
      });
      await svc.init();
      const cKp = generateWireGuardKeyPair();
      const sKp = generateWireGuardKeyPair();
      const srv = await svc.importWireGuardConfig(
        `[Interface]\nPrivateKey = ${cKp.privateKey}\nAddress = 10.66.0.10/32\n\n[Peer]\nPublicKey = ${sKp.publicKey}\nEndpoint = 198.51.100.77:51820\nAllowedIPs = 10.66.0.0/24`,
        { name: 'Split Tunnel Office', country: 'Germany', countryCode: 'DE', city: 'Berlin' }
      );
      const connected = await svc.connect({ serverId: srv.id });
      expect(connected.state).toBe('connected');

      await svc.pollTunnelHealth();
      const status = svc.getStatus();
      expect(status.state).toBe('connected');
      expect(status.trafficBlocked).toBe(false);

      await svc.dispose();
    } finally {
      env.db.close();
      fs.rmSync(env.dir, { recursive: true, force: true });
    }
  });

  it('maintains fail-closed crash recovery lockdown across fresh VpnService restart', async () => {
    const env = makeEnv();
    try {
      env.platformRepo.setSetting('vpn.settings', {
        ...DEFAULT_VPN_SETTINGS,
        killSwitchEnabled: true,
        lastKillSwitchRecoveryPending: true
      });
      const svc = new VpnService({
        platformRepo: env.platformRepo,
        vault: env.vault,
        auditLogger: env.auditLogger,
        leakShield: env.leakShield,
        runtimeDir: path.join(env.dir, 'rt')
      });
      const afterRestart = await svc.init();
      expect(afterRestart.trafficBlocked).toBe(true);
      expect(afterRestart.state).toBe('error');
      expect(afterRestart.errorCode).toBe('CRASH_RECOVERY_LOCKED');
      expect(env.leakShield.shouldBlockRequest('https://example.com/').block).toBe(true);

      const recovered = await svc.recoverNetwork();
      expect(recovered.trafficBlocked).toBe(false);
      expect(env.leakShield.shouldBlockRequest('https://example.com/').block).toBe(false);

      await svc.dispose();
    } finally {
      env.db.close();
      fs.rmSync(env.dir, { recursive: true, force: true });
    }
  });
});
