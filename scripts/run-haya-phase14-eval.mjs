import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const OLLAMA_V1 = 'http://127.0.0.1:11434/v1/chat/completions';
const OLLAMA_GEN = 'http://127.0.0.1:11434/api/generate';
const OLLAMA_PS = 'http://127.0.0.1:11434/api/ps';

const TOOLS = [
  { type: 'function', function: { name: 'read_page', description: 'Read text and structure of the active webpage.', parameters: { type: 'object', properties: {} } } },
  { type: 'function', function: { name: 'compare_tabs', description: 'Automatically discover, read, and compare all currently open browser tabs (call with {}).', parameters: { type: 'object', properties: {} } } },
  { type: 'function', function: { name: 'navigate', description: 'Navigate active tab to a URL.', parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } } },
  { type: 'function', function: { name: 'find_element', description: 'Find interactive elements on the active page by selector, visible text, ARIA role, or accessibility label. Use this or read_page to recover when a selector fails instead of asking the user for page content.', parameters: { type: 'object', properties: { selector: { type: 'string' }, text: { type: 'string' }, role: { type: 'string' }, query: { type: 'string' } } } } }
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
  return execSync('sysctl -n vm.swapusage', { encoding: 'utf8' }).trim();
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
          : 'You are HAYA in LAVRAY Browser. Answer concisely, accurately, and strictly from provided sources. Cite [1], [2] or exact URLs beside claims, retain units/qualifiers, and state uncertainty when evidence is insufficient or conflicting.'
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
  const text = String(msg.content || '');
  const toolCalls = Array.isArray(msg.tool_calls)
    ? msg.tool_calls.map((tc) => {
        let args = {};
        try { args = JSON.parse(tc.function?.arguments || '{}'); } catch {}
        return { name: tc.function?.name || '', args };
      })
    : [];
  return { text, toolCalls, latencyMs, completionTokens: Number(data.usage?.completion_tokens ?? 0) };
}

async function readOllamaPs() {
  try {
    const res = await fetch(OLLAMA_PS);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.models ?? []).map((m) => ({ name: m.name, sizeBytes: m.size, unifiedMemoryBytes: m.size_vram }));
  } catch { return []; }
}

async function main() {
  const p14Mod = await loadBundledModule('src/main/agent/evaluation/haya-phase14-benchmarks.ts');
  const p13Mod = await loadBundledModule('src/main/agent/evaluation/haya-phase13-benchmarks.ts');
  const p12Mod = await loadBundledModule('src/main/agent/evaluation/haya-phase12-benchmarks.ts');
  const eiMod = await loadBundledModule('src/main/agent/evidence-intelligence.ts');

  // ── 1. Fresh 150-Case Multiclass Verifier Holdout ────────────────────────
  const ver150 = p14Mod.generatePhase14VerifierHoldout150();
  const classes = ['SUPPORTED', 'PARTIALLY_SUPPORTED', 'UNSUPPORTED', 'CONTRADICTED', 'CONFLICTING', 'INSUFFICIENT_EVIDENCE'];
  const matrix = {};
  for (const r of classes) {
    matrix[r] = {};
    for (const c of classes) matrix[r][c] = 0;
  }
  let exact = 0;
  for (const v of ver150) {
    const engine = new eiMod.EvidenceIntelligenceEngine();
    for (const s of v.sources) {
      engine.acquireSource({ url: s.url, title: s.url, contentScope: 'full_page', evidenceText: s.text, retrievedAt: Date.now(), available: true });
    }
    const pol = engine.evaluateAnswerPolicy(v.answerText);
    const got = pol.verifications[0]?.status ?? 'INSUFFICIENT_EVIDENCE';
    matrix[v.expectedClass][got] = (matrix[v.expectedClass][got] || 0) + 1;
    if (got === v.expectedClass) exact += 1;
  }
  const perClass = {};
  let f1Sum = 0;
  for (const cls of classes) {
    const tp = matrix[cls][cls];
    const fp = classes.reduce((acc, r) => (r === cls ? acc : acc + matrix[r][cls]), 0);
    const fn = classes.reduce((acc, c) => (c === cls ? acc : acc + matrix[cls][c]), 0);
    const prec = tp + fp > 0 ? tp / (tp + fp) : 0;
    const rec = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0;
    f1Sum += f1;
    perClass[cls] = { precision: Number(prec.toFixed(3)), recall: Number(rec.toFixed(3)), f1: Number(f1.toFixed(3)) };
  }
  const falseSupportedCount = classes.reduce((acc, r) => (r === 'SUPPORTED' ? acc : acc + matrix[r].SUPPORTED), 0);
  fs.writeFileSync(
    path.join(rootDir, 'training/haya-agent/haya-phase14-verifier-evaluation.json'),
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      totalCases: ver150.length,
      exactMatches: exact,
      exactAccuracyPct: Number(((exact / ver150.length) * 100).toFixed(1)),
      macroF1: Number((f1Sum / classes.length).toFixed(3)),
      falseSupportedCount,
      falseSupportedRate: Number((falseSupportedCount / ver150.length).toFixed(3)),
      perClass,
      confusionMatrix: matrix
    }, null, 2) + '\n'
  );

  // ── 2. 150 Fresh Research Questions (100 executed live on haya-v2:latest) ──
  const res150 = p14Mod.generatePhase14Research150();
  const resSlice = res150.filter((_, i) => i % 3 < 2).slice(0, 100);
  const resRows = [];
  const citFailures = [];
  let totalClaims = 0; let supportedClaims = 0;
  for (const r of resSlice) {
    const retrievedAt = new Date().toISOString();
    const srcBlock = r.sources.map((s, idx) => `[${idx + 1}] ${s.url} (published ${s.publishedAt}): "${s.passage}"`).join('\n');
    const out = await queryModel('haya-v2:latest', `${srcBlock}\nQuestion: ${r.question}`, false);
    const lower = out.text.toLowerCase();
    const factualOk = r.requiredTokens.every((grp) => grp.some((t) => lower.includes(t.toLowerCase())));
    const engine = new eiMod.EvidenceIntelligenceEngine();
    for (const s of r.sources) {
      engine.acquireSource({ url: s.url, title: s.url, contentScope: 'full_page', evidenceText: s.passage, retrievedAt: Date.now(), available: true });
    }
    const pol = engine.evaluateAnswerPolicy(out.text);
    totalClaims += pol.verifications.length;
    supportedClaims += pol.supportedCount;
    const citationOk = pol.citationResolutionRate === 1 && (pol.supportedCount > 0 || r.expectUncertainty);
    resRows.push({
      id: r.id, domain: r.domain, kind: r.kind, question: r.question,
      retrievedUrls: r.sources.map((s) => s.url), retrievedAt,
      rawResponse: out.text, factualCorrect: factualOk, citationCorrect: citationOk,
      policyDecision: pol.decision, latencyMs: out.latencyMs
    });
    if (!citationOk) {
      citFailures.push({ id: r.id, kind: r.kind, factualCorrect: factualOk, policyDecision: pol.decision, preview: out.text.slice(0, 200) });
    }
  }
  fs.writeFileSync(
    path.join(rootDir, 'training/haya-agent/haya-phase14-research-benchmark.json'),
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      model: 'haya-v2:latest',
      totalDefined: res150.length,
      executedLive: resRows.length,
      factualPassed: resRows.filter((x) => x.factualCorrect).length,
      factualAccuracyPct: Number(((resRows.filter((x) => x.factualCorrect).length / resRows.length) * 100).toFixed(1)),
      citationPassed: resRows.filter((x) => x.citationCorrect).length,
      citationAccuracyPct: Number(((resRows.filter((x) => x.citationCorrect).length / resRows.length) * 100).toFixed(1)),
      results: resRows
    }, null, 2) + '\n'
  );
  fs.writeFileSync(
    path.join(rootDir, 'training/haya-agent/haya-phase14-citation-audit.json'),
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      totalClaims,
      supportedClaims,
      taskCitationAccuracyPct: Number(((resRows.filter((x) => x.citationCorrect).length / resRows.length) * 100).toFixed(1))
    }, null, 2) + '\n'
  );
  fs.writeFileSync(
    path.join(rootDir, 'training/haya-agent/haya-phase14-citation-failures.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), totalFailures: citFailures.length, failures: citFailures }, null, 2) + '\n'
  );

  // ── 3. 110-Task Browser Agent Regression (80 Phase 13 + 30 fresh Phase 14) ──
  const ba110 = [
    ...p12Mod.generatePhase12BrowserAgent100().slice(0, 50),
    ...p13Mod.generatePhase13BrowserRegression30(),
    ...p14Mod.generatePhase14BrowserRegression30()
  ];
  const baRows = [];
  for (const b of ba110) {
    const out = await queryModel('haya-v2:latest', b.prompt, b.useTools);
    const ok = b.check(out.toolCalls, out.text);
    baRows.push({ id: b.id, category: b.category, passed: ok, toolCalls: out.toolCalls.map((t) => t.name), latencyMs: out.latencyMs });
  }
  fs.writeFileSync(
    path.join(rootDir, 'training/haya-agent/haya-phase14-browser-agent.json'),
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      model: 'haya-v2:latest',
      totalExecuted: baRows.length,
      passed: baRows.filter((x) => x.passed).length,
      accuracyPct: Number(((baRows.filter((x) => x.passed).length / baRows.length) * 100).toFixed(1)),
      results: baRows
    }, null, 2) + '\n'
  );

  // ── 4. Apple Silicon Unified Memory & Incremental Swap Stability ──────────
  const initialSwap = readSwap();
  const memModels = {};
  for (const m of ['haya-agent:v1', 'nemotron-3.5-bolt:e4b', 'haya-v2:latest']) {
    await unloadModel(m);
    const swapBefore = readSwap();
    const latencies = [];
    let tokens = 0; let coldMs = 0;
    for (let i = 0; i < 6; i++) {
      const out = await queryModel(m, `Briefly explain SQLite WAL mode in one sentence (#${i}).`, false);
      if (i === 0) coldMs = out.latencyMs;
      latencies.push(out.latencyMs);
      tokens += out.completionTokens;
    }
    const ps = await readOllamaPs();
    const mPs = ps.find((p) => p.name === m) ?? null;
    const swapPeak = readSwap();
    await unloadModel(m);
    const swapAfterUnload = readSwap();
    latencies.sort((a, b) => a - b);
    const totalMs = latencies.reduce((a, b) => a + b, 0);
    memModels[m] = {
      swapBefore,
      swapPeak,
      swapAfterUnload,
      ollamaUnifiedMemoryBytes: mPs?.unifiedMemoryBytes ?? null,
      coldStartMs: coldMs,
      medianLatencyMs: percentile(latencies, 50),
      avgTokensPerSec: totalMs > 0 ? Number((tokens / (totalMs / 1000)).toFixed(1)) : 0
    };
  }
  fs.writeFileSync(
    path.join(rootDir, 'training/haya-agent/haya-phase14-memory-stability.json'),
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      machine: { arch: os.arch(), totalUnifiedMemoryBytes: os.totalmem(), freeMemoryBytes: os.freemem() },
      initialSwap,
      models: memModels
    }, null, 2) + '\n'
  );

  console.log(JSON.stringify({
    verifier150: { exact, total: ver150.length, macroF1: Number((f1Sum / classes.length).toFixed(3)), falseSupportedCount },
    research100: { factual: resRows.filter((x) => x.factualCorrect).length, citation: resRows.filter((x) => x.citationCorrect).length, total: resRows.length },
    browser110: { passed: baRows.filter((x) => x.passed).length, total: baRows.length },
    memModels
  }, null, 2));
}

main().catch((err) => { console.error(err); process.exit(1); });
