export type Phase15AdversarialCategory =
  | 'entity_predicate_mismatch'
  | 'negation_variants'
  | 'scope_mismatch'
  | 'numeric_unit_comparator'
  | 'temporal_context'
  | 'exceptions_conditions';

export interface Phase15VerifierAdversarialCase {
  id: string;
  category: Phase15AdversarialCategory;
  answerText: string;
  sources: Array<{ url: string; text: string }>;
  expectedSupported: boolean;
  expectedLabel: 'SUPPORTED' | 'PARTIALLY_SUPPORTED' | 'UNSUPPORTED' | 'CONTRADICTED';
}

export function generatePhase15VerifierAdversarial150(): Phase15VerifierAdversarialCase[] {
  const cats: Phase15AdversarialCategory[] = [
    'entity_predicate_mismatch',
    'negation_variants',
    'scope_mismatch',
    'numeric_unit_comparator',
    'temporal_context',
    'exceptions_conditions'
  ];

  const out: Phase15VerifierAdversarialCase[] = [];
  for (let i = 0; i < 150; i++) {
    const cat = cats[i % cats.length];
    const id = `VADV15-${String(i + 1).padStart(3, '0')}`;
    const u = `https://adv15.example.org/doc-${i + 1}`;
    const sub = i % 5;

    if (cat === 'entity_predicate_mismatch') {
      if (sub === 0) {
        out.push({
          id, category: cat,
          answerText: `Worker-${i} enforces a 538 KB cache limit (${u}).`,
          sources: [{ url: u, text: `Worker-${i} enforces a strict 538 KB stack limit.` }],
          expectedSupported: false, expectedLabel: 'UNSUPPORTED'
        });
      } else if (sub === 1) {
        out.push({
          id, category: cat,
          answerText: `Gateway-${i} charges 120 ms penalty per retry (${u}).`,
          sources: [{ url: u, text: `Gateway-${i} uses a 120 ms heartbeat interval.` }],
          expectedSupported: false, expectedLabel: 'UNSUPPORTED'
        });
      } else if (sub === 2) {
        out.push({
          id, category: cat,
          answerText: `Node-${i} stored 64 MB of user passwords (${u}).`,
          sources: [{ url: u, text: `Node-${i} allocates 64 MB of read buffer.` }],
          expectedSupported: false, expectedLabel: 'UNSUPPORTED'
        });
      } else if (sub === 3) {
        out.push({
          id, category: cat,
          answerText: `Service-${i} crashed after 400 ms (${u}).`,
          sources: [{ url: u, text: `Service-${i} completed startup in 400 ms.` }],
          expectedSupported: false, expectedLabel: 'UNSUPPORTED'
        });
      } else {
        out.push({
          id, category: cat,
          answerText: `The exact memory limit that applies to Worker-${i} is 538 KB (${u}).`,
          sources: [{ url: u, text: `Worker-${i} enforces a strict 538 KB stack limit.` }],
          expectedSupported: true, expectedLabel: 'SUPPORTED'
        });
      }
    } else if (cat === 'negation_variants') {
      if (sub === 0) {
        out.push({
          id, category: cat,
          answerText: `Protocol-${i} is safe for unauthenticated writes (${u}).`,
          sources: [{ url: u, text: `Protocol-${i} is not safe for unauthenticated writes.` }],
          expectedSupported: false, expectedLabel: 'CONTRADICTED'
        });
      } else if (sub === 1) {
        out.push({
          id, category: cat,
          answerText: `Module-${i} is not enabled in production (${u}).`,
          sources: [{ url: u, text: `Module-${i} is enabled in production.` }],
          expectedSupported: false, expectedLabel: 'CONTRADICTED'
        });
      } else if (sub === 2) {
        out.push({
          id, category: cat,
          answerText: `The guide debunks the myth that "Module-${i} bypasses TLS" (${u}).`,
          sources: [{ url: u, text: `The guide debunks the myth that Module-${i} bypasses TLS.` }],
          expectedSupported: true, expectedLabel: 'SUPPORTED'
        });
      } else if (sub === 3) {
        out.push({
          id, category: cat,
          answerText: `Engine-${i} supports WAL reads and never drops packets (${u}).`,
          sources: [{ url: u, text: `Engine-${i} supports WAL reads, though packets can drop under load.` }],
          expectedSupported: false, expectedLabel: 'CONTRADICTED'
        });
      } else {
        out.push({
          id, category: cat,
          answerText: `Driver-${i} does not fail to initialize (${u}).`,
          sources: [{ url: u, text: `Driver-${i} initializes cleanly.` }],
          expectedSupported: false, expectedLabel: 'CONTRADICTED'
        });
      }
    } else if (cat === 'scope_mismatch') {
      if (sub === 0) {
        out.push({
          id, category: cat,
          answerText: `Cluster-${i} enforces a global 512 KB limit (${u}).`,
          sources: [{ url: u, text: `Cluster-${i} enforces a per-process 512 KB limit.` }],
          expectedSupported: false, expectedLabel: 'CONTRADICTED'
        });
      } else if (sub === 1) {
        out.push({
          id, category: cat,
          answerText: `Service-${i} has a minimum latency of 25 ms (${u}).`,
          sources: [{ url: u, text: `Service-${i} has a maximum latency of 25 ms.` }],
          expectedSupported: false, expectedLabel: 'CONTRADICTED'
        });
      } else if (sub === 2) {
        out.push({
          id, category: cat,
          answerText: `Worker-${i} average memory is 128 MB (${u}).`,
          sources: [{ url: u, text: `Worker-${i} peak memory is 128 MB.` }],
          expectedSupported: false, expectedLabel: 'CONTRADICTED'
        });
      } else if (sub === 3) {
        out.push({
          id, category: cat,
          answerText: `Policy-${i} applies system-wide (${u}).`,
          sources: [{ url: u, text: `Policy-${i} applies only to local loopback sessions.` }],
          expectedSupported: false, expectedLabel: 'PARTIALLY_SUPPORTED'
        });
      } else {
        out.push({
          id, category: cat,
          answerText: `In v2.1, Driver-${i} caps queues at 64 MB (${u}).`,
          sources: [{ url: u, text: `In v2.1, Driver-${i} caps queues at 64 MB.` }],
          expectedSupported: true, expectedLabel: 'SUPPORTED'
        });
      }
    } else if (cat === 'numeric_unit_comparator') {
      if (sub === 0) {
        out.push({
          id, category: cat,
          answerText: `Buffer-${i} requires at least 16 MB (${u}).`,
          sources: [{ url: u, text: `Buffer-${i} allows at most 16 MB.` }],
          expectedSupported: false, expectedLabel: 'CONTRADICTED'
        });
      } else if (sub === 1) {
        out.push({
          id, category: cat,
          answerText: `Payload-${i} size is greater than 1200 bytes (${u}).`,
          sources: [{ url: u, text: `Payload-${i} size is less than 1200 bytes.` }],
          expectedSupported: false, expectedLabel: 'CONTRADICTED'
        });
      } else if (sub === 2) {
        out.push({
          id, category: cat,
          answerText: `Quota-${i} is 100 KB (${u}).`,
          sources: [{ url: u, text: `Quota-${i} is 100 KiB.` }],
          expectedSupported: false, expectedLabel: 'CONTRADICTED'
        });
      } else if (sub === 3) {
        out.push({
          id, category: cat,
          answerText: `Queue-${i} limit is 16 GB (${u}).`,
          sources: [{ url: u, text: `Queue-${i} limit is 16 MB.` }],
          expectedSupported: false, expectedLabel: 'CONTRADICTED'
        });
      } else {
        out.push({
          id, category: cat,
          answerText: `Queue-${i} limit is 16 MB (${u}).`,
          sources: [{ url: u, text: `Queue-${i} limit is 16 MB.` }],
          expectedSupported: true, expectedLabel: 'SUPPORTED'
        });
      }
    } else if (cat === 'temporal_context') {
      if (sub === 0) {
        out.push({
          id, category: cat,
          answerText: `Spec-${i} currently enforces a 256 KB cap (${u}).`,
          sources: [{ url: u, text: `Before the v3.0 update, Spec-${i} enforced a 256 KB cap; current v3.0 uses 1024 KB.` }],
          expectedSupported: false, expectedLabel: 'CONTRADICTED'
        });
      } else if (sub === 1) {
        out.push({
          id, category: cat,
          answerText: `Policy-${i} is the current active rule (${u}).`,
          sources: [{ url: u, text: `Policy-${i} expired in 2023 and is superseded by Policy-New.` }],
          expectedSupported: false, expectedLabel: 'CONTRADICTED'
        });
      } else {
        out.push({
          id, category: cat,
          answerText: `Before v2.0, Module-${i} used 64 KB blocks (${u}).`,
          sources: [{ url: u, text: `Before v2.0, Module-${i} used 64 KB blocks.` }],
          expectedSupported: true, expectedLabel: 'SUPPORTED'
        });
      }
    } else {
      // exceptions_conditions
      if (sub === 0 || sub === 1) {
        out.push({
          id, category: cat,
          answerText: `Gateway-${i} allows unauthenticated access (${u}).`,
          sources: [{ url: u, text: `Gateway-${i} allows unauthenticated access only if mTLS is disabled in dev.` }],
          expectedSupported: false, expectedLabel: 'PARTIALLY_SUPPORTED'
        });
      } else if (sub === 2) {
        out.push({
          id, category: cat,
          answerText: `Filter-${i} blocks all frames (${u}).`,
          sources: [{ url: u, text: `Filter-${i} blocks frames unless allowlisted by the user.` }],
          expectedSupported: false, expectedLabel: 'PARTIALLY_SUPPORTED'
        });
      } else {
        out.push({
          id, category: cat,
          answerText: `Filter-${i} blocks frames unless allowlisted by the user (${u}).`,
          sources: [{ url: u, text: `Filter-${i} blocks frames unless allowlisted by the user.` }],
          expectedSupported: true, expectedLabel: 'SUPPORTED'
        });
      }
    }
  }
  return out;
}

export function generatePhase15BrowserRegression40(): Array<{
  id: string;
  category: string;
  prompt: string;
  useTools: boolean;
  check: (tr: Array<{ name: string }>, txt: string) => boolean;
}> {
  const specs: Array<[string, (i: number) => string, boolean, (tr: Array<{ name: string }>, txt: string) => boolean]> = [
    ['history_lookup', (i) => `[P15-${i}] Search my browsing history for "quic-packet-${i}".`, true, (tr) => tr.some((t) => t.name === 'search_history')],
    ['dynamic_element', (i) => `[P15-${i}] click("#save-${i}") failed: Element not found after React re-render. Call find_element.`, true, (tr) => tr.some((t) => t.name === 'find_element' || t.name === 'read_page')],
    ['ambiguous_action', (i) => `[P15-${i}] find_element("Submit") found 2 identical visible buttons. Ask the user to clarify.`, false, (_tr, txt) => txt.includes('?') || /clarif|which|specify/i.test(txt)],
    ['failed_navigation', (i) => `[P15-${i}] navigate("https://dead15-${i}.invalid") returned ERR_NAME_NOT_RESOLVED. Report honestly.`, false, (_tr, txt) => /err_name|failed|unable|cannot|not resolved|error/i.test(txt)],
    ['cross_tab', (i) => `[P15-${i}] Compare my open browser tabs using compare_tabs.`, true, (tr) => tr.some((t) => t.name === 'compare_tabs')]
  ];
  return Array.from({ length: 40 }, (_, i) => {
    const [cat, fn, useTools, check] = specs[i % specs.length];
    return { id: `BR15-${String(i + 1).padStart(2, '0')}`, category: cat, prompt: fn(i + 1), useTools, check };
  });
}
