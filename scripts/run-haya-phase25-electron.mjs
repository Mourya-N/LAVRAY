import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'training', 'haya-agent');
const tmpScript = path.join(rootDir, 'dist', 'phase25-electron-runner.cjs');

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(path.dirname(tmpScript), { recursive: true });

  await esbuild.build({
    entryPoints: [path.join(rootDir, 'src/main/agent/career/index.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: path.join(rootDir, 'dist/career-bundle.cjs'),
    alias: { '@shared': path.join(rootDir, 'src/shared') }
  });

  const runnerSource = `
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { app, BrowserWindow, session } = require('electron');
const { buildFrameworkFillScript, RENDERED_FORM_INSPECTION_SCRIPT } = require('./career-bundle.cjs');

const outDir = ${JSON.stringify(outDir)};

function startFixtureServer() {
  return new Promise((resolve) => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(\`<!doctype html><html><body>
        <form id="f">
          <label for="name">Full Name</label><input id="name" name="name" type="text" required />
          <label for="note">Note</label><textarea id="note" name="note"></textarea>
        </form>
        <script>
          // Simulate React-like controlled component state mirroring value across rerenders
          window.__state = { name: '', note: '' };
          document.getElementById('name').addEventListener('input', (e) => { window.__state.name = e.target.value; });
          document.getElementById('note').addEventListener('input', (e) => { window.__state.note = e.target.value; });
          window.__rerender = () => {
            document.getElementById('name').value = window.__state.name;
            document.getElementById('note').value = window.__state.note;
          };
        </script>
      </body></html>\`);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: 'http://127.0.0.1:' + addr.port });
    });
  });
}

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const { server, url } = await startFixtureServer();
  const memBeforeMB = Math.round(process.memoryUsage().rss / (1024 * 1024));

  // 1. Observable cross-partition cookie, localStorage, and sessionStorage isolation
  const pA = 'temp-iso-a-' + Date.now();
  const pB = 'temp-iso-b-' + Date.now();
  const wA = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, partition: pA } });
  const wB = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, partition: pB } });
  await wA.loadURL(url);
  await wB.loadURL(url);
  await wA.webContents.executeJavaScript("document.cookie='iso=A'; localStorage.setItem('k','A'); sessionStorage.setItem('s','A');");
  const isoB = await wB.webContents.executeJavaScript("({ cookie: document.cookie, ls: localStorage.getItem('k'), ss: sessionStorage.getItem('s') })");
  const cookieIsolated = !isoB.cookie.includes('iso=A');
  const localStorageIsolated = isoB.ls === null;
  const sessionStorageIsolated = isoB.ss === null;
  wA.destroy();
  wB.destroy();

  // 2. Framework rerender persistence check (real Electron Chromium)
  const wFill = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, partition: 'temp-fill-' + Date.now() } });
  await wFill.loadURL(url);
  const f1 = await wFill.webContents.executeJavaScript(buildFrameworkFillScript('name', 'Aarav Sharma', 'text'));
  const f2 = await wFill.webContents.executeJavaScript(buildFrameworkFillScript('note', 'Distributed systems project', 'textarea'));
  await wFill.webContents.executeJavaScript('window.__rerender()');
  const postRerender = await wFill.webContents.executeJavaScript("({ name: document.getElementById('name').value, note: document.getElementById('note').value })");
  const fillSurvivedRerender = postRerender.name === 'Aarav Sharma' && postRerender.note === 'Distributed systems project';
  wFill.destroy();

  // 3. M4 resource qualification: 20 sequential + 5 two-context concurrent runs
  let peakSingleMB = memBeforeMB;
  const seqLatencies = [];
  for (let i = 0; i < 20; i++) {
    const t0 = Date.now();
    const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, partition: 'temp-seq-' + i + '-' + Date.now() } });
    await w.loadURL(url);
    await w.webContents.executeJavaScript(RENDERED_FORM_INSPECTION_SCRIPT);
    peakSingleMB = Math.max(peakSingleMB, Math.round(process.memoryUsage().rss / (1024 * 1024)));
    w.destroy();
    seqLatencies.push(Date.now() - t0);
  }

  let peakConcurrentMB = peakSingleMB;
  for (let i = 0; i < 5; i++) {
    const w1 = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, partition: 'temp-c1-' + i + '-' + Date.now() } });
    const w2 = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, partition: 'temp-c2-' + i + '-' + Date.now() } });
    await Promise.all([w1.loadURL(url), w2.loadURL(url)]);
    await Promise.all([
      w1.webContents.executeJavaScript(RENDERED_FORM_INSPECTION_SCRIPT),
      w2.webContents.executeJavaScript(RENDERED_FORM_INSPECTION_SCRIPT)
    ]);
    peakConcurrentMB = Math.max(peakConcurrentMB, Math.round(process.memoryUsage().rss / (1024 * 1024)));
    w1.destroy();
    w2.destroy();
  }

  await new Promise((r) => setTimeout(r, 300));
  const orphanedWindows = BrowserWindow.getAllWindows().length;
  const memAfterCleanupMB = Math.round(process.memoryUsage().rss / (1024 * 1024));
  seqLatencies.sort((a, b) => a - b);

  fs.writeFileSync(
    path.join(outDir, 'haya-phase25-navigation-results.json'),
    JSON.stringify({ timestamp: new Date().toISOString(), cookieIsolated, localStorageIsolated, sessionStorageIsolated, orphanedWindows, sequentialRuns: 20, concurrentTwoContextRuns: 5 }, null, 2)
  );
  fs.writeFileSync(
    path.join(outDir, 'haya-phase25-fill-accuracy.json'),
    JSON.stringify({ timestamp: new Date().toISOString(), nameSurvivedBlur: f1.survivedAfterBlur, noteSurvivedBlur: f2.survivedAfterBlur, fillSurvivedRerender, postRerender }, null, 2)
  );
  fs.writeFileSync(
    path.join(outDir, 'haya-phase25-resource-results.json'),
    JSON.stringify({ timestamp: new Date().toISOString(), memBeforeMB, peakSingleMB, peakConcurrentMB, memAfterCleanupMB, orphanedWindows, seqMedianMs: seqLatencies[Math.floor(seqLatencies.length / 2)], seqMaxMs: seqLatencies[seqLatencies.length - 1] }, null, 2)
  );

  console.log('PHASE25_ELECTRON_DONE:', JSON.stringify({ cookieIsolated, localStorageIsolated, sessionStorageIsolated, fillSurvivedRerender, orphanedWindows, memBeforeMB, peakSingleMB, peakConcurrentMB, memAfterCleanupMB }));
  server.close();
  app.quit();
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
`;

  fs.writeFileSync(tmpScript, runnerSource, 'utf8');
  const cleanEnv = { ...process.env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;
  execSync(`./node_modules/.bin/electron ${tmpScript}`, { stdio: 'inherit', cwd: rootDir, env: cleanEnv });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
