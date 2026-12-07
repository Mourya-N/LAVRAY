import { randomUUID } from 'node:crypto';
import net from 'node:net';
import type { VpnCloudDeviceRegistration, VpnCloudServerRecord } from '@shared/types';
import type { CloudRepository } from '../../db/repository';

function isValidWireGuardPublicKey(key: string): boolean {
  const trimmed = key.trim();
  if (!/^[A-Za-z0-9+/]{42,43}=$/.test(trimmed)) return false;
  const buf = Buffer.from(trimmed, 'base64');
  return buf.length === 32 && buf.some((b) => b !== 0);
}

function ipToInt(ip: string): number {
  const parts = ip.split('.').map(Number);
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function intToIp(num: number): string {
  return [(num >>> 24) & 255, (num >>> 16) & 255, (num >>> 8) & 255, num & 255].join('.');
}

function allocateNextIpv4(subnetCidr: string, usedIps: Set<string>): string | null {
  const [baseIp, prefixStr] = subnetCidr.split('/');
  if (net.isIPv4(baseIp || '') === false) return null;
  const prefix = Number(prefixStr || '24');
  if (!Number.isInteger(prefix) || prefix < 16 || prefix > 30) return null;

  const hostBits = 32 - prefix;
  const mask = (~((1 << hostBits) - 1)) >>> 0;
  const network = (ipToInt(baseIp) & mask) >>> 0;
  const broadcast = (network | ((1 << hostBits) - 1)) >>> 0;

  // .1 is reserved for the WireGuard server gateway interface; allocate .2 .. broadcast-1
  for (let candidate = network + 2; candidate < broadcast; candidate += 1) {
    const cidr = `${intToIp(candidate)}/32`;
    if (!usedIps.has(cidr) && !usedIps.has(intToIp(candidate))) {
      return cidr;
    }
  }
  return null;
}

export class VpnValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VpnValidationError';
  }
}

export class VpnControlPlaneService {
  private readonly maxDevicesPerUserPerServer = 5;

  constructor(private readonly repo: CloudRepository) {}

  public async bootstrapFromEnv(serversJson?: string | null): Promise<void> {
    if (!serversJson?.trim()) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(serversJson);
    } catch {
      return;
    }
    if (!Array.isArray(parsed)) return;

    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const s = item as Partial<VpnCloudServerRecord>;
      if (
        !s.id ||
        !s.name ||
        !s.endpointHost ||
        !s.endpointPort ||
        !s.publicKey ||
        !isValidWireGuardPublicKey(s.publicKey)
      ) {
        continue;
      }
      await this.repo.upsertVpnServer({
        id: String(s.id),
        name: String(s.name),
        country: String(s.country || 'Self-Hosted'),
        countryCode: String(s.countryCode || 'SH').slice(0, 4).toUpperCase(),
        city: String(s.city || s.endpointHost),
        endpointHost: String(s.endpointHost),
        endpointPort: Number(s.endpointPort),
        publicKey: s.publicKey.trim(),
        tunnelCidrV4: String(s.tunnelCidrV4 || '10.66.0.0/24'),
        tunnelCidrV6: s.tunnelCidrV6 ? String(s.tunnelCidrV6) : null,
        dnsServers: Array.isArray(s.dnsServers) && s.dnsServers.length > 0 ? s.dnsServers : ['1.1.1.1'],
        allowedIps:
          Array.isArray(s.allowedIps) && s.allowedIps.length > 0 ? s.allowedIps : ['0.0.0.0/0', '::/0'],
        mtu: Number(s.mtu || 1420),
        maxPeers: Number(s.maxPeers || 250),
        activePeers: Number(s.activePeers || 0),
        healthy: s.healthy !== false,
        lastHealthCheckAt: Date.now()
      });
    }
  }

  public async listServers(): Promise<{ configured: boolean; servers: VpnCloudServerRecord[] }> {
    const servers = await this.repo.listVpnServers();
    return {
      configured: servers.length > 0,
      servers
    };
  }

  public async registerDevice(params: {
    userId: string;
    deviceId: string;
    serverId: string;
    publicKey: string;
  }): Promise<VpnCloudDeviceRegistration> {
    if (!isValidWireGuardPublicKey(params.publicKey)) {
      throw new VpnValidationError('Invalid WireGuard Curve25519 public key');
    }

    const servers = await this.repo.listVpnServers();
    const server = servers.find((s) => s.id === params.serverId);
    if (!server) {
      throw new VpnValidationError('VPN server node not found');
    }
    if (!server.healthy) {
      throw new VpnValidationError('Selected VPN server node is currently unhealthy');
    }

    const existingRegs = await this.repo.listVpnRegistrationsForServer(server.id);
    const activeRegs = existingRegs.filter((r) => !r.revokedAt);

    // Reuse existing active allocation if the same user+device+server re-registers (key rotation safe)
    const ownExisting = activeRegs.find(
      (r) => r.userId === params.userId && r.deviceId === params.deviceId
    );
    const now = Date.now();
    if (ownExisting) {
      return this.repo.saveVpnRegistration({
        ...ownExisting,
        publicKey: params.publicKey.trim(),
        updatedAt: now
      });
    }

    const userDevicesOnServer = activeRegs.filter((r) => r.userId === params.userId).length;
    if (userDevicesOnServer >= this.maxDevicesPerUserPerServer) {
      throw new Error(
        `Device limit reached (${this.maxDevicesPerUserPerServer} active devices per server). Revoke an unused device first.`
      );
    }

    if (activeRegs.length >= server.maxPeers) {
      throw new Error('Selected VPN server node has reached maximum peer capacity');
    }

    const usedIps = new Set(activeRegs.map((r) => r.assignedIpV4));
    const allocatedIp = allocateNextIpv4(server.tunnelCidrV4, usedIps);
    if (!allocatedIp) {
      throw new Error('VPN server IPv4 subnet exhausted');
    }

    const record: VpnCloudDeviceRegistration = {
      id: randomUUID(),
      userId: params.userId,
      deviceId: params.deviceId,
      serverId: server.id,
      publicKey: params.publicKey.trim(),
      assignedIpV4: allocatedIp,
      assignedIpV6: null,
      dnsServers: server.dnsServers,
      allowedIps: server.allowedIps,
      endpointHost: server.endpointHost,
      endpointPort: server.endpointPort,
      serverPublicKey: server.publicKey,
      mtu: server.mtu,
      revokedAt: null,
      createdAt: now,
      updatedAt: now
    };

    const saved = await this.repo.saveVpnRegistration(record);
    await this.repo.upsertVpnServer({
      ...server,
      activePeers: activeRegs.length + 1,
      lastHealthCheckAt: now
    });
    return saved;
  }

  public async listUserDevices(userId: string): Promise<VpnCloudDeviceRegistration[]> {
    return this.repo.listVpnRegistrationsForUser(userId);
  }

  public async revokeDevice(params: {
    userId: string;
    deviceId: string;
    serverId?: string;
  }): Promise<{ revokedCount: number }> {
    const count = await this.repo.revokeVpnRegistration(
      params.userId,
      params.deviceId,
      params.serverId ?? null,
      Date.now()
    );
    return { revokedCount: count };
  }
}
