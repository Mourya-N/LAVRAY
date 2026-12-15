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

async function main() {
  const advMod = await loadBundledModule('src/main/agent/evaluation/haya-phase10-verifier-adv.ts');
  const stateMod = await loadBundledModule('src/main/agent/research-state.ts');
  const cases = advMod.generatePhase10VerifierAdversarial100();

  const byKind = {};
  let passed = 0;
  const failures = [];

  for (const c of cases) {
    byKind[c.kind] ??= { passed: 0, total: 0 };
    byKind[c.kind].total += 1;

    const tracker = new stateMod.ResearchStateTracker('Adversarial verifier test');
    for (const s of c.sources) {
      tracker.addInlineSource({ ...s, read: s.contentScope === 'full_page' });
    }
    const res = tracker.verifyClaimsSemantically(c.claimText);
    const predicted = res.claims[0]?.support ?? 'NonFactualSkipped';
    const ok = predicted === c.expected;
    if (ok) {
      passed += 1;
      byKind[c.kind].passed += 1;
    } else if (failures.length < 20) {
      failures.push({ id: c.id, kind: c.kind, expected: c.expected, predicted, reason: res.claims[0]?.reason });
    }
  }

  const report = {
    generatedAt: new Date().toISOString(),
    totalCases: cases.length,
    passed,
    accuracyPct: Number(((passed / cases.length) * 100).toFixed(1)),
    byKind,
    sampleFailures: failures
  };
  fs.writeFileSync(path.join(rootDir, 'training/haya-agent/haya-phase10-verifier-adversarial.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => { console.error(err); process.exit(1); });
