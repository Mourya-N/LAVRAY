import type { SearchMode } from '@shared/types';
import { InMemoryCloudRepository } from '../db/memory-repository';
import { MetricsRegistry } from '../observability/metrics';
import { AiOrchestrator } from '../modules/ai/ai-orchestrator';
import { SearchCache } from '../modules/search/cache';
import { CitationAnswerPipeline, verifyClaimAgainstPassages } from '../modules/search/citation-pipeline';
import type { ProviderSearchParams, RawSearchCandidate, SearchProvider } from '../modules/search/provider';
import { QueryUnderstandingEngine } from '../modules/search/query-understanding';
import { SearchOrchestrator } from '../modules/search/search-orchestrator';
import { LavrayKnowledgeSearchAdapter } from '../modules/search/adapters';
import { HybridIndexService } from '../modules/knowledge/hybrid-index-service';
import { UserDataService } from '../modules/userdata/user-data-service';
import { ResearchExtractorService } from '../modules/research/research-extractor';
import { SsrfGuard } from '../security/ssrf-guard';
import { loadBackendConfig } from '../config';

export interface ResearchEvalCase {
  id: string;
  query: string;
  mode: SearchMode;
  relevantUrls: string[];
  expectedSubIntent?: string;
}

export interface ResearchEvalSummary {
  totalCases: number;
  avgPrecisionAt5: number;
  avgRecallAt5: number;
  avgNdcgAt5: number;
  avgMrr: number;
  duplicateRate: number;
  citationAccuracy: number;
  avgLatencyMs: number;
}

const CORPUS: RawSearchCandidate[] = [
  {
    title: 'Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks',
    url: 'https://arxiv.org/abs/2005.11401',
    snippet: 'We explore a general-purpose fine-tuning recipe for retrieval-augmented generation (RAG) combining parametric and non-parametric memory.',
    sourceProvider: 'arxiv_api',
    contentType: 'research',
    rawRank: 1,
    scholarly: {
      authors: ['Patrick Lewis', 'Ethan Perez', 'Aleksandra Piktus'],
      venue: 'arXiv',
      publicationYear: 2020,
      doi: '10.48550/arXiv.2005.11401',
      openAccess: true,
      publicationStatus: 'preprint'
    }
  },
  {
    title: 'Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks',
    url: 'https://proceedings.neurips.cc/paper/2020/hash/6b493230205f780e1bc26945df7481e5-Abstract.html',
    snippet: 'Published NeurIPS 2020 version of Retrieval-Augmented Generation (RAG) combining dense passage retrieval with seq2seq generation.',
    sourceProvider: 'openalex_api',
    contentType: 'research',
    rawRank: 1,
    scholarly: {
      authors: ['Patrick Lewis', 'Ethan Perez', 'Aleksandra Piktus'],
      venue: 'NeurIPS',
      publicationYear: 2020,
      doi: '10.48550/arXiv.2005.11401',
      citationCount: 8400,
      openAccess: true,
      publicationStatus: 'conference'
    }
  },
  {
    title: 'Okapi BM25 vs Dense Retrieval in Hybrid Search Systems',
    url: 'https://aclanthology.org/2021.emnlp-main.100',
    snippet: 'Empirical comparison of lexical BM25 and dense bi-encoder retrieval with Reciprocal Rank Fusion (RRF) across BEIR benchmarks.',
    sourceProvider: 'openalex_api',
    contentType: 'research',
    rawRank: 2,
    scholarly: {
      authors: ['Nandan Thakur', 'Nils Reimers'],
      venue: 'EMNLP',
      publicationYear: 2021,
      doi: '10.18653/v1/2021.emnlp-main.100',
      citationCount: 1200,
      openAccess: true,
      publicationStatus: 'conference'
    }
  },
  {
    title: 'Direct Preference Optimization: Your Language Model is Secretly a Reward Model',
    url: 'https://proceedings.neurips.cc/paper/2023/dpo',
    snippet: 'DPO eliminates the explicit reward model and RLHF loop by optimizing a simple classification loss over human preference pairs.',
    sourceProvider: 'openalex_api',
    contentType: 'research',
    rawRank: 1,
    scholarly: {
      authors: ['Rafael Rafailov', 'Archit Sharma', 'Eric Mitchell'],
      venue: 'NeurIPS',
      publicationYear: 2023,
      doi: '10.5555/3666122.3668456',
      citationCount: 3100,
      openAccess: true,
      publicationStatus: 'conference'
    }
  },
  {
    title: 'Training language models to follow instructions with human feedback (RLHF)',
    url: 'https://arxiv.org/abs/2203.02155',
    snippet: 'InstructGPT uses reinforcement learning from human feedback (RLHF) and PPO to align large language models with user intent.',
    sourceProvider: 'arxiv_api',
    contentType: 'research',
    rawRank: 2,
    scholarly: {
      authors: ['Long Ouyang', 'Jeff Wu', 'Xu Jiang'],
      venue: 'arXiv',
      publicationYear: 2022,
      openAccess: true,
      publicationStatus: 'preprint'
    }
  },
  {
    title: 'Chain-of-Thought Prompting Elicits Reasoning in Large Language Models',
    url: 'https://proceedings.neurips.cc/paper/2022/cot',
    snippet: 'Generating intermediate reasoning steps (chain of thought, CoT) significantly improves arithmetic and symbolic reasoning.',
    sourceProvider: 'crossref_api',
    contentType: 'research',
    rawRank: 1,
    scholarly: {
      authors: ['Jason Wei', 'Xuezhi Wang', 'Dale Schuurmans'],
      venue: 'NeurIPS',
      publicationYear: 2022,
      doi: '10.5555/3600270.3602070',
      openAccess: false,
      publicationStatus: 'conference'
    }
  },
  {
    title: 'Randomized Clinical Trial of mRNA Booster Efficacy and Limitations',
    url: 'https://europepmc.org/article/MED/38001234',
    snippet: 'Double-blind randomized clinical trial evaluating efficacy, confidence intervals, and adverse event limitations over 12 months.',
    sourceProvider: 'europepmc_api',
    contentType: 'research',
    rawRank: 1,
    scholarly: {
      authors: ['A. Patel', 'M. Chen'],
      venue: 'New England Journal of Medicine',
      publicationYear: 2024,
      doi: '10.1056/NEJMoa2400123',
      openAccess: true,
      publicationStatus: 'peer_reviewed'
    }
  }
];

export const RESEARCH_EVAL_CASES: ResearchEvalCase[] = [
  {
    id: 'rag_literature_review',
    query: 'systematic literature review of RAG retrieval augmented generation',
    mode: 'research',
    relevantUrls: ['https://proceedings.neurips.cc/paper/2020/hash/6b493230205f780e1bc26945df7481e5-Abstract.html'],
    expectedSubIntent: 'literature_review'
  },
  {
    id: 'dpo_vs_rlhf_comparison',
    query: 'compare DPO versus RLHF alignment methodology trade-offs',
    mode: 'research',
    relevantUrls: ['https://proceedings.neurips.cc/paper/2023/dpo', 'https://arxiv.org/abs/2203.02155'],
    expectedSubIntent: 'methodology_comparison'
  },
  {
    id: 'bm25_hybrid_retrieval',
    query: 'BM25 vs dense retrieval hybrid search benchmarks',
    mode: 'research',
    relevantUrls: ['https://aclanthology.org/2021.emnlp-main.100'],
    expectedSubIntent: 'methodology_comparison'
  },
  {
    id: 'cot_reasoning_papers',
    query: 'CoT chain of thought reasoning papers NeurIPS',
    mode: 'research',
    relevantUrls: ['https://proceedings.neurips.cc/paper/2022/cot'],
    expectedSubIntent: 'paper_discovery'
  },
  {
    id: 'clinical_trial_evidence',
    query: 'randomized clinical trial mRNA booster empirical evidence limitations',
    mode: 'research',
    relevantUrls: ['https://europepmc.org/article/MED/38001234'],
    expectedSubIntent: 'evidence_verification'
  }
];

class EvalScholarlyProvider implements SearchProvider {
  public readonly id = 'openalex_api' as const;
  public readonly name = 'Eval Scholarly Provider';
  public readonly isMock = false;
  public isConfigured(): boolean {
    return true;
  }
  public supportsMode(): boolean {
    return true;
  }
  public async search(params: ProviderSearchParams): Promise<RawSearchCandidate[]> {
    const qTokens = params.query
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2);
    return CORPUS.filter((doc) => {
      const hay = `${doc.title} ${doc.snippet} ${(doc.scholarly?.venue || '')}`.toLowerCase();
      return qTokens.some((t) => hay.includes(t));
    });
  }
  public async healthCheck() {
    return {
      providerId: this.id,
      name: this.name,
      configured: true,
      healthy: true,
      isMock: this.isMock,
      avgLatencyMs: 1
    };
  }
}

function dcgAtK(relevances: number[], k: number): number {
  let sum = 0;
  for (let i = 0; i < Math.min(k, relevances.length); i++) {
    sum += relevances[i] / Math.log2(i + 2);
  }
  return sum;
}

export async function runResearchEvaluation(): Promise<ResearchEvalSummary> {
  const config = loadBackendConfig();
  const repo = new InMemoryCloudRepository();
  const metrics = new MetricsRegistry();
  const ai = new AiOrchestrator(config, metrics);
  const hybridIndex = new HybridIndexService(repo);
  const userData = new UserDataService(repo, hybridIndex);
  const cache = new SearchCache(null);
  const qu = new QueryUnderstandingEngine(ai);
  const extractor = new ResearchExtractorService(new SsrfGuard());
  const citations = new CitationAnswerPipeline(ai, extractor);
  const orchestrator = new SearchOrchestrator(
    [new EvalScholarlyProvider()],
    new LavrayKnowledgeSearchAdapter(hybridIndex),
    qu,
    citations,
    cache,
    userData,
    metrics,
    60
  );

  let p5Sum = 0;
  let r5Sum = 0;
  let ndcg5Sum = 0;
  let mrrSum = 0;
  let dupCount = 0;
  let totalReturned = 0;
  let latencySum = 0;

  for (const c of RESEARCH_EVAL_CASES) {
    const res = await orchestrator.executeSearch({
      query: c.query,
      mode: c.mode,
      filters: { limit: 10, includeAiAnswer: false, includePersonalKnowledge: false }
    });
    latencySum += res.latencyMs;

    const top5 = res.results.slice(0, 5);
    const relSet = new Set(c.relevantUrls);
    const hits = top5.filter((r) => relSet.has(r.url)).length;
    p5Sum += hits / Math.max(1, Math.min(5, top5.length));
    r5Sum += hits / Math.max(1, relSet.size);

    const rels = top5.map((r) => (relSet.has(r.url) ? 1 : 0));
    const ideal = Array(Math.min(5, relSet.size)).fill(1);
    const idcg = dcgAtK(ideal, 5);
    ndcg5Sum += idcg > 0 ? dcgAtK(rels, 5) / idcg : 0;

    const firstHitIdx = res.results.findIndex((r) => relSet.has(r.url));
    mrrSum += firstHitIdx >= 0 ? 1 / (firstHitIdx + 1) : 0;

    const seenDois = new Set<string>();
    for (const r of res.results) {
      totalReturned += 1;
      const doi = r.scholarly?.doi?.toLowerCase();
      if (doi) {
        if (seenDois.has(doi)) dupCount += 1;
        seenDois.add(doi);
      }
    }
  }

  // Verify claim-against-passage grounding check
  const dpoPassage = {
    sourceUrl: 'https://proceedings.neurips.cc/paper/2023/dpo',
    sourceTitle: 'DPO',
    domain: 'proceedings.neurips.cc',
    passageIndex: 1,
    excerpt: CORPUS[3].snippet,
    relevance: 1
  };
  const groundedPass = verifyClaimAgainstPassages(
    {
      statement: 'DPO eliminates the explicit reward model and optimizes a classification loss over preference pairs.',
      supportingQuote: CORPUS[3].snippet
    },
    [dpoPassage]
  );
  const ungroundedFail = verifyClaimAgainstPassages(
    {
      statement: 'DPO requires 999 billion parameters and quantum hardware.',
      supportingQuote: 'DPO requires 999 billion parameters and quantum hardware.'
    },
    [dpoPassage]
  );
  const citationAccuracy = groundedPass.verified && !ungroundedFail.verified ? 1 : 0;

  const n = RESEARCH_EVAL_CASES.length;
  return {
    totalCases: n,
    avgPrecisionAt5: Number((p5Sum / n).toFixed(4)),
    avgRecallAt5: Number((r5Sum / n).toFixed(4)),
    avgNdcgAt5: Number((ndcg5Sum / n).toFixed(4)),
    avgMrr: Number((mrrSum / n).toFixed(4)),
    duplicateRate: Number((dupCount / Math.max(1, totalReturned)).toFixed(4)),
    citationAccuracy,
    avgLatencyMs: Number((latencySum / n).toFixed(2))
  };
}
