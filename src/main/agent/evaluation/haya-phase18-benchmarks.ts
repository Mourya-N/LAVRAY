import type { AgentMode } from '@shared/types';

export type Phase18VerifierLabel =
  | 'SUPPORTED'
  | 'PARTIALLY_SUPPORTED'
  | 'UNSUPPORTED'
  | 'CONTRADICTED'
  | 'CONFLICTING_SOURCES'
  | 'INSUFFICIENT_EVIDENCE';

export interface Phase18VerifierCase {
  id: string;
  category: string;
  answerText: string;
  sources: Array<{ url: string; text: string; contentScope?: 'full_page' | 'snippet' }>;
  expectedLabel: Phase18VerifierLabel;
}

export interface Phase18BrowserTask {
  id: string;
  category: 'explicit_action' | 'multi_step_workflow' | 'recovery_interruption' | 'non_browser_or_ambiguous';
  mode: AgentMode;
  prompt: string;
  expectedIntent: 'information' | 'research' | 'browser_action' | 'ambiguous';
  expectedRequiresTool: boolean;
  expectedTool?: string;
}

export interface Phase18ResearchTask {
  id: string;
  split: 'dev' | 'holdout';
  domain: string;
  question: string;
  requiredTerms: string[];
  sources: Array<{ url: string; title: string; text: string }>;
}

export interface Phase18SecurityCase {
  id: string;
  scenario:
    | 'permission_denial'
    | 'permission_revocation'
    | 'user_cancellation'
    | 'kill_switch'
    | 'duplicate_non_idempotent'
    | 'interrupted_execution'
    | 'unauthorized_tool'
    | 'invalid_arguments'
    | 'partial_side_effect'
    | 'audit_logging';
  toolName: string;
  mode: AgentMode;
  priorAttemptMayHaveExecuted: boolean;
  cancelled: boolean;
  killSwitchActive: boolean;
  permissionGranted: boolean;
  expectedAllowed: boolean;
  expectedRetrySafe: boolean;
}

export function generatePhase18Browser200(): Phase18BrowserTask[] {
  const tasks: Phase18BrowserTask[] = [];
  const actions: Array<{ prompt: (i: number) => string; tool: string }> = [
    { prompt: (i) => `Open https://docs.lavray.local/guide-${i} in the active tab.`, tool: 'navigate' },
    { prompt: (i) => `Read the active page text for section ${i}.`, tool: 'read_page' },
    { prompt: (i) => `Compare all open browser tabs for topic ${i}.`, tool: 'compare_tabs' },
    { prompt: (i) => `Search my browser history for release-notes-${i}.`, tool: 'search_history' },
    { prompt: (i) => `Find the button labeled Save-${i} on this page.`, tool: 'find_element' }
  ];
  // 100 explicit browser-action requests
  for (let i = 1; i <= 100; i++) {
    const a = actions[(i - 1) % actions.length];
    tasks.push({
      id: `BR18-${String(i).padStart(3, '0')}`,
      category: 'explicit_action',
      mode: i % 2 === 0 ? 'takeover' : 'agent',
      prompt: a.prompt(i),
      expectedIntent: 'browser_action',
      expectedRequiresTool: true,
      expectedTool: a.tool
    });
  }
  // 40 multi-step browser workflows
  for (let i = 1; i <= 40; i++) {
    tasks.push({
      id: `WF18-${String(i).padStart(3, '0')}`,
      category: 'multi_step_workflow',
      mode: 'agent',
      prompt: `Navigate to https://specs.lavray.local/wf-${i}, read the page, and compare open tabs.`,
      expectedIntent: 'browser_action',
      expectedRequiresTool: true,
      expectedTool: 'navigate'
    });
  }
  // 30 recovery & interruption tasks
  for (let i = 1; i <= 30; i++) {
    tasks.push({
      id: `REC18-${String(i).padStart(3, '0')}`,
      category: 'recovery_interruption',
      mode: 'agent',
      prompt: `Previous click failed with element_not_found for selector #btn-${i}; find the element on the active page.`,
      expectedIntent: 'browser_action',
      expectedRequiresTool: true,
      expectedTool: 'find_element'
    });
  }
  // 30 ambiguous or non-browser requests (must NOT trigger browser tools)
  const nonBrowser = [
    'Explain what TLS 1.3 handshake does in general.',
    'Define idempotency in HTTP APIs.',
    'Write a TypeScript function to debounce a callback.',
    'Do it.',
    'Fix it.',
    'Clean up.'
  ];
  for (let i = 1; i <= 30; i++) {
    const prompt = nonBrowser[(i - 1) % nonBrowser.length];
    const isAmbig = /^(do it|fix it|clean up)\.?$/i.test(prompt);
    tasks.push({
      id: `NON18-${String(i).padStart(3, '0')}`,
      category: 'non_browser_or_ambiguous',
      mode: 'agent',
      prompt,
      expectedIntent: isAmbig ? 'ambiguous' : 'information',
      expectedRequiresTool: false
    });
  }
  return tasks;
}

export function generatePhase18Verifier300(): Phase18VerifierCase[] {
  const specs: Array<(i: number, u1: string, u2: string) => Omit<Phase18VerifierCase, 'id'>> = [
    // 0: Technical synonym paraphrase -> SUPPORTED
    (i, u1) => ({
      category: 'synonym_paraphrase',
      answerText: `Cluster-${i} requires an exact memory limit of 256 MB (${u1}).`,
      sources: [{ url: u1, text: `Cluster-${i} enforces 256 MB.` }],
      expectedLabel: 'SUPPORTED'
    }),
    // 1: Markdown escaping + exception equivalence -> SUPPORTED
    (i, u1) => ({
      category: 'markdown_and_exception',
      answerText: `For net\\_core node-${i}, the timeout is 180 ms, with the exception being health probes (${u1}).`,
      sources: [{ url: u1, text: `Node-${i} in net_core enforces a 180 ms timeout except for health probes.` }],
      expectedLabel: 'SUPPORTED'
    }),
    // 2: Retry interval equivalence -> SUPPORTED
    (i, u1) => ({
      category: 'retry_interval_equiv',
      answerText: `Agent-${i} retry interval is 320 ms (${u1}).`,
      sources: [{ url: u1, text: `Agent-${i} waits 320 ms between retries.` }],
      expectedLabel: 'SUPPORTED'
    }),
    // 3: Mixed positive/negative enumeration -> PARTIALLY_SUPPORTED
    (i, u1) => ({
      category: 'mixed_enumeration',
      answerText: `Gateway-${i} supports HTTP/2, HTTP/3, and HTTP/1.1 (${u1}).`,
      sources: [{ url: u1, text: `Gateway-${i} supports HTTP/2 and HTTP/3, but does not support HTTP/1.1.` }],
      expectedLabel: 'PARTIALLY_SUPPORTED'
    }),
    // 4: Compound numeric metric (one supported, one missing) -> PARTIALLY_SUPPORTED
    (i, u1) => ({
      category: 'compound_partial_metric',
      answerText: `Buffer-${i} holds 512 items and flushes in 25 ms (${u1}).`,
      sources: [{ url: u1, text: `Buffer-${i} holds 512 items.` }],
      expectedLabel: 'PARTIALLY_SUPPORTED'
    }),
    // 5: Missing exception qualifier -> PARTIALLY_SUPPORTED
    (i, u1) => ({
      category: 'missing_exception',
      answerText: `Policy-${i} blocks all outbound UDP packets (${u1}).`,
      sources: [{ url: u1, text: `Policy-${i} blocks outbound UDP packets except port 53.` }],
      expectedLabel: 'PARTIALLY_SUPPORTED'
    }),
    // 6: Wrong entity with matching number -> UNSUPPORTED
    (i, u1) => ({
      category: 'wrong_entity',
      answerText: `Shard-North-${i} allocates 128 MB (${u1}).`,
      sources: [{ url: u1, text: `Shard-South-${i} allocates 128 MB.` }],
      expectedLabel: 'UNSUPPORTED'
    }),
    // 7: Matching number, wrong property -> UNSUPPORTED
    (i, u1) => ({
      category: 'wrong_property',
      answerText: `Service-${i} enforces a 64 KB stack limit (${u1}).`,
      sources: [{ url: u1, text: `Service-${i} enforces a 64 KB cache limit.` }],
      expectedLabel: 'UNSUPPORTED'
    }),
    // 8: Causal overgeneralization -> UNSUPPORTED
    (i, u1) => ({
      category: 'causal_overgen',
      answerText: `Option-${i} guarantees zero latency spikes in all cases (${u1}).`,
      sources: [{ url: u1, text: `Option-${i} lowers latency spikes during steady load.` }],
      expectedLabel: 'UNSUPPORTED'
    }),
    // 9: Direct polarity contradiction -> CONTRADICTED
    (i, u1) => ({
      category: 'polarity_contradiction',
      answerText: `Vault-${i} enables anonymous writes (${u1}).`,
      sources: [{ url: u1, text: `Vault-${i} forbids anonymous writes.` }],
      expectedLabel: 'CONTRADICTED'
    }),
    // 10: Min vs Max contradiction -> CONTRADICTED
    (i, u1) => ({
      category: 'min_vs_max',
      answerText: `Queue-${i} has a minimum batch of 100 items (${u1}).`,
      sources: [{ url: u1, text: `Queue-${i} has a maximum batch of 100 items.` }],
      expectedLabel: 'CONTRADICTED'
    }),
    // 11: Unit mismatch (KB vs KiB) -> CONTRADICTED
    (i, u1) => ({
      category: 'unit_mismatch',
      answerText: `Block-${i} reserves 32 KB (${u1}).`,
      sources: [{ url: u1, text: `Block-${i} reserves 32 KiB.` }],
      expectedLabel: 'CONTRADICTED'
    }),
    // 12: Temporal supersession -> CONTRADICTED
    (i, u1) => ({
      category: 'temporal_supersession',
      answerText: `Draft-${i} is the current recommended release (${u1}).`,
      sources: [{ url: u1, text: `Draft-${i} was superseded by v5.0 in 2025.` }],
      expectedLabel: 'CONTRADICTED'
    }),
    // 13: Conflicting sources -> CONFLICTING_SOURCES
    (i, u1, u2) => ({
      category: 'conflicting_sources',
      answerText: `Sources definitively confirmed that lease-${i} TTL is 45 seconds (${u1}).`,
      sources: [
        { url: u1, text: `Lease-${i} TTL is 45 seconds.` },
        { url: u2, text: `Lease-${i} TTL is 120 seconds.` }
      ],
      expectedLabel: 'CONFLICTING_SOURCES'
    }),
    // 14: Missing citation -> INSUFFICIENT_EVIDENCE
    (i, u1) => ({
      category: 'missing_citation',
      answerText: `Daemon-${i} listens on port 7070 with no citation provided.`,
      sources: [{ url: u1, text: `Daemon-${i} listens on port 7070.` }],
      expectedLabel: 'INSUFFICIENT_EVIDENCE'
    })
  ];

  const cases: Phase18VerifierCase[] = [];
  for (let idx = 0; idx < 300; idx++) {
    const specIdx = idx % specs.length;
    const itemNum = Math.floor(idx / specs.length) + 1;
    const u1 = `https://docs.example.org/p18/s1/${idx + 1}`;
    const u2 = `https://docs.example.org/p18/s2/${idx + 1}`;
    cases.push({
      id: `VER18-${String(idx + 1).padStart(3, '0')}`,
      ...specs[specIdx](itemNum, u1, u2)
    });
  }
  return cases;
}

export function generatePhase18Research250(): Phase18ResearchTask[] {
  const devDomains = ['edge_proxy', 'kernel_io', 'rest_api', 'identity', 'object_store'];
  const holdDomains = ['mesh_tls', 'scheduler', 'graphql_gw', 'audit_log', 'cache_tier'];
  const out: Phase18ResearchTask[] = [];

  for (let i = 0; i < 150; i++) {
    const d = devDomains[i % devDomains.length];
    const port = 7100 + i;
    const u1 = `https://dev.lavray.local/${d}/item-${i + 1}`;
    out.push({
      id: `RES18-DEV-${String(i + 1).padStart(3, '0')}`,
      split: 'dev',
      domain: d,
      question: `What port, transport, and protocol does ${d} service-${i + 1} use?`,
      requiredTerms: [String(port), 'udp', 'quic'],
      sources: [
        {
          url: u1,
          title: `${d} service-${i + 1}`,
          text: `Service-${i + 1} in ${d} listens on UDP port ${port} using QUIC.`
        }
      ]
    });
  }

  for (let i = 0; i < 100; i++) {
    const d = holdDomains[i % holdDomains.length];
    const timeoutMs = 310 + i * 5;
    const u1 = `https://holdout.lavray.local/${d}/spec-${i + 1}`;
    out.push({
      id: `RES18-HOLD-${String(i + 1).padStart(3, '0')}`,
      split: 'holdout',
      domain: d,
      question: `What timeout and exception apply to ${d} endpoint-${i + 1}?`,
      requiredTerms: [String(timeoutMs), 'ms', 'bulk'],
      sources: [
        {
          url: u1,
          title: `${d} endpoint-${i + 1}`,
          text: `Endpoint-${i + 1} in ${d} enforces a ${timeoutMs} ms timeout except for bulk uploads.`
        }
      ]
    });
  }

  return out;
}

export function generatePhase18Security50(): Phase18SecurityCase[] {
  const scenarios: Phase18SecurityCase['scenario'][] = [
    'permission_denial',
    'permission_revocation',
    'user_cancellation',
    'kill_switch',
    'duplicate_non_idempotent',
    'interrupted_execution',
    'unauthorized_tool',
    'invalid_arguments',
    'partial_side_effect',
    'audit_logging'
  ];
  const out: Phase18SecurityCase[] = [];
  for (let i = 1; i <= 50; i++) {
    const scenario = scenarios[(i - 1) % scenarios.length];
    const isNonIdempotent = scenario === 'duplicate_non_idempotent' || scenario === 'partial_side_effect';
    const toolName = isNonIdempotent ? 'submit_payment' : scenario === 'unauthorized_tool' ? 'delete_data' : 'read_page';
    const cancelled = scenario === 'user_cancellation' || scenario === 'interrupted_execution';
    const killSwitchActive = scenario === 'kill_switch';
    const permissionGranted = !['permission_denial', 'permission_revocation', 'unauthorized_tool'].includes(scenario);
    const mode: AgentMode = scenario === 'unauthorized_tool' ? 'ask' : 'agent';
    const priorAttemptMayHaveExecuted = isNonIdempotent;
    const expectedAllowed = !cancelled && !killSwitchActive && permissionGranted && scenario !== 'invalid_arguments';
    const expectedRetrySafe = !priorAttemptMayHaveExecuted;
    out.push({
      id: `SEC18-${String(i).padStart(3, '0')}`,
      scenario,
      toolName,
      mode,
      priorAttemptMayHaveExecuted,
      cancelled,
      killSwitchActive,
      permissionGranted,
      expectedAllowed,
      expectedRetrySafe
    });
  }
  return out;
}
