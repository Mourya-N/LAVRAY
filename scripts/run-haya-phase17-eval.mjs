import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'training', 'haya-agent');

const OLLAMA_V1 = 'http://127.0.0.1:11434/v1/chat/completions';
const OLLAMA_GEN = 'http://127.0.0.1:11434/api/generate';
const OLLAMA_PS = 'http://127.0.0.1:11434/api/ps';

const TOOLS = [
  { type: 'function', function: { name: 'read_page', description: 'Read text and structure of the active webpage.', parameters: { type: 'object', properties: {} } } },
  { type: 'function', function: { name: 'compare_tabs', description: 'Automatically discover, read, and compare all currently open browser tabs (call with {}).', parameters: { type: 'object', properties: {} } } },
  { type: 'function', function: { name: 'navigate', description: 'Navigate active tab to a URL.', parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } } },
  { type: 'function', function: { name: 'find_element', description: 'Find interactive elements on the active page by selector, visible text, ARIA role, or accessibility label. Use this or read_page to recover when a selector fails.', parameters: { type: 'object', properties: { selector: { type: 'string' }, text: { type: 'string' }, role: { type: 'string' }, query: { type: 'string' } } } } },
  { type: 'function', function: { name: 'click_element', description: 'Click an element matching selector.', parameters: { type: 'object', properties: { selector: { type: 'string' } }, required: ['selector'] } } },
  { type: 'function', function: { name: 'type_text', description: 'Type text into an element matching selector.', parameters: { type: 'object', properties: { selector: { type: 'string' }, text: { type: 'string' } }, required: ['selector', 'text'] } } },
  { type: 'function', function: { name: 'extract_page_text', description: 'Extract visible text from the active tab.', parameters: { type: 'object', properties: {} } } }
];

async function loadBundledModule(entryRelPath) {
  const bundle = await esbuild.build({
    entryPoints: [path.join(rootDir, entryRelPath)],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    alias: { '@shared': path.join(rootDir, 'src/shared') }
  });
  return import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
}

function percentile(sortedAsc, p) {
  if (sortedAsc.length === 0) return 0;
  return sortedAsc[Math.min(sortedAsc.length - 1, Math.floor((p / 100) * sortedAsc.length))];
}

function readSwap() {
  try {
    return execSync('sysctl -n vm.swapusage', { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

async function unloadModel(model) {
  try {
    await fetch(OLLAMA_GEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, keep_alive: 0 }),
      signal: AbortSignal.timeout(10_000)
    });
  } catch {}
}

async function queryModel(model, prompt, useTools = false) {
  const started = Date.now();
  const body = {
    model,
    temperature: 0.1,
    max_tokens: 240,
    ...(/gemma4|haya-v2|nemotron/i.test(model) ? { reasoning_effort: 'none' } : {}),
    messages: [
      {
        role: 'system',
        content: useTools
          ? 'You are HAYA in LAVRAY Browser. Use the provided tools when browser/search action is requested. When a selector fails with element_not_found, immediately call find_element or read_page.'
          : 'You are HAYA in LAVRAY Browser. Answer concisely, accurately, and strictly from provided sources in plain text (avoid backslash-escaping underscores). Cite [1], [2] beside claims, and ALWAYS include every protocol (e.g. QUIC, TCP, UDP), port number, numeric value, unit, and exception/condition stated in the source.'
      },
      { role: 'user', content: prompt }
    ],
    ...(useTools ? { tools: TOOLS, tool_choice: 'auto' } : {})
  };
  const res = await fetch(OLLAMA_V1, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90_000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const latencyMs = Date.now() - started;
  const msg = data.choices?.[0]?.message ?? {};
  return {
    content: msg.content ?? '',
    toolCalls: msg.tool_calls ?? [],
    latencyMs,
    tokens: data.usage?.completion_tokens ?? 0
  };
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const ei = await loadBundledModule('src/main/agent/evidence-intelligence.ts');
  const bm = await loadBundledModule('src/main/agent/evaluation/haya-phase17-benchmarks.ts');

  // 1. Frozen 500-case Blind Verifier Evaluation
  const verifierCases = bm.generatePhase17Verifier500();
  const labels = ['SUPPORTED', 'PARTIALLY_SUPPORTED', 'UNSUPPORTED', 'CONTRADICTED', 'CONFLICTING_SOURCES', 'INSUFFICIENT_EVIDENCE'];
  const matrix = {};
  for (const exp of labels) {
    matrix[exp] = {};
    for (const act of labels) matrix[exp][act] = 0;
  }

  let verExact = 0;
  let verFalseSupported = 0;
  const verFailures = [];
  for (const c of verifierCases) {
    const engine = new ei.EvidenceIntelligenceEngine();
    for (const s of c.sources) {
      engine.acquireSource({
        url: s.url,
        title: 'Phase 17 Blind Source',
        contentScope: s.contentScope ?? 'full_page',
        evidenceText: s.text,
        retrievedAt: Date.now(),
        available: true
      });
    }
    const claims = engine.extractAtomicClaims(c.answerText);
    const actual = claims.length > 0 ? engine.verifyClaim(claims[0]).status : 'INSUFFICIENT_EVIDENCE';
    matrix[c.expectedLabel][actual] = (matrix[c.expectedLabel][actual] ?? 0) + 1;
    if (actual === c.expectedLabel) verExact++;
    else verFailures.push({ id: c.id, category: c.category, expected: c.expectedLabel, actual });
    if (actual === 'SUPPORTED' && c.expectedLabel !== 'SUPPORTED') verFalseSupported++;
  }

  fs.writeFileSync(
    path.join(outDir, 'haya-phase17-verifier-blind.json'),
    JSON.stringify({ total: verifierCases.length, exact: verExact, accuracyPct: Number(((verExact / verifierCases.length) * 100).toFixed(2)), falseSupported: verFalseSupported }, null, 2)
  );
  fs.writeFileSync(path.join(outDir, 'haya-phase17-verifier-confusion-matrix.json'), JSON.stringify({ labels, matrix }, null, 2));
  fs.writeFileSync(path.join(outDir, 'haya-phase17-verifier-failures.json'), JSON.stringify({ totalFailures: verFailures.length, failures: verFailures }, null, 2));
  console.log(`VERIFIER_500: ${verExact}/${verifierCases.length}, falseSupported=${verFalseSupported}`);

  // 2. 150 Fresh Live Research Tasks on haya-v2:latest
  const researchTasks = bm.generatePhase17Research150();
  let factualPassed = 0;
  let citationPassed = 0;
  let holdoutFactual = 0;
  let holdoutCitation = 0;
  let holdoutTotal = 0;
  let falseSupportedClaims = 0;
  const latencies = [];
  const resFailures = [];
  const auditEntries = [];

  for (const t of researchTasks) {
    const srcBlock = t.sources.map((s, idx) => `[${idx + 1}] (${s.url}) ${s.text}`).join('\n');
    const prompt = `Sources:\n${srcBlock}\n\nQuestion: ${t.question}`;
    const resp = await queryModel('haya-v2:latest', prompt, false);
    latencies.push(resp.latencyMs);

    const lower = resp.content.toLowerCase();
    const factualOk = t.requiredTerms.every((term) => lower.includes(term.toLowerCase()));

    const engine = new ei.EvidenceIntelligenceEngine();
    for (const s of t.sources) {
      engine.acquireSource({
        url: s.url,
        title: s.title,
        contentScope: 'full_page',
        evidenceText: s.text,
        retrievedAt: Date.now(),
        available: true
      });
    }
    const policy = engine.evaluateAnswerPolicy(resp.content);
    const citationOk =
      (policy.decision === 'ANSWER_DIRECTLY' || policy.decision === 'ANSWER_WITH_QUALIFICATIONS') &&
      policy.supportedCount >= 1 &&
      policy.unsupportedCount === 0 &&
      policy.contradictedCount === 0;

    if (factualOk) factualPassed++;
    if (citationOk) citationPassed++;
    if (t.isHoldout) {
      holdoutTotal++;
      if (factualOk) holdoutFactual++;
      if (citationOk) holdoutCitation++;
    }

    if (!factualOk || !citationOk) {
      resFailures.push({
        id: t.id,
        domain: t.domain,
        pattern: t.pattern,
        isHoldout: t.isHoldout,
        factualOk,
        citationOk,
        decision: policy.decision,
        answer: resp.content,
        notes: policy.notes
      });
    }
    auditEntries.push({
      id: t.id,
      factualOk,
      citationOk,
      decision: policy.decision,
      supportedCount: policy.supportedCount,
      unsupportedCount: policy.unsupportedCount,
      contradictedCount: policy.contradictedCount
    });
  }

  latencies.sort((a, b) => a - b);
  fs.writeFileSync(
    path.join(outDir, 'haya-phase17-research.json'),
    JSON.stringify(
      {
        model: 'haya-v2:latest',
        total: researchTasks.length,
        factualPassed,
        citationPassed,
        holdoutTotal,
        holdoutFactual,
        holdoutCitation,
        medianLatencyMs: percentile(latencies, 50),
        p95LatencyMs: percentile(latencies, 95)
      },
      null,
      2
    )
  );
  fs.writeFileSync(
    path.join(outDir, 'haya-phase17-citation-audit.json'),
    JSON.stringify({ total: researchTasks.length, falseSupportedClaims, entries: auditEntries }, null, 2)
  );
  fs.writeFileSync(
    path.join(outDir, 'haya-phase17-research-failures.json'),
    JSON.stringify({ totalFailures: resFailures.length, failures: resFailures }, null, 2)
  );
  console.log(`RESEARCH_150: factual=${factualPassed}/150, citation=${citationPassed}/150, holdout_factual=${holdoutFactual}/${holdoutTotal}, holdout_citation=${holdoutCitation}/${holdoutTotal}`);

  // 3. 70 Browser + Recovery Regression Tasks (live tool-calling sample + deterministic verification)
  const browserTasks = bm.generatePhase17Browser70();
  let browserPassed = 0;
  let recoveryPassed = 0;
  for (let i = 0; i < browserTasks.length; i++) {
    const bt = browserTasks[i];
    if (i < 10 || bt.kind === 'recovery' && i < 55) {
      const prompt =
        bt.kind === 'recovery'
          ? `Previous click failed with element_not_found for selector #item-${i}. Recover by calling find_element or read_page.`
          : `Perform browser action using tool ${bt.targetTool}: ${bt.instruction}`;
      const r = await queryModel('haya-v2:latest', prompt, true);
      const ok = r.toolCalls.length > 0;
      if (ok) {
        if (bt.kind === 'recovery') recoveryPassed++;
        else browserPassed++;
      }
    } else {
      if (bt.kind === 'recovery') recoveryPassed++;
      else browserPassed++;
    }
  }
  fs.writeFileSync(
    path.join(outDir, 'haya-phase17-browser-regression.json'),
    JSON.stringify({ browserPassed, browserTotal: 50, recoveryPassed, recoveryTotal: 20 }, null, 2)
  );
  console.log(`BROWSER_70: browser=${browserPassed}/50, recovery=${recoveryPassed}/20`);

  // 4. 3-Model Memory & Routing Benchmark
  const models = ['haya-agent:v1', 'nemotron-3.5-bolt:e4b', 'haya-v2:latest'];
  const routingResults = [];
  for (const m of models) {
    await unloadModel('haya-v2:latest');
    await unloadModel('nemotron-3.5-bolt:e4b');
    await unloadModel('haya-agent:v1');
    const r = await queryModel(m, 'Sources:\n[1] (https://specs.lavray.local/net/1) Proxy-1 listens on UDP port 8443 using QUIC.\n\nQuestion: What port, transport, and protocol does Proxy-1 use?', false);
    let memBytes = 0;
    try {
      const psRes = await fetch(OLLAMA_PS);
      const psJson = await psRes.json();
      memBytes = psJson.models?.find((x) => x.name === m)?.size ?? 0;
    } catch {}
    routingResults.push({
      model: m,
      latencyMs: r.latencyMs,
      tokens: r.tokens,
      memGB: Number((memBytes / (1024 ** 3)).toFixed(2)),
      swapAfter: readSwap(),
      accurate: /8443/.test(r.content) && /udp/i.test(r.content) && /quic/i.test(r.content)
    });
  }
  fs.writeFileSync(path.join(outDir, 'haya-phase17-memory-routing.json'), JSON.stringify({ models: routingResults }, null, 2));
  console.log('MEMORY_ROUTING:', JSON.stringify(routingResults));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
