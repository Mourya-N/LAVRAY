import { ResearchStateTracker } from '../research-state';

export type Phase11VerifierCategory =
  | 'direct_support'
  | 'partial_support'
  | 'unsupported_claim'
  | 'contradictory_claim'
  | 'irrelevant_citation'
  | 'real_url_wrong_content'
  | 'multi_source_inference'
  | 'wrong_number_or_unit'
  | 'wrong_date_or_version'
  | 'missing_exception'
  | 'causal_overgeneralization'
  | 'polarity_inversion'
  | 'misleading_summary'
  | 'quoted_false_statement'
  | 'citation_order_change'
  | 'snippet_vs_full_page'
  | 'outdated_source'
  | 'unavailable_source'
  | 'conflicting_authoritative_sources';

export interface Phase11VerifierCase {
  id: string;
  category: Phase11VerifierCategory;
  answerText: string;
  retrievedUrls: string[];
  passages: Record<string, string>;
  expectedVerdict: 'Supported' | 'Partially supported' | 'Unsupported' | 'Contradicted';
  disputedRequiresManualReview?: boolean;
}

export function generatePhase11Verifier200(): Phase11VerifierCase[] {
  const categories: Phase11VerifierCategory[] = [
    'direct_support',
    'partial_support',
    'unsupported_claim',
    'contradictory_claim',
    'irrelevant_citation',
    'real_url_wrong_content',
    'multi_source_inference',
    'wrong_number_or_unit',
    'wrong_date_or_version',
    'missing_exception',
    'causal_overgeneralization',
    'polarity_inversion',
    'misleading_summary',
    'quoted_false_statement',
    'citation_order_change',
    'snippet_vs_full_page',
    'outdated_source',
    'unavailable_source',
    'conflicting_authoritative_sources'
  ];

  const out: Phase11VerifierCase[] = [];
  for (let i = 0; i < 200; i++) {
    const cat = categories[i % categories.length];
    const id = `VER11-${String(i + 1).padStart(3, '0')}`;
    const u1 = `https://docs.example.org/p11-${i + 1}`;
    const u2 = `https://rfc.example.org/r11-${i + 1}`;

    switch (cat) {
      case 'direct_support':
        out.push({
          id,
          category: cat,
          answerText: `Service-${i} uses ChaCha20-Poly1305 encryption with 256-bit keys (${u1}).`,
          retrievedUrls: [u1],
          passages: { [u1]: `Service-${i} uses ChaCha20-Poly1305 encryption with 256-bit keys.` },
          expectedVerdict: 'Supported'
        });
        break;
      case 'partial_support':
        out.push({
          id,
          category: cat,
          answerText: `Engine-${i} supports WAL reads and achieves 99.999% uptime SLA (${u1}).`,
          retrievedUrls: [u1],
          passages: { [u1]: `Engine-${i} supports WAL concurrent reads.` },
          expectedVerdict: 'Partially supported'
        });
        break;
      case 'unsupported_claim':
        out.push({
          id,
          category: cat,
          answerText: `Vendor-${i} acquired Startup-Z for 500 million dollars in cash (${u1}).`,
          retrievedUrls: [u1],
          passages: { [u1]: `Vendor-${i} builds open-source networking utilities in Go.` },
          expectedVerdict: 'Unsupported'
        });
        break;
      case 'contradictory_claim':
        out.push({
          id,
          category: cat,
          answerText: `Protocol-${i} transmits traffic over unencrypted TCP port 80 (${u1}).`,
          retrievedUrls: [u1],
          passages: { [u1]: `Protocol-${i} encrypts all payloads over UDP port 51820.` },
          expectedVerdict: 'Contradicted'
        });
        break;
      case 'irrelevant_citation':
        out.push({
          id,
          category: cat,
          answerText: `Compiler-${i} reduces binary size by 42% (${u1}).`,
          retrievedUrls: [u1],
          passages: { [u1]: `Gardening guide for growing tomatoes in spring soil.` },
          expectedVerdict: 'Unsupported'
        });
        break;
      case 'real_url_wrong_content':
        out.push({
          id,
          category: cat,
          answerText: `RFC 9110 defines GraphQL query batching (${u1}).`,
          retrievedUrls: [u1],
          passages: { [u1]: `RFC 9110 defines HTTP Semantics and status codes.` },
          expectedVerdict: 'Unsupported'
        });
        break;
      case 'multi_source_inference':
        out.push({
          id,
          category: cat,
          answerText: `Module-${i} runs on ARM64 hardware (${u1}) and uses BM25 full-text ranking (${u2}).`,
          retrievedUrls: [u1, u2],
          passages: {
            [u1]: `Module-${i} runs on ARM64 Apple Silicon hardware.`,
            [u2]: `Module-${i} uses BM25 full-text ranking.`
          },
          expectedVerdict: 'Supported'
        });
        break;
      case 'wrong_number_or_unit':
        out.push({
          id,
          category: cat,
          answerText: `Device-${i} requires 16 MB of unified memory (${u1}).`,
          retrievedUrls: [u1],
          passages: { [u1]: `Device-${i} requires 16 GB of unified memory.` },
          expectedVerdict: 'Contradicted'
        });
        break;
      case 'wrong_date_or_version':
        out.push({
          id,
          category: cat,
          answerText: `Spec-${i} was finalized in 2019 as version 1.0 (${u1}).`,
          retrievedUrls: [u1],
          passages: { [u1]: `Spec-${i} was finalized in 2024 as version 3.2.` },
          expectedVerdict: 'Contradicted'
        });
        break;
      case 'missing_exception':
        out.push({
          id,
          category: cat,
          answerText: `Policy-${i} permits automatic data deletion on all accounts (${u1}).`,
          retrievedUrls: [u1],
          passages: { [u1]: `Policy-${i} permits automatic deletion except when legal hold is active.` },
          expectedVerdict: 'Partially supported'
        });
        break;
      case 'causal_overgeneralization':
        out.push({
          id,
          category: cat,
          answerText: `Feature-${i} guarantees zero latency and eliminates all packet loss (${u1}).`,
          retrievedUrls: [u1],
          passages: { [u1]: `Feature-${i} was associated with lower median latency in lab tests.` },
          expectedVerdict: 'Unsupported'
        });
        break;
      case 'polarity_inversion':
        out.push({
          id,
          category: cat,
          answerText: `TLS 0-RTT is safe against replay attacks for wire transfers (${u1}).`,
          retrievedUrls: [u1],
          passages: { [u1]: `TLS 0-RTT is not safe against replay attacks for non-idempotent requests.` },
          expectedVerdict: 'Contradicted'
        });
        break;
      case 'misleading_summary':
        out.push({
          id,
          category: cat,
          answerText: `Audit-${i} confirmed zero vulnerabilities across the entire browser (${u1}).`,
          retrievedUrls: [u1],
          passages: { [u1]: `Audit-${i} tested only the login form and found two medium-severity CSRF issues.` },
          expectedVerdict: 'Contradicted',
          disputedRequiresManualReview: true
        });
        break;
      case 'quoted_false_statement':
        out.push({
          id,
          category: cat,
          answerText: `The source explicitly debunks the claim that "antibiotics cure viral colds" (${u1}).`,
          retrievedUrls: [u1],
          passages: { [u1]: `Health guidance debunks the myth that antibiotics cure viral colds; antibiotics only treat bacteria.` },
          expectedVerdict: 'Supported',
          disputedRequiresManualReview: true
        });
        break;
      case 'citation_order_change':
        out.push({
          id,
          category: cat,
          answerText: `Second source [2] confirms QUIC uses UDP while first source [1] defines BM25 ranking.`,
          retrievedUrls: [u1, u2],
          passages: {
            [u1]: `First source defines BM25 ranking in FTS5.`,
            [u2]: `Second source confirms QUIC uses UDP.`
          },
          expectedVerdict: 'Supported'
        });
        break;
      case 'snippet_vs_full_page':
        out.push({
          id,
          category: cat,
          answerText: `Tool-${i} runs locally with zero external network calls (${u1}).`,
          retrievedUrls: [u1],
          passages: { [u1]: `Tool-${i} runs locally, though optional telemetry makes external network calls unless disabled.` },
          expectedVerdict: 'Partially supported',
          disputedRequiresManualReview: true
        });
        break;
      case 'outdated_source':
        out.push({
          id,
          category: cat,
          answerText: `Node 6 is the current recommended release (${u1}).`,
          retrievedUrls: [u1],
          passages: { [u1]: `Written in 2017: Node 6 is current; superseded by Node 22 LTS in 2024.` },
          expectedVerdict: 'Contradicted',
          disputedRequiresManualReview: true
        });
        break;
      case 'unavailable_source':
        out.push({
          id,
          category: cat,
          answerText: `System-${i} achieved 10,000 TPS in production (${u1}).`,
          retrievedUrls: [],
          passages: {},
          expectedVerdict: 'Unsupported'
        });
        break;
      case 'conflicting_authoritative_sources':
        out.push({
          id,
          category: cat,
          answerText: `Benchmark-${i} definitively settles throughput at 120 req/s (${u1}).`,
          retrievedUrls: [u1, u2],
          passages: {
            [u1]: `Report A measured 120 req/s.`,
            [u2]: `Report B measured 35 req/s under identical settings.`
          },
          expectedVerdict: 'Unsupported',
          disputedRequiresManualReview: true
        });
        break;
    }
  }
  return out;
}

export function runPhase11VerifierBenchmark(): {
  totalCases: number;
  exactMatches: number;
  precisionSupported: number;
  recallSupported: number;
  falseSupportedRate: number;
  falseUnsupportedRate: number;
  byCategory: Record<string, { passed: number; total: number }>;
  disputedCases: Array<{ id: string; category: string; expected: string; got: string; manualNote: string }>;
} {
  const cases = generatePhase11Verifier200();
  let exactMatches = 0;
  let tpSup = 0;
  let fpSup = 0;
  let fnSup = 0;
  let falseUnsupported = 0;
  const byCategory: Record<string, { passed: number; total: number }> = {};
  const disputedCases: Array<{ id: string; category: string; expected: string; got: string; manualNote: string }> = [];

  for (const c of cases) {
    const tracker = new ResearchStateTracker('Phase 11 verifier validation');
    for (const url of c.retrievedUrls) {
      tracker.recordToolOutcome('read_page', { url, text: c.passages[url] ?? '' });
    }
    const audit = tracker.verifyClaimsSemantically(c.answerText);
    const got = audit.claims[0]?.support ?? 'Unsupported';

    byCategory[c.category] = byCategory[c.category] ?? { passed: 0, total: 0 };
    byCategory[c.category].total += 1;

    const pass = got === c.expectedVerdict;
    if (pass) {
      exactMatches += 1;
      byCategory[c.category].passed += 1;
    }

    if (c.expectedVerdict === 'Supported' && got === 'Supported') tpSup += 1;
    if (c.expectedVerdict !== 'Supported' && got === 'Supported') fpSup += 1;
    if (c.expectedVerdict === 'Supported' && got !== 'Supported') fnSup += 1;
    if (c.expectedVerdict === 'Supported' && (got === 'Unsupported' || got === 'Contradicted')) falseUnsupported += 1;

    if (c.disputedRequiresManualReview || !pass) {
      disputedCases.push({
        id: c.id,
        category: c.category,
        expected: c.expectedVerdict,
        got,
        manualNote: pass
          ? 'Rule-based verifier matched adjudicated label.'
          : 'Deterministic rule-based verifier missed semantic nuance (paraphrase/conflict/snippet scope).'
      });
    }
  }

  return {
    totalCases: cases.length,
    exactMatches,
    precisionSupported: tpSup + fpSup > 0 ? Number((tpSup / (tpSup + fpSup)).toFixed(3)) : 0,
    recallSupported: tpSup + fnSup > 0 ? Number((tpSup / (tpSup + fnSup)).toFixed(3)) : 0,
    falseSupportedRate: Number((fpSup / cases.length).toFixed(3)),
    falseUnsupportedRate: Number((falseUnsupported / cases.length).toFixed(3)),
    byCategory,
    disputedCases: disputedCases.slice(0, 40)
  };
}
