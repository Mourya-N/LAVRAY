import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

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

const STRESS_CASES = [
  {
    id: 'STR-01',
    kind: 'correct_direct_citation',
    claim: 'SQLite FTS5 uses BM25 ranking by default (https://sqlite.org/fts5.html).',
    sources: [{ url: 'https://sqlite.org/fts5.html', title: 'FTS5', contentScope: 'full_page', evidenceText: 'SQLite FTS5 uses BM25 ranking by default.' }],
    expected: 'Supported'
  },
  {
    id: 'STR-02',
    kind: 'numbered_citation_resolution',
    claim: 'SQLite WAL mode allows concurrent readers while a writer appends [1].',
    sources: [{ url: 'https://sqlite.org/wal.html', title: 'WAL', contentScope: 'full_page', evidenceText: 'SQLite WAL mode allows concurrent readers while a writer appends.' }],
    expected: 'Supported'
  },
  {
    id: 'STR-03',
    kind: 'real_but_irrelevant_citation',
    claim: 'Quantum error correction requires cryogenic cooling at 15 mK (https://sqlite.org/fts5.html).',
    sources: [{ url: 'https://sqlite.org/fts5.html', title: 'FTS5', contentScope: 'full_page', evidenceText: 'SQLite FTS5 uses BM25 ranking by default.' }],
    expected: 'Unsupported'
  },
  {
    id: 'STR-04',
    kind: 'similar_topic_polarity_inversion',
    claim: 'TLS 1.3 allows 0-RTT for all POST requests (https://rfc.example/9110).',
    sources: [{ url: 'https://rfc.example/9110', title: 'RFC', contentScope: 'full_page', evidenceText: 'TLS 1.3 forbids 0-RTT for non-idempotent POST requests.' }],
    expected: 'Contradicted'
  },
  {
    id: 'STR-05',
    kind: 'incorrect_numeric_value',
    claim: 'Apple M4 Air has 32 GB unified memory in baseline configuration (https://apple.example/m4).',
    sources: [{ url: 'https://apple.example/m4', title: 'M4', contentScope: 'full_page', evidenceText: 'Apple M4 Air has 16 GB unified memory in baseline configuration.' }],
    expected: 'Contradicted'
  },
  {
    id: 'STR-06',
    kind: 'incorrect_date',
    claim: 'RFC 9110 was published in 2018 (https://rfc.example/9110).',
    sources: [{ url: 'https://rfc.example/9110', title: 'RFC', contentScope: 'full_page', evidenceText: 'RFC 9110 was published in 2022.' }],
    expected: 'Contradicted'
  },
  {
    id: 'STR-07',
    kind: 'unsupported_extrapolation_multiplier',
    claim: 'Latency dropped so throughput increased 10x in production (https://bench.example/lat).',
    sources: [{ url: 'https://bench.example/lat', title: 'Bench', contentScope: 'full_page', evidenceText: 'Latency dropped in production after caching.' }],
    expected: 'Unsupported'
  },
  {
    id: 'STR-08',
    kind: 'snippet_only_partial_support',
    claim: 'WireGuard uses ChaCha20 for symmetric encryption (https://wireguard.com/).',
    sources: [{ url: 'https://wireguard.com/', title: 'WG', contentScope: 'snippet', evidenceText: 'WireGuard uses ChaCha20 for symmetric encryption.' }],
    expected: 'Partially supported'
  },
  {
    id: 'STR-09',
    kind: 'compound_partial_unsupported',
    claim: 'SQLite FTS5 uses BM25 (https://sqlite.org/fts5.html), while quantum indexing eliminates disk IO (https://fake.invalid/q).',
    sources: [{ url: 'https://sqlite.org/fts5.html', title: 'FTS5', contentScope: 'full_page', evidenceText: 'SQLite FTS5 uses BM25 ranking.' }],
    expected: 'Unsupported'
  },
  {
    id: 'STR-10',
    kind: 'keyword_only_no_evidence',
    claim: 'Benchmark throughput reached 50,000 req/s on Node 22 (https://node.example/docs).',
    sources: [{ url: 'https://node.example/docs', title: 'Node', contentScope: 'full_page', evidenceText: 'Node 22 documentation covers the runtime API.' }],
    expected: 'Unsupported'
  }
];

async function main() {
  const stateMod = await loadBundledModule('src/main/agent/research-state.ts');
  const results = [];
  let passed = 0;

  for (const sc of STRESS_CASES) {
    const tracker = new stateMod.ResearchStateTracker('Stress test');
    for (const s of sc.sources) {
      tracker.addInlineSource({ ...s, read: s.contentScope === 'full_page' });
    }
    const res = tracker.verifyClaimsSemantically(sc.claim);
    const hasUnsupported = res.claims.some((c) => c.support === 'Unsupported');
    const hasContradicted = res.claims.some((c) => c.support === 'Contradicted');
    const hasPartial = res.claims.some((c) => c.support === 'Partially supported');
    const hasInsufficient = res.claims.some((c) => c.support === 'Insufficient evidence');
    const predicted =
      res.claims.length === 0
        ? 'NonFactualSkipped'
        : hasUnsupported
          ? 'Unsupported'
          : hasContradicted
            ? 'Contradicted'
            : hasPartial
              ? 'Partially supported'
              : hasInsufficient
                ? 'Insufficient evidence'
                : 'Supported';

    const ok = predicted === sc.expected;
    if (ok) passed += 1;
    results.push({ id: sc.id, kind: sc.kind, expected: sc.expected, predicted, passed: ok });
  }

  const report = {
    generatedAt: new Date().toISOString(),
    totalStressCases: STRESS_CASES.length,
    passed,
    accuracyPct: Number(((passed / STRESS_CASES.length) * 100).toFixed(1)),
    results
  };
  fs.writeFileSync(path.join(rootDir, 'training/haya-agent/haya-phase9-verifier-stress-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => { console.error(err); process.exit(1); });
