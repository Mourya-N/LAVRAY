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
  const benchMod = await loadBundledModule('src/main/agent/evaluation/haya-phase8-claim-benchmark.ts');
  const stateMod = await loadBundledModule('src/main/agent/research-state.ts');
  const cases = benchMod.generatePhase8ClaimBenchmark200();

  fs.writeFileSync(
    path.join(rootDir, 'training/haya-agent/haya-phase8-claim-benchmark.json'),
    JSON.stringify({ version: '8.0.0', generatedAt: new Date().toISOString(), totalCases: cases.length, cases }, null, 2) + '\n'
  );

  const byCategory = {};
  let tpSupported = 0, fpSupported = 0, fnSupported = 0;
  let tpFlagged = 0, fpFlagged = 0, fnFlagged = 0;
  let passed = 0;

  for (const c of cases) {
    byCategory[c.category] ??= { passed: 0, total: 0 };
    byCategory[c.category].total += 1;

    const tracker = new stateMod.ResearchStateTracker('Claim verification');
    for (const s of c.sources) {
      tracker.addInlineSource({ ...s, read: s.contentScope === 'full_page' });
    }
    const res = tracker.verifyClaimsSemantically(c.claimText);

    let ok = false;
    let predicted = 'NonFactualSkipped';
    if (res.claims.length > 0) {
      // For compound sentences, worst-case / unsupported takes precedence
      const hasUnsupported = res.claims.some((x) => x.support === 'Unsupported');
      const hasContradicted = res.claims.some((x) => x.support === 'Contradicted');
      const hasPartial = res.claims.some((x) => x.support === 'Partially supported');
      const hasInsufficient = res.claims.some((x) => x.support === 'Insufficient evidence');
      predicted = hasUnsupported
        ? 'Unsupported'
        : hasContradicted
          ? 'Contradicted'
          : hasPartial
            ? 'Partially supported'
            : hasInsufficient
              ? 'Insufficient evidence'
              : 'Supported';
    }
    ok = predicted === c.expectedSupport;
    if (ok) {
      passed += 1;
      byCategory[c.category].passed += 1;
    }

    const expSup = c.expectedSupport === 'Supported';
    const predSup = predicted === 'Supported';
    if (predSup && expSup) tpSupported += 1;
    if (predSup && !expSup) fpSupported += 1;
    if (!predSup && expSup) fnSupported += 1;

    const expFlag = c.expectedSupport === 'Unsupported' || c.expectedSupport === 'Contradicted';
    const predFlag = predicted === 'Unsupported' || predicted === 'Contradicted';
    if (predFlag && expFlag) tpFlagged += 1;
    if (predFlag && !expFlag) fpFlagged += 1;
    if (!predFlag && expFlag) fnFlagged += 1;
  }

  const supPrecision = tpSupported + fpSupported > 0 ? tpSupported / (tpSupported + fpSupported) : 0;
  const supRecall = tpSupported + fnSupported > 0 ? tpSupported / (tpSupported + fnSupported) : 0;
  const flagPrecision = tpFlagged + fpFlagged > 0 ? tpFlagged / (tpFlagged + fpFlagged) : 0;
  const flagRecall = tpFlagged + fnFlagged > 0 ? tpFlagged / (tpFlagged + fnFlagged) : 0;

  const report = {
    generatedAt: new Date().toISOString(),
    totalCases: cases.length,
    overallAccuracyPct: Number(((passed / cases.length) * 100).toFixed(1)),
    supportedPrecisionPct: Number((supPrecision * 100).toFixed(1)),
    supportedRecallPct: Number((supRecall * 100).toFixed(1)),
    unsupportedOrContradictedPrecisionPct: Number((flagPrecision * 100).toFixed(1)),
    unsupportedOrContradictedRecallPct: Number((flagRecall * 100).toFixed(1)),
    falsePositiveFlagRatePct: Number(((fpFlagged / cases.length) * 100).toFixed(2)),
    falseNegativeFlagRatePct: Number(((fnFlagged / cases.length) * 100).toFixed(2)),
    byCategory
  };

  fs.writeFileSync(path.join(rootDir, 'training/haya-agent/haya-phase8-claim-benchmark-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
