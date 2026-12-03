import type { ScholarlyMetadata, SearchMode, SearchProviderHealth } from '@shared/types';
import { withProviderTimeout, type ProviderSearchParams, type RawSearchCandidate, type SearchProvider } from './provider';

function reconstructOpenAlexAbstract(inverted?: Record<string, number[]> | null): string | null {
  if (!inverted || typeof inverted !== 'object') return null;
  const words: string[] = [];
  for (const [token, positions] of Object.entries(inverted)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (Number.isInteger(pos) && pos >= 0 && pos < 1500) {
        words[pos] = token;
      }
    }
  }
  const joined = words.filter(Boolean).join(' ').trim();
  return joined || null;
}

function stripXmlTags(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export class OpenAlexSearchAdapter implements SearchProvider {
  public readonly id = 'openalex_api';
  public readonly name = 'OpenAlex Scholarly Works';
  public readonly isMock = false;
  private avgLatencyMs = 0;
  private lastError: string | null = null;

  constructor(private readonly fetchFn: (url: string, init?: RequestInit) => Promise<Response> = fetch) {}

  public isConfigured(): boolean {
    return true;
  }

  public supportsMode(mode: SearchMode): boolean {
    return mode === 'research' || mode === 'docs';
  }

  public async search(params: ProviderSearchParams): Promise<RawSearchCandidate[]> {
    const started = Date.now();
    const url = new URL('https://api.openalex.org/works');
    url.searchParams.set('search', params.query);
    url.searchParams.set('per-page', String(Math.min(15, Math.max(5, params.limit))));

    const filterParts: string[] = [];
    if (params.filters?.publicationYearFrom) {
      filterParts.push(`publication_year:>=${params.filters.publicationYearFrom}`);
    }
    if (params.filters?.publicationYearTo) {
      filterParts.push(`publication_year:<=${params.filters.publicationYearTo}`);
    }
    if (params.filters?.openAccessOnly) {
      filterParts.push('is_oa:true');
    }
    if (filterParts.length > 0) {
      url.searchParams.set('filter', filterParts.join(','));
    }

    try {
      const data = await withProviderTimeout(async (signal) => {
        const res = await this.fetchFn(url.toString(), {
          signal,
          headers: { Accept: 'application/json', 'User-Agent': 'LAVRAY-Research-Browser/1.0' }
        });
        if (!res.ok) throw new Error(`OpenAlex HTTP ${res.status}`);
        return (await res.json()) as {
          results?: Array<{
            id?: string;
            doi?: string | null;
            title?: string | null;
            display_name?: string | null;
            publication_year?: number | null;
            publication_date?: string | null;
            type?: string | null;
            cited_by_count?: number | null;
            open_access?: { is_oa?: boolean; oa_url?: string | null } | null;
            primary_location?: {
              landing_page_url?: string | null;
              pdf_url?: string | null;
              source?: { display_name?: string | null; type?: string | null } | null;
            } | null;
            authorships?: Array<{ author?: { display_name?: string | null } | null }>;
            abstract_inverted_index?: Record<string, number[]> | null;
            concepts?: Array<{ display_name?: string | null }>;
          }>;
        };
      }, 7000, params.signal);

      this.avgLatencyMs = Date.now() - started;
      this.lastError = null;

      return (data.results ?? [])
        .filter((w) => Boolean((w.title || w.display_name) && (w.doi || w.primary_location?.landing_page_url || w.id)))
        .map((w, idx) => {
          const cleanDoi = w.doi ? w.doi.replace(/^https?:\/\/doi\.org\//i, '') : null;
          const canonicalLink =
            w.primary_location?.landing_page_url ||
            w.open_access?.oa_url ||
            (cleanDoi ? `https://doi.org/${cleanDoi}` : w.id || '');
          const abstract = reconstructOpenAlexAbstract(w.abstract_inverted_index);
          const authors = (w.authorships ?? [])
            .map((a) => a.author?.display_name?.trim() || '')
            .filter(Boolean)
            .slice(0, 8);
          const venue = w.primary_location?.source?.display_name ?? null;
          const isPreprint =
            w.type === 'preprint' ||
            (venue ? /arxiv|biorxiv|medrxiv|ssrn|preprint/i.test(venue) : false);

          const scholarly: ScholarlyMetadata = {
            authors,
            publicationYear: w.publication_year ?? null,
            venue,
            doi: cleanDoi,
            abstract,
            keywords: (w.concepts ?? []).map((c) => c.display_name || '').filter(Boolean).slice(0, 6),
            citationCount: typeof w.cited_by_count === 'number' ? w.cited_by_count : null,
            publicationStatus: isPreprint ? 'preprint' : venue ? 'peer_reviewed' : 'unknown',
            openAccess: typeof w.open_access?.is_oa === 'boolean' ? w.open_access.is_oa : null,
            pdfUrl: w.primary_location?.pdf_url ?? w.open_access?.oa_url ?? null
          };

          return {
            title: (w.title || w.display_name || '').trim(),
            url: canonicalLink,
            snippet: (abstract || `${venue || 'Scholarly work'} (${w.publication_year ?? 'n.d.'})`).slice(0, 420),
            sourceProvider: this.id,
            publishedAt: w.publication_date || (w.publication_year ? `${w.publication_year}-01-01T00:00:00Z` : null),
            contentType: 'research',
            rawRank: idx + 1,
            scholarly
          };
        });
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      throw err;
    }
  }

  public async healthCheck(): Promise<SearchProviderHealth> {
    return {
      providerId: this.id,
      name: this.name,
      configured: true,
      healthy: !this.lastError,
      isMock: false,
      lastError: this.lastError,
      avgLatencyMs: this.avgLatencyMs
    };
  }
}

export class ArxivSearchAdapter implements SearchProvider {
  public readonly id = 'arxiv_api';
  public readonly name = 'arXiv Preprints';
  public readonly isMock = false;
  private avgLatencyMs = 0;
  private lastError: string | null = null;

  constructor(private readonly fetchFn: (url: string, init?: RequestInit) => Promise<Response> = fetch) {}

  public isConfigured(): boolean {
    return true;
  }

  public supportsMode(mode: SearchMode): boolean {
    return mode === 'research' || mode === 'docs';
  }

  public async search(params: ProviderSearchParams): Promise<RawSearchCandidate[]> {
    const started = Date.now();
    const url = new URL('https://export.arxiv.org/api/query');
    url.searchParams.set('search_query', `all:${params.query}`);
    url.searchParams.set('start', '0');
    url.searchParams.set('max_results', String(Math.min(12, Math.max(5, params.limit))));
    url.searchParams.set('sortBy', 'relevance');

    try {
      const xml = await withProviderTimeout(async (signal) => {
        const res = await this.fetchFn(url.toString(), {
          signal,
          headers: { Accept: 'application/atom+xml, text/xml', 'User-Agent': 'LAVRAY-Research-Browser/1.0' }
        });
        if (!res.ok) throw new Error(`arXiv HTTP ${res.status}`);
        return res.text();
      }, 6000, params.signal);

      this.avgLatencyMs = Date.now() - started;
      this.lastError = null;

      const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];
      const results: RawSearchCandidate[] = [];

      entries.forEach((entry, idx) => {
        const idRaw = /<id>([\s\S]*?)<\/id>/.exec(entry)?.[1]?.trim() || '';
        const titleRaw = /<title>([\s\S]*?)<\/title>/.exec(entry)?.[1] || '';
        const summaryRaw = /<summary>([\s\S]*?)<\/summary>/.exec(entry)?.[1] || '';
        const publishedRaw = /<published>([\s\S]*?)<\/published>/.exec(entry)?.[1]?.trim() || null;
        const doiRaw = /<arxiv:doi[^>]*>([\s\S]*?)<\/arxiv:doi>/.exec(entry)?.[1]?.trim() || null;
        const authorMatches = Array.from(entry.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)).map((m) =>
          stripXmlTags(m[1])
        );

        const title = stripXmlTags(titleRaw);
        const abstract = stripXmlTags(summaryRaw);
        if (!title || !idRaw) return;

        const year = publishedRaw ? Number(publishedRaw.slice(0, 4)) : null;
        if (params.filters?.publicationYearFrom && year && year < params.filters.publicationYearFrom) return;
        if (params.filters?.publicationYearTo && year && year > params.filters.publicationYearTo) return;
        if (params.filters?.peerReviewedOnly) return;

        const pdfUrl = idRaw.replace('/abs/', '/pdf/');
        results.push({
          title,
          url: idRaw.replace(/^http:\/\//i, 'https://'),
          snippet: abstract.slice(0, 420),
          sourceProvider: this.id,
          publishedAt: publishedRaw,
          contentType: 'research',
          rawRank: idx + 1,
          scholarly: {
            authors: authorMatches.slice(0, 8),
            publicationYear: Number.isFinite(year) ? year : null,
            venue: 'arXiv',
            doi: doiRaw,
            abstract,
            citationCount: null,
            publicationStatus: 'preprint',
            openAccess: true,
            pdfUrl: pdfUrl.replace(/^http:\/\//i, 'https://')
          }
        });
      });

      return results;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      throw err;
    }
  }

  public async healthCheck(): Promise<SearchProviderHealth> {
    return {
      providerId: this.id,
      name: this.name,
      configured: true,
      healthy: !this.lastError,
      isMock: false,
      lastError: this.lastError,
      avgLatencyMs: this.avgLatencyMs
    };
  }
}

export class CrossrefSearchAdapter implements SearchProvider {
  public readonly id = 'crossref_api';
  public readonly name = 'Crossref Metadata';
  public readonly isMock = false;
  private avgLatencyMs = 0;
  private lastError: string | null = null;

  constructor(private readonly fetchFn: (url: string, init?: RequestInit) => Promise<Response> = fetch) {}

  public isConfigured(): boolean {
    return true;
  }

  public supportsMode(mode: SearchMode): boolean {
    return mode === 'research';
  }

  public async search(params: ProviderSearchParams): Promise<RawSearchCandidate[]> {
    const started = Date.now();
    const url = new URL('https://api.crossref.org/works');
    url.searchParams.set('query', params.query);
    url.searchParams.set('rows', String(Math.min(12, Math.max(5, params.limit))));
    if (params.filters?.publicationYearFrom) {
      url.searchParams.set('filter', `from-pub-date:${params.filters.publicationYearFrom}-01-01`);
    }

    try {
      const data = await withProviderTimeout(async (signal) => {
        const res = await this.fetchFn(url.toString(), {
          signal,
          headers: { Accept: 'application/json', 'User-Agent': 'LAVRAY-Research-Browser/1.0' }
        });
        if (!res.ok) throw new Error(`Crossref HTTP ${res.status}`);
        return (await res.json()) as {
          message?: {
            items?: Array<{
              DOI?: string;
              URL?: string;
              title?: string[];
              abstract?: string;
              'container-title'?: string[];
              'is-referenced-by-count'?: number;
              type?: string;
              author?: Array<{ given?: string; family?: string }>;
              issued?: { 'date-parts'?: number[][] };
            }>;
          };
        };
      }, 7000, params.signal);

      this.avgLatencyMs = Date.now() - started;
      this.lastError = null;

      return (data.message?.items ?? [])
        .filter((it) => Boolean(it.title?.[0] && (it.URL || it.DOI)))
        .map((it, idx) => {
          const year = it.issued?.['date-parts']?.[0]?.[0] ?? null;
          const authors = (it.author ?? [])
            .map((a) => [a.given, a.family].filter(Boolean).join(' ').trim())
            .filter(Boolean)
            .slice(0, 8);
          const venue = it['container-title']?.[0] ?? null;
          const abstract = it.abstract ? stripXmlTags(it.abstract) : null;
          const isPreprint = it.type === 'posted-content';

          return {
            title: stripXmlTags(it.title![0]),
            url: it.URL || `https://doi.org/${it.DOI}`,
            snippet: (abstract || `${venue || 'Crossref record'} (${year ?? 'n.d.'})`).slice(0, 420),
            sourceProvider: this.id,
            publishedAt: year ? `${year}-01-01T00:00:00Z` : null,
            contentType: 'research',
            rawRank: idx + 1,
            scholarly: {
              authors,
              publicationYear: year,
              venue,
              doi: it.DOI ?? null,
              abstract,
              citationCount: typeof it['is-referenced-by-count'] === 'number' ? it['is-referenced-by-count'] : null,
              publicationStatus: isPreprint ? 'preprint' : venue ? 'peer_reviewed' : 'unknown',
              openAccess: null
            }
          };
        });
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      throw err;
    }
  }

  public async healthCheck(): Promise<SearchProviderHealth> {
    return {
      providerId: this.id,
      name: this.name,
      configured: true,
      healthy: !this.lastError,
      isMock: false,
      lastError: this.lastError,
      avgLatencyMs: this.avgLatencyMs
    };
  }
}

export class EuropePmcSearchAdapter implements SearchProvider {
  public readonly id = 'europepmc_api';
  public readonly name = 'Europe PMC & PubMed';
  public readonly isMock = false;
  private avgLatencyMs = 0;
  private lastError: string | null = null;

  constructor(private readonly fetchFn: (url: string, init?: RequestInit) => Promise<Response> = fetch) {}

  public isConfigured(): boolean {
    return true;
  }

  public supportsMode(mode: SearchMode): boolean {
    return mode === 'research';
  }

  public async search(params: ProviderSearchParams): Promise<RawSearchCandidate[]> {
    const started = Date.now();
    const url = new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');
    const q = params.filters?.openAccessOnly ? `(${params.query}) AND OPEN_ACCESS:y` : params.query;
    url.searchParams.set('query', q);
    url.searchParams.set('format', 'json');
    url.searchParams.set('resultType', 'lite');
    url.searchParams.set('pageSize', String(Math.min(10, Math.max(5, params.limit))));

    try {
      const data = await withProviderTimeout(async (signal) => {
        const res = await this.fetchFn(url.toString(), { signal, headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error(`EuropePMC HTTP ${res.status}`);
        return (await res.json()) as {
          resultList?: {
            result?: Array<{
              id?: string;
              source?: string;
              pmid?: string;
              pmcid?: string;
              doi?: string;
              title?: string;
              authorString?: string;
              journalTitle?: string;
              pubYear?: string;
              abstractText?: string;
              citedByCount?: number;
              isOpenAccess?: string;
              pubType?: string;
            }>;
          };
        };
      }, 7000, params.signal);

      this.avgLatencyMs = Date.now() - started;
      this.lastError = null;

      return (data.resultList?.result ?? [])
        .filter((r) => Boolean(r.title && (r.doi || r.pmcid || r.pmid)))
        .map((r, idx) => {
          const year = r.pubYear ? Number(r.pubYear) : null;
          const authors = (r.authorString || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 8);
          const abstract = r.abstractText ? stripXmlTags(r.abstractText) : null;
          const targetUrl = r.pmcid
            ? `https://europepmc.org/article/PMC/${r.pmcid.replace(/^PMC/i, '')}`
            : r.pmid
              ? `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/`
              : `https://doi.org/${r.doi}`;
          const isPreprint = r.source === 'PPR' || /preprint/i.test(r.pubType || '');

          return {
            title: stripXmlTags(r.title!),
            url: targetUrl,
            snippet: (abstract || `${r.journalTitle || 'Biomedical literature'} (${r.pubYear || 'n.d.'})`).slice(0, 420),
            sourceProvider: this.id,
            publishedAt: year ? `${year}-01-01T00:00:00Z` : null,
            contentType: 'research',
            rawRank: idx + 1,
            scholarly: {
              authors,
              publicationYear: Number.isFinite(year) ? year : null,
              venue: r.journalTitle ?? null,
              doi: r.doi ?? null,
              abstract,
              citationCount: typeof r.citedByCount === 'number' ? r.citedByCount : null,
              publicationStatus: isPreprint ? 'preprint' : r.journalTitle ? 'peer_reviewed' : 'unknown',
              openAccess: r.isOpenAccess === 'Y',
              pdfUrl: r.pmcid ? `https://europepmc.org/articles/${r.pmcid}?pdf=render` : null
            }
          };
        });
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      throw err;
    }
  }

  public async healthCheck(): Promise<SearchProviderHealth> {
    return {
      providerId: this.id,
      name: this.name,
      configured: true,
      healthy: !this.lastError,
      isMock: false,
      lastError: this.lastError,
      avgLatencyMs: this.avgLatencyMs
    };
  }
}
