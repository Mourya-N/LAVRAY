import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'training', 'haya-agent');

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

function readSwap() {
  try {
    return execSync('sysctl -n vm.swapusage', { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const career = await loadBundledModule('src/main/agent/career/index.ts');

  const prefs = career.parseJobSearchRequest('Find Software Engineer positions');
  const targets = [
    { ats: 'greenhouse', company: 'Stripe', boardToken: 'stripe' },
    { ats: 'greenhouse', company: 'Databricks', boardToken: 'databricks' },
    { ats: 'greenhouse', company: 'Cloudflare', boardToken: 'cloudflare' },
    { ats: 'lever', company: 'Palantir', boardToken: 'palantir' },
    { ats: 'ashby', company: 'Linear', boardToken: 'linear' }
  ];
  const disc = await career.discoverLivePublicJobs(targets, prefs, 12_000);

  // Select 15 distinct real public application pages (5 per ATS platform)
  const picked = [];
  for (const ats of ['greenhouse', 'lever', 'ashby']) {
    picked.push(...disc.jobs.filter((j) => j.source.toLowerCase().startsWith(ats)).slice(0, 5));
  }

  const inspections = [];
  const navLatencies = [];
  const extractLatencies = [];

  for (const job of picked) {
    const t0 = Date.now();
    try {
      const res = await fetch(job.applicationUrl, {
        headers: { 'User-Agent': 'LAVRAY-CareerAgent/1.0 (read-only-inspector)' },
        signal: AbortSignal.timeout(12_000)
      });
      const html = res.ok ? await res.text() : '';
      const navMs = Date.now() - t0;
      navLatencies.push(navMs);

      const te0 = Date.now();
      const insp = res.ok ? career.inspectApplicationPageHtml(job.applicationUrl, html) : null;
      const extMs = Date.now() - te0;
      extractLatencies.push(extMs);

      const spaHydrationMarker = /__next_data__|__nuxt__|data-reactroot|id=["']root["']|id=["']app["']|ashby/i.test(html);
      inspections.push({
        company: job.company,
        title: job.title,
        atsPlatform: insp?.atsPlatform ?? 'unknown',
        url: job.applicationUrl,
        dateInspected: new Date().toISOString(),
        loaded: res.ok,
        httpStatus: res.status,
        hydrationMarkerDetected: spaHydrationMarker,
        fieldsDiscovered: insp?.fields.length ?? 0,
        requiredFieldsDiscovered: insp?.requiredCount ?? 0,
        authChallenge: insp?.authChallenge ?? null,
        inspectionComplete: Boolean(res.ok && insp && insp.fields.length > 0),
        failureReason: !res.ok ? `HTTP ${res.status}` : insp && insp.fields.length === 0 ? 'JS-hydrated SPA form requires rendered WebContentsView DOM' : null,
        navLatencyMs: navMs,
        extractLatencyMs: extMs,
        realSubmissionMade: false
      });
    } catch (err) {
      inspections.push({
        company: job.company,
        title: job.title,
        url: job.applicationUrl,
        dateInspected: new Date().toISOString(),
        loaded: false,
        inspectionComplete: false,
        failureReason: err instanceof Error ? err.message : String(err),
        realSubmissionMade: false
      });
    }
  }

  const byAts = {};
  for (const r of inspections) {
    if (!r.loaded) continue;
    byAts[r.atsPlatform] = (byAts[r.atsPlatform] ?? 0) + 1;
  }

  fs.writeFileSync(
    path.join(outDir, 'haya-phase22-live-dom-inspection.json'),
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        totalAttempted: inspections.length,
        totalLoaded: inspections.filter((x) => x.loaded).length,
        totalWithStaticFields: inspections.filter((x) => x.fieldsDiscovered > 0).length,
        byAts,
        realEmployerSubmissions: 0,
        inspections
      },
      null,
      2
    )
  );

  fs.writeFileSync(
    path.join(outDir, 'haya-phase22-hydration-results.json'),
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        totalInspected: inspections.length,
        spaHydrationMarkerCount: inspections.filter((x) => x.hydrationMarkerDetected).length,
        staticFieldsAvailable: inspections.filter((x) => x.fieldsDiscovered > 0).length,
        note: 'Pages with hydrationMarkerDetected=true and fieldsDiscovered=0 require rendered Electron WebContentsView DOM inspection (RENDERED_FORM_INSPECTION_SCRIPT).'
      },
      null,
      2
    )
  );

  fs.writeFileSync(
    path.join(outDir, 'haya-phase22-field-extraction-results.json'),
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        totalFieldsAcrossLoadedPages: inspections.reduce((a, b) => a + (b.fieldsDiscovered ?? 0), 0),
        totalRequiredFields: inspections.reduce((a, b) => a + (b.requiredFieldsDiscovered ?? 0), 0),
        pagesWithChallenge: inspections.filter((x) => x.authChallenge !== null).length
      },
      null,
      2
    )
  );

  navLatencies.sort((a, b) => a - b);
  extractLatencies.sort((a, b) => a - b);
  fs.writeFileSync(
    path.join(outDir, 'haya-phase22-performance-results.json'),
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        fetchMedianMs: navLatencies.length ? navLatencies[Math.floor(navLatencies.length / 2)] : 0,
        fetchMaxMs: navLatencies.length ? navLatencies[navLatencies.length - 1] : 0,
        extractMedianMs: extractLatencies.length ? extractLatencies[Math.floor(extractLatencies.length / 2)] : 0,
        swapAfter: readSwap()
      },
      null,
      2
    )
  );

  console.log(`PHASE22_REAL_INSPECTION: loaded=${inspections.filter((x) => x.loaded).length}/${inspections.length}, byAts=${JSON.stringify(byAts)}, staticFieldsOn=${inspections.filter((x) => x.fieldsDiscovered > 0).length}, spaMarkers=${inspections.filter((x) => x.hydrationMarkerDetected).length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
