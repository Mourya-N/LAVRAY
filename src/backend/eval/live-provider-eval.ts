import fs from 'node:fs';
import path from 'node:path';
import {
  ArxivSearchAdapter,
  CrossrefSearchAdapter,
  EuropePmcSearchAdapter,
  OpenAlexSearchAdapter
} from '../modules/search/scholarly-providers';
import type { RawSearchCandidate, SearchProvider } from '../modules/search/provider';
import { QueryUnderstandingEngine } from '../modules/search/query-understanding';
import { SearchRankingPipeline } from '../modules/search/ranking';

export interface ProviderEvalStats {
  providerId: string;
  queriesRun: number;
  queriesWithResults: number;
  totalResults: number;
  avgLatencyMs: number;
  errorCount: number;
  errors: string[];
  doiRate: number;
  abstractRate: number;
  authorRate: number;
  yearRate: number;
  openAccessRate: number;
}

export interface LiveProviderEvalReport {
  mode: 'live' | 'cached';
  retrievedAt: string;
  queries: string[];
  providers: ProviderEvalStats[];
  mergedTotalBeforeDedup: number;
  mergedAfterDedup: number;
  duplicatesRemoved: number;
  cachedSnapshotPath?: string;
}

const LIVE_QUERIES = [
  'retrieval augmented generation',
  'reciprocal rank fusion information retrieval',
  'vitamin D cardiovascular disease randomized trial',
  'AlphaFold protein structure prediction'
];

export async function runLiveScholarlyProviderEval(options?: {
  saveCachePath?: string;
  timeoutMs?: number;
}): Promise<LiveProviderEvalReport> {
  const providers: SearchProvider[] = [
    new OpenAlexSearchAdapter(),
    new ArxivSearchAdapter(),
    new CrossrefSearchAdapter(),
    new EuropePmcSearchAdapter()
  ];

  const statsMap = new Map<
    string,
    {
      queriesRun: number;
      queriesWithResults: number;
      latencies: number[];
      errors: string[];
      candidates: RawSearchCandidate[];
    }
  >();

  for (const p of providers) {
    statsMap.set(p.id, { queriesRun: 0, queriesWithResults: 0, latencies: [], errors: [], candidates: [] });
  }

  const perQueryCandidates: Record<string, RawSearchCandidate[]> = {};

  for (const query of LIVE_QUERIES) {
    perQueryCandidates[query] = [];
    await Promise.all(
      providers.map(async (p) => {
        const st = statsMap.get(p.id)!;
        st.queriesRun += 1;
        const started = Date.now();
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), options?.timeoutMs ?? 8000);
        try {
          const hits = await p.search({ query, mode: 'research', limit: 5, signal: ctrl.signal });
          st.latencies.push(Date.now() - started);
          if (hits.length > 0) st.queriesWithResults += 1;
          st.candidates.push(...hits);
          perQueryCandidates[query].push(...hits);
        } catch (err) {
          st.latencies.push(Date.now() - started);
          st.errors.push(err instanceof Error ? err.message : String(err));
        } finally {
          clearTimeout(timer);
        }
      })
    );
  }

  const providerStats: ProviderEvalStats[] = providers.map((p) => {
    const st = statsMap.get(p.id)!;
    const total = st.candidates.length;
    const rate = (pred: (c: RawSearchCandidate) => boolean) =>
      total > 0 ? Number((st.candidates.filter(pred).length / total).toFixed(3)) : 0;
    const avgLatency =
      st.latencies.length > 0
        ? Math.round(st.latencies.reduce((a, b) => a + b, 0) / st.latencies.length)
        : 0;

    return {
      providerId: p.id,
      queriesRun: st.queriesRun,
      queriesWithResults: st.queriesWithResults,
      totalResults: total,
      avgLatencyMs: avgLatency,
      errorCount: st.errors.length,
      errors: st.errors,
      doiRate: rate((c) => Boolean(c.scholarly?.doi)),
      abstractRate: rate((c) => Boolean(c.scholarly?.abstract && c.scholarly.abstract.length > 20)),
      authorRate: rate((c) => Boolean(c.scholarly?.authors && c.scholarly.authors.length > 0)),
      yearRate: rate((c) => Boolean(c.scholarly?.publicationYear)),
      openAccessRate: rate((c) => Boolean(c.scholarly?.openAccess))
    };
  });

  // Measure deduplication & ranking across all live candidates per query
  const qu = new QueryUnderstandingEngine();
  const ranking = new SearchRankingPipeline();
  let mergedBefore = 0;
  let mergedAfter = 0;
  let dupsRemoved = 0;

  for (const query of LIVE_QUERIES) {
    const understanding = qu.analyzeDeterministic(query, 'research');
    const ranked = ranking.normalizeAndRank({
      candidates: perQueryCandidates[query],
      understanding
    });
    mergedBefore += ranked.totalBeforeDedup;
    mergedAfter += ranked.results.length;
    dupsRemoved += ranked.duplicatesRemoved;
  }

  const retrievedAt = new Date().toISOString();
  if (options?.saveCachePath) {
    fs.mkdirSync(path.dirname(options.saveCachePath), { recursive: true });
    fs.writeFileSync(
      options.saveCachePath,
      JSON.stringify(
        {
          mode: 'cached',
          retrievedAt,
          queries: LIVE_QUERIES,
          perQueryCandidates
        },
        null,
        2
      )
    );
  }

  return {
    mode: 'live',
    retrievedAt,
    queries: LIVE_QUERIES,
    providers: providerStats,
    mergedTotalBeforeDedup: mergedBefore,
    mergedAfterDedup: mergedAfter,
    duplicatesRemoved: dupsRemoved,
    cachedSnapshotPath: options?.saveCachePath
  };
}
