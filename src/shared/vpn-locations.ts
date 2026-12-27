import type { VpnServerProfile, VpnServerSource } from './vpn-types';

const INVALID_COUNTRY_CODES = new Set(['XX', 'ZZ', 'UN', 'NA', '00']);
const UNKNOWN_COUNTRY_LABELS = new Set(['', 'unknown', 'unverified', 'custom', 'n/a', 'none']);

export interface VpnLocationGroup {
  key: string;
  country: string;
  countryCode: string | null;
  flag: string;
  isVerifiedCountry: boolean;
  servers: VpnServerProfile[];
  availableCount: number;
  totalCount: number;
  hasAvailable: boolean;
  hasMultipleServers: boolean;
  lowestLatencyMs: number | null;
  hasFavorite: boolean;
  lastUsedAt: number | null;
  sources: VpnServerSource[];
}

export interface GroupVpnLocationsOptions {
  searchQuery?: string;
  tab?: 'all' | 'favorites' | 'recent';
  nowMs?: number;
}

export function isValidIsoCountryCode(code?: string | null): boolean {
  if (!code || typeof code !== 'string') return false;
  const normalized = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(normalized)) return false;
  return !INVALID_COUNTRY_CODES.has(normalized);
}

/**
 * Converts a strict 2-letter ISO-3166-1 alpha-2 country code into its Unicode flag emoji.
 * Never infers a country from hostnames or IP addresses.
 */
export function countryCodeToFlag(code?: string | null): string {
  if (!isValidIsoCountryCode(code)) return '';
  const normalized = code!.trim().toUpperCase();
  const base = 0x1f1e6;
  return String.fromCodePoint(
    base + (normalized.charCodeAt(0) - 65),
    base + (normalized.charCodeAt(1) - 65)
  );
}

export function isVerifiedLocationMetadata(profile: VpnServerProfile): boolean {
  if (!isValidIsoCountryCode(profile.countryCode)) return false;
  const label = (profile.country || '').trim().toLowerCase();
  return !UNKNOWN_COUNTRY_LABELS.has(label);
}

export function isProfileExpired(profile: VpnServerProfile, nowMs = Date.now()): boolean {
  return typeof profile.expiresAt === 'number' && profile.expiresAt <= nowMs;
}

export function isProfileConnectable(profile: VpnServerProfile, nowMs = Date.now()): boolean {
  return Boolean(profile.available) && !isProfileExpired(profile, nowMs);
}

export function getDisplayLocationLabel(profile: VpnServerProfile): string {
  if (isVerifiedLocationMetadata(profile)) {
    return profile.city?.trim() ? `${profile.city.trim()} · ${profile.name}` : profile.name;
  }
  return profile.name;
}

export function getDisplayCountryLabel(profile: VpnServerProfile): string {
  if (isVerifiedLocationMetadata(profile)) {
    return profile.country.trim();
  }
  return profile.name;
}

/**
 * Provider-independent grouping of genuine VPN profiles into selectable country/location groups.
 *
 * Rules:
 * - Never invents servers, countries, latencies, or availability.
 * - Never guesses a country from endpoint hostnames or IP addresses.
 * - Profiles without verified ISO country metadata are listed individually by their configured name.
 */
export function groupProfilesByCountry(
  profiles: VpnServerProfile[],
  options: GroupVpnLocationsOptions = {}
): VpnLocationGroup[] {
  const nowMs = options.nowMs ?? Date.now();
  const tab = options.tab ?? 'all';
  const query = (options.searchQuery ?? '').trim().toLowerCase();

  let working = profiles;
  if (tab === 'favorites') {
    working = working.filter((p) => p.favorite);
  } else if (tab === 'recent') {
    working = working.filter((p) => typeof p.lastUsedAt === 'number' && p.lastUsedAt > 0);
  }

  if (query) {
    working = working.filter((p) => {
      const hay = [
        p.name,
        p.country,
        p.countryCode,
        p.city,
        p.endpointHost
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(query);
    });
  }

  const buckets = new Map<string, VpnServerProfile[]>();
  for (const profile of working) {
    const verified = isVerifiedLocationMetadata(profile);
    const key = verified
      ? `country:${profile.countryCode.trim().toUpperCase()}`
      : `profile:${profile.id}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.push(profile);
    } else {
      buckets.set(key, [profile]);
    }
  }

  const groups: VpnLocationGroup[] = [];
  for (const [key, list] of buckets.entries()) {
    const sortedServers = [...list].sort((a, b) => {
      const aConn = isProfileConnectable(a, nowMs) ? 0 : 1;
      const bConn = isProfileConnectable(b, nowMs) ? 0 : 1;
      if (aConn !== bConn) return aConn - bConn;
      const aLat = typeof a.latencyMs === 'number' ? a.latencyMs : Number.POSITIVE_INFINITY;
      const bLat = typeof b.latencyMs === 'number' ? b.latencyMs : Number.POSITIVE_INFINITY;
      if (aLat !== bLat) return aLat - bLat;
      return (a.city || a.name).localeCompare(b.city || b.name);
    });

    const first = sortedServers[0];
    const verified = isVerifiedLocationMetadata(first);
    const countryCode = verified ? first.countryCode.trim().toUpperCase() : null;
    const connectable = sortedServers.filter((p) => isProfileConnectable(p, nowMs));
    const latencies = connectable
      .map((p) => p.latencyMs)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0);
    const lastUsedValues = sortedServers
      .map((p) => p.lastUsedAt)
      .filter((v): v is number => typeof v === 'number' && v > 0);
    const sources = Array.from(new Set(sortedServers.map((p) => p.source)));

    groups.push({
      key,
      country: verified ? first.country.trim() : first.name,
      countryCode,
      flag: countryCode ? countryCodeToFlag(countryCode) : '',
      isVerifiedCountry: verified,
      servers: sortedServers,
      availableCount: connectable.length,
      totalCount: sortedServers.length,
      hasAvailable: connectable.length > 0,
      hasMultipleServers: sortedServers.length > 1,
      lowestLatencyMs: latencies.length > 0 ? Math.min(...latencies) : null,
      hasFavorite: sortedServers.some((p) => p.favorite),
      lastUsedAt: lastUsedValues.length > 0 ? Math.max(...lastUsedValues) : null,
      sources
    });
  }

  if (tab === 'recent') {
    return groups.sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0));
  }

  return groups.sort((a, b) => {
    if (a.hasAvailable !== b.hasAvailable) return a.hasAvailable ? -1 : 1;
    if (a.isVerifiedCountry !== b.isVerifiedCountry) return a.isVerifiedCountry ? -1 : 1;
    return a.country.localeCompare(b.country);
  });
}

export function resolveSelectedProfile(
  profiles: VpnServerProfile[],
  preferredServerId: string | null | undefined,
  activeServerId: string | null | undefined,
  nowMs = Date.now()
): VpnServerProfile | null {
  if (activeServerId) {
    const active = profiles.find((p) => p.id === activeServerId);
    if (active) return active;
  }
  if (preferredServerId) {
    const preferred = profiles.find((p) => p.id === preferredServerId);
    if (preferred) return preferred;
  }
  const firstConnectable = profiles.find((p) => isProfileConnectable(p, nowMs));
  return firstConnectable ?? profiles[0] ?? null;
}

export function findGroupKeyForProfile(
  groups: VpnLocationGroup[],
  serverId: string | null | undefined
): string | null {
  if (!serverId) return null;
  const match = groups.find((g) => g.servers.some((s) => s.id === serverId));
  return match ? match.key : null;
}
