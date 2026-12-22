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

  const sampleResume = `Aarav Sharma
aarav.sharma@example.org
Bengaluru, India
https://github.com/aarav-dev
B.Tech Computer Science
2026

Skills
TypeScript, JavaScript, Python, Java, React, Node.js, PostgreSQL, Docker, Kubernetes, AWS, Go, SQL
`;
  const svc = new career.CareerAgentService();
  const resume = svc.uploadResumeBuffer(Buffer.from(sampleResume, 'utf8'), 'aarav.txt');
  const prefs = svc.parseSearchQuery('Find Software Engineer and SDE positions in India or Remote');

  const tDisc = Date.now();
  const disc = await career.discoverLivePublicJobs(career.DEFAULT_PUBLIC_BOARDS, prefs, 12_000);
  const discoveryLatencyMs = Date.now() - tDisc;

  const tMatch = Date.now();
  const matched = svc.ingestDiscoveredJobs(
    disc.jobs,
    resume.id,
    prefs,
    disc.sources.filter((s) => s.ok).map((s) => s.source)
  );
  const matchLatencyMs = Date.now() - tMatch;

  const sampleJobs = matched.slice(0, 15).map((j) => ({
    company: j.company,
    title: j.title,
    location: j.location,
    source: j.source,
    applicationUrl: j.applicationUrl,
    matchTier: j.matchTier,
    matchScore: j.matchScore,
    matchingSkills: j.matchingSkills
  }));

  fs.writeFileSync(
    path.join(outDir, 'haya-phase20-job-discovery.json'),
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        query: prefs.rawQuery,
        totalRawListingsRetrieved: disc.totalDiscoveredRaw,
        totalMatchingPreferences: disc.totalFilteredKept,
        deduplicatedCount: matched.length,
        discoveryLatencyMs,
        coverageDisclosure: disc.coverageDisclosure,
        sources: disc.sources,
        sampleRealListings: sampleJobs
      },
      null,
      2
    )
  );

  fs.writeFileSync(
    path.join(outDir, 'haya-phase20-job-source-audit.json'),
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        sourcesAttempted: disc.sources.length,
        sourcesSucceeded: disc.sources.filter((s) => s.ok).length,
        sourcesFailed: disc.sources.filter((s) => !s.ok).length,
        outcomes: disc.sources
      },
      null,
      2
    )
  );

  const tiers = { strong: 0, potential: 0, weak: 0, ineligible: 0, unknown: 0 };
  for (const j of matched) tiers[j.matchTier] = (tiers[j.matchTier] ?? 0) + 1;
  fs.writeFileSync(
    path.join(outDir, 'haya-phase20-job-matching.json'),
    JSON.stringify({ timestamp: new Date().toISOString(), totalMatched: matched.length, matchLatencyMs, tiers, scoreIsHiringProbability: false }, null, 2)
  );

  fs.writeFileSync(
    path.join(outDir, 'haya-phase20-performance.json'),
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        discoveryLatencyMs,
        matchLatencyMs,
        swapAfter: readSwap()
      },
      null,
      2
    )
  );

  console.log(`LIVE_JOB_DISCOVERY: raw=${disc.totalDiscoveredRaw}, kept=${disc.totalFilteredKept}, deduped=${matched.length}, sourcesOk=${disc.sources.filter((s) => s.ok).length}/${disc.sources.length}, discoveryMs=${discoveryLatencyMs}`);
  console.log('TIERS:', JSON.stringify(tiers));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
