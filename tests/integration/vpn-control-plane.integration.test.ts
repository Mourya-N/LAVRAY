import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createBackendContainer } from '../../src/backend/container';
import { createCloudApiRouter } from '../../src/backend/api/router';
import { loadBackendConfig } from '../../src/backend/config';
import { generateWireGuardKeyPair } from '@main/vpn/wireguard-config';

describe('LAVRAY Cloud Backend VPN Control Plane Integration', () => {
  let server: http.Server;
  let baseUrl = '';
  let accessToken = '';
  let secondUserToken = '';

  const nodeKp = generateWireGuardKeyPair();
  const entryKp = generateWireGuardKeyPair();
  const exitKp = generateWireGuardKeyPair();

  beforeAll(async () => {
    const config = loadBackendConfig({
      NODE_ENV: 'test',
      LAVRAY_JWT_SECRET: 'test-jwt-secret-for-vpn-integration-suite-32bytes',
      LAVRAY_VPN_SERVERS_JSON: JSON.stringify([
        {
          id: 'de-fra-01',
          name: 'Frankfurt Edge #1',
          country: 'Germany',
          countryCode: 'DE',
          city: 'Frankfurt',
          endpointHost: '198.51.100.77',
          endpointPort: 51820,
          publicKey: nodeKp.publicKey,
          tunnelCidrV4: '10.66.0.0/29',
          dnsServers: ['10.66.0.1'],
          allowedIps: ['0.0.0.0/0'],
          mtu: 1420,
          maxPeers: 2
        },
        {
          id: 'ch-zrh-entry',
          name: 'Zurich Entry',
          country: 'Switzerland',
          countryCode: 'CH',
          city: 'Zurich',
          endpointHost: '198.51.100.78',
          endpointPort: 51820,
          publicKey: entryKp.publicKey,
          tunnelCidrV4: '10.67.0.0/29',
          dnsServers: ['9.9.9.9'],
          allowedIps: ['0.0.0.0/0'],
          mtu: 1380,
          maxPeers: 5,
          multiHopRole: 'entry',
          multiHopPairedExitId: 'se-sto-exit'
        },
        {
          id: 'se-sto-exit',
          name: 'Stockholm Exit',
          country: 'Sweden',
          countryCode: 'SE',
          city: 'Stockholm',
          endpointHost: '198.51.100.79',
          endpointPort: 51820,
          publicKey: exitKp.publicKey,
          tunnelCidrV4: '10.68.0.0/29',
          dnsServers: ['9.9.9.9'],
          allowedIps: ['0.0.0.0/0'],
          mtu: 1380,
          maxPeers: 5,
          multiHopRole: 'exit'
        }
      ]),
      LAVRAY_VPN_DEDICATED_IPS_JSON: JSON.stringify([
        {
          id: 'dip-de-01',
          serverId: 'de-fra-01',
          country: 'Germany',
          city: 'Frankfurt',
          ipAddress: '10.66.0.6'
        },
        {
          id: 'dip-orphan-01',
          serverId: 'nonexistent-server',
          country: 'Unknown',
          city: 'Nowhere',
          ipAddress: '10.99.0.5'
        }
      ])
    });
    const { services } = await createBackendContainer({ config });
    const handler = createCloudApiRouter(services);
    server = http.createServer((req, res) => {
      void handler(req, res);
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Invalid server address');
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // Register test account for authenticated device registration
    const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'vpn-tester@lavray.test',
        password: 'StrongPassword123!',
        deviceId: 'dev-primary'
      })
    });
    const regBody = (await regRes.json()) as { accessToken: string };
    accessToken = regBody.accessToken;

    const regRes2 = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'vpn-tester-2@lavray.test',
        password: 'StrongPassword123!',
        deviceId: 'dev-other'
      })
    });
    const regBody2 = (await regRes2.json()) as { accessToken: string };
    secondUserToken = regBody2.accessToken;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('lists configured servers without exposing server private keys and reports multi-hop readiness', async () => {
    const res = await fetch(`${baseUrl}/api/v1/vpn/servers`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      configured: boolean;
      supportsMultiHop: boolean;
      servers: Array<Record<string, unknown>>;
    };
    expect(body.configured).toBe(true);
    expect(body.supportsMultiHop).toBe(true);
    expect(body.servers).toHaveLength(3);
    expect(body.servers[0].publicKey).toBe(nodeKp.publicKey);
    expect(body.servers[0].privateKey).toBeUndefined();
    expect(body.servers.find((s) => s.id === 'ch-zrh-entry')?.multiHopRole).toBe('entry');
  });

  it('rejects unauthenticated or invalid public key device registration', async () => {
    const unauth = await fetch(`${baseUrl}/api/v1/vpn/devices/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: 'dev-1', serverId: 'de-fra-01', publicKey: nodeKp.publicKey })
    });
    expect(unauth.status).toBe(401);

    const badKey = await fetch(`${baseUrl}/api/v1/vpn/devices/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        deviceId: 'dev-1',
        serverId: 'de-fra-01',
        publicKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='
      })
    });
    expect(badKey.status).toBe(400);
  });

  it('allocates distinct client tunnel IPs per device and supports revocation', async () => {
    const dev1Kp = generateWireGuardKeyPair();
    const dev2Kp = generateWireGuardKeyPair();

    const r1 = await fetch(`${baseUrl}/api/v1/vpn/devices/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ deviceId: 'dev-1', serverId: 'de-fra-01', publicKey: dev1Kp.publicKey })
    });
    expect(r1.status).toBe(201);
    const b1 = (await r1.json()) as { registration: { assignedIpV4: string } };
    expect(b1.registration.assignedIpV4).toBe('10.66.0.2/32');

    const r2 = await fetch(`${baseUrl}/api/v1/vpn/devices/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ deviceId: 'dev-2', serverId: 'de-fra-01', publicKey: dev2Kp.publicKey })
    });
    expect(r2.status).toBe(201);
    const b2 = (await r2.json()) as { registration: { assignedIpV4: string } };
    expect(b2.registration.assignedIpV4).toBe('10.66.0.3/32');

    const revokeRes = await fetch(`${baseUrl}/api/v1/vpn/devices/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ deviceId: 'dev-1', serverId: 'de-fra-01' })
    });
    expect(revokeRes.status).toBe(200);
    const revokeBody = (await revokeRes.json()) as { revokedCount: number };
    expect(revokeBody.revokedCount).toBe(1);

    // Verify activePeers decremented after revocation
    const afterRevokeServers = await (await fetch(`${baseUrl}/api/v1/vpn/servers`)).json() as {
      servers: Array<{ id: string; activePeers: number }>;
    };
    expect(afterRevokeServers.servers.find((s) => s.id === 'de-fra-01')?.activePeers).toBe(1);
  });

  it('enforces Dedicated IP claim, ownership isolation, and release lifecycle', async () => {
    const list1 = await fetch(`${baseUrl}/api/v1/vpn/dedicated-ips`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    expect(list1.status).toBe(200);
    const body1 = (await list1.json()) as { configured: boolean; items: Array<{ id: string; available: boolean }> };
    expect(body1.configured).toBe(true);
    expect(body1.items[0].available).toBe(true);

    // Claim by user 1
    const claimRes = await fetch(`${baseUrl}/api/v1/vpn/dedicated-ips/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ dedicatedIpId: 'dip-de-01', deviceId: 'dev-1' })
    });
    expect(claimRes.status).toBe(200);
    const claimBody = (await claimRes.json()) as { item: { available: boolean; ipAddress: string } };
    expect(claimBody.item.available).toBe(false);
    expect(claimBody.item.ipAddress).toBe('10.66.0.6');

    // Second user must NOT be able to release user 1's dedicated IP
    const hijackRelease = await fetch(`${baseUrl}/api/v1/vpn/dedicated-ips/release`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secondUserToken}` },
      body: JSON.stringify({ dedicatedIpId: 'dip-de-01' })
    });
    expect(hijackRelease.status).toBe(400);

    // Owner releases cleanly -> becomes available again
    const releaseRes = await fetch(`${baseUrl}/api/v1/vpn/dedicated-ips/release`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ dedicatedIpId: 'dip-de-01' })
    });
    expect(releaseRes.status).toBe(200);
    const releaseBody = (await releaseRes.json()) as { item: { available: boolean } };
    expect(releaseBody.item.available).toBe(true);

    // Claiming a dedicated IP tied to a nonexistent server must fail cleanly (400)
    const orphanRes = await fetch(`${baseUrl}/api/v1/vpn/dedicated-ips/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ dedicatedIpId: 'dip-orphan-01', deviceId: 'dev-1' })
    });
    expect(orphanRes.status).toBe(400);
  });

  it('allocates distinct IPs without collisions under concurrent multi-device registration', async () => {
    const kps = [generateWireGuardKeyPair(), generateWireGuardKeyPair(), generateWireGuardKeyPair()];
    const results = await Promise.all([
      fetch(`${baseUrl}/api/v1/vpn/devices/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ deviceId: 'race-dev-1', serverId: 'ch-zrh-entry', publicKey: kps[0].publicKey })
      }),
      fetch(`${baseUrl}/api/v1/vpn/devices/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ deviceId: 'race-dev-2', serverId: 'ch-zrh-entry', publicKey: kps[1].publicKey })
      }),
      fetch(`${baseUrl}/api/v1/vpn/devices/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ deviceId: 'race-dev-3', serverId: 'ch-zrh-entry', publicKey: kps[2].publicKey })
      })
    ]);
    for (const r of results) expect(r.status).toBe(201);
    const payloads = (await Promise.all(results.map((r) => r.json()))) as Array<{
      registration: { assignedIpV4: string };
    }>;
    const allocatedIps = payloads.map((p) => p.registration.assignedIpV4);
    expect(new Set(allocatedIps).size).toBe(3);
  });
});
