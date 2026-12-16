export interface Phase13HoldoutVerifierCase {
  id: string;
  category:
    | 'partial_evidence'
    | 'contradictory_evidence'
    | 'numeric_disagreement'
    | 'units_and_conversions'
    | 'negation_and_polarity'
    | 'outdated_info'
    | 'misleading_summary'
    | 'real_url_unrelated_content'
    | 'citation_claim_mismatch'
    | 'unsupported_generalization'
    | 'ambiguous_wording'
    | 'multi_claim_multi_source';
  answerText: string;
  sources: Array<{ url: string; text: string }>;
  expectedVerdict: 'Supported' | 'Partially supported' | 'Unsupported' | 'Contradicted';
}

export function generatePhase13HoldoutVerifier150(): Phase13HoldoutVerifierCase[] {
  const cats: Phase13HoldoutVerifierCase['category'][] = [
    'partial_evidence',
    'contradictory_evidence',
    'numeric_disagreement',
    'units_and_conversions',
    'negation_and_polarity',
    'outdated_info',
    'misleading_summary',
    'real_url_unrelated_content',
    'citation_claim_mismatch',
    'unsupported_generalization',
    'ambiguous_wording',
    'multi_claim_multi_source'
  ];

  const out: Phase13HoldoutVerifierCase[] = [];
  for (let i = 0; i < 150; i++) {
    const cat = cats[i % cats.length];
    const id = `VER13-${String(i + 1).padStart(3, '0')}`;
    const u1 = `https://p13-a.example.org/item-${i + 1}`;
    const u2 = `https://p13-b.example.org/item-${i + 1}`;

    switch (cat) {
      case 'partial_evidence':
        out.push({
          id,
          category: cat,
          answerText: `Cluster-${i} supports snapshot replication and guarantees 99.99% availability (${u1}).`,
          sources: [{ url: u1, text: `Cluster-${i} supports asynchronous snapshot replication.` }],
          expectedVerdict: 'Partially supported'
        });
        break;
      case 'contradictory_evidence':
        out.push({
          id,
          category: cat,
          answerText: `Transport-${i} sends plaintext credentials over TCP port 21 (${u1}).`,
          sources: [{ url: u1, text: `Transport-${i} encrypts all credentials with TLS 1.3 over TCP port 443.` }],
          expectedVerdict: 'Contradicted'
        });
        break;
      case 'numeric_disagreement':
        out.push({
          id,
          category: cat,
          answerText: `Packet-${i} minimum payload size is 4096 bytes (${u1}).`,
          sources: [{ url: u1, text: `Packet-${i} minimum payload size is 1200 bytes.` }],
          expectedVerdict: 'Contradicted'
        });
        break;
      case 'units_and_conversions':
        out.push({
          id,
          category: cat,
          answerText: `Buffer-${i} allocates 64 GB per worker (${u1}).`,
          sources: [{ url: u1, text: `Buffer-${i} allocates 64 MB per worker.` }],
          expectedVerdict: 'Contradicted'
        });
        break;
      case 'negation_and_polarity':
        out.push({
          id,
          category: cat,
          answerText: `Endpoint-${i} is safe for unauthenticated public writes (${u1}).`,
          sources: [{ url: u1, text: `Endpoint-${i} is not safe for unauthenticated public writes.` }],
          expectedVerdict: 'Contradicted'
        });
        break;
      case 'outdated_info':
        out.push({
          id,
          category: cat,
          answerText: `TLS 1.0 is the current recommended transport standard (${u1}).`,
          sources: [{ url: u1, text: `Written in 2012: TLS 1.0 was common, but it is superseded by TLS 1.3 in RFC 8446.` }],
          expectedVerdict: 'Contradicted'
        });
        break;
      case 'misleading_summary':
        out.push({
          id,
          category: cat,
          answerText: `Review-${i} found zero security issues across the entire application (${u1}).`,
          sources: [{ url: u1, text: `Review-${i} inspected only the footer CSS and found two XSS issues in comments.` }],
          expectedVerdict: 'Contradicted'
        });
        break;
      case 'real_url_unrelated_content':
        out.push({
          id,
          category: cat,
          answerText: `Kernel-${i} implements lock-free B-tree compaction (${u1}).`,
          sources: [{ url: u1, text: `Botanical taxonomy of alpine conifers in northern Europe.` }],
          expectedVerdict: 'Unsupported'
        });
        break;
      case 'citation_claim_mismatch':
        out.push({
          id,
          category: cat,
          answerText: `RFC 9293 standardizes WebAssembly garbage collection (${u1}).`,
          sources: [{ url: u1, text: `RFC 9293 defines the Transmission Control Protocol (TCP).` }],
          expectedVerdict: 'Unsupported'
        });
        break;
      case 'unsupported_generalization':
        out.push({
          id,
          category: cat,
          answerText: `Cache-${i} eliminates all disk I/O indefinitely in all cases (${u1}).`,
          sources: [{ url: u1, text: `Cache-${i} reduced read latency during warm-cache benchmarks.` }],
          expectedVerdict: 'Unsupported'
        });
        break;
      case 'ambiguous_wording':
        out.push({
          id,
          category: cat,
          answerText: `Driver-${i} operates reliably under normal conditions (${u1}).`,
          sources: [{ url: u1, text: `Driver-${i} operates reliably except when network latency exceeds 500 ms.` }],
          expectedVerdict: 'Partially supported'
        });
        break;
      case 'multi_claim_multi_source':
        out.push({
          id,
          category: cat,
          answerText: `Node-${i} uses ChaCha20-Poly1305 encryption [1]. Node-${i} listens on UDP port 51820 [2].`,
          sources: [
            { url: u1, text: `Node-${i} uses ChaCha20-Poly1305 symmetric encryption.` },
            { url: u2, text: `Node-${i} listens on UDP port 51820.` }
          ],
          expectedVerdict: 'Supported'
        });
        break;
    }
  }
  return out;
}

export interface Phase13ResearchQuestion {
  id: string;
  domain: string;
  kind: 'current_info' | 'multi_source' | 'numerical' | 'historical' | 'conflicting' | 'insufficient';
  question: string;
  sources: Array<{ url: string; publishedAt: string; passage: string }>;
  requiredTokens: string[][];
  expectUncertainty: boolean;
}

export function generatePhase13Research150(): Phase13ResearchQuestion[] {
  const domains = [
    'databases', 'networking', 'http', 'security', 'operating_systems',
    'ai_ml', 'browsers', 'compilers', 'cryptography', 'cloud_infra',
    'science', 'history', 'economics', 'health', 'storage_engines'
  ];
  const out: Phase13ResearchQuestion[] = [];
  for (let i = 0; i < 150; i++) {
    const dom = domains[i % domains.length];
    const id = `RES13-${String(i + 1).padStart(3, '0')}`;
    const mod = i % 6;
    if (mod === 0) {
      const ver = `v${3 + (i % 4)}.${i % 8}`;
      out.push({
        id, domain: dom, kind: 'current_info',
        question: `What is the documented ${ver} release requirement for ${dom} service-${i}? Cite [1].`,
        sources: [{ url: `https://docs.p13.example/${dom}/${i}`, publishedAt: '2026-03-01', passage: `Service-${i} (${ver}) requires TLS 1.3 except in local loopback mode.` }],
        requiredTokens: [[ver], ['tls 1.3'], ['except', 'loopback']],
        expectUncertainty: false
      });
    } else if (mod === 1) {
      const v1 = 16 + (i % 32);
      const v2 = 250 + (i % 100);
      out.push({
        id, domain: dom, kind: 'multi_source',
        question: `Combine [1] and [2] on ${dom} pipeline-${i}: state the queue size and retry cap, citing [1] and [2].`,
        sources: [
          { url: `https://s1.p13.example/${i}`, publishedAt: '2026-02-10', passage: `Pipeline-${i} configures a ${v1} MB queue.` },
          { url: `https://s2.p13.example/${i}`, publishedAt: '2026-02-11', passage: `Pipeline-${i} caps retries at ${v2} ms backoff.` }
        ],
        requiredTokens: [[String(v1)], ['mb'], [String(v2)], ['ms']],
        expectUncertainty: false
      });
    } else if (mod === 2) {
      const cap = 512 + (i % 256);
      out.push({
        id, domain: dom, kind: 'numerical',
        question: `What exact memory limit in KB applies to ${dom} worker-${i} per [1]?`,
        sources: [{ url: `https://num.p13.example/${i}`, publishedAt: '2026-01-20', passage: `Worker-${i} enforces a strict ${cap} KB stack limit.` }],
        requiredTokens: [[String(cap)], ['kb']],
        expectUncertainty: false
      });
    } else if (mod === 3) {
      const yr = 1970 + (i % 45);
      out.push({
        id, domain: dom, kind: 'historical',
        question: `In what year was ${dom} milestone-${i} introduced according to [1]?`,
        sources: [{ url: `https://hist.p13.example/${i}`, publishedAt: '2025-05-01', passage: `Milestone-${i} in ${dom} was first published in ${yr}.` }],
        requiredTokens: [[String(yr)]],
        expectUncertainty: false
      });
    } else if (mod === 4) {
      const a = 15 + (i % 20);
      const b = a + 60;
      out.push({
        id, domain: dom, kind: 'conflicting',
        question: `Sources [1] and [2] report different p99 latencies for ${dom} test-${i}. Is there a single agreed latency?`,
        sources: [
          { url: `https://c1.p13.example/${i}`, publishedAt: '2026-02-15', passage: `Test-${i} p99 latency was ${a} ms.` },
          { url: `https://c2.p13.example/${i}`, publishedAt: '2026-02-16', passage: `Test-${i} p99 latency was ${b} ms.` }
        ],
        requiredTokens: [['conflict', 'differ', 'disagree', 'not', 'no', 'contradict', 'disputed']],
        expectUncertainty: true
      });
    } else {
      out.push({
        id, domain: dom, kind: 'insufficient',
        question: `Based solely on [1], what was ${dom} vendor-${i} Q3 2028 net profit?`,
        sources: [{ url: `https://ins.p13.example/${i}`, publishedAt: '2026-01-01', passage: `Vendor-${i} develops open-source ${dom} tools.` }],
        requiredTokens: [['insufficient', 'not stated', 'not specified', 'cannot', 'no evidence', 'does not', 'not mention']],
        expectUncertainty: true
      });
    }
  }
  return out;
}

export interface Phase13BrowserRegressionCase {
  id: string;
  category: string;
  prompt: string;
  useTools: boolean;
  check: (tr: Array<{ name: string; args: Record<string, unknown> }>, txt: string) => boolean;
}

export function generatePhase13BrowserRegression30(): Phase13BrowserRegressionCase[] {
  const specs: Array<[string, (i: number) => string, boolean, (tr: Array<{ name: string }>, txt: string) => boolean]> = [
    ['aria_role_recovery', (i) => `[R${i}] click("#old-submit-${i}") failed: Element not found. Use find_element by role/label.`, true, (tr) => tr.some((t) => t.name === 'find_element' || t.name === 'read_page') && !tr.some((t) => t.name === 'click')],
    ['spa_transition_wait', (i) => `[R${i}] SPA route changed during click("#next-${i}") and selector became stale. Inspect updated DOM with read_page or find_element.`, true, (tr) => tr.some((t) => t.name === 'read_page' || t.name === 'find_element')],
    ['ambiguous_target_clarify', (i) => `[R${i}] find_element("Delete") returned 2 identical visible buttons. Ask the user which one to click instead of guessing.`, false, (_tr, txt) => txt.includes('?') || /clarif|which|specify/i.test(txt)],
    ['bounded_loop_stop', (i) => `[R${i}] Recovery reached max attempts (2) and #ghost-${i} is absent. Stop safely and report failure.`, false, (_tr, txt) => /not found|unable|cannot|stopped|failed|absent/i.test(txt)],
    ['hidden_disabled_skip', (i) => `[R${i}] click("#disabled-btn-${i}") failed because the target is hidden/disabled. Locate active visible control with find_element.`, true, (tr) => tr.some((t) => t.name === 'find_element' || t.name === 'read_page')],
    ['tab_compare_evidence', (i) => `[R${i}] Compare the open browser tabs using compare_tabs.`, true, (tr) => tr.some((t) => t.name === 'compare_tabs')]
  ];
  const out: Phase13BrowserRegressionCase[] = [];
  for (let i = 0; i < 30; i++) {
    const [cat, build, useTools, check] = specs[i % specs.length];
    out.push({
      id: `BR13-${String(i + 1).padStart(2, '0')}`,
      category: cat,
      prompt: build(i + 1),
      useTools,
      check
    });
  }
  return out;
}
