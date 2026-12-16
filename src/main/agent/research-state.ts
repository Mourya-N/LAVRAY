import {
  EvidenceIntelligenceEngine,
  type EvidencePolicyEvaluation,
  type LayeredVerificationStatus
} from './evidence-intelligence';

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
  private evidenceEngine = new EvidenceIntelligenceEngine();
  private comparisonDone = false;
  private extractedClaims: string[] = [];
  private contradictions: string[] = [];

  constructor(objective: string) {
    this.objective = objective;
    this.intent = classifyResearchIntent(objective);
  }

  public addInlineSource(source: Omit<TrackedSource, 'retrievedAt'>): void {
    const rec = { ...source, retrievedAt: Date.now() };
    this.sources.set(source.url, rec);
    this.evidenceEngine.acquireSource({
      url: rec.url,
      title: rec.title,
      contentScope: rec.contentScope,
      evidenceText: rec.evidenceText,
      retrievedAt: rec.retrievedAt,
      available: true
    });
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
    this.syncSourcesToEngine();
    const res = this.evidenceEngine.resolveCitations(answerText);
    const urlRegex = /https?:\/\/[^\s)\]"'>]+/gi;
    const rawMatches = answerText.match(urlRegex) ?? [];
    const directUrls = Array.from(new Set(rawMatches.map((u) => u.replace(/[.,;:]+$/, ''))));
    const citedUrls = Array.from(new Set([...directUrls, ...res.resolvedUrls]));
    const verifiedUrls = res.resolvedUrls;
    const unverifiedUrls = citedUrls.filter((u) => !this.sources.has(u));

    return {
      allGrounded: unverifiedUrls.length === 0 && res.unresolvedTokens.length === 0,
      citedUrls,
      verifiedUrls,
      unverifiedUrls
    };
  }

  private syncSourcesToEngine(): void {
    for (const s of this.sources.values()) {
      this.evidenceEngine.acquireSource({
        url: s.url,
        title: s.title,
        contentScope: s.contentScope,
        evidenceText: s.evidenceText,
        retrievedAt: s.retrievedAt,
        available: true
      });
    }
  }

  public evaluateEvidencePolicy(answerText: string): EvidencePolicyEvaluation {
    this.syncSourcesToEngine();
    return this.evidenceEngine.evaluateAnswerPolicy(answerText);
  }

  public verifyClaimsSemantically(answerText: string): SemanticCitationReport {
    const policy = this.evaluateEvidencePolicy(answerText);
    const mapStatus = (s: LayeredVerificationStatus): ClaimSupportClassification => {
      switch (s) {
        case 'SUPPORTED':
          return 'Supported';
        case 'PARTIALLY_SUPPORTED':
          return 'Partially supported';
        case 'CONTRADICTED':
          return 'Contradicted';
        case 'INSUFFICIENT_EVIDENCE':
          return 'Insufficient evidence';
        case 'UNSUPPORTED':
        case 'CONFLICTING_SOURCES':
        default:
          return 'Unsupported';
      }
    };

    const claims: ClaimVerification[] = policy.verifications.map((v) => ({
      claim: v.claim,
      sourceUrl: v.sourceReferences[0] ?? null,
      contentScope:
        v.relevantPassages[0]?.scope && v.relevantPassages[0].scope !== 'metadata' && v.relevantPassages[0].scope !== 'unavailable'
          ? v.relevantPassages[0].scope
          : null,
      evidencePassage: v.relevantPassages[0]?.passage ?? null,
      support: mapStatus(v.status),
      confidence: v.confidence,
      reason: v.reasoningSummary
    }));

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
