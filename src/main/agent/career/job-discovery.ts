import type { JobListing, JobSearchPreferences } from './types';

export interface PublicBoardTarget {
  ats: 'greenhouse' | 'lever' | 'ashby';
  company: string;
  boardToken: string;
}

export type RawDiscoveredJob = Omit<
  JobListing,
  'id' | 'matchScore' | 'matchTier' | 'matchingSkills' | 'missingQualifications' | 'eligibilityStatus' | 'dedupeKey'
>;

export interface SourceDiscoveryOutcome {
  source: string;
  url: string;
  ok: boolean;
  discoveredCount: number;
  keptCount: number;
  latencyMs: number;
  error?: string;
}

export interface LiveJobDiscoveryResult {
  jobs: RawDiscoveredJob[];
  sources: SourceDiscoveryOutcome[];
  totalDiscoveredRaw: number;
  totalFilteredKept: number;
  coverageDisclosure: string;
}

export const DEFAULT_PUBLIC_BOARDS: PublicBoardTarget[] = [
  { ats: 'greenhouse', company: 'Stripe', boardToken: 'stripe' },
  { ats: 'greenhouse', company: 'Databricks', boardToken: 'databricks' },
  { ats: 'greenhouse', company: 'Cloudflare', boardToken: 'cloudflare' },
  { ats: 'greenhouse', company: 'Coinbase', boardToken: 'coinbase' },
  { ats: 'lever', company: 'Palantir', boardToken: 'palantir' },
  { ats: 'ashby', company: 'Linear', boardToken: 'linear' }
];

const SKILL_VOCAB = [
  'TypeScript', 'JavaScript', 'Python', 'Java', 'C++', 'Go', 'Rust', 'SQL',
  'React', 'Node.js', 'Spring Boot', 'Django', 'FastAPI', 'PostgreSQL',
  'Redis', 'Docker', 'Kubernetes', 'AWS', 'GCP', 'Distributed Systems', 'GraphQL'
];

export function extractSkillsFromDescription(text: string): string[] {
  const plain = text.replace(/<[^>]+>/g, ' ');
  return SKILL_VOCAB.filter((s) => {
    const esc = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^A-Za-z0-9])${esc}(?:$|[^A-Za-z0-9])`, 'i').test(plain);
  });
}

function matchesSearchPreferences(title: string, location: string, prefs?: JobSearchPreferences): boolean {
  if (!prefs) return true;
  const titleLower = title.toLowerCase();
  const locLower = location.toLowerCase();

  const roleOk =
    prefs.titles.length === 0 ||
    prefs.titles.some((t) => titleLower.includes(t.toLowerCase())) ||
    /\b(software|engineer|developer|sde|backend|frontend|full[- ]?stack|ml|ai|graduate|intern)\b/i.test(title);
  if (!roleOk) return false;

  if (prefs.locations.length > 0) {
    const locOk =
      prefs.locations.some((l) => locLower.includes(l.toLowerCase())) ||
      (prefs.workMode === 'remote' && /remote/i.test(locLower));
    if (!locOk) return false;
  }
  return true;
}

function detectWorkMode(location: string, title: string): RawDiscoveredJob['workMode'] {
  const combined = `${location} ${title}`.toLowerCase();
  if (/remote/.test(combined)) return 'remote';
  if (/hybrid/.test(combined)) return 'hybrid';
  if (/on[- ]?site|in[- ]?office/.test(combined)) return 'onsite';
  return 'unknown';
}

function extractMinYears(text: string): number | null {
  const m = text.match(/(\d+)\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:professional\s+)?(?:software|engineering|development)?\s*experience/i);
  return m ? Number(m[1]) : null;
}

export async function discoverLivePublicJobs(
  targets: PublicBoardTarget[] = DEFAULT_PUBLIC_BOARDS,
  prefs?: JobSearchPreferences,
  timeoutMs = 12_000
): Promise<LiveJobDiscoveryResult> {
  const jobs: RawDiscoveredJob[] = [];
  const sources: SourceDiscoveryOutcome[] = [];
  let totalDiscoveredRaw = 0;

  for (const target of targets) {
    const started = Date.now();
    const url =
      target.ats === 'greenhouse'
        ? `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(target.boardToken)}/jobs?content=true`
        : target.ats === 'lever'
          ? `https://api.lever.co/v0/postings/${encodeURIComponent(target.boardToken)}?mode=json`
          : `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(target.boardToken)}`;

    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'LAVRAY-CareerAgent/1.0 (public-ats-reader)' },
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!res.ok) {
        sources.push({
          source: `${target.ats}:${target.company}`,
          url,
          ok: false,
          discoveredCount: 0,
          keptCount: 0,
          latencyMs: Date.now() - started,
          error: `HTTP ${res.status}`
        });
        continue;
      }

      const payload = (await res.json()) as Record<string, unknown>;
      let rawList: RawDiscoveredJob[] = [];

      if (target.ats === 'greenhouse' && Array.isArray(payload.jobs)) {
        for (const item of payload.jobs as Array<Record<string, unknown>>) {
          const title = String(item.title ?? '').trim();
          const locObj = item.location as { name?: string } | undefined;
          const location = String(locObj?.name ?? 'Unspecified').trim();
          const jobUrl = String(item.absolute_url ?? '').trim();
          const desc = String(item.content ?? '');
          if (!title || !jobUrl) continue;
          rawList.push({
            title,
            company: target.company,
            location,
            workMode: detectWorkMode(location, title),
            employmentType: /\bintern\b/i.test(title) ? 'internship' : 'full_time',
            experienceRequirement: null,
            requiredMinYears: extractMinYears(desc),
            source: `Greenhouse (${target.company})`,
            originalUrl: jobUrl,
            applicationUrl: jobUrl,
            description: desc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1500),
            requiredSkills: extractSkillsFromDescription(desc),
            discoveredAt: Date.now()
          });
        }
      } else if (target.ats === 'lever' && Array.isArray(payload)) {
        for (const item of payload as Array<Record<string, unknown>>) {
          const title = String(item.text ?? '').trim();
          const cats = item.categories as { location?: string; commitment?: string } | undefined;
          const location = String(cats?.location ?? 'Unspecified').trim();
          const jobUrl = String(item.hostedUrl ?? '').trim();
          const applyUrl = String(item.applyUrl ?? jobUrl).trim();
          const desc = String(item.descriptionPlain ?? item.description ?? '');
          if (!title || !jobUrl) continue;
          rawList.push({
            title,
            company: target.company,
            location,
            workMode: detectWorkMode(location, title),
            employmentType: /intern/i.test(String(cats?.commitment ?? title)) ? 'internship' : 'full_time',
            experienceRequirement: null,
            requiredMinYears: extractMinYears(desc),
            source: `Lever (${target.company})`,
            originalUrl: jobUrl,
            applicationUrl: applyUrl,
            description: desc.replace(/\s+/g, ' ').trim().slice(0, 1500),
            requiredSkills: extractSkillsFromDescription(desc),
            discoveredAt: Date.now()
          });
        }
      } else if (target.ats === 'ashby' && Array.isArray(payload.jobs)) {
        for (const item of payload.jobs as Array<Record<string, unknown>>) {
          const title = String(item.title ?? '').trim();
          const location = String(item.location ?? 'Unspecified').trim();
          const jobUrl = String(item.jobUrl ?? '').trim();
          const applyUrl = String(item.applyUrl ?? jobUrl).trim();
          const desc = String(item.descriptionPlain ?? '');
          if (!title || !jobUrl) continue;
          rawList.push({
            title,
            company: target.company,
            location,
            workMode: item.isRemote ? 'remote' : detectWorkMode(location, title),
            employmentType: /\bintern\b/i.test(title) ? 'internship' : 'full_time',
            experienceRequirement: null,
            requiredMinYears: extractMinYears(desc),
            source: `Ashby (${target.company})`,
            originalUrl: jobUrl,
            applicationUrl: applyUrl,
            description: desc.replace(/\s+/g, ' ').trim().slice(0, 1500),
            requiredSkills: extractSkillsFromDescription(desc),
            discoveredAt: Date.now()
          });
        }
      }

      totalDiscoveredRaw += rawList.length;
      const kept = rawList.filter((j) => matchesSearchPreferences(j.title, j.location, prefs));
      jobs.push(...kept);
      sources.push({
        source: `${target.ats}:${target.company}`,
        url,
        ok: true,
        discoveredCount: rawList.length,
        keptCount: kept.length,
        latencyMs: Date.now() - started
      });
    } catch (err) {
      sources.push({
        source: `${target.ats}:${target.company}`,
        url,
        ok: false,
        discoveredCount: 0,
        keptCount: 0,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  return {
    jobs,
    sources,
    totalDiscoveredRaw,
    totalFilteredKept: jobs.length,
    coverageDisclosure: `Searched ${sources.length} configured public ATS endpoints (${sources.filter((s) => s.ok).length} succeeded). Does not claim complete internet coverage; LinkedIn/Indeed/Naukri auth-gated pages are excluded.`
  };
}
