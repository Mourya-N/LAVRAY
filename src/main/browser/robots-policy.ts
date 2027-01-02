/**
 * LAVRAY Robots Policy — RFC 9309-aligned robots.txt parser and TTL cache.
 * Supports User-agent grouping, Allow/Disallow longest-match precedence,
 * wildcard (*) and end-of-path ($) anchors.
 * Note: Crawl-delay is parsed as a widely used compatibility extension
 * (it is not a normative RFC 9309 directive).
 */

export interface RobotsRule {
  allow: boolean;
  pattern: string;
  regex: RegExp;
}

export interface ParsedRobotsPolicy {
  rules: RobotsRule[];
  crawlDelayMs?: number;
}

function escapeRegexLiteral(s: string): string {
  return s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

function compileRobotsPattern(pattern: string): RegExp {
  const anchoredEnd = pattern.endsWith('$');
  const raw = anchoredEnd ? pattern.slice(0, -1) : pattern;
  const escaped = raw.split('*').map(escapeRegexLiteral).join('.*');
  return new RegExp(`^${escaped}${anchoredEnd ? '$' : ''}`);
}

export function parseRobotsTxt(robotsText: string, userAgent = 'LAVRAY'): ParsedRobotsPolicy {
  const ua = userAgent.toLowerCase();
  const lines = robotsText.split(/\r?\n/);

  interface Group {
    agents: string[];
    rules: RobotsRule[];
    crawlDelayMs?: number;
  }

  const groups: Group[] = [];
  let current: Group | null = null;
  let sawRuleInGroup = false;

  for (const rawLine of lines) {
    const hashIdx = rawLine.indexOf('#');
    const clean = (hashIdx >= 0 ? rawLine.slice(0, hashIdx) : rawLine).trim();
    if (!clean) continue;
    const colonIdx = clean.indexOf(':');
    if (colonIdx <= 0) continue;

    const field = clean.slice(0, colonIdx).trim().toLowerCase();
    const value = clean.slice(colonIdx + 1).trim();

    if (field === 'user-agent') {
      if (!current || sawRuleInGroup) {
        current = { agents: [], rules: [] };
        groups.push(current);
        sawRuleInGroup = false;
      }
      if (value) current.agents.push(value.toLowerCase());
      continue;
    }

    if (!current) continue;

    if (field === 'allow' || field === 'disallow') {
      sawRuleInGroup = true;
      if (!value) continue; // empty Disallow means allow all
      current.rules.push({
        allow: field === 'allow',
        pattern: value,
        regex: compileRobotsPattern(value)
      });
    } else if (field === 'crawl-delay') {
      sawRuleInGroup = true;
      const secs = Number(value);
      if (Number.isFinite(secs) && secs >= 0 && secs <= 300) {
        current.crawlDelayMs = Math.round(secs * 1000);
      }
    }
  }

  // Prefer most-specific matching User-agent group; fall back to wildcard '*' group.
  let bestGroup: Group | null = null;
  let bestScore = -1;
  for (const g of groups) {
    for (const agent of g.agents) {
      if (agent === '*') {
        if (bestScore < 0) {
          bestScore = 0;
          bestGroup = g;
        }
      } else if (ua.includes(agent) && agent.length > bestScore) {
        bestScore = agent.length;
        bestGroup = g;
      }
    }
  }

  if (!bestGroup) {
    return { rules: [] };
  }
  return { rules: bestGroup.rules, crawlDelayMs: bestGroup.crawlDelayMs };
}

export function isPathAllowed(policy: ParsedRobotsPolicy, pathAndSearch: string): boolean {
  let matchedRule: RobotsRule | null = null;
  let longest = -1;
  for (const rule of policy.rules) {
    if (!rule.regex.test(pathAndSearch)) continue;
    const len = rule.pattern.length;
    if (len > longest || (len === longest && rule.allow)) {
      longest = len;
      matchedRule = rule;
    }
  }
  return matchedRule ? matchedRule.allow : true;
}

interface CachedRobotsEntry {
  policy: ParsedRobotsPolicy;
  expiresAt: number;
}

export class RobotsPolicyCache {
  private readonly cache = new Map<string, CachedRobotsEntry>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(opts?: { ttlMs?: number; maxEntries?: number }) {
    this.ttlMs = opts?.ttlMs ?? 15 * 60 * 1000;
    this.maxEntries = opts?.maxEntries ?? 128;
  }

  set(origin: string, robotsText: string, userAgent = 'LAVRAY'): ParsedRobotsPolicy {
    const policy = parseRobotsTxt(robotsText, userAgent);
    if (this.cache.size >= this.maxEntries) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(origin, { policy, expiresAt: Date.now() + this.ttlMs });
    return policy;
  }

  get(origin: string): ParsedRobotsPolicy | null {
    const entry = this.cache.get(origin);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.cache.delete(origin);
      return null;
    }
    return entry.policy;
  }

  clear(): void {
    this.cache.clear();
  }
}
