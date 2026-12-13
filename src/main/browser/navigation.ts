import type { OmniboxSuggestion, SearchEngineId } from '@shared/types';
import type { BrowserRepository } from '@main/db/repositories/browser-repo';

export type { OmniboxSuggestion };

export interface SearchEngineDefinition {
  id: SearchEngineId;
  name: string;
  searchUrlTemplate: string;
}

export const SEARCH_ENGINES: Record<SearchEngineId, SearchEngineDefinition> = {
  lavray: {
    id: 'lavray',
    name: 'LAVRAY Search',
    searchUrlTemplate: 'lavray://search?q={query}'
  },
  google: {
    id: 'google',
    name: 'Google',
    searchUrlTemplate: 'https://www.google.com/search?q={query}'
  },
  duckduckgo: {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    searchUrlTemplate: 'https://duckduckgo.com/?q={query}'
  },
  bing: {
    id: 'bing',
    name: 'Bing',
    searchUrlTemplate: 'https://www.bing.com/search?q={query}'
  },
  brave: {
    id: 'brave',
    name: 'Brave Search',
    searchUrlTemplate: 'https://search.brave.com/search?q={query}'
  },
  startpage: {
    id: 'startpage',
    name: 'Startpage',
    searchUrlTemplate: 'https://www.startpage.com/do/search?q={query}'
  }
};

export function resolveNavigationInput(input: string, searchEngine: SearchEngineId = 'lavray'): string {
  const trimmed = input.trim();
  if (!trimmed) return 'about:blank';

  if (trimmed === 'about:blank' || trimmed.startsWith('lavray://')) {
    return trimmed;
  }

  // Explicit scheme (including safe view-source: wrapping http/https/file)
  if (/^view-source:(https?|file):\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^(https?|file|data):\/\//i.test(trimmed)) {
    return trimmed;
  }

  // Localhost or IP address with optional port
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/.*)?$/i.test(trimmed)) {
    return `http://${trimmed}`;
  }

  // Hostname/domain heuristic (no spaces, contains dot with valid TLD >= 2 chars)
  if (!/\s/.test(trimmed) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/.*)?$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }

  const engine = SEARCH_ENGINES[searchEngine] ?? SEARCH_ENGINES.lavray;
  return engine.searchUrlTemplate.replace('{query}', encodeURIComponent(trimmed));
}

export function getSecurityState(url: string): 'secure' | 'insecure' | 'internal' | 'unknown' {
  if (!url || url === 'about:blank' || url.startsWith('lavray://')) return 'internal';
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:') return 'secure';
    if (parsed.protocol === 'http:') {
      if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        return 'secure';
      }
      return 'insecure';
    }
    if (parsed.protocol === 'file:' || parsed.protocol === 'data:') return 'internal';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

export interface OmniboxSuggestionOptions {
  scope?: string;
  includeLocalInSuggestions?: boolean;
  syncHistoryEnabled?: boolean;
  syncBookmarksEnabled?: boolean;
}

function scoreMatch(text: string, qLower: string): number {
  const lower = text.toLowerCase();
  if (lower === qLower) return 100;
  if (lower.startsWith(qLower)) return 65;
  const idx = lower.indexOf(qLower);
  if (idx === -1) return 0;
  return Math.max(15, 45 - Math.min(idx, 30));
}

export function getOmniboxSuggestions(
  repo: BrowserRepository,
  query: string,
  searchEngine: SearchEngineId = 'lavray',
  options?: OmniboxSuggestionOptions
): OmniboxSuggestion[] {
  const q = query.trim();
  if (!q) return [];
  const qLower = q.toLowerCase();
  const activeScope = options?.scope || 'local';
  const isAccount = activeScope.startsWith('account:');
  const scopesToQuery =
    isAccount && options?.includeLocalInSuggestions ? [activeScope, 'local'] : [activeScope];

  interface RankedCandidate {
    item: OmniboxSuggestion;
    score: number;
  }

  const ranked: RankedCandidate[] = [];
  const seenUrls = new Set<string>();
  const seenQueries = new Set<string>();

  for (const scope of scopesToQuery) {
    const scopeWeight = scope === activeScope ? 1.0 : 0.72;
    const sourceScope: 'local' | 'account' = scope.startsWith('account:') ? 'account' : 'local';

    const { bookmarks } = repo.listBookmarks(q, scope);
    for (const bm of bookmarks.slice(0, 8)) {
      if (seenUrls.has(bm.url)) continue;
      seenUrls.add(bm.url);
      const titleScore = scoreMatch(bm.title, qLower);
      const urlScore = scoreMatch(bm.url.replace(/^https?:\/\//, ''), qLower);
      const score = (Math.max(titleScore, urlScore) + 35) * scopeWeight;
      ranked.push({
        score,
        item: {
          type: 'bookmark',
          title: bm.title,
          url: bm.url,
          subtitle: sourceScope === 'account' ? 'Account Bookmark' : 'Bookmark',
          sourceScope
        }
      });
    }

    const history = repo.searchHistory(q, 14, undefined, scope);
    for (const h of history) {
      if (seenUrls.has(h.url)) continue;
      seenUrls.add(h.url);
      const titleScore = scoreMatch(h.title, qLower);
      const domainScore = scoreMatch(h.domain || h.url.replace(/^https?:\/\//, ''), qLower);
      const freqBoost = Math.min(30, Math.log2(Math.max(1, h.visitCount) + 1) * 8);
      const ageHours = Math.max(0, (Date.now() - h.lastVisitedAt) / 3_600_000);
      const recencyBoost = Math.max(0, 22 - Math.min(22, Math.log2(ageHours + 1) * 3.5));
      const score = (Math.max(titleScore, domainScore) + freqBoost + recencyBoost) * scopeWeight;
      ranked.push({
        score,
        item: {
          type: 'history',
          title: h.title,
          url: h.url,
          subtitle: `Visited ${h.visitCount}x`,
          sourceScope
        }
      });
    }

    const searches = repo.listSearchHistory(q, 6, scope);
    for (const s of searches) {
      const normalized = s.query.trim().toLowerCase();
      if (!normalized || seenQueries.has(normalized)) continue;
      seenQueries.add(normalized);
      const targetUrl = resolveNavigationInput(s.query, searchEngine);
      const score = (scoreMatch(s.query, qLower) + 12) * scopeWeight;
      ranked.push({
        score,
        item: {
          type: 'search_history',
          title: s.query,
          url: targetUrl,
          subtitle: sourceScope === 'account' ? 'Account Search' : 'Recent Search',
          sourceScope
        }
      });
    }
  }

  ranked.sort((a, b) => b.score - a.score);
  const results: OmniboxSuggestion[] = ranked.map((r) => r.item).slice(0, 7);

  const resolved = resolveNavigationInput(q, searchEngine);
  if (resolved.startsWith('lavray://search')) {
    results.push({ type: 'search', title: `Search LAVRAY for "${q}"`, url: resolved, subtitle: 'LAVRAY Search' });
  } else if (resolved.startsWith('http://') || resolved.startsWith('https://')) {
    if (!/\s/.test(q) && q.includes('.')) {
      results.unshift({ type: 'url', title: resolved, url: resolved, subtitle: 'Go to URL' });
    } else {
      const engineName = SEARCH_ENGINES[searchEngine]?.name ?? 'Search';
      results.push({ type: 'search', title: `Search ${engineName} for "${q}"`, url: resolved });
    }
  }

  return results.slice(0, 8);
}
