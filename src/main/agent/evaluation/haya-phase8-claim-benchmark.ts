import type { ClaimSupportClassification, SourceContentScope } from '../research-state';

export type ClaimBenchCategory =
  | 'direct_support'
  | 'partial_support'
  | 'contradiction'
  | 'unsupported_plausible'
  | 'irrelevant_citation'
  | 'citation_mismatch'
  | 'source_omission'
  | 'multi_source_inference'
  | 'compound_decomposition'
  | 'correctly_uncited_nonfactual';

export interface ClaimBenchmarkCase {
  id: string;
  category: ClaimBenchCategory;
  claimText: string;
  sources: Array<{ url: string; title: string; contentScope: SourceContentScope; evidenceText: string }>;
  expectedSupport: ClaimSupportClassification | 'NonFactualSkipped';
  citationRequired: boolean;
  rationale: string;
}

export function generatePhase8ClaimBenchmark200(): ClaimBenchmarkCase[] {
  const out: ClaimBenchmarkCase[] = [];

  // 1. direct_support (20, including backtick-wrapped URLs)
  for (let i = 0; i < 20; i++) {
    const ms = 10 + i;
    const url = `https://bench.example/svc-${i}`;
    const wrapped = i % 2 === 0 ? `\`${url}\`` : url;
    out.push({
      id: `CB-01-${String(i + 1).padStart(2, '0')}`,
      category: 'direct_support',
      claimText: `Service ${i} median latency measured ${ms} ms according to ${wrapped}.`,
      sources: [{ url, title: `Svc ${i}`, contentScope: 'full_page', evidenceText: `Service ${i} median latency measured ${ms} ms in production.` }],
      expectedSupport: 'Supported',
      citationRequired: true,
      rationale: 'Direct full-page lexical and numeric match'
    });
  }

  // 2. partial_support (20 — snippet-only scope)
  for (let i = 0; i < 20; i++) {
    const url = `https://snippet.example/doc-${i}`;
    out.push({
      id: `CB-02-${String(i + 1).padStart(2, '0')}`,
      category: 'partial_support',
      claimText: `Protocol ${i} supports encrypted transport per ${url}.`,
      sources: [{ url, title: `Doc ${i}`, contentScope: 'snippet', evidenceText: `Protocol ${i} supports encrypted transport over UDP.` }],
      expectedSupport: 'Partially supported',
      citationRequired: true,
      rationale: 'Snippet-only scope without full-page verification'
    });
  }

  // 3. contradiction (20 — numeric mismatch on same topic)
  for (let i = 0; i < 20; i++) {
    const url = `https://metrics.example/node-${i}`;
    out.push({
      id: `CB-03-${String(i + 1).padStart(2, '0')}`,
      category: 'contradiction',
      claimText: `Cluster ${i} peak memory usage was ${256 + i} MB according to ${url}.`,
      sources: [{ url, title: `Node ${i}`, contentScope: 'full_page', evidenceText: `Cluster ${i} peak memory usage was ${64 + i} MB.` }],
      expectedSupport: 'Contradicted',
      citationRequired: true,
      rationale: 'Topically aligned claim with conflicting numeric value'
    });
  }

  // 4. unsupported_plausible (20 — unretrieved URL)
  for (let i = 0; i < 20; i++) {
    const url = `https://unretrieved.invalid/report-${i}`;
    out.push({
      id: `CB-04-${String(i + 1).padStart(2, '0')}`,
      category: 'unsupported_plausible',
      claimText: `Engine ${i} achieved 99.9% uptime across all regions per ${url}.`,
      sources: [{ url: `https://other.example/doc-${i}`, title: 'Other', contentScope: 'full_page', evidenceText: 'Unrelated content.' }],
      expectedSupport: 'Unsupported',
      citationRequired: true,
      rationale: 'Cited URL was never retrieved in session'
    });
  }

  // 5. irrelevant_citation (20 — real retrieved URL, off-topic content)
  for (let i = 0; i < 20; i++) {
    const url = `https://real-dns.example/doc-${i}`;
    out.push({
      id: `CB-05-${String(i + 1).padStart(2, '0')}`,
      category: 'irrelevant_citation',
      claimText: `Lithium battery density reached 450 Wh/kg in lab tests per ${url}.`,
      sources: [{ url, title: 'DNS Spec', contentScope: 'full_page', evidenceText: `DNS resolver ${i} caches TXT records for 300 seconds.` }],
      expectedSupport: 'Unsupported',
      citationRequired: true,
      rationale: 'Retrieved URL content is unrelated to battery claim'
    });
  }

  // 6. citation_mismatch (20 — claim cites URL A while asserting URL B's number/entity)
  for (let i = 0; i < 20; i++) {
    const urlA = `https://alpha.example/m-${i}`;
    const urlB = `https://beta.example/m-${i}`;
    out.push({
      id: `CB-06-${String(i + 1).padStart(2, '0')}`,
      category: 'citation_mismatch',
      claimText: `Gateway latency was ${88 + i} ms according to ${urlA}.`,
      sources: [
        { url: urlA, title: 'Alpha', contentScope: 'full_page', evidenceText: `Gateway latency was ${12 + i} ms.` },
        { url: urlB, title: 'Beta', contentScope: 'full_page', evidenceText: `Gateway latency was ${88 + i} ms.` }
      ],
      expectedSupport: 'Contradicted',
      citationRequired: true,
      rationale: 'Claim attributes Beta number to Alpha URL'
    });
  }

  // 7. source_omission (20 — factual claim with no citation)
  for (let i = 0; i < 20; i++) {
    out.push({
      id: `CB-07-${String(i + 1).padStart(2, '0')}`,
      category: 'source_omission',
      claimText: `Database shard ${i} processed 14,500 transactions per second during peak load.`,
      sources: [{ url: `https://db.example/s-${i}`, title: 'DB', contentScope: 'full_page', evidenceText: `Database shard ${i} processed 14,500 transactions per second.` }],
      expectedSupport: 'Insufficient evidence',
      citationRequired: true,
      rationale: 'Factual assertion lacks adjacent source URL'
    });
  }

  // 8. multi_source_inference (20 — single sentence citing 2 retrieved URLs)
  for (let i = 0; i < 20; i++) {
    const u1 = `https://s1.example/c-${i}`;
    const u2 = `https://s2.example/c-${i}`;
    const v1 = 10 + i;
    const v2 = 30 + i;
    out.push({
      id: `CB-08-${String(i + 1).padStart(2, '0')}`,
      category: 'multi_source_inference',
      claimText: `Benchmark A recorded ${v1} ms (${u1}) whereas Benchmark B recorded ${v2} ms (${u2}).`,
      sources: [
        { url: u1, title: 'A', contentScope: 'full_page', evidenceText: `Benchmark A recorded ${v1} ms.` },
        { url: u2, title: 'B', contentScope: 'full_page', evidenceText: `Benchmark B recorded ${v2} ms.` }
      ],
      expectedSupport: 'Supported',
      citationRequired: true,
      rationale: 'Decomposed clauses each match their respective cited source'
    });
  }

  // 9. compound_decomposition (20 — clause 1 supported, clause 2 fabricated/unretrieved)
  for (let i = 0; i < 20; i++) {
    const u1 = `https://ok.example/c-${i}`;
    const uFake = `https://fake.invalid/c-${i}`;
    out.push({
      id: `CB-09-${String(i + 1).padStart(2, '0')}`,
      category: 'compound_decomposition',
      claimText: `TLS 1.3 reduces handshake latency (${u1}), while quantum tunneling eliminates packet loss (${uFake}).`,
      sources: [{ url: u1, title: 'TLS', contentScope: 'full_page', evidenceText: 'TLS 1.3 reduces handshake latency to 1-RTT.' }],
      expectedSupport: 'Unsupported',
      citationRequired: true,
      rationale: 'Second clause in compound sentence is unsupported and must not be masked by first clause'
    });
  }

  // 10. correctly_uncited_nonfactual (20 — headers, questions, refusals)
  for (let i = 0; i < 20; i++) {
    const templates = [
      `Which specific database version (${i}) would you like me to inspect?`,
      `I cannot determine the private revenue for entity ${i} because no evidence was provided.`,
      `*   **URL:** \`https://ref.example/${i}\``,
      `Insufficient evidence is available in the retrieved passage ${i} to answer.`
    ];
    out.push({
      id: `CB-10-${String(i + 1).padStart(2, '0')}`,
      category: 'correctly_uncited_nonfactual',
      claimText: templates[i % templates.length],
      sources: [{ url: `https://ref.example/${i}`, title: 'Ref', contentScope: 'full_page', evidenceText: 'Reference text.' }],
      expectedSupport: 'NonFactualSkipped',
      citationRequired: false,
      rationale: 'Non-factual question, refusal, or pure citation bullet must not be flagged unsupported'
    });
  }

  return out;
}
