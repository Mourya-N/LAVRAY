import crypto from 'node:crypto';
import type { JobListing, JobMatchTier, JobSearchPreferences, ResumeProfile } from './types';

const ROLE_KEYWORDS = [
  'Software Development Engineer', 'SDE', 'Software Engineer', 'Backend Developer',
  'Frontend Developer', 'Full Stack Developer', 'AI/ML Engineer', 'ML Engineer',
  'Java Backend Developer', 'Graduate Software Engineer', 'Software Developer', 'Intern'
];

const LOCATION_KEYWORDS = [
  'India', 'Bengaluru', 'Bangalore', 'Hyderabad', 'Pune', 'Mumbai', 'Chennai',
  'Delhi', 'Noida', 'Gurugram', 'United States', 'UK', 'Germany', 'Europe'
];

const TECH_KEYWORDS = [
  'TypeScript', 'JavaScript', 'Python', 'Java', 'C++', 'Go', 'Rust',
  'React', 'Node.js', 'Spring Boot', 'Django', 'FastAPI', 'Docker', 'Kubernetes', 'AWS', 'PostgreSQL', 'SQL'
];

export function parseJobSearchRequest(rawQuery: string): JobSearchPreferences {
  const q = rawQuery.trim();
  const titles = ROLE_KEYWORDS.filter((r) => new RegExp(`\\b${r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(q));
  const locations = LOCATION_KEYWORDS.filter((loc) => new RegExp(`\\b${loc}\\b`, 'i').test(q));
  const technologies = TECH_KEYWORDS.filter((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(q));

  let workMode: JobSearchPreferences['workMode'] = 'any';
  if (/\bremote\b/i.test(q)) workMode = 'remote';
  else if (/\bhybrid\b/i.test(q)) workMode = 'hybrid';
  else if (/\bonsite|on-site|in-office\b/i.test(q)) workMode = 'onsite';

  let employmentType: JobSearchPreferences['employmentType'] = 'any';
  if (/\bintern(?:ship)?\b/i.test(q)) employmentType = 'internship';
  else if (/\bcontract\b/i.test(q)) employmentType = 'contract';
  else if (/\bfull[- ]time\b/i.test(q)) employmentType = 'full_time';

  const expRange = q.match(/(\d+)\s*(?:-|to)\s*(\d+)\s*(?:years?|yrs?)/i);
  const expMin = expRange ? Number(expRange[1]) : /\bentry[- ]level|fresher|graduate|new grad\b/i.test(q) ? 0 : null;
  const expMax = expRange ? Number(expRange[2]) : /\bentry[- ]level|fresher|graduate|new grad\b/i.test(q) ? 2 : null;

  const exclMatch = q.match(/\bexclude\s+([A-Za-z0-9, ]+)/i);
  const excludedCompanies = exclMatch
    ? exclMatch[1].split(',').map((s) => s.trim()).filter(Boolean)
    : [];

  return {
    rawQuery: q,
    titles: titles.length > 0 ? titles : [],
    locations,
    workMode,
    experienceMinYears: expMin,
    experienceMaxYears: expMax,
    technologies,
    employmentType,
    excludedCompanies,
    salaryExpectation: null,
    requiresVisaSponsorship: null
  };
}

export function computeJobDedupeKey(company: string, title: string, location: string): string {
  return `${company.toLowerCase().replace(/[^a-z0-9]+/g, '-')}|${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}|${location.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

export function deduplicateJobs(jobs: JobListing[]): JobListing[] {
  const seen = new Set<string>();
  const out: JobListing[] = [];
  for (const j of jobs) {
    const key = j.dedupeKey || computeJobDedupeKey(j.company, j.title, j.location);
    if (seen.has(key) || seen.has(j.originalUrl)) continue;
    seen.add(key);
    seen.add(j.originalUrl);
    out.push(j);
  }
  return out;
}

export function matchJobToResume(
  input: Omit<JobListing, 'id' | 'matchScore' | 'matchTier' | 'matchingSkills' | 'missingQualifications' | 'eligibilityStatus' | 'dedupeKey'>,
  resume: ResumeProfile,
  prefs?: JobSearchPreferences
): JobListing {
  const resumeSkillsLower = new Set(resume.skills.map((s) => s.toLowerCase()));
  const matchingSkills: string[] = [];
  const missingQualifications: string[] = [];

  for (const req of input.requiredSkills) {
    if (resumeSkillsLower.has(req.toLowerCase())) matchingSkills.push(req);
    else missingQualifications.push(req);
  }

  const skillRatio = input.requiredSkills.length > 0 ? matchingSkills.length / input.requiredSkills.length : 0.5;
  let score = Math.round(skillRatio * 75);

  if (prefs?.workMode && prefs.workMode !== 'any' && input.workMode === prefs.workMode) {
    score += 10;
  } else if (input.workMode === 'remote') {
    score += 5;
  }

  if (prefs?.locations.length && prefs.locations.some((loc) => input.location.toLowerCase().includes(loc.toLowerCase()))) {
    score += 15;
  } else if (resume.location.value && input.location.toLowerCase().includes(resume.location.value.toLowerCase().split(',')[0])) {
    score += 10;
  }

  score = Math.min(100, Math.max(0, score));

  const isExcluded = prefs?.excludedCompanies.some((c) => input.company.toLowerCase().includes(c.toLowerCase())) ?? false;
  let eligibilityStatus: JobListing['eligibilityStatus'] = 'eligible';
  let matchTier: JobMatchTier = 'weak';

  if (isExcluded) {
    eligibilityStatus = 'ineligible';
    matchTier = 'ineligible';
  } else if (input.requiredMinYears !== null && input.requiredMinYears >= 5 && resume.employmentHistory.length === 0) {
    eligibilityStatus = 'ineligible';
    matchTier = 'ineligible';
  } else if (input.requiredSkills.length === 0) {
    eligibilityStatus = 'unknown';
    matchTier = 'unknown';
  } else if (score >= 70) {
    matchTier = 'strong';
  } else if (score >= 40) {
    matchTier = 'potential';
  } else {
    matchTier = 'weak';
  }

  return {
    ...input,
    id: `job_${crypto.randomUUID().slice(0, 8)}`,
    matchScore: score,
    matchTier,
    matchingSkills,
    missingQualifications,
    eligibilityStatus,
    dedupeKey: computeJobDedupeKey(input.company, input.title, input.location)
  };
}
