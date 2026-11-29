import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'training/haya-agent/data');

// Bundle & evaluate generator cleanly using esbuild so it runs directly with node
const bundle = await esbuild.build({
  entryPoints: [path.join(rootDir, 'src/main/agent/training/agentic-dataset-generator.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  alias: {
    '@shared': path.join(rootDir, 'src/shared')
  }
});

const code = bundle.outputFiles[0].text;
const modUrl = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
const { generateHayaAgenticDataset } = await import(modUrl);

const dataset = generateHayaAgenticDataset({ targetCount: 1200, seed: 20261129 });
fs.mkdirSync(outDir, { recursive: true });

for (const split of ['train', 'valid', 'eval']) {
  const rows = dataset[split].map((r) => JSON.stringify({ messages: r.messages })).join('\n') + '\n';
  fs.writeFileSync(path.join(outDir, `${split}.jsonl`), rows, 'utf8');
}
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(dataset.manifest, null, 2) + '\n', 'utf8');

console.log('[haya:dataset] Generated:', dataset.stats, '->', outDir);
