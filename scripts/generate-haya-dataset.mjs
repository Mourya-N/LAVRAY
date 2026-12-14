import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'training/haya-agent/data');

async function loadBundledModule(entryRelPath) {
  const bundle = await esbuild.build({
    entryPoints: [path.join(rootDir, entryRelPath)],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    alias: { '@shared': path.join(rootDir, 'src/shared') }
  });
  const modUrl = `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`;
  return import(modUrl);
}

const [{ generateHayaAgenticDataset }, { generateHayaV3Dataset }] = await Promise.all([
  loadBundledModule('src/main/agent/training/agentic-dataset-generator.ts'),
  loadBundledModule('src/main/agent/training/haya-v3-dataset.ts')
]);

const agentic = generateHayaAgenticDataset({ targetCount: 1200, seed: 20261129 });
const v3 = generateHayaV3Dataset(20261214);

fs.mkdirSync(outDir, { recursive: true });

const merged = {
  train: [...agentic.train, ...v3.train],
  valid: [...agentic.valid, ...v3.valid],
  eval: [...agentic.eval, ...v3.eval]
};

for (const split of ['train', 'valid', 'eval']) {
  const rows = merged[split].map((r) => JSON.stringify({ messages: r.messages })).join('\n') + '\n';
  fs.writeFileSync(path.join(outDir, `${split}.jsonl`), rows, 'utf8');
}

const combinedManifest = {
  version: '3.0.0',
  generatedAt: new Date().toISOString(),
  splits: {
    train: merged.train.length,
    valid: merged.valid.length,
    eval: merged.eval.length,
    total: merged.train.length + merged.valid.length + merged.eval.length
  },
  agenticBase: agentic.manifest,
  v3MultiDomain: v3.manifest
};

fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(combinedManifest, null, 2) + '\n', 'utf8');
console.log('[haya:dataset] Generated unified v3 dataset:', combinedManifest.splits, '->', outDir);
