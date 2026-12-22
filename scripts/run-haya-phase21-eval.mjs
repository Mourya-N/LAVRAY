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

  // Discover real public jobs from Greenhouse, Lever, and Ashby (read-only)
  const prefs = career.parseJobSearchRequest('Find Software Engineer positions');
  const targets = [
    { ats: 'greenhouse', company: 'Stripe', boardToken: 'stripe' },
    { ats: 'greenhouse', company: 'Databricks', boardToken: 'databricks' },
    { ats: 'greenhouse', company: 'Cloudflare', boardToken: 'cloudflare' },
    { ats: 'lever', company: 'Palantir', boardToken: 'palantir' },
    { ats: 'ashby', company: 'Linear', boardToken: 'linear' }
  ];
  const disc = await career.discoverLivePublicJobs(targets, prefs, 12_000);

  // Pick up to 12 distinct real public application pages across Greenhouse, Lever, and Ashby (4 per platform where available)
  const picked = [];
  for (const ats of ['greenhouse', 'lever', 'ashby']) {
    const group = disc.jobs.filter((j) => j.source.toLowerCase().startsWith(ats)).slice(0, 4);
    picked.push(...group);
  }

  const inspections = [];
  const latencies = [];
  for (const job of picked) {
    const started = Date.now();
    try {
      const res = await fetch(job.applicationUrl, {
        headers: { 'User-Agent': 'LAVRAY-CareerAgent/1.0 (read-only-inspector)' },
        signal: AbortSignal.timeout(12_000)
      });
      const html = res.ok ? await res.text() : '';
      const latencyMs = Date.now() - started;
      latencies.push(latencyMs);

      if (!res.ok) {
        inspections.push({
          company: job.company,
          title: job.title,
          url: job.applicationUrl,
          httpStatus: res.status,
          ok: false,
          latencyMs,
          realSubmissionMade: false
        });
        continue;
      }

      const insp = career.inspectApplicationPageHtml(job.applicationUrl, html);
      inspections.push({
        company: job.company,
        title: job.title,
        url: job.applicationUrl,
        httpStatus: res.status,
        ok: true,
        atsPlatform: insp.atsPlatform,
        htmlBytes: html.length,
        fieldsExtracted: insp.fields.length,
        requiredCount: insp.requiredCount,
        optionalCount: insp.optionalCount,
        fileUploadFields: insp.fileUploadFields.length,
        selectCount: insp.selectCount,
        customDropdownCount: insp.customDropdownCount,
        conditionalSectionsDetected: insp.conditionalSectionsDetected,
        consentRequired: insp.consentRequired,
        authChallenge: insp.authChallenge,
        submitControlDetected: insp.submitControlDetected,
        latencyMs,
        inspectedAt: new Date().toISOString(),
        realSubmissionMade: false
      });
    } catch (err) {
      inspections.push({
        company: job.company,
        title: job.title,
        url: job.applicationUrl,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        realSubmissionMade: false
      });
    }
  }

  const atsBreakdown = {};
  for (const r of inspections) {
    if (!r.ok) continue;
    atsBreakdown[r.atsPlatform] = (atsBreakdown[r.atsPlatform] ?? 0) + 1;
  }

  fs.writeFileSync(
    path.join(outDir, 'haya-phase21-real-ats-inspection.json'),
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        totalAttempted: inspections.length,
        totalSucceeded: inspections.filter((x) => x.ok).length,
        atsBreakdown,
        realEmployerSubmissions: 0,
        inspections
      },
      null,
      2
    )
  );

  fs.writeFileSync(
    path.join(outDir, 'haya-phase21-form-extraction-results.json'),
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        note: 'Static HTML inspection only; JS-hydrated SPA fields on Ashby/Greenhouse/Lever require live WebContentsView DOM rendering for full field counts.',
        pagesWithHtmlFieldsExtracted: inspections.filter((x) => x.ok && x.fieldsExtracted > 0).length,
        pagesInspectedOk: inspections.filter((x) => x.ok).length,
        pagesWithChallengeDetected: inspections.filter((x) => x.ok && x.authChallenge !== null).length
      },
      null,
      2
    )
  );

  fs.writeFileSync(
    path.join(outDir, 'haya-phase21-source-coverage.json'),
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        sources: disc.sources,
        coverageDisclosure: disc.coverageDisclosure
      },
      null,
      2
    )
  );

  latencies.sort((a, b) => a - b);
  fs.writeFileSync(
    path.join(outDir, 'haya-phase21-performance-results.json'),
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        inspectionMedianMs: latencies.length ? latencies[Math.floor(latencies.length / 2)] : 0,
        inspectionMaxMs: latencies.length ? latencies[latencies.length - 1] : 0,
        swapAfter: readSwap()
      },
      null,
      2
    )
  );

  console.log(`REAL_ATS_INSPECTION: ok=${inspections.filter((x) => x.ok).length}/${inspections.length}, atsBreakdown=${JSON.stringify(atsBreakdown)}, htmlFieldsOn=${inspections.filter((x) => x.ok && x.fieldsExtracted > 0).length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
