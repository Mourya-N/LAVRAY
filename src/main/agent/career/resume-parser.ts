import crypto from 'node:crypto';
import type { ExtractedField, ResumeProfile } from './types';

const KNOWN_LANGUAGES = [
  'TypeScript', 'JavaScript', 'Python', 'Java', 'C++', 'C#', 'C', 'Go', 'Rust',
  'Kotlin', 'Swift', 'Ruby', 'PHP', 'SQL', 'HTML', 'CSS', 'Shell', 'Bash'
];

const KNOWN_FRAMEWORKS = [
  'React', 'Next.js', 'Vue', 'Angular', 'Node.js', 'Express', 'Electron', 'Spring Boot',
  'Django', 'FastAPI', 'Flask', 'PyTorch', 'TensorFlow', 'Docker', 'Kubernetes',
  'PostgreSQL', 'Redis', 'MongoDB', 'GraphQL', 'AWS', 'GCP', 'Azure', 'Tailwind CSS', 'Git'
];

function field<T>(value: T | null, confidence: number, sourceSnippet?: string): ExtractedField<T> {
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) {
    return { value: null, provenance: 'unavailable', confidence: 0 };
  }
  return {
    value,
    provenance: 'resume_extracted',
    confidence,
    ...(sourceSnippet ? { sourceSnippet: sourceSnippet.slice(0, 120) } : {})
  };
}

const MAX_RESUME_BYTES = 15 * 1024 * 1024;
const MAX_RESUME_TEXT_CHARS = 350_000;

function sanitizeResumeText(raw: string): string {
  return raw
    .replace(/\0/g, '')
    .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    .slice(0, MAX_RESUME_TEXT_CHARS);
}

/**
 * Safe local text extraction from TXT, PDF (printable text stream tokens), or DOCX (XML text runs).
 * Never executes external commands, never uploads data to third parties.
 */
export function extractTextFromResumeBuffer(buffer: Buffer, filename: string): { text: string; mimeType: string } {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Resume file is empty.');
  }
  if (buffer.length > MAX_RESUME_BYTES) {
    throw new Error('Resume file exceeds 15 MB limit.');
  }
  const lower = filename.toLowerCase();
  if (lower.endsWith('.txt') || lower.endsWith('.md')) {
    return { text: sanitizeResumeText(buffer.toString('utf8')), mimeType: 'text/plain' };
  }
  if (lower.endsWith('.pdf')) {
    if (buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new Error('Invalid PDF resume signature (missing %PDF- header).');
    }
    // Extract readable ASCII/UTF-8 text literals inside PDF content streams without external shell tools
    const raw = buffer.toString('latin1');
    const chunks: string[] = [];
    for (const m of raw.matchAll(/\(([^()]{2,200})\)\s*Tj/g)) {
      chunks.push(m[1]);
    }
    for (const m of raw.matchAll(/\[([^\]]{2,400})\]\s*TJ/g)) {
      const inner = Array.from(m[1].matchAll(/\(([^()]+)\)/g)).map((x) => x[1]).join('');
      if (inner.trim()) chunks.push(inner);
    }
    const text = chunks.length > 0 ? chunks.join('\n') : raw.replace(/[^\x20-\x7E\n\r]/g, ' ').replace(/\s+/g, ' ').trim();
    return { text: sanitizeResumeText(text), mimeType: 'application/pdf' };
  }
  if (lower.endsWith('.docx')) {
    // Safe fallback XML text run scan (handles uncompressed/plain XML test payloads and standard word XML)
    const raw = buffer.toString('utf8');
    const runs = Array.from(raw.matchAll(/<w:t[^>]*>([^<]+)<\/w:t>/g)).map((m) => m[1]);
    const text = runs.length > 0 ? runs.join(' ') : raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return {
      text: sanitizeResumeText(text),
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    };
  }
  throw new Error(`Unsupported resume format: ${filename}. Allowed: .pdf, .docx, .txt`);
}

function collectSectionLines(lines: string[], headerRegex: RegExp): string[] {
  const out: string[] = [];
  let active = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (headerRegex.test(line) && line.length <= 48) {
      active = true;
      continue;
    }
    if (active && /^[A-Z][A-Za-z\s&/]{2,32}:?$/.test(line) && !/[-•]/.test(line)) {
      break;
    }
    if (active && out.length < 15) {
      out.push(line.replace(/^[-•*]\s*/, ''));
    }
  }
  return out;
}

export function parseResumeText(text: string, filename: string, mimeType: string, sha256?: string): ResumeProfile {
  const now = Date.now();
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n').map((l) => l.trim()).filter(Boolean);

  const emailMatch = normalized.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/);
  const phoneMatch = normalized.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)?\d{3}[\s.-]?\d{4}\b/);
  const githubMatch = normalized.match(/https?:\/\/(?:www\.)?github\.com\/[A-Za-z0-9_-]+/i);
  const linkedinMatch = normalized.match(/https?:\/\/(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9_-]+/i);
  const portfolioMatch = normalized.match(/https?:\/\/(?!.*(?:github|linkedin)\.com)[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?:\/[^\s]*)?/i);

  const firstCandidate = lines.find(
    (l) => !/@|https?:|\d{5,}|resume|curriculum/i.test(l) && l.split(/\s+/).length >= 2 && l.split(/\s+/).length <= 5 && l.length <= 50
  ) ?? null;

  const locationMatch = normalized.match(/\b(?:Bengaluru|Bangalore|Hyderabad|Mumbai|Pune|Chennai|Delhi|Noida|Gurugram|India|Remote|San Francisco|New York|London|Berlin)\b(?:,\s*[A-Za-z ]+)?/i);
  const degreeMatch = normalized.match(/\b(?:B\.?Tech|B\.?E\.?|M\.?Tech|M\.?S\.?|B\.?S\.?|Bachelor(?:'s)?|Master(?:'s)?|MCA|BCA)\b[^\n,]{0,60}/i);
  const universityMatch = normalized.match(/\b(?:University|Institute|College|IIT|NIT|IIIT)[^\n,]{0,60}/i);
  const gradYearMatch = normalized.match(/\b(20(?:1\d|2\d|30))\b/);
  const cgpaMatch = normalized.match(/\b(?:CGPA|GPA|Percentage)\s*[:=-]?\s*(\d+(?:\.\d+)?(?:\s*\/\s*(?:10|4(?:\.0)?)|%)?)/i);

  const programmingLanguages = KNOWN_LANGUAGES.filter((lang) => {
    const escaped = lang.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^A-Za-z0-9])${escaped}(?:$|[^A-Za-z0-9])`, 'i').test(normalized);
  });
  const frameworks = KNOWN_FRAMEWORKS.filter((fw) => {
    const escaped = fw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^A-Za-z0-9])${escaped}(?:$|[^A-Za-z0-9])`, 'i').test(normalized);
  });

  const skills = Array.from(new Set([...programmingLanguages, ...frameworks]));
  const projects = collectSectionLines(lines, /^(?:projects|academic projects|key projects)\b/i);
  const internships = collectSectionLines(lines, /^(?:internships?)\b/i);
  const employmentHistory = collectSectionLines(lines, /^(?:experience|work experience|employment)\b/i);
  const certifications = collectSectionLines(lines, /^(?:certifications?|licenses?)\b/i);
  const achievements = collectSectionLines(lines, /^(?:achievements?|awards?|honors?)\b/i);

  return {
    id: `res_${crypto.randomUUID().slice(0, 8)}`,
    originalFilename: filename,
    mimeType,
    sha256: sha256 ?? crypto.createHash('sha256').update(text).digest('hex'),
    uploadedAt: now,
    updatedAt: now,
    rawTextLength: normalized.length,
    fullName: field(firstCandidate, firstCandidate ? 0.85 : 0, firstCandidate ?? undefined),
    email: field(emailMatch?.[0] ?? null, emailMatch ? 0.98 : 0, emailMatch?.[0]),
    phone: field(phoneMatch?.[0] ?? null, phoneMatch ? 0.9 : 0, phoneMatch?.[0]),
    location: field(locationMatch?.[0] ?? null, locationMatch ? 0.78 : 0, locationMatch?.[0]),
    githubUrl: field(githubMatch?.[0] ?? null, githubMatch ? 0.95 : 0, githubMatch?.[0]),
    linkedinUrl: field(linkedinMatch?.[0] ?? null, linkedinMatch ? 0.95 : 0, linkedinMatch?.[0]),
    portfolioUrl: field(portfolioMatch?.[0] ?? null, portfolioMatch ? 0.8 : 0, portfolioMatch?.[0]),
    degree: field(degreeMatch?.[0]?.trim() ?? null, degreeMatch ? 0.82 : 0, degreeMatch?.[0]),
    university: field(universityMatch?.[0]?.trim() ?? null, universityMatch ? 0.8 : 0, universityMatch?.[0]),
    graduationYear: field(gradYearMatch?.[1] ?? null, gradYearMatch ? 0.7 : 0, gradYearMatch?.[0]),
    cgpaOrPercentage: field(cgpaMatch?.[1] ?? null, cgpaMatch ? 0.88 : 0, cgpaMatch?.[0]),
    skills,
    programmingLanguages,
    frameworks,
    projects,
    internships,
    employmentHistory,
    certifications,
    achievements,
    confirmedDefaults: {}
  };
}

export function applyResumeCorrection(
  profile: ResumeProfile,
  key: 'fullName' | 'email' | 'phone' | 'location' | 'githubUrl' | 'linkedinUrl' | 'portfolioUrl' | 'degree' | 'university' | 'graduationYear' | 'cgpaOrPercentage',
  value: string
): ResumeProfile {
  return {
    ...profile,
    updatedAt: Date.now(),
    [key]: {
      value: value.trim() || null,
      provenance: 'user_corrected',
      confidence: 1.0
    }
  };
}
