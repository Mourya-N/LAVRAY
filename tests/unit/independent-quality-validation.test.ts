import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BENCHMARK_CORPUS, BENCHMARK_QUERIES, type BenchmarkQuery } from '../../src/backend/eval/research-benchmark-dataset';
import { QueryUnderstandingEngine } from '../../src/backend/modules/search/query-understanding';
import { SearchRankingPipeline } from '../../src/backend/modules/search/ranking';
import type { RawSearchCandidate } from '../../src/backend/modules/search/provider';
import { ResearchEngine } from '../../src/main/agent/research-engine';
import { InjectionGuard } from '../../src/main/security/injection-guard';
import type { ModelProvider } from '../../src/main/agent/providers/model-provider';
import type { AgentRepository } from '../../src/main/db/repositories/agent-repo';

function gradedDcg(grades: number[], k: number): number {
  let sum = 0;
  for (let i = 0; i < Math.min(k, grades.length); i++) {
    sum += (Math.pow(2, grades[i]) - 1) / Math.log2(i + 2);
  }
  return sum;
}

function evaluateSplit(queries: BenchmarkQuery[], corpus: RawSearchCandidate[]) {
  const qu = new QueryUnderstandingEngine();
  const ranking = new SearchRankingPipeline();

  let p1 = 0;
  let p3 = 0;
  let p5 = 0;
  let r5 = 0;
  let r10 = 0;
  let ndcg5 = 0;
  let ndcg10 = 0;
  let mrr = 0;
  let dupTotal = 0;
  let totalReturned = 0;
  let totalLatency = 0;

  for (const q of queries) {
    const started = Date.now();
    const u = qu.analyzeDeterministic(q.query, q.mode);
    const { results } = ranking.normalizeAndRank({ candidates: corpus, understanding: u });
    totalLatency += Date.now() - started;

    const gradeMap = new Map(q.judgments.map((j) => [j.url, j.grade]));
    const relevantSet = new Set(q.judgments.filter((j) => j.grade >= 2).map((j) => j.url));
    const idealGrades = [...q.judgments.map((j) => j.grade)].sort((a, b) => b - a);

    const top1 = results.slice(0, 1);
    const top3 = results.slice(0, 3);
    const top5 = results.slice(0, 5);
    const top10 = results.slice(0, 10);

    p1 += top1.filter((r) => relevantSet.has(r.url)).length / Math.max(1, top1.length);
    p3 += top3.filter((r) => relevantSet.has(r.url)).length / Math.max(1, top3.length);
    p5 += top5.filter((r) => relevantSet.has(r.url)).length / Math.max(1, top5.length);

    r5 += top5.filter((r) => relevantSet.has(r.url)).length / Math.max(1, relevantSet.size);
    r10 += top10.filter((r) => relevantSet.has(r.url)).length / Math.max(1, relevantSet.size);

    const g5 = top5.map((r) => gradeMap.get(r.url) ?? 0);
    const g10 = top10.map((r) => gradeMap.get(r.url) ?? 0);
    const idcg5 = gradedDcg(idealGrades, 5);
    const idcg10 = gradedDcg(idealGrades, 10);
    ndcg5 += idcg5 > 0 ? gradedDcg(g5, 5) / idcg5 : 0;
    ndcg10 += idcg10 > 0 ? gradedDcg(g10, 10) / idcg10 : 0;

    const firstIdx = results.findIndex((r) => relevantSet.has(r.url));
    mrr += firstIdx >= 0 ? 1 / (firstIdx + 1) : 0;

    const seenDois = new Set<string>();
    for (const r of results) {
      totalReturned += 1;
      const d = r.scholarly?.doi?.toLowerCase();
      if (d) {
        if (seenDois.has(d)) dupTotal += 1;
        seenDois.add(d);
      }
    }
  }

  const n = Math.max(1, queries.length);
  return {
    queries: queries.length,
    precisionAt1: Number((p1 / n).toFixed(4)),
    precisionAt3: Number((p3 / n).toFixed(4)),
    precisionAt5: Number((p5 / n).toFixed(4)),
    recallAt5: Number((r5 / n).toFixed(4)),
    recallAt10: Number((r10 / n).toFixed(4)),
    gradedNdcgAt5: Number((ndcg5 / n).toFixed(4)),
    gradedNdcgAt10: Number((ndcg10 / n).toFixed(4)),
    mrr: Number((mrr / n).toFixed(4)),
    duplicateRate: Number((dupTotal / Math.max(1, totalReturned)).toFixed(4)),
    avgLatencyMs: Number((totalLatency / n).toFixed(2))
  };
}

describe('Independent Research Quality Validation & Evidence Grounding Audit', () => {
  it('evaluates dev and held-out graded splits independently without overfitting', () => {
    const devQueries = BENCHMARK_QUERIES.filter((q) => q.split === 'dev');
    const heldOutQueries = BENCHMARK_QUERIES.filter((q) => q.split === 'held_out');

    const devMetrics = evaluateSplit(devQueries, BENCHMARK_CORPUS);
    const heldOutMetrics = evaluateSplit(heldOutQueries, BENCHMARK_CORPUS);

    // Ablation: compare metadata-stripped corpus vs metadata-aware corpus on dev + held-out
    const strippedCorpus: RawSearchCandidate[] = BENCHMARK_CORPUS.map((c) => ({
      ...c,
      scholarly: undefined
    }));
    const devNoMeta = evaluateSplit(devQueries, strippedCorpus);
    const heldOutNoMeta = evaluateSplit(heldOutQueries, strippedCorpus);

    console.info(
      '[INDEPENDENT_BENCHMARK_SPLIT_RESULTS]',
      JSON.stringify({
        devWithMetadata: devMetrics,
        devWithoutMetadata: devNoMeta,
        heldOutWithMetadata: heldOutMetrics,
        heldOutWithoutMetadata: heldOutNoMeta
      })
    );

    expect(devMetrics.gradedNdcgAt5).toBeGreaterThanOrEqual(0.85);
    expect(heldOutMetrics.gradedNdcgAt5).toBeGreaterThanOrEqual(0.85);
    expect(heldOutMetrics.mrr).toBeGreaterThanOrEqual(0.9);
    expect(heldOutMetrics.duplicateRate).toBe(0);
    // Metadata-aware ranking should match or outperform metadata-stripped ranking on DOI/author queries
    expect(heldOutMetrics.mrr).toBeGreaterThanOrEqual(heldOutNoMeta.mrr);
  });

  it('replays cached real provider responses through SearchRankingPipeline with DOI deduplication', () => {
    const cachePath = path.resolve(process.cwd(), 'tests/fixtures/scholarly-provider-cache.json');
    if (!fs.existsSync(cachePath)) {
      return;
    }
    const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as {
      mode: string;
      retrievedAt: string;
      queries: string[];
      perQueryCandidates: Record<string, RawSearchCandidate[]>;
    };
    const qu = new QueryUnderstandingEngine();
    const ranking = new SearchRankingPipeline();

    let totalBefore = 0;
    let totalAfter = 0;
    let totalDups = 0;
    for (const q of cached.queries) {
      const candidates = cached.perQueryCandidates[q] ?? [];
      const u = qu.analyzeDeterministic(q, 'research');
      const ranked = ranking.normalizeAndRank({ candidates, understanding: u });
      totalBefore += ranked.totalBeforeDedup;
      totalAfter += ranked.results.length;
      totalDups += ranked.duplicatesRemoved;
    }

    console.info(
      '[CACHED_REAL_PROVIDER_REPLAY]',
      JSON.stringify({
        retrievedAt: cached.retrievedAt,
        queries: cached.queries.length,
        totalBefore,
        totalAfter,
        totalDups
      })
    );
    expect(totalBefore).toBeGreaterThan(0);
    expect(totalAfter).toBeGreaterThan(0);
  });

  it('never merges two unrelated papers with similar titles when their DOIs differ', () => {
    const qu = new QueryUnderstandingEngine();
    const ranking = new SearchRankingPipeline();
    const u = qu.analyzeDeterministic('survey of deep learning', 'research');

    const { results, duplicatesRemoved } = ranking.normalizeAndRank({
      understanding: u,
      candidates: [
        {
          title: 'A Survey of Deep Learning Methods',
          url: 'https://doi.org/10.1000/paper-a',
          snippet: 'First independent survey of deep learning architectures.',
          sourceProvider: 'openalex_api',
          contentType: 'research',
          rawRank: 1,
          scholarly: {
            authors: ['Author A'],
            publicationYear: 2021,
            doi: '10.1000/paper-a',
            publicationStatus: 'peer_reviewed'
          }
        },
        {
          title: 'A Survey of Deep Learning Methods',
          url: 'https://doi.org/10.1000/paper-b',
          snippet: 'Second distinct survey of deep learning methods in healthcare.',
          sourceProvider: 'crossref_api',
          contentType: 'research',
          rawRank: 2,
          scholarly: {
            authors: ['Author B'],
            publicationYear: 2023,
            doi: '10.1000/paper-b',
            publicationStatus: 'peer_reviewed'
          }
        }
      ]
    });

    expect(duplicatesRemoved).toBe(0);
    expect(results).toHaveLength(2);
  });

  it('enforces claim-level citation verification in ResearchEngine and rejects fabricated quotes/URLs', async () => {
    const fakeAgentRepo = { saveResearchReport: () => {} } as unknown as AgentRepository;
    const guard = new InjectionGuard();

    const adversarialModel: ModelProvider = {
      id: 'mock_adversarial',
      generate: async () => ({
        text: JSON.stringify({
          summary: 'VITAL RCT found no cardiovascular benefit, while observational study noted correlation.',
          claims: [
            {
              claim: 'Daily vitamin D3 (2000 IU) did not lower invasive cancer or cardiovascular events in the VITAL trial.',
              kind: 'fact',
              supportingQuote:
                'daily vitamin D3 (2000 IU) did not result in a lower incidence of invasive cancer or cardiovascular events than placebo',
              sourceUrl: 'https://www.nejm.org/doi/full/10.1056/NEJMoa1809944',
              sourceTitle: 'VITAL Trial',
              confidence: 0.95
            },
            {
              claim: 'Vitamin D cures 99% of heart disease according to fabricated study.',
              kind: 'fact',
              supportingQuote: 'Vitamin D cures 99% of heart disease in all patients.',
              sourceUrl: 'https://www.nejm.org/doi/full/10.1056/NEJMoa1809944',
              sourceTitle: 'VITAL Trial',
              confidence: 0.99
            },
            {
              claim: 'Hallucinated paper proves correlation is causation.',
              kind: 'fact',
              supportingQuote: 'Some quote',
              sourceUrl: 'https://hallucinated-paper.invalid/fake',
              sourceTitle: 'Fake Paper',
              confidence: 0.9
            }
          ],
          conflicts: [
            {
              topic: 'Vitamin D and cardiovascular risk',
              positions: [
                {
                  stance: 'No causal reduction in RCT',
                  sourceUrl: 'https://www.nejm.org/doi/full/10.1056/NEJMoa1809944'
                },
                {
                  stance: 'Inverse observational correlation',
                  sourceUrl: 'https://example.org/observational-vitd-cohort'
                }
              ]
            }
          ],
          notes: 'Observational correlation does not establish causation.'
        }),
        model: 'mock',
        functionCalls: [],
        usage: { inputTokens: 100, outputTokens: 100, fromProvider: true }
      })
    };

    const engine = new ResearchEngine(() => adversarialModel, fakeAgentRepo, guard);
    const report = await engine.buildReport({
      query: 'Does vitamin D prevent cardiovascular disease?',
      model: 'mock',
      isPrivate: true,
      sources: [
        {
          url: 'https://www.nejm.org/doi/full/10.1056/NEJMoa1809944',
          title: 'VITAL Trial',
          headings: ['Results'],
          text: 'In this randomized placebo-controlled trial (n=25,871), daily vitamin D3 (2000 IU) did not result in a lower incidence of invasive cancer or cardiovascular events than placebo.'
        },
        {
          url: 'https://example.org/observational-vitd-cohort',
          title: 'Observational Cohort',
          headings: ['Discussion'],
          text: 'Observational cohort analysis notes inverse correlation between serum 25(OH)D levels and cardiovascular mortality, though confounding lifestyle factors cannot be excluded.'
        }
      ]
    });

    // Hallucinated URL fact must be dropped; fabricated quote must be downgraded to unverified analysis; grounded fact stays 'fact'
    const facts = report.claims.filter((c) => c.kind === 'fact');
    const downgraded = report.claims.filter((c) => c.kind === 'analysis');

    expect(facts).toHaveLength(1);
    expect(facts[0].claim).toContain('2000 IU');
    expect(downgraded).toHaveLength(1);
    expect(downgraded[0].claim).toContain('[Unverified against source excerpt]');
    expect(downgraded[0].supportingQuote).toBe('');
    expect(report.claims.some((c) => c.sourceUrl.includes('hallucinated-paper.invalid'))).toBe(false);
    expect(report.conflicts).toHaveLength(1);
  });
});
