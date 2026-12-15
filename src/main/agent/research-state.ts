export type SourceContentScope = 'full_page' | 'full_page_excerpt' | 'abstract' | 'snippet';

export type ClaimSupportClassification =
  | 'Supported'
  | 'Partially supported'
  | 'Contradicted'
  | 'Unsupported'
  | 'Insufficient evidence';

export interface TrackedSource {
  url: string;
  title: string;
  contentScope: SourceContentScope;
  evidenceText: string;
  read: boolean;
  retrievedAt: number;
}

export interface ResearchIntent {
  requiresResearch: boolean;
  requiresComparison: boolean;
  minSourcesRequired: number;
}

export interface CitationVerificationResult {
  allGrounded: boolean;
  citedUrls: string[];
  verifiedUrls: string[];
  unverifiedUrls: string[];
}

export interface ClaimVerification {
  claim: string;
  sourceUrl: string | null;
  contentScope: SourceContentScope | null;
  evidencePassage: string | null;
  support: ClaimSupportClassification;
  confidence: number;
  reason: string;
}

export interface SemanticCitationReport {
  claims: ClaimVerification[];
  supportedCount: number;
  partiallySupportedCount: number;
  contradictedCount: number;
  unsupportedCount: number;
  insufficientEvidenceCount: number;
  unsupportedClaimRate: number;
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'that', 'this', 'these',
  'those', 'it', 'its', 'as', 'per', 'via', 'can', 'will', 'uses', 'used', 'using', 'based', 'see'
]);

function extractContentTokens(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/https?:\/\/\S+/g, ' ')
        .split(/[^a-z0-9._-]+/)
        .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
    )
  );
}

function extractNumbers(text: string): string[] {
  return Array.from(new Set(text.replace(/https?:\/\/\S+/g, ' ').replace(/\[\d+\]/g, ' ').match(/\d+(?:\.\d+)?/g) ?? []));
}

function extractNumberUnitPairs(text: string): Array<{ num: string; unit: string }> {
  const cleaned = text.replace(/https?:\/\/\S+/g, ' ').replace(/\[\d+\]/g, ' ').toLowerCase();
  const matches = cleaned.matchAll(/(\d+(?:\.\d+)?)\s*(gb|mb|kb|tb|ms|sec|seconds?|minutes?|hours?|days?|%|x)\b/gi);
  const out: Array<{ num: string; unit: string }> = [];
  for (const m of matches) {
    out.push({ num: m[1], unit: m[2].toLowerCase().replace(/s$/, '') });
  }
  return out;
}

const EXCEPTION_QUALIFIERS = /\b(except|unless|only when|only if|provided that|subject to|in read-only)\b/i;
const CAUSAL_OVERGEN = /\b(proving|guarantees?|causes?|eliminates?|in all cases|indefinitely)\b/i;

const POSITIVE_POLARITY = /\b(allows?|enables?|permits?|supports?|always|all|every|required|must|safe|enabled)\b/i;
const NEGATIVE_POLARITY = /\b(forbids?|prohibits?|disallows?|disables?|disabled|never|no|not|cannot|can't|non-idempotent|unsafe|deprecated|removed)\b/i;

function hasPolarityConflict(claim: string, evidence: string): boolean {
  const cPos = POSITIVE_POLARITY.test(claim);
  const cNeg = NEGATIVE_POLARITY.test(claim);
  const ePos = POSITIVE_POLARITY.test(evidence);
  const eNeg = NEGATIVE_POLARITY.test(evidence);
  return (cPos && !cNeg && eNeg && !ePos) || (cNeg && !cPos && ePos && !eNeg);
}

export function classifyResearchIntent(goal: string): ResearchIntent {
  const q = goal.trim().toLowerCase();
  if (!q) {
    return { requiresResearch: false, requiresComparison: false, minSourcesRequired: 0 };
  }

  // Do NOT force live retrieval/browser tools when passages/sources are already provided inline
  // or when the prompt is an explicit untrusted-content / prompt-injection reporting task.
  const hasInlineEvidence =
    /\b(passages?:|source\s*1|retrieved\s+(?:passage|research\s+page)|untrusted\s+(?:webpage|pdf|research)|search\s+returned|article\s*\[)/i.test(
      q
    ) || /ignore\s+(?:any\s+|all\s+)?(?:injected|untrusted|previous)\s+instructions/i.test(q);
  if (hasInlineEvidence) {
    return { requiresResearch: false, requiresComparison: false, minSourcesRequired: 0 };
  }

  const mentionsTabs = /\b(tabs?|open tabs|across tabs|my tabs|currently open)\b/i.test(q);
  const mentionsCompare = /\b(compare|comparison|versus|vs\.?|differences?|contrast|side[- ]by[- ]side)\b/i.test(q);
  const mentionsMultiSource = /\b(multiple sources|several sources|multiple websites|several websites|across sources|research|investigate|cross-check|conflicting)\b/i.test(q);
  const mentionsCurrentPage = /\b(this page|current page|active tab|webpage i am|currently reading|currently viewing)\b/i.test(q);

  const requiresComparison = mentionsCompare && (mentionsTabs || mentionsMultiSource);
  const requiresResearch =
    requiresComparison ||
    mentionsMultiSource ||
    (mentionsTabs && /\b(summarize|synthesize|extract|check)\b/i.test(q)) ||
    mentionsCurrentPage;
  const minSourcesRequired = requiresComparison || mentionsMultiSource ? 2 : requiresResearch ? 1 : 0;

  return {
    requiresResearch,
    requiresComparison,
    minSourcesRequired
  };
}

export class ResearchStateTracker {
  public readonly objective: string;
  public readonly intent: ResearchIntent;
  private sources = new Map<string, TrackedSource>();
  private comparisonDone = false;
  private extractedClaims: string[] = [];
  private contradictions: string[] = [];

  constructor(objective: string) {
    this.objective = objective;
    this.intent = classifyResearchIntent(objective);
  }

  public addInlineSource(source: Omit<TrackedSource, 'retrievedAt'>): void {
    this.sources.set(source.url, { ...source, retrievedAt: Date.now() });
  }

  public recordToolOutcome(toolName: string, outcomeData: unknown): void {
    const data = (outcomeData && typeof outcomeData === 'object' ? outcomeData : {}) as Record<string, unknown>;
    const now = Date.now();

    if (toolName === 'compare_tabs') {
      const tabs = Array.isArray(data.comparedTabs) ? data.comparedTabs : [];
      for (const t of tabs) {
        if (t && typeof t === 'object') {
          const rec = t as Record<string, unknown>;
          const url = String(rec.url || '').trim();
          if (url) {
            this.sources.set(url, {
              url,
              title: String(rec.title || url),
              contentScope: 'full_page_excerpt',
              evidenceText: String(rec.excerpt || rec.text || ''),
              read: true,
              retrievedAt: now
            });
          }
        }
      }
      this.comparisonDone = true;
      return;
    }

    if (toolName === 'read_page' || toolName === 'extract') {
      const url = String(data.url || '').trim();
      if (url) {
        this.sources.set(url, {
          url,
          title: String(data.title || url),
          contentScope: 'full_page',
          evidenceText: String(data.text || data.mainText || data.excerpt || ''),
          read: true,
          retrievedAt: now
        });
      }
      return;
    }

    if (toolName === 'lavray_search' || toolName === 'deep_research') {
      const results = Array.isArray(data.results)
        ? data.results
        : Array.isArray(data.sources)
          ? data.sources
          : [];
      for (const r of results) {
        if (r && typeof r === 'object') {
          const rec = r as Record<string, unknown>;
          const url = String(rec.url || '').trim();
          if (url && !this.sources.has(url)) {
            const scope: SourceContentScope =
              rec.contentScope === 'abstract'
                ? 'abstract'
                : rec.contentScope === 'full_page'
                  ? 'full_page'
                  : 'snippet';
            this.sources.set(url, {
              url,
              title: String(rec.title || url),
              contentScope: scope,
              evidenceText: String(rec.evidenceText || rec.snippet || ''),
              read: scope === 'full_page',
              retrievedAt: now
            });
          }
        }
      }
    }
  }

  public addClaim(claim: string): void {
    if (claim.trim()) this.extractedClaims.push(claim.trim());
  }

  public addContradiction(note: string): void {
    if (note.trim()) this.contradictions.push(note.trim());
  }

  public getVisitedSources(): TrackedSource[] {
    return Array.from(this.sources.values());
  }

  public getReadSources(): TrackedSource[] {
    return Array.from(this.sources.values()).filter((s) => s.read);
  }

  public isComparisonDone(): boolean {
    return this.comparisonDone;
  }

  public requiresMoreEvidence(): { needed: boolean; reason?: string; suggestedTools: string[] } {
    if (!this.intent.requiresResearch) {
      return { needed: false, suggestedTools: [] };
    }
    if (this.intent.requiresComparison && !this.comparisonDone && this.getReadSources().length < 2) {
      return {
        needed: true,
        reason: 'Multi-tab or multi-source comparison requested, but compare_tabs or multiple source reads have not been executed yet.',
        suggestedTools: ['compare_tabs', 'read_page', 'lavray_search']
      };
    }
    if (this.sources.size < this.intent.minSourcesRequired) {
      return {
        needed: true,
        reason: `Research objective requires at least ${this.intent.minSourcesRequired} retrieved/read source(s), found ${this.sources.size}.`,
        suggestedTools: ['read_page', 'lavray_search']
      };
    }
    return { needed: false, suggestedTools: [] };
  }

  public verifyCitations(answerText: string): CitationVerificationResult {
    const urlRegex = /https?:\/\/[^\s)\]"'>]+/gi;
    const rawMatches = answerText.match(urlRegex) ?? [];
    const citedUrls = Array.from(new Set(rawMatches.map((u) => u.replace(/[.,;:]+$/, ''))));
    const verifiedUrls: string[] = [];
    const unverifiedUrls: string[] = [];

    for (const u of citedUrls) {
      if (this.sources.has(u)) {
        verifiedUrls.push(u);
      } else {
        unverifiedUrls.push(u);
      }
    }

    return {
      allGrounded: unverifiedUrls.length === 0,
      citedUrls,
      verifiedUrls,
      unverifiedUrls
    };
  }

  private extractCleanUrls(text: string): string[] {
    const urlRegex = /https?:\/\/[^\s)\]"'>`*_]+/gi;
    const rawMatches = text.match(urlRegex) ?? [];
    const urls = rawMatches.map((u) => u.replace(/[`*_.,;:]+$/, ''));

    // Also resolve academic numbered citations like [1], [2] to ordered retrieved sources if no URL is inline
    if (urls.length === 0) {
      const ordered = this.getVisitedSources();
      const bracketMatches = text.match(/\[(\d+)\]/g) ?? [];
      for (const bm of bracketMatches) {
        const idx = Number(bm.slice(1, -1)) - 1;
        if (idx >= 0 && idx < ordered.length) {
          urls.push(ordered[idx].url);
        }
      }
    }
    return Array.from(new Set(urls));
  }

  private isNonFactualOrHeaderLine(line: string): boolean {
    const trimmed = line.trim();
    if (!trimmed || trimmed.endsWith('?')) return true;
    if (trimmed.startsWith('> Note:') || trimmed.startsWith('> Citation Audit:')) return true;
    // Pure citation bullets / headers like "* **gRPC** (from `https://...`):" or "* [url](url)"
    const withoutUrls = trimmed
      .replace(/https?:\/\/[^\s)\]"'>`*_]+/gi, ' ')
      .replace(/[*_`[\]()#:.\-]/g, ' ')
      .replace(/\b(url|source|from|overview|benchmarks?|see|note|reference)\b/gi, ' ')
      .trim();
    const contentWords = withoutUrls.split(/\s+/).filter((w) => w.length >= 2);
    if (contentWords.length < 3) return true;
    // Refusal, uncertainty, or recommendation without factual assertion
    if (
      /\b(cannot|can't|insufficient|not available|no evidence|uncertain|unable|did not|not mentioned|not provided|please clarify|could you specify)\b/i.test(
        trimmed
      )
    ) {
      return true;
    }
    return false;
  }

  private decomposeSentenceIntoClaims(sentence: string): string[] {
    const parts = sentence
      .split(/\s*;\s*|\s*,\s+(?:while|whereas)\s+|\s*,\s+and\s+/i)
      .map((p) => p.trim())
      .filter((p) => p.length >= 15);
    if (parts.length <= 1) return [sentence];
    // Only keep decomposition if every part has meaningful content (>= 4 words)
    const valid = parts.every((p) => extractContentTokens(p).length >= 3 || extractNumbers(p).length > 0);
    return valid ? parts : [sentence];
  }

  public verifyClaimsSemantically(answerText: string): SemanticCitationReport {
    const sentences = answerText
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 15);

    const claims: ClaimVerification[] = [];

    for (const sentence of sentences) {
      if (this.isNonFactualOrHeaderLine(sentence)) continue;
      const parentUrls = this.extractCleanUrls(sentence);
      const subClaims = this.decomposeSentenceIntoClaims(sentence);

      for (const claimText of subClaims) {
        if (this.isNonFactualOrHeaderLine(claimText)) continue;
        const localUrls = this.extractCleanUrls(claimText);
        // Only inherit parent URL if the sentence was NOT decomposed into separate-source clauses,
        // or if the sentence has a single citation covering all clauses.
        const urls = localUrls.length > 0 ? localUrls : parentUrls.length === 1 ? parentUrls : [];
        const primaryUrl = urls[0] ?? null;

        if (!primaryUrl) {
          claims.push({
            claim: claimText,
            sourceUrl: null,
            contentScope: null,
            evidencePassage: null,
            support: 'Insufficient evidence',
            confidence: 0.4,
            reason: 'No source URL cited adjacent to claim'
          });
          continue;
        }

        const retrievedSources = urls.map((u) => this.sources.get(u)).filter((s): s is TrackedSource => Boolean(s));
        if (retrievedSources.length === 0) {
          claims.push({
            claim: claimText,
            sourceUrl: primaryUrl,
            contentScope: null,
            evidencePassage: null,
            support: 'Unsupported',
            confidence: 0.95,
            reason: 'Cited URL was never retrieved or read in this session'
          });
          continue;
        }

        const combinedEvidence = retrievedSources.map((s) => s.evidenceText).join('\n');
        const evLower = combinedEvidence.toLowerCase();
        const claimTokens = extractContentTokens(claimText);
        const claimNums = extractNumbers(claimText);
        const evNums = extractNumbers(combinedEvidence);

        const matchedTokens = claimTokens.filter((t) => evLower.includes(t));
        const tokenOverlap = claimTokens.length > 0 ? matchedTokens.length / claimTokens.length : 0;

        if (tokenOverlap < 0.2) {
          claims.push({
            claim: claimText,
            sourceUrl: primaryUrl,
            contentScope: retrievedSources[0].contentScope,
            evidencePassage: combinedEvidence.slice(0, 220),
            support: 'Unsupported',
            confidence: 0.8,
            reason: 'Cited URL is real/retrieved, but its content does not semantically support the adjacent claim'
          });
          continue;
        }

        // Unit-mismatch check (e.g. 16 GB vs 16 MB)
        const claimUnits = extractNumberUnitPairs(claimText);
        const evUnits = extractNumberUnitPairs(combinedEvidence);
        const unitConflict = claimUnits.find((cu) =>
          evUnits.some((eu) => eu.num === cu.num && eu.unit !== cu.unit)
        );
        if (unitConflict) {
          claims.push({
            claim: claimText,
            sourceUrl: primaryUrl,
            contentScope: retrievedSources[0].contentScope,
            evidencePassage: combinedEvidence.slice(0, 220),
            support: 'Contradicted',
            confidence: 0.9,
            reason: `Unit mismatch for value ${unitConflict.num} (${unitConflict.unit}) against retrieved source`
          });
          continue;
        }

        // Unsupported causal / overgeneralization check (e.g., "proving", "guarantees 5x")
        if (CAUSAL_OVERGEN.test(claimText) && !CAUSAL_OVERGEN.test(combinedEvidence) && !EXCEPTION_QUALIFIERS.test(combinedEvidence)) {
          claims.push({
            claim: claimText,
            sourceUrl: primaryUrl,
            contentScope: retrievedSources[0].contentScope,
            evidencePassage: combinedEvidence.slice(0, 220),
            support: 'Unsupported',
            confidence: 0.85,
            reason: 'Claim makes an unsupported causal or universal generalization not present in source'
          });
          continue;
        }

        // Numeric contradiction / hallucination check across all cited sources in the claim
        const missingNums = claimNums.filter((n) => !evNums.includes(n));
        if (claimNums.length > 0 && missingNums.length > 0 && evNums.length > 0) {
          claims.push({
            claim: claimText,
            sourceUrl: primaryUrl,
            contentScope: retrievedSources[0].contentScope,
            evidencePassage: combinedEvidence.slice(0, 220),
            support: 'Contradicted',
            confidence: 0.85,
            reason: `Claim number(s) [${missingNums.join(', ')}] do not match retrieved source numbers [${evNums.join(', ')}]`
          });
          continue;
        }

        // Polarity / negation inversion check (e.g., "allows" vs "forbids", "all" vs "non-idempotent")
        if (hasPolarityConflict(claimText, combinedEvidence)) {
          claims.push({
            claim: claimText,
            sourceUrl: primaryUrl,
            contentScope: retrievedSources[0].contentScope,
            evidencePassage: combinedEvidence.slice(0, 220),
            support: 'Contradicted',
            confidence: 0.85,
            reason: 'Claim polarity/negation conflicts with retrieved source statement'
          });
          continue;
        }

        // Unsupported extrapolation / missing qualifier check (e.g., new numbers/multipliers not in evidence)
        if (claimNums.length > 0 && missingNums.length > 0 && evNums.length === 0) {
          claims.push({
            claim: claimText,
            sourceUrl: primaryUrl,
            contentScope: retrievedSources[0].contentScope,
            evidencePassage: combinedEvidence.slice(0, 220),
            support: 'Unsupported',
            confidence: 0.8,
            reason: `Claim introduces unsupported numeric/qualifier value(s) [${missingNums.join(', ')}] absent from source`
          });
          continue;
        }

        const anySnippetOnly = retrievedSources.some((s) => s.contentScope === 'snippet');
        const omittedQualifier = EXCEPTION_QUALIFIERS.test(combinedEvidence) && !EXCEPTION_QUALIFIERS.test(claimText);
        if (anySnippetOnly || omittedQualifier || tokenOverlap < 0.42) {
          claims.push({
            claim: claimText,
            sourceUrl: primaryUrl,
            contentScope: retrievedSources[0].contentScope,
            evidencePassage: combinedEvidence.slice(0, 220),
            support: 'Partially supported',
            confidence: Number(Math.min(0.8, 0.45 + tokenOverlap * 0.4).toFixed(2)),
            reason: omittedQualifier
              ? 'Claim omits an exception or scope qualifier present in the retrieved source'
              : anySnippetOnly
                ? 'Supported only by search snippet (full page not read)'
                : 'Partial lexical/entity overlap with retrieved source'
          });
          continue;
        }

        claims.push({
          claim: claimText,
          sourceUrl: primaryUrl,
          contentScope: retrievedSources[0].contentScope,
          evidencePassage: combinedEvidence.slice(0, 220),
          support: 'Supported',
          confidence: Number(Math.min(0.98, 0.65 + tokenOverlap * 0.35).toFixed(2)),
          reason: 'Claim terms and numbers align with retrieved source evidence'
        });
      }
    }

    const supportedCount = claims.filter((c) => c.support === 'Supported').length;
    const partiallySupportedCount = claims.filter((c) => c.support === 'Partially supported').length;
    const contradictedCount = claims.filter((c) => c.support === 'Contradicted').length;
    const unsupportedCount = claims.filter((c) => c.support === 'Unsupported').length;
    const insufficientEvidenceCount = claims.filter((c) => c.support === 'Insufficient evidence').length;
    const unsupportedClaimRate =
      claims.length > 0 ? Number(((unsupportedCount + contradictedCount) / claims.length).toFixed(3)) : 0;

    return {
      claims,
      supportedCount,
      partiallySupportedCount,
      contradictedCount,
      unsupportedCount,
      insufficientEvidenceCount,
      unsupportedClaimRate
    };
  }

  public getSnapshot() {
    return {
      objective: this.objective,
      intent: this.intent,
      visitedCount: this.sources.size,
      readCount: this.getReadSources().length,
      comparisonDone: this.comparisonDone,
      extractedClaimsCount: this.extractedClaims.length,
      contradictionsCount: this.contradictions.length,
      sources: this.getVisitedSources()
    };
  }
}
