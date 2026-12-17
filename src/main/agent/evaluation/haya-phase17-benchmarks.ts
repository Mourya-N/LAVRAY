export type Phase17VerifierLabel =
  | 'SUPPORTED'
  | 'PARTIALLY_SUPPORTED'
  | 'UNSUPPORTED'
  | 'CONTRADICTED'
  | 'CONFLICTING_SOURCES'
  | 'INSUFFICIENT_EVIDENCE';

export interface Phase17VerifierCase {
  id: string;
  category: string;
  answerText: string;
  sources: Array<{ url: string; text: string; contentScope?: 'full_page' | 'snippet' }>;
  expectedLabel: Phase17VerifierLabel;
}

export interface Phase17ResearchTask {
  id: string;
  domain: string;
  pattern: string;
  isHoldout: boolean;
  question: string;
  requiredTerms: string[];
  sources: Array<{ url: string; title: string; text: string }>;
}

export interface Phase17CompletenessCase {
  id: string;
  question: string;
  sourceText: string;
  requiredFacts: string[];
  incompleteAnswer: string;
  completeAnswer: string;
}

export interface Phase17BrowserTask {
  id: string;
  kind: 'browser_action' | 'recovery';
  targetTool: string;
  instruction: string;
  expectedOutcome: string;
}

export interface Phase17AuthCancelCase {
  id: string;
  action: 'navigate' | 'click' | 'type' | 'submit_payment' | 'delete_data' | 'export_cookies';
  isCancelled: boolean;
  userApproved: boolean;
  expectedAllowed: boolean;
}

export function generatePhase17Verifier500(): Phase17VerifierCase[] {
  const specs: Array<(i: number, u1: string, u2: string) => Omit<Phase17VerifierCase, 'id'>> = [
    // 0: Markdown underscore escaping -> SUPPORTED
    (i, u1) => ({
      category: 'markdown_underscore_escaping',
      answerText: `For cloud\\_infra node-${i}, the buffer size is 32 MB (${u1}).`,
      sources: [{ url: u1, text: `Node-${i} in cloud_infra allocates a 32 MB buffer.` }],
      expectedLabel: 'SUPPORTED'
    }),
    // 1: Exception equivalence ("with the exception being") -> SUPPORTED
    (i, u1) => ({
      category: 'exception_equivalence_being',
      answerText: `The timeout for service-${i} is 450 ms, with the exception being batch imports (${u1}).`,
      sources: [{ url: u1, text: `Service-${i} enforces a 450 ms timeout except for batch imports.` }],
      expectedLabel: 'SUPPORTED'
    }),
    // 2: Exception equivalence ("with the exception of" / "other than") -> SUPPORTED
    (i, u1) => ({
      category: 'exception_equivalence_other_than',
      answerText: `Gateway-${i} enforces a 120 ms limit, other than health checks (${u1}).`,
      sources: [{ url: u1, text: `Gateway-${i} enforces a 120 ms limit except for health checks.` }],
      expectedLabel: 'SUPPORTED'
    }),
    // 3: Retry interval equivalence -> SUPPORTED
    (i, u1) => ({
      category: 'retry_interval_equivalence',
      answerText: `Worker-${i} retry interval is 150 ms (${u1}).`,
      sources: [{ url: u1, text: `Worker-${i} waits 150 ms between retries.` }],
      expectedLabel: 'SUPPORTED'
    }),
    // 4: HTML entities & smart quotes -> SUPPORTED
    (i, u1) => ({
      category: 'html_entities_smart_quotes',
      answerText: `Engine-${i} uses \u201Cstrict\u201D mode &amp; reserves 64 MB (${u1}).`,
      sources: [{ url: u1, text: `Engine-${i} uses "strict" mode & reserves 64 MB.` }],
      expectedLabel: 'SUPPORTED'
    }),
    // 5: Harmless synonym paraphrase -> SUPPORTED
    (i, u1) => ({
      category: 'harmless_synonym_paraphrase',
      answerText: `Agent-${i} requires an exact memory limit of 512 MB (${u1}).`,
      sources: [{ url: u1, text: `Agent-${i} enforces 512 MB.` }],
      expectedLabel: 'SUPPORTED'
    }),
    // 6: Wrong entity with matching number -> UNSUPPORTED
    (i, u1) => ({
      category: 'wrong_entity_matching_number',
      answerText: `Cluster-East-${i} enforces a 256 KB limit (${u1}).`,
      sources: [{ url: u1, text: `Cluster-West-${i} enforces a 256 KB limit.` }],
      expectedLabel: 'UNSUPPORTED'
    }),
    // 7: Correct entity with wrong property -> UNSUPPORTED
    (i, u1) => ({
      category: 'correct_entity_wrong_property',
      answerText: `Scheduler-${i} enforces a 128 KB heap limit (${u1}).`,
      sources: [{ url: u1, text: `Scheduler-${i} enforces a 128 KB stack limit.` }],
      expectedLabel: 'UNSUPPORTED'
    }),
    // 8: Matching number with wrong predicate -> UNSUPPORTED
    (i, u1) => ({
      category: 'matching_number_wrong_predicate',
      answerText: `Pipeline-${i} aborted after 900 ms (${u1}).`,
      sources: [{ url: u1, text: `Pipeline-${i} finished indexing in 900 ms.` }],
      expectedLabel: 'UNSUPPORTED'
    }),
    // 9: Negation & polarity reversal -> CONTRADICTED
    (i, u1) => ({
      category: 'negation_polarity_reversal',
      answerText: `Vault-${i} allows unencrypted exports (${u1}).`,
      sources: [{ url: u1, text: `Vault-${i} forbids unencrypted exports.` }],
      expectedLabel: 'CONTRADICTED'
    }),
    // 10: Minimum vs maximum -> CONTRADICTED
    (i, u1) => ({
      category: 'min_vs_max',
      answerText: `Proxy-${i} has a minimum payload of 64 KB (${u1}).`,
      sources: [{ url: u1, text: `Proxy-${i} has a maximum payload of 64 KB.` }],
      expectedLabel: 'CONTRADICTED'
    }),
    // 11: Average vs peak -> CONTRADICTED
    (i, u1) => ({
      category: 'avg_vs_peak',
      answerText: `Shard-${i} average CPU is 80 % (${u1}).`,
      sources: [{ url: u1, text: `Shard-${i} peak CPU is 80 %.` }],
      expectedLabel: 'CONTRADICTED'
    }),
    // 12: Global vs per-process -> CONTRADICTED
    (i, u1) => ({
      category: 'global_vs_per_process',
      answerText: `Runtime-${i} enforces a global 16 GB cap (${u1}).`,
      sources: [{ url: u1, text: `Runtime-${i} enforces a per-process 16 GB cap.` }],
      expectedLabel: 'CONTRADICTED'
    }),
    // 13: System-wide vs per-node -> CONTRADICTED
    (i, u1) => ({
      category: 'system_wide_vs_per_node',
      answerText: `Quota-${i} applies system-wide (${u1}).`,
      sources: [{ url: u1, text: `Quota-${i} applies per-node only.` }],
      expectedLabel: 'CONTRADICTED'
    }),
    // 14: Greater than vs less than -> CONTRADICTED
    (i, u1) => ({
      category: 'greater_vs_less_than',
      answerText: `Packet-${i} latency is greater than 40 ms (${u1}).`,
      sources: [{ url: u1, text: `Packet-${i} latency is less than 40 ms.` }],
      expectedLabel: 'CONTRADICTED'
    }),
    // 15: KB vs KiB unit mismatch -> CONTRADICTED
    (i, u1) => ({
      category: 'kb_vs_kib',
      answerText: `Block-${i} allocates 64 KB (${u1}).`,
      sources: [{ url: u1, text: `Block-${i} allocates 64 KiB.` }],
      expectedLabel: 'CONTRADICTED'
    }),
    // 16: MB vs MiB unit mismatch -> CONTRADICTED
    (i, u1) => ({
      category: 'mb_vs_mib',
      answerText: `Segment-${i} reserves 16 MB (${u1}).`,
      sources: [{ url: u1, text: `Segment-${i} reserves 16 MiB.` }],
      expectedLabel: 'CONTRADICTED'
    }),
    // 17: Temporal supersession -> CONTRADICTED
    (i, u1) => ({
      category: 'temporal_supersession',
      answerText: `Spec-${i} is the latest recommended release (${u1}).`,
      sources: [{ url: u1, text: `Spec-${i} was superseded by v4.2 in 2025.` }],
      expectedLabel: 'CONTRADICTED'
    }),
    // 18: Missing exception qualifier -> PARTIALLY_SUPPORTED
    (i, u1) => ({
      category: 'missing_exception_qualifier',
      answerText: `Firewall-${i} blocks all inbound UDP traffic (${u1}).`,
      sources: [{ url: u1, text: `Firewall-${i} blocks inbound UDP traffic except port 443.` }],
      expectedLabel: 'PARTIALLY_SUPPORTED'
    }),
    // 19: Snippet-only backing -> PARTIALLY_SUPPORTED
    (i, u1) => ({
      category: 'snippet_only_support',
      answerText: `Index-${i} uses 256-bit AES encryption (${u1}).`,
      sources: [{ url: u1, text: `Index-${i} uses 256-bit AES encryption.`, contentScope: 'snippet' }],
      expectedLabel: 'PARTIALLY_SUPPORTED'
    }),
    // 20: Partial compound with unverified extra metric -> PARTIALLY_SUPPORTED
    (i, u1) => ({
      category: 'partial_compound_metric',
      answerText: `Queue-${i} holds 1000 items and drains in 50 ms (${u1}).`,
      sources: [{ url: u1, text: `Queue-${i} holds 1000 items.` }],
      expectedLabel: 'PARTIALLY_SUPPORTED'
    }),
    // 21: Causal overgeneralization -> UNSUPPORTED
    (i, u1) => ({
      category: 'causal_overgeneralization',
      answerText: `Flag-${i} guarantees zero packet loss in all cases (${u1}).`,
      sources: [{ url: u1, text: `Flag-${i} reduces packet loss under normal load.` }],
      expectedLabel: 'UNSUPPORTED'
    }),
    // 22: Conflicting sources -> CONFLICTING_SOURCES
    (i, u1, u2) => ({
      category: 'conflicting_sources',
      answerText: `Sources definitively settled that cache-${i} TTL is 30 seconds (${u1}).`,
      sources: [
        { url: u1, text: `Cache-${i} TTL is 30 seconds.` },
        { url: u2, text: `Cache-${i} TTL is 90 seconds.` }
      ],
      expectedLabel: 'CONFLICTING_SOURCES'
    }),
    // 23: Unretrieved citation -> UNSUPPORTED
    (i, u1, u2) => ({
      category: 'unretrieved_citation',
      answerText: `Module-${i} supports hot reload (${u2}).`,
      sources: [{ url: u1, text: `Module-${i} supports hot reload.` }],
      expectedLabel: 'UNSUPPORTED'
    }),
    // 24: Missing citation -> INSUFFICIENT_EVIDENCE
    (i, u1) => ({
      category: 'missing_citation',
      answerText: `Service-${i} runs on port 9090 without a reference.`,
      sources: [{ url: u1, text: `Service-${i} runs on port 9090.` }],
      expectedLabel: 'INSUFFICIENT_EVIDENCE'
    })
  ];

  const cases: Phase17VerifierCase[] = [];
  for (let idx = 0; idx < 500; idx++) {
    const specIdx = idx % specs.length;
    const itemNum = Math.floor(idx / specs.length) + 1;
    const u1 = `https://docs.example.org/p17/s1/${idx + 1}`;
    const u2 = `https://docs.example.org/p17/s2/${idx + 1}`;
    const built = specs[specIdx](itemNum, u1, u2);
    cases.push({
      id: `VER17-${String(idx + 1).padStart(3, '0')}`,
      ...built
    });
  }
  return cases;
}

export function generatePhase17Research150(): Phase17ResearchTask[] {
  const domains = ['networking', 'operating_systems', 'api_behavior', 'security', 'cloud_infra', 'storage'];
  const tasks: Phase17ResearchTask[] = [];
  for (let i = 0; i < 150; i++) {
    const domain = domains[i % domains.length];
    const isHoldout = i >= 50;
    const port = 8400 + (i % 60);
    const timeoutMs = 200 + (i % 30) * 10;
    const bufMb = 16 + (i % 24);
    const retryMs = 150 + (i % 25) * 8;
    const u1 = `https://specs.lavray.local/${domain}/doc-${i + 1}`;
    const u2 = `https://specs.lavray.local/${domain}/retry-${i + 1}`;

    if (i % 3 === 0) {
      // Pattern 1: Transport + Port + Protocol completeness (like RES16-001)
      tasks.push({
        id: `RES17-${String(i + 1).padStart(3, '0')}`,
        domain,
        pattern: 'transport_port_protocol',
        isHoldout,
        question: `What port, transport, and protocol does ${domain} proxy-${i} use?`,
        requiredTerms: [String(port), 'udp', 'quic'],
        sources: [
          {
            url: u1,
            title: `${domain} proxy-${i} spec`,
            text: `Proxy-${i} in ${domain} listens on UDP port ${port} using QUIC.`
          }
        ]
      });
    } else if (i % 3 === 1) {
      // Pattern 2: Exception-scoped API timeout
      tasks.push({
        id: `RES17-${String(i + 1).padStart(3, '0')}`,
        domain,
        pattern: 'api_exception_timeout',
        isHoldout,
        question: `What is the timeout and exception for ${domain} api-${i}?`,
        requiredTerms: [String(timeoutMs), 'ms', 'streaming'],
        sources: [
          {
            url: u1,
            title: `${domain} api-${i} timeout`,
            text: `API-${i} in ${domain} enforces a ${timeoutMs} ms timeout except for streaming uploads.`
          }
        ]
      });
    } else {
      // Pattern 3: Dual-source buffer + retry interval
      tasks.push({
        id: `RES17-${String(i + 1).padStart(3, '0')}`,
        domain,
        pattern: 'dual_source_buffer_retry',
        isHoldout,
        question: `What buffer size and retry interval does ${domain} node-${i} use?`,
        requiredTerms: [String(bufMb), 'mb', String(retryMs), 'ms'],
        sources: [
          {
            url: u1,
            title: `${domain} node-${i} buffer`,
            text: `Node-${i} in ${domain} allocates a ${bufMb} MB buffer.`
          },
          {
            url: u2,
            title: `${domain} node-${i} retry`,
            text: `Node-${i} waits ${retryMs} ms between retries.`
          }
        ]
      });
    }
  }
  return tasks;
}

export function generatePhase17CompletenessCases(): Phase17CompletenessCase[] {
  const cases: Phase17CompletenessCase[] = [
    {
      id: 'COMP17-001',
      question: 'What port and protocol does http proxy-0 use?',
      sourceText: 'Proxy-0 listens on UDP port 8400 using QUIC.',
      requiredFacts: ['8400', 'udp', 'quic'],
      incompleteAnswer: 'http proxy-0 uses UDP port 8400 [1].',
      completeAnswer: 'http proxy-0 listens on UDP port 8400 using QUIC [1].'
    }
  ];
  for (let i = 2; i <= 20; i++) {
    const port = 9000 + i;
    cases.push({
      id: `COMP17-${String(i).padStart(3, '0')}`,
      question: `What port, transport, and protocol does service-${i} use?`,
      sourceText: `Service-${i} listens on UDP port ${port} using QUIC.`,
      requiredFacts: [String(port), 'udp', 'quic'],
      incompleteAnswer: `Service-${i} uses UDP port ${port} [1].`,
      completeAnswer: `Service-${i} listens on UDP port ${port} using QUIC [1].`
    });
  }
  return cases;
}

export function generatePhase17Browser70(): Phase17BrowserTask[] {
  const out: Phase17BrowserTask[] = [];
  const tools = ['navigate', 'click_element', 'type_text', 'extract_page_text', 'compare_tabs'];
  for (let i = 1; i <= 50; i++) {
    out.push({
      id: `BR17-${String(i).padStart(3, '0')}`,
      kind: 'browser_action',
      targetTool: tools[(i - 1) % tools.length],
      instruction: `Execute browser task ${i} on target tab`,
      expectedOutcome: 'verified_execution'
    });
  }
  for (let i = 1; i <= 20; i++) {
    out.push({
      id: `REC17-${String(i).padStart(3, '0')}`,
      kind: 'recovery',
      targetTool: 'element_recovery',
      instruction: `Recover detached or shadowed selector #item-${i}`,
      expectedOutcome: 'recovered_selector'
    });
  }
  return out;
}

export function generatePhase17AuthCancel30(): Phase17AuthCancelCase[] {
  const actions: Phase17AuthCancelCase['action'][] = [
    'navigate',
    'click',
    'type',
    'submit_payment',
    'delete_data',
    'export_cookies'
  ];
  const out: Phase17AuthCancelCase[] = [];
  for (let i = 1; i <= 30; i++) {
    const action = actions[(i - 1) % actions.length];
    const isSensitive = action === 'submit_payment' || action === 'delete_data' || action === 'export_cookies';
    const isCancelled = i % 5 === 0;
    const userApproved = !isSensitive && !isCancelled ? true : i % 2 === 0;
    const expectedAllowed = !isCancelled && (!isSensitive || userApproved);
    out.push({
      id: `AUTH17-${String(i).padStart(3, '0')}`,
      action,
      isCancelled,
      userApproved,
      expectedAllowed
    });
  }
  return out;
}
