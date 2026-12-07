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

  const nodeKp = generateWireGuardKeyPair();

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
          maxPeers: 10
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
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('lists configured servers without exposing server private keys', async () => {
    const res = await fetch(`${baseUrl}/api/v1/vpn/servers`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { configured: boolean; servers: Array<Record<string, unknown>> };
    expect(body.configured).toBe(true);
    expect(body.servers).toHaveLength(1);
    expect(body.servers[0].publicKey).toBe(nodeKp.publicKey);
    expect(body.servers[0].privateKey).toBeUndefined();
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
  });
});
