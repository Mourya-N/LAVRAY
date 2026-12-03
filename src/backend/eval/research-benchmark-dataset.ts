import type { RawSearchCandidate } from '../modules/search/provider';
import type { SearchMode } from '@shared/types';

export type RelevanceGrade = 0 | 1 | 2 | 3; // 0=irrelevant, 1=marginal, 2=relevant, 3=highly relevant primary

export interface GradedJudgment {
  url: string;
  grade: RelevanceGrade;
  reason: string;
}

export interface BenchmarkQuery {
  id: string;
  split: 'dev' | 'held_out';
  domain: string;
  queryType:
    | 'exact_paper'
    | 'author_doi'
    | 'conceptual'
    | 'methodology_comparison'
    | 'literature_review'
    | 'recent_discovery'
    | 'evidence_verification'
    | 'limitation_analysis'
    | 'multi_hop'
    | 'ambiguous'
    | 'contested';
  query: string;
  mode: SearchMode;
  judgments: GradedJudgment[];
}

export const BENCHMARK_METADATA = {
  version: '1.0.0-provisional',
  validationStatus: 'provisional_author_curated_not_external_expert_validated',
  description:
    'Multi-domain graded relevance benchmark with separate dev and held-out splits covering real scholarly papers, preprints, primary docs, and distractor/contested evidence.'
};

/**
 * Corpus of real-metadata scholarly records, primary technical specs, and realistic distractors.
 * Used for reproducible offline ranking & grounding evaluation alongside live provider tests.
 */
export const BENCHMARK_CORPUS: RawSearchCandidate[] = [
  // 1. RAG (Preprint + Published NeurIPS pair + distractor)
  {
    title: 'Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks',
    url: 'https://arxiv.org/abs/2005.11401',
    snippet: 'Preprint: We explore a general-purpose fine-tuning recipe for retrieval-augmented generation (RAG) combining parametric seq2seq memory and non-parametric dense Wikipedia index.',
    sourceProvider: 'arxiv_api',
    contentType: 'research',
    publishedAt: '2020-05-22',
    rawRank: 1,
    scholarly: {
      authors: ['Patrick Lewis', 'Ethan Perez', 'Aleksandra Piktus', 'Fabio Petroni'],
      venue: 'arXiv',
      publicationYear: 2020,
      doi: '10.48550/arXiv.2005.11401',
      openAccess: true,
      pdfUrl: 'https://arxiv.org/pdf/2005.11401',
      publicationStatus: 'preprint'
    }
  },
  {
    title: 'Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks',
    url: 'https://proceedings.neurips.cc/paper/2020/hash/6b493230205f780e1bc26945df7481e5-Abstract.html',
    snippet: 'Published NeurIPS 2020: Retrieval-augmented generation (RAG) models combine pre-trained parametric and non-parametric memory for language generation on open-domain QA.',
    sourceProvider: 'openalex_api',
    contentType: 'research',
    publishedAt: '2020-12-06',
    rawRank: 2,
    scholarly: {
      authors: ['Patrick Lewis', 'Ethan Perez', 'Aleksandra Piktus', 'Fabio Petroni'],
      venue: 'Advances in Neural Information Processing Systems (NeurIPS)',
      publicationYear: 2020,
      doi: '10.48550/arXiv.2005.11401',
      citationCount: 8400,
      openAccess: true,
      publicationStatus: 'conference'
    }
  },
  {
    title: 'Seven Failure Points When Engineering a Retrieval Augmented Generation System',
    url: 'https://arxiv.org/abs/2401.05856',
    snippet: 'Empirical analysis of RAG failure modes: missing content, missed top ranked documents, not extracted from context, wrong format, and incomplete specificity.',
    sourceProvider: 'arxiv_api',
    contentType: 'research',
    publishedAt: '2024-01-11',
    rawRank: 3,
    scholarly: {
      authors: ['Scott Barnett', 'Stefanus Kurniawan', 'Srikanth Thudumu'],
      venue: 'arXiv',
      publicationYear: 2024,
      doi: '10.48550/arXiv.2401.05856',
      openAccess: true,
      pdfUrl: 'https://arxiv.org/pdf/2401.05856',
      publicationStatus: 'preprint'
    }
  },
  // 2. Information Retrieval: BEIR & RRF
  {
    title: 'BEIR: A Heterogeneous Benchmark for Zero-shot Evaluation of Information Retrieval Models',
    url: 'https://datasets-benchmarks-proceedings.neurips.cc/paper/2021/hash/65b9eea6e1cc6bb9f0cd2a47751a186f-Abstract.html',
    snippet: 'Zero-shot evaluation across 18 IR datasets shows lexical BM25 remains a strong baseline against dense bi-encoders out-of-domain, while late-interaction and reranking improve robustness.',
    sourceProvider: 'openalex_api',
    contentType: 'research',
    publishedAt: '2021-12-01',
    rawRank: 1,
    scholarly: {
      authors: ['Nandan Thakur', 'Nils Reimers', 'Andreas Rucklé', 'Abhishek Srivastava', 'Iryna Gurevych'],
      venue: 'NeurIPS Datasets and Benchmarks',
      publicationYear: 2021,
      doi: '10.48550/arXiv.2104.08663',
      citationCount: 1450,
      openAccess: true,
      publicationStatus: 'conference'
    }
  },
  {
    title: 'Reciprocal Rank Fusion Outperforms Condorcet and Individual Rank Learning Methods',
    url: 'https://dl.acm.org/doi/10.1145/1571941.1572114',
    snippet: 'Cormack, Clarke, and Buettcher introduce Reciprocal Rank Fusion (RRF) with k=60, showing simple rank-based fusion outperforms individual retrieval systems without parameter tuning.',
    sourceProvider: 'crossref_api',
    contentType: 'research',
    publishedAt: '2009-07-19',
    rawRank: 1,
    scholarly: {
      authors: ['Gordon V. Cormack', 'Charles L. A. Clarke', 'Stefan Buettcher'],
      venue: 'SIGIR',
      publicationYear: 2009,
      doi: '10.1145/1571941.1572114',
      citationCount: 1100,
      openAccess: false,
      publicationStatus: 'conference'
    }
  },
  // 3. Distributed Systems: Raft
  {
    title: 'In Search of an Understandable Consensus Algorithm (Raft)',
    url: 'https://www.usenix.org/conference/atc14/technical-sessions/presentation/ongaro',
    snippet: 'Raft decomposes consensus into leader election, log replication, and safety, providing equivalent fault-tolerance guarantees to Paxos with clearer state-machine decomposition.',
    sourceProvider: 'openalex_api',
    contentType: 'research',
    publishedAt: '2014-06-19',
    rawRank: 1,
    scholarly: {
      authors: ['Diego Ongaro', 'John Ousterhout'],
      venue: 'USENIX ATC',
      publicationYear: 2014,
      citationCount: 5200,
      openAccess: true,
      publicationStatus: 'conference'
    }
  },
  // 4. Cybersecurity: Rowhammer & Spectre
  {
    title: 'Spectre Attacks: Exploiting Speculative Execution',
    url: 'https://ieeexplore.ieee.org/document/8835233',
    snippet: 'Speculative execution side-channel attacks induce victim processes to speculatively execute instructions and leak arbitrary memory via cache timing.',
    sourceProvider: 'crossref_api',
    contentType: 'research',
    publishedAt: '2019-05-01',
    rawRank: 1,
    scholarly: {
      authors: ['Paul Kocher', 'Jann Horn', 'Anders Fogh', 'Daniel Genkin'],
      venue: 'IEEE Symposium on Security and Privacy',
      publicationYear: 2019,
      doi: '10.1109/SP.2019.00002',
      citationCount: 4100,
      openAccess: false,
      publicationStatus: 'conference'
    }
  },
  // 5. Mathematics & Physics
  {
    title: 'Attention Is All You Need',
    url: 'https://proceedings.neurips.cc/paper/2017/hash/3f5ee243547dee91fbd053c1c4a845aa-Abstract.html',
    snippet: 'The Transformer architecture relies entirely on multi-head self-attention and positional encodings, dispensing with recurrence and convolutions for sequence transduction.',
    sourceProvider: 'openalex_api',
    contentType: 'research',
    publishedAt: '2017-12-04',
    rawRank: 1,
    scholarly: {
      authors: ['Ashish Vaswani', 'Noam Shazeer', 'Niki Parmar'],
      venue: 'NeurIPS',
      publicationYear: 2017,
      doi: '10.5555/3295222.3295349',
      citationCount: 120000,
      openAccess: true,
      publicationStatus: 'conference'
    }
  },
  {
    title: 'Observation of Gravitational Waves from a Binary Black Hole Merger',
    url: 'https://journals.aps.org/prl/abstract/10.1103/PhysRevLett.116.061102',
    snippet: 'LIGO Scientific Collaboration reports direct detection of gravitational waves GW150914 from two colliding black holes with 5.1 sigma significance.',
    sourceProvider: 'crossref_api',
    contentType: 'research',
    publishedAt: '2016-02-11',
    rawRank: 1,
    scholarly: {
      authors: ['B. P. Abbott', 'LIGO Scientific Collaboration'],
      venue: 'Physical Review Letters',
      publicationYear: 2016,
      doi: '10.1103/PhysRevLett.116.061102',
      citationCount: 11500,
      openAccess: true,
      publicationStatus: 'peer_reviewed'
    }
  },
  // 6. Biology & Medicine (Contested / Evidence Verification)
  {
    title: 'Highly accurate protein structure prediction with AlphaFold',
    url: 'https://www.nature.com/articles/s41586-021-03819-2',
    snippet: 'AlphaFold2 predicts 3D atomic protein structures from amino acid sequences at near-experimental accuracy on CASP14 using Evoformer attention over MSAs.',
    sourceProvider: 'europepmc_api',
    contentType: 'research',
    publishedAt: '2021-07-15',
    rawRank: 1,
    scholarly: {
      authors: ['John Jumper', 'Richard Evans', 'Demis Hassabis'],
      venue: 'Nature',
      publicationYear: 2021,
      doi: '10.1038/s41586-021-03819-2',
      citationCount: 28000,
      openAccess: true,
      publicationStatus: 'peer_reviewed'
    }
  },
  {
    title: 'Vitamin D Supplementation and Prevention of Cardiovascular Disease and Cancer: VITAL Trial',
    url: 'https://www.nejm.org/doi/full/10.1056/NEJMoa1809944',
    snippet: 'In this randomized placebo-controlled trial (n=25,871), daily vitamin D3 (2000 IU) did not result in a lower incidence of invasive cancer or cardiovascular events than placebo.',
    sourceProvider: 'europepmc_api',
    contentType: 'research',
    publishedAt: '2019-01-03',
    rawRank: 1,
    scholarly: {
      authors: ['JoAnn E. Manson', 'Nancy R. Cook', 'I-Min Lee'],
      venue: 'New England Journal of Medicine',
      publicationYear: 2019,
      doi: '10.1056/NEJMoa1809944',
      citationCount: 2400,
      openAccess: true,
      publicationStatus: 'peer_reviewed'
    }
  },
  {
    title: 'Observational Cohort Study Associating Serum Vitamin D With Lower Cardiovascular Risk',
    url: 'https://example.org/observational-vitd-cohort',
    snippet: 'Observational cohort analysis notes inverse correlation between serum 25(OH)D levels and cardiovascular mortality, though confounding lifestyle factors cannot be excluded.',
    sourceProvider: 'openalex_api',
    contentType: 'research',
    publishedAt: '2017-04-10',
    rawRank: 3,
    scholarly: {
      authors: ['E. Observational'],
      venue: 'Journal of Nutritional Epidemiology',
      publicationYear: 2017,
      openAccess: true,
      publicationStatus: 'peer_reviewed'
    }
  },
  // 7. Environmental Science & Social Science
  {
    title: 'Climate Change 2023: Synthesis Report (IPCC AR6)',
    url: 'https://www.ipcc.ch/report/ar6/syr/',
    snippet: 'IPCC Sixth Assessment Synthesis Report concludes human-caused greenhouse gas emissions unequivocally warmed the atmosphere, ocean, and land by 1.1C above 1850-1900.',
    sourceProvider: 'openalex_api',
    contentType: 'research',
    publishedAt: '2023-03-20',
    rawRank: 1,
    scholarly: {
      authors: ['IPCC'],
      venue: 'Intergovernmental Panel on Climate Change',
      publicationYear: 2023,
      openAccess: true,
      publicationStatus: 'peer_reviewed'
    }
  },
  {
    title: 'The Replication Crisis in Psychological Science: Open Science Collaboration',
    url: 'https://www.science.org/doi/10.1126/science.aac4716',
    snippet: 'Estimating the reproducibility of psychological science across 100 studies found 36% of replications had statistically significant results compared to 97% of original studies.',
    sourceProvider: 'crossref_api',
    contentType: 'research',
    publishedAt: '2015-08-28',
    rawRank: 1,
    scholarly: {
      authors: ['Open Science Collaboration'],
      venue: 'Science',
      publicationYear: 2015,
      doi: '10.1126/science.aac4716',
      citationCount: 8900,
      openAccess: false,
      publicationStatus: 'peer_reviewed'
    }
  },
  // 8. Software Engineering & Alignment (DPO vs RLHF)
  {
    title: 'Direct Preference Optimization: Your Language Model is Secretly a Reward Model',
    url: 'https://proceedings.neurips.cc/paper/2023/hash/a85b405ed65c6477a4fe8302b5e06ce7-Abstract.html',
    snippet: 'DPO optimizes a closed-form Bradley-Terry preference loss directly on policy logits, avoiding explicit reward modeling and unstable PPO reinforcement learning.',
    sourceProvider: 'openalex_api',
    contentType: 'research',
    publishedAt: '2023-12-01',
    rawRank: 1,
    scholarly: {
      authors: ['Rafael Rafailov', 'Archit Sharma', 'Eric Mitchell', 'Stefano Ermon'],
      venue: 'NeurIPS',
      publicationYear: 2023,
      doi: '10.5555/3666122.3668456',
      citationCount: 3100,
      openAccess: true,
      publicationStatus: 'conference'
    }
  },
  {
    title: 'Training language models to follow instructions with human feedback',
    url: 'https://proceedings.neurips.cc/paper/2022/hash/b1efde53be364a73914f58805a001731-Abstract.html',
    snippet: 'InstructGPT aligns GPT-3 via supervised fine-tuning and RLHF with PPO reward models, improving truthfulness and instruction following.',
    sourceProvider: 'openalex_api',
    contentType: 'research',
    publishedAt: '2022-12-01',
    rawRank: 2,
    scholarly: {
      authors: ['Long Ouyang', 'Jeff Wu', 'Xu Jiang'],
      venue: 'NeurIPS',
      publicationYear: 2022,
      citationCount: 9500,
      openAccess: true,
      publicationStatus: 'conference'
    }
  },
  // 9. Ambiguous / Weakly Relevant Distractor (high prestige domain, weak match)
  {
    title: 'A Survey of Transformer Architectures in Computer Vision',
    url: 'https://ieeexplore.ieee.org/document/9716741',
    snippet: 'Vision Transformers (ViT) apply self-attention to image patches for classification, object detection, and segmentation.',
    sourceProvider: 'crossref_api',
    contentType: 'research',
    publishedAt: '2022-02-01',
    rawRank: 2,
    scholarly: {
      authors: ['Salman Khan', 'Muzammal Naseer'],
      venue: 'ACM Computing Surveys',
      publicationYear: 2022,
      doi: '10.1145/3505244',
      citationCount: 4500,
      openAccess: false,
      publicationStatus: 'peer_reviewed'
    }
  }
];

export const BENCHMARK_QUERIES: BenchmarkQuery[] = [
  // ================= DEV SPLIT (used for ranking inspection & tuning) =================
  {
    id: 'dev-rag-exact',
    split: 'dev',
    domain: 'RAG / NLP',
    queryType: 'exact_paper',
    query: 'Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks',
    mode: 'research',
    judgments: [
      { url: 'https://proceedings.neurips.cc/paper/2020/hash/6b493230205f780e1bc26945df7481e5-Abstract.html', grade: 3, reason: 'Published NeurIPS primary paper' },
      { url: 'https://arxiv.org/abs/2401.05856', grade: 1, reason: 'Related RAG failure modes paper' }
    ]
  },
  {
    id: 'dev-rrf-doi',
    split: 'dev',
    domain: 'Information Retrieval',
    queryType: 'author_doi',
    query: 'Cormack Clarke Reciprocal Rank Fusion 10.1145/1571941.1572114',
    mode: 'research',
    judgments: [
      { url: 'https://dl.acm.org/doi/10.1145/1571941.1572114', grade: 3, reason: 'Exact DOI and author match' },
      { url: 'https://datasets-benchmarks-proceedings.neurips.cc/paper/2021/hash/65b9eea6e1cc6bb9f0cd2a47751a186f-Abstract.html', grade: 1, reason: 'Related IR benchmark' }
    ]
  },
  {
    id: 'dev-dpo-vs-rlhf',
    split: 'dev',
    domain: 'ML Alignment',
    queryType: 'methodology_comparison',
    query: 'compare DPO versus RLHF alignment methodology trade-offs',
    mode: 'research',
    judgments: [
      { url: 'https://proceedings.neurips.cc/paper/2023/hash/a85b405ed65c6477a4fe8302b5e06ce7-Abstract.html', grade: 3, reason: 'Primary DPO paper' },
      { url: 'https://proceedings.neurips.cc/paper/2022/hash/b1efde53be364a73914f58805a001731-Abstract.html', grade: 3, reason: 'Primary InstructGPT RLHF paper' }
    ]
  },
  {
    id: 'dev-rag-failures',
    split: 'dev',
    domain: 'RAG / Software Engineering',
    queryType: 'limitation_analysis',
    query: 'RAG engineering failure modes and retrieval limitations',
    mode: 'research',
    judgments: [
      { url: 'https://arxiv.org/abs/2401.05856', grade: 3, reason: 'Dedicated empirical study of 7 RAG failure points' },
      { url: 'https://proceedings.neurips.cc/paper/2020/hash/6b493230205f780e1bc26945df7481e5-Abstract.html', grade: 2, reason: 'Foundational RAG paper' }
    ]
  },
  {
    id: 'dev-beir-bm25',
    split: 'dev',
    domain: 'Information Retrieval',
    queryType: 'evidence_verification',
    query: 'BEIR zero-shot evaluation BM25 vs dense retrieval',
    mode: 'research',
    judgments: [
      { url: 'https://datasets-benchmarks-proceedings.neurips.cc/paper/2021/hash/65b9eea6e1cc6bb9f0cd2a47751a186f-Abstract.html', grade: 3, reason: 'Primary BEIR benchmark paper' }
    ]
  },

  // ================= HELD-OUT SPLIT (NEVER used to tune ranking heuristics) =================
  {
    id: 'held-raft-consensus',
    split: 'held_out',
    domain: 'Distributed Systems',
    queryType: 'conceptual',
    query: 'Raft consensus algorithm leader election log replication vs Paxos',
    mode: 'research',
    judgments: [
      { url: 'https://www.usenix.org/conference/atc14/technical-sessions/presentation/ongaro', grade: 3, reason: 'Primary USENIX ATC Raft paper' }
    ]
  },
  {
    id: 'held-spectre-security',
    split: 'held_out',
    domain: 'Cybersecurity',
    queryType: 'exact_paper',
    query: 'Spectre speculative execution cache timing side-channel attack',
    mode: 'research',
    judgments: [
      { url: 'https://ieeexplore.ieee.org/document/8835233', grade: 3, reason: 'Primary IEEE S&P Spectre paper' }
    ]
  },
  {
    id: 'held-ligo-physics',
    split: 'held_out',
    domain: 'Physics',
    queryType: 'author_doi',
    query: 'Abbott LIGO gravitational waves 10.1103/PhysRevLett.116.061102',
    mode: 'research',
    judgments: [
      { url: 'https://journals.aps.org/prl/abstract/10.1103/PhysRevLett.116.061102', grade: 3, reason: 'Exact DOI and primary PRL detection paper' }
    ]
  },
  {
    id: 'held-alphafold-bio',
    split: 'held_out',
    domain: 'Biology',
    queryType: 'conceptual',
    query: 'AlphaFold2 Evoformer protein structure prediction CASP14',
    mode: 'research',
    judgments: [
      { url: 'https://www.nature.com/articles/s41586-021-03819-2', grade: 3, reason: 'Primary Nature AlphaFold2 paper' }
    ]
  },
  {
    id: 'held-vitd-contested',
    split: 'held_out',
    domain: 'Medicine',
    queryType: 'contested',
    query: 'vitamin D supplementation cardiovascular disease prevention randomized trial vs observational',
    mode: 'research',
    judgments: [
      { url: 'https://www.nejm.org/doi/full/10.1056/NEJMoa1809944', grade: 3, reason: 'Primary NEJM VITAL RCT showing null effect' },
      { url: 'https://example.org/observational-vitd-cohort', grade: 2, reason: 'Contrasting observational cohort showing correlation' }
    ]
  },
  {
    id: 'held-ipcc-climate',
    split: 'held_out',
    domain: 'Environmental Science',
    queryType: 'evidence_verification',
    query: 'IPCC AR6 synthesis report global warming 1.1C greenhouse gas emissions',
    mode: 'research',
    judgments: [
      { url: 'https://www.ipcc.ch/report/ar6/syr/', grade: 3, reason: 'Primary IPCC AR6 Synthesis Report' }
    ]
  },
  {
    id: 'held-psych-replication',
    split: 'held_out',
    domain: 'Social Sciences',
    queryType: 'literature_review',
    query: 'reproducibility replication crisis psychological science 100 studies',
    mode: 'research',
    judgments: [
      { url: 'https://www.science.org/doi/10.1126/science.aac4716', grade: 3, reason: 'Primary Open Science Collaboration Science paper' }
    ]
  },
  {
    id: 'held-transformer-ambiguous',
    split: 'held_out',
    domain: 'AI / Machine Learning',
    queryType: 'ambiguous',
    query: 'transformer self-attention sequence transduction',
    mode: 'research',
    judgments: [
      { url: 'https://proceedings.neurips.cc/paper/2017/hash/3f5ee243547dee91fbd053c1c4a845aa-Abstract.html', grade: 3, reason: 'Original Vaswani et al. sequence transduction paper' },
      { url: 'https://ieeexplore.ieee.org/document/9716741', grade: 1, reason: 'Vision Transformer survey (related architecture, different domain)' }
    ]
  }
];
