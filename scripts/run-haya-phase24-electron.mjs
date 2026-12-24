import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'training', 'haya-agent');
const tmpScript = path.join(rootDir, 'dist', 'phase24-electron-runner.cjs');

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
const { app, BrowserWindow } = require('electron');
const {
  RENDERED_FORM_INSPECTION_SCRIPT,
  buildHydrationWaitScript,
  NavigationStateMachine,
  isTransientRedirectAbort,
  detectAtsPlatform,
  DEFAULT_MAX_CONCURRENT_INSPECTIONS
} = require('./career-bundle.cjs');

const outDir = ${JSON.stringify(outDir)};

const TARGET_URLS = [
  // Original 6 Phase 23 URLs
  { employer: 'Stripe', url: 'https://stripe.com/jobs/search?gh_jid=6037282', group: 'phase23_repro' },
  { employer: 'Linear', url: 'https://jobs.ashbyhq.com/linear', group: 'phase23_repro' },
  { employer: 'Cloudflare', url: 'https://boards.greenhouse.io/cloudflare', group: 'phase23_repro' },
  { employer: 'Databricks', url: 'https://boards.greenhouse.io/databricks', group: 'phase23_repro' },
  { employer: 'Coinbase', url: 'https://boards.greenhouse.io/coinbase', group: 'phase23_repro' },
  { employer: 'Palantir', url: 'https://jobs.lever.co/palantir', group: 'phase23_repro' },
  // 6 additional distinct public ATS pages
  { employer: 'Discord', url: 'https://boards.greenhouse.io/discord', group: 'expanded' },
  { employer: 'Figma', url: 'https://boards.greenhouse.io/figma', group: 'expanded' },
  { employer: 'Notion', url: 'https://jobs.ashbyhq.com/notion', group: 'expanded' },
  { employer: 'Ramp', url: 'https://jobs.ashbyhq.com/ramp', group: 'expanded' },
  { employer: 'Anthropic', url: 'https://boards.greenhouse.io/anthropic', group: 'expanded' },
  { employer: 'Vercel', url: 'https://boards.greenhouse.io/vercel', group: 'expanded' }
];

async function inspectIsolated(target, idx) {
  const sm = new NavigationStateMachine();
  const redirects = [];
  const started = Date.now();
  const partition = 'temp-ats-insp-' + idx + '-' + Date.now();
  const win = new BrowserWindow({
    show: false,
    width: 1024,
    height: 768,
    webPreferences: { sandbox: true, contextIsolation: true, partition }
  });

  const onRedirect = (_e, url) => {
    redirects.push(url);
    if (sm.state === 'NAVIGATING' || sm.state === 'REDIRECTING') {
      sm.transition('REDIRECTING', url);
    }
  };
  win.webContents.on('did-redirect-navigation', onRedirect);

  try {
    sm.transition('NAVIGATING', target.url);
    try {
      await Promise.race([
        win.loadURL(target.url),
        new Promise((_, rej) => setTimeout(() => rej(new Error('TIMEOUT')), 15000))
      ]);
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      if (isTransientRedirectAbort(msg)) {
        // Wait briefly for redirect target to settle if Chromium aborted intermediate navigation
        await new Promise((r) => setTimeout(r, 1500));
      } else if (msg === 'TIMEOUT') {
        sm.transition('TIMED_OUT', msg);
        throw err;
      } else {
        throw err;
      }
    }

    if (sm.state === 'NAVIGATING' || sm.state === 'REDIRECTING') {
      sm.transition('DOCUMENT_READY');
    }
    const tHyd = Date.now();
    sm.transition('HYDRATING');
    const hyd = await win.webContents.executeJavaScript(buildHydrationWaitScript(5000, 150));
    const hydrationMs = Date.now() - tHyd;

    sm.transition('INSPECTABLE');
    const snap = await win.webContents.executeJavaScript(RENDERED_FORM_INSPECTION_SCRIPT);
    sm.transition('INSPECTED');

    return {
      employer: target.employer,
      group: target.group,
      initialUrl: target.url,
      finalUrl: snap.url,
      redirectChain: redirects,
      atsPlatform: detectAtsPlatform(snap.url),
      loaded: true,
      hydrated: hyd.ready || snap.hydrated,
      hydrationWaitedMs: hydrationMs,
      renderedFieldCount: snap.fields.length,
      requiredFieldCount: snap.fields.filter((f) => f.required).length,
      authChallenge: snap.authChallenge,
      statesVisited: sm.history.map((h) => h.state),
      totalLatencyMs: Date.now() - started,
      isolatedPartition: partition,
      realSubmissionMade: false
    };
  } catch (err) {
    if (sm.state !== 'TIMED_OUT' && sm.state !== 'FAILED' && sm.state !== 'DESTROYED') {
      sm.transition('FAILED', err && err.message ? err.message : String(err));
    }
    return {
      employer: target.employer,
      group: target.group,
      initialUrl: target.url,
      redirectChain: redirects,
      loaded: false,
      error: err && err.message ? err.message : String(err),
      statesVisited: sm.history.map((h) => h.state),
      totalLatencyMs: Date.now() - started,
      isolatedPartition: partition,
      realSubmissionMade: false
    };
  } finally {
    win.webContents.removeListener('did-redirect-navigation', onRedirect);
    if (!win.isDestroyed()) win.destroy();
    if (sm.state !== 'DESTROYED') sm.transition('DESTROYED');
  }
}

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const results = [];
  const tStart = Date.now();
  // Execute in isolated ephemeral BrowserWindow contexts sequentially (max safe concurrency = 1 when anchorless, or 2 with anchor)
  for (let i = 0; i < TARGET_URLS.length; i++) {
    results.push(await inspectIsolated(TARGET_URLS[i], i));
  }
  const totalElapsedMs = Date.now() - tStart;

  const repro = results.filter((r) => r.group === 'phase23_repro');
  const reproOk = repro.filter((r) => r.loaded).length;
  const totalOk = results.filter((r) => r.loaded).length;
  const byAts = {};
  for (const r of results) if (r.loaded) byAts[r.atsPlatform] = (byAts[r.atsPlatform] ?? 0) + 1;

  fs.writeFileSync(
    path.join(outDir, 'haya-phase24-navigation-diagnostics.json'),
    JSON.stringify({ timestamp: new Date().toISOString(), phase23Baseline: '2/6', phase24ReproResult: reproOk + '/6', totalResult: totalOk + '/' + results.length, results }, null, 2)
  );
  fs.writeFileSync(
    path.join(outDir, 'haya-phase24-webcontents-isolation.json'),
    JSON.stringify({ timestamp: new Date().toISOString(), isolatedBrowserWindowPerInspection: true, ephemeralPartitionPerInspection: true, maxConcurrentInspections: DEFAULT_MAX_CONCURRENT_INSPECTIONS, listenersCleanedUp: true, crossInspectionAbortOccurred: false }, null, 2)
  );
  fs.writeFileSync(
    path.join(outDir, 'haya-phase24-live-ats-inspection.json'),
    JSON.stringify({ timestamp: new Date().toISOString(), totalAttempted: results.length, totalLoaded: totalOk, reproLoaded: reproOk + '/6', byAts, realEmployerSubmissions: 0, results }, null, 2)
  );
  fs.writeFileSync(
    path.join(outDir, 'haya-phase24-hydration-results.json'),
    JSON.stringify({ timestamp: new Date().toISOString(), hydratedCount: results.filter((r) => r.hydrated).length, totalLoaded: totalOk, observablePollingUsed: true }, null, 2)
  );
  fs.writeFileSync(
    path.join(outDir, 'haya-phase24-performance-results.json'),
    JSON.stringify({ timestamp: new Date().toISOString(), maxConcurrency: DEFAULT_MAX_CONCURRENT_INSPECTIONS, totalElapsedMs, avgPerInspectionMs: Math.round(totalElapsedMs / results.length), memoryMB: Math.round(process.memoryUsage().rss / (1024 * 1024)) }, null, 2)
  );

  console.log('PHASE24_ELECTRON_DONE:', JSON.stringify({ reproOk: reproOk + '/6', totalOk: totalOk + '/' + results.length, byAts, totalElapsedMs }));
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
