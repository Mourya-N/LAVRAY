import { describe, expect, it } from 'vitest';
import type { VpnServerProfile } from '@shared/vpn-types';
import {
  countryCodeToFlag,
  findGroupKeyForProfile,
  getDisplayCountryLabel,
  getDisplayLocationLabel,
  groupProfilesByCountry,
  isProfileConnectable,
  isValidIsoCountryCode,
  isVerifiedLocationMetadata,
  resolveSelectedProfile
} from '@shared/vpn-locations';

function makeProfile(overrides: Partial<VpnServerProfile> = {}): VpnServerProfile {
  return {
    id: overrides.id ?? 'srv-1',
    name: overrides.name ?? 'Test Node',
    country: overrides.country ?? 'Switzerland',
    countryCode: overrides.countryCode ?? 'CH',
    city: overrides.city ?? 'Zurich',
    protocol: overrides.protocol ?? 'wireguard',
    source: overrides.source ?? 'imported_conf',
    endpointHost: overrides.endpointHost ?? '198.51.100.10',
    endpointPort: overrides.endpointPort ?? 51820,
    dnsServers: overrides.dnsServers ?? ['1.1.1.1'],
    allowedIps: overrides.allowedIps ?? ['0.0.0.0/0'],
    available: overrides.available ?? true,
    latencyMs: overrides.latencyMs ?? null,
    favorite: overrides.favorite ?? false,
    ...overrides
  };
}

describe('VPN Country & Location Abstraction (provider-independent)', () => {
  it('converts only strict 2-letter ISO codes to flag emoji and rejects placeholders', () => {
    expect(isValidIsoCountryCode('CH')).toBe(true);
    expect(isValidIsoCountryCode('de')).toBe(true);
    expect(isValidIsoCountryCode('XX')).toBe(false);
    expect(isValidIsoCountryCode('ZZ')).toBe(false);
    expect(isValidIsoCountryCode('UN')).toBe(false);
    expect(isValidIsoCountryCode('USA')).toBe(false);
    expect(isValidIsoCountryCode('')).toBe(false);
    expect(isValidIsoCountryCode(null)).toBe(false);

    expect(countryCodeToFlag('CH')).toBe('🇨🇭');
    expect(countryCodeToFlag('de')).toBe('🇩🇪');
    expect(countryCodeToFlag('XX')).toBe('');
    expect(countryCodeToFlag('12')).toBe('');
  });

  it('never infers country metadata from hostname or endpoint IP', () => {
    const unverified = makeProfile({
      id: 'u1',
      name: 'Office Home WG',
      country: 'Unknown',
      countryCode: 'XX',
      city: '',
      endpointHost: 'ch-zurich-01.example.com'
    });
    expect(isVerifiedLocationMetadata(unverified)).toBe(false);
    expect(getDisplayCountryLabel(unverified)).toBe('Office Home WG');
    expect(getDisplayLocationLabel(unverified)).toBe('Office Home WG');

    const groups = groupProfilesByCountry([unverified]);
    expect(groups).toHaveLength(1);
    expect(groups[0].isVerifiedCountry).toBe(false);
    expect(groups[0].flag).toBe('');
    expect(groups[0].country).toBe('Office Home WG');
    expect(groups[0].countryCode).toBeNull();
  });

  it('returns empty list when no VPN profiles are configured', () => {
    expect(groupProfilesByCountry([])).toEqual([]);
  });

  it('groups single and multi-server verified countries alphabetically without fake latencies', () => {
    const nowMs = 1_700_000_000_000;
    const profiles = [
      makeProfile({ id: 'us-ny', name: 'NY-1', country: 'United States', countryCode: 'US', city: 'New York', latencyMs: 110 }),
      makeProfile({ id: 'us-sf', name: 'SF-1', country: 'United States', countryCode: 'US', city: 'San Francisco', latencyMs: 42 }),
      makeProfile({ id: 'de-1', name: 'Frankfurt-1', country: 'Germany', countryCode: 'DE', city: 'Frankfurt', latencyMs: null }),
      makeProfile({ id: 'ch-expired', name: 'Expired CH', country: 'Switzerland', countryCode: 'CH', city: 'Geneva', available: true, expiresAt: nowMs - 1000 }),
      makeProfile({ id: 'jp-down', name: 'Tokyo-1', country: 'Japan', countryCode: 'JP', city: 'Tokyo', available: false })
    ];

    const groups = groupProfilesByCountry(profiles, { nowMs });
    // Available verified countries alphabetically first (Germany, United States), then unavailable (Japan, Switzerland)
    expect(groups.map((g) => g.country)).toEqual([
      'Germany',
      'United States',
      'Japan',
      'Switzerland'
    ]);

    const de = groups[0];
    expect(de.hasMultipleServers).toBe(false);
    expect(de.availableCount).toBe(1);
    expect(de.lowestLatencyMs).toBeNull(); // never fabricates latency

    const us = groups[1];
    expect(us.hasMultipleServers).toBe(true);
    expect(us.availableCount).toBe(2);
    expect(us.lowestLatencyMs).toBe(42);
    expect(us.servers.map((s) => s.id)).toEqual(['us-sf', 'us-ny']);

    const ch = groups[3];
    expect(ch.hasAvailable).toBe(false);
    expect(ch.availableCount).toBe(0);
    expect(isProfileConnectable(profiles[3], nowMs)).toBe(false);
  });

  it('supports search, favorites, and recent filtering accurately', () => {
    const profiles = [
      makeProfile({ id: 'de-1', name: 'FRA-Core', country: 'Germany', countryCode: 'DE', city: 'Frankfurt', favorite: true, lastUsedAt: 200 }),
      makeProfile({ id: 'ch-1', name: 'ZRH-Core', country: 'Switzerland', countryCode: 'CH', city: 'Zurich', favorite: false, lastUsedAt: 500 }),
      makeProfile({ id: 'sg-1', name: 'SIN-Core', country: 'Singapore', countryCode: 'SG', city: 'Singapore', favorite: false, lastUsedAt: null })
    ];

    expect(groupProfilesByCountry(profiles, { searchQuery: 'zurich' }).map((g) => g.country)).toEqual(['Switzerland']);
    expect(groupProfilesByCountry(profiles, { searchQuery: 'de' }).map((g) => g.country)).toEqual(['Germany']);
    expect(groupProfilesByCountry(profiles, { tab: 'favorites' }).map((g) => g.country)).toEqual(['Germany']);
    expect(groupProfilesByCountry(profiles, { tab: 'recent' }).map((g) => g.country)).toEqual(['Switzerland', 'Germany']);
  });

  it('resolves active/preferred/connectable profile and maps back to group key', () => {
    const p1 = makeProfile({ id: 'p1', country: 'Germany', countryCode: 'DE', available: false });
    const p2 = makeProfile({ id: 'p2', country: 'Switzerland', countryCode: 'CH', available: true });
    const p3 = makeProfile({ id: 'p3', country: 'Switzerland', countryCode: 'CH', city: 'Basel', available: true });

    expect(resolveSelectedProfile([p1, p2, p3], null, 'p1')?.id).toBe('p1');
    expect(resolveSelectedProfile([p1, p2, p3], 'p3', null)?.id).toBe('p3');
    expect(resolveSelectedProfile([p1, p2, p3], null, null)?.id).toBe('p2');

    const groups = groupProfilesByCountry([p1, p2, p3]);
    expect(findGroupKeyForProfile(groups, 'p3')).toBe('country:CH');
    expect(findGroupKeyForProfile(groups, 'missing')).toBeNull();
  });
});
