import type { NormalizedSearchResult } from './cloud-types';

export type CitationFormat = 'bibtex' | 'ris' | 'apa' | 'ieee' | 'mla';

function buildCitationKey(result: NormalizedSearchResult): string {
  const firstAuthor = result.scholarly?.authors?.[0] || result.domain || 'source';
  const lastName = firstAuthor
    .trim()
    .split(/\s+/)
    .pop()
    ?.replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase() || 'ref';
  const year =
    result.scholarly?.publicationYear ??
    (result.publishedAt ? new Date(Date.parse(result.publishedAt)).getUTCFullYear() : undefined);
  const yearPart = year && Number.isFinite(year) ? String(year) : 'nd';
  const titleWord =
    result.title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .find((w) => w.length > 3) || 'work';
  return `${lastName}${yearPart}${titleWord}`;
}

function getYear(result: NormalizedSearchResult): number | null {
  if (result.scholarly?.publicationYear) return result.scholarly.publicationYear;
  if (result.publishedAt) {
    const y = new Date(Date.parse(result.publishedAt)).getUTCFullYear();
    if (Number.isFinite(y)) return y;
  }
  return null;
}

export function formatCitation(result: NormalizedSearchResult, format: CitationFormat): string {
  const s = result.scholarly;
  const authors = s?.authors?.filter(Boolean) ?? [];
  const year = getYear(result);
  const title = result.title.replace(/\s+—\s+arXiv$/i, '').trim();
  const venue = s?.venue?.trim() || null;
  const doi = s?.doi?.trim() || null;
  const isPreprint = s?.publicationStatus === 'preprint';
  const url = result.url;

  if (format === 'bibtex') {
    const entryType = isPreprint || !venue ? 'misc' : 'article';
    const key = buildCitationKey(result);
    const lines = [`@${entryType}{${key},`, `  title = {${title}}`];
    if (authors.length > 0) lines.push(`  author = {${authors.join(' and ')}}`);
    if (venue) lines.push(`  journal = {${venue}}`);
    if (year) lines.push(`  year = {${year}}`);
    if (doi) lines.push(`  doi = {${doi}}`);
    if (url) lines.push(`  url = {${url}}`);
    return `${lines.join(',\n')}\n}`;
  }

  if (format === 'ris') {
    const ty = isPreprint || !venue ? 'ELEC' : 'JOUR';
    const lines = [`TY  - ${ty}`, `TI  - ${title}`];
    for (const a of authors) lines.push(`AU  - ${a}`);
    if (venue) lines.push(`JO  - ${venue}`);
    if (year) lines.push(`PY  - ${year}`);
    if (doi) lines.push(`DO  - ${doi}`);
    if (url) lines.push(`UR  - ${url}`);
    lines.push('ER  -');
    return lines.join('\n');
  }

  if (format === 'ieee') {
    const parts: string[] = [];
    if (authors.length > 0) parts.push(authors.join(', '));
    parts.push(`"${title},"`);
    if (venue) parts.push(venue);
    if (year) parts.push(String(year));
    if (doi) parts.push(`doi: ${doi}`);
    else if (url) parts.push(`[Online]. Available: ${url}`);
    return `${parts.join(', ').replace(/,",/g, '",')}.`;
  }

  if (format === 'mla') {
    const parts: string[] = [];
    if (authors.length > 0) parts.push(`${authors.join(', ')}.`);
    parts.push(`"${title}."`);
    if (venue) parts.push(`${venue},`);
    if (year) parts.push(`${year},`);
    if (doi) parts.push(`https://doi.org/${doi}.`);
    else if (url) parts.push(`${url}.`);
    return parts.join(' ').replace(/,\./g, '.');
  }

  // APA (default)
  const authorStr = authors.length > 0 ? authors.join(', ') : result.domain;
  const yearStr = year ? `(${year})` : '(n.d.)';
  const venuePart = venue ? ` *${venue}*.` : '';
  const locator = doi ? ` https://doi.org/${doi}` : ` ${url}`;
  return `${authorStr} ${yearStr}. ${title}.${venuePart}${locator}`;
}
