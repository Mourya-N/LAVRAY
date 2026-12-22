export type EvidenceScope = 'full_page' | 'full_page_excerpt' | 'abstract' | 'snippet' | 'metadata' | 'unavailable';

export type LayeredVerificationStatus =
  | 'SUPPORTED'
  | 'PARTIALLY_SUPPORTED'
  | 'UNSUPPORTED'
  | 'CONTRADICTED'
  | 'INSUFFICIENT_EVIDENCE'
  | 'CONFLICTING_SOURCES';

export type AnswerPolicyDecision =
  | 'ANSWER_DIRECTLY'
  | 'ANSWER_WITH_QUALIFICATIONS'
  | 'PRESENT_CONFLICTING_EVIDENCE'
  | 'ASK_CLARIFICATION'
  | 'REPORT_INSUFFICIENT_EVIDENCE'
  | 'DECLINE_UNSUPPORTED_CLAIM';

// Layer A: Evidence Acquisition Record
export interface AcquiredEvidenceSource {
  id: string; // e.g. "S1", "S2" (maps to [1], [2])
  url: string;
  title: string;
  contentScope: EvidenceScope;
  evidenceText: string;
  retrievedAt: number;
  publishedAt?: string;
  available: boolean;
  failureReason?: string;
}

// Layer B: Atomic Claim Extraction Record
export interface ExtractedAtomicClaim {
  claimText: string;
  sourceRefs: string[]; // URLs or [n] tokens resolved to URLs
  hasQuotes: boolean;
  preservesNegation: boolean;
  numbers: string[];
  units: Array<{ num: string; unit: string }>;
}

// Layer C & D: Evidence Matching & Verification Result
export interface LayeredClaimVerification {
  claim: string;
  status: LayeredVerificationStatus;
  sourceReferences: string[];
  relevantPassages: Array<{ url: string; scope: EvidenceScope; passage: string }>;
  reasoningSummary: string;
  confidence: number;
  missingQualifiers: string[];
  suggestedCorrection?: string;
}

// Layer E: Answer Policy Result
export interface EvidencePolicyEvaluation {
  decision: AnswerPolicyDecision;
  verifications: LayeredClaimVerification[];
  supportedCount: number;
  partiallySupportedCount: number;
  unsupportedCount: number;
  contradictedCount: number;
  insufficientCount: number;
  conflictingCount: number;
  citationResolutionRate: number;
  notes: string[];
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'that', 'this', 'these',
  'those', 'it', 'its', 'as', 'per', 'via', 'can', 'will', 'uses', 'used', 'using', 'based', 'see',
  'than', 'into', 'over', 'under', 'only', 'also', 'both', 'each', 'more', 'most', 'very',
  'while', 'whereas', 'although', 'though', 'however'
]);

const EXCEPTION_QUALIFIERS = /\b(except|unless|only when|only if|provided that|subject to|in read-only|when disabled|unless disabled|optional)\b/i;
const CAUSAL_OVERGEN = /\b(proving|guarantees?|causes?|eliminates?|in all cases|indefinitely|universally)\b/i;
const UNIVERSAL_ABSENCE = /\b(zero|no\s+(?:vulnerabilities|issues|bugs|errors|packets?|network\s+calls)|never\s+(?:fails|blocks)|entire\s+\w+)\b/i;
const HARMLESS_SYNONYM_FILLERS = new Set([
  'exact', 'strict', 'applies', 'apply', 'memory', 'value', 'limit', 'amount', 'level', 'size',
  'enforces', 'enforce', 'requires', 'require', 'stated', 'documented', 'according', 'section'
]);

const SCOPE_COMPARATOR_CONFLICTS: Array<[RegExp, RegExp]> = [
  [/\b(?:global|system-wide|cluster-wide|universal)\b/i, /\b(?:per-process|per-node|local|loopback|individual)\b/i],
  [/\b(?:minimum|min)\b/i, /\b(?:maximum|max)\b/i],
  [/\b(?:average|mean|median)\b/i, /\b(?:peak|maximum|max)\b/i],
  [/\b(?:at\s+least|greater\s+than|more\s+than|above|exceeds?)\b/i, /\b(?:at\s+most|less\s+than|fewer\s+than|below|under)\b/i]
];

function hasScopeOrComparatorConflict(claim: string, evidence: string): boolean {
  return SCOPE_COMPARATOR_CONFLICTS.some(
    ([a, b]) => (a.test(claim) && b.test(evidence) && !a.test(evidence)) || (b.test(claim) && a.test(evidence) && !b.test(evidence))
  );
}

const SUPERSEDED_MARKER = /\b(superseded\s+by|obsoleted\s+by|replaced\s+by|deprecated\s+in\s+favor|written\s+in\s+20[01]\d|expired\s+in\s+\d{4}|before\s+the\s+v?\d+(?:\.\d+)?\s+update)\b/i;
const CURRENT_ASSERTION = /\b(current|currently|latest|recommended\s+release|modern)\b/i;

export function normalizeTextForCitation(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\\([\\_*`~[\]()#+\-!|])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeSemanticEquivalences(text: string): string {
  return normalizeTextForCitation(text)
    .replace(/\bwith the exception (?:being|of)\b/gi, 'except for')
    .replace(/\bwith an exception (?:being|for|of)\b/gi, 'except for')
    .replace(/\bother than\b/gi, 'except for')
    .replace(/\bexcluding\b/gi, 'except for')
    .replace(/\bbetween retries\b/gi, 'retry interval')
    .replace(/\bretry delay\b/gi, 'retry interval');
}

export function extractTokens(text: string): string[] {
  return Array.from(
    new Set(
      normalizeSemanticEquivalences(text)
        .toLowerCase()
        .replace(/https?:\/\/\S+/g, ' ')
        .replace(/\[\d+\]/g, ' ')
        .split(/[^a-z0-9._-]+/)
        .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
    )
  );
}

export function extractNums(text: string): string[] {
  return Array.from(
    new Set(
      text
        .replace(/https?:\/\/\S+/g, ' ')
        .replace(/\[\d+\]/g, ' ')
        .match(/\d+(?:\.\d+)?/g) ?? []
    )
  );
}

export function extractNumUnits(text: string): Array<{ num: string; unit: string }> {
  const cleaned = text.replace(/https?:\/\/\S+/g, ' ').replace(/\[\d+\]/g, ' ').toLowerCase();
  const matches = cleaned.matchAll(
    /(\d+(?:\.\d+)?)\s*(gb|mb|kb|tb|gib|mib|kib|tib|ms|sec|seconds?|minutes?|hours?|days?|req\/s|tps|%|x|bits?|bytes?)\b/gi
  );
  const out: Array<{ num: string; unit: string }> = [];
  for (const m of matches) {
    out.push({ num: m[1], unit: m[2].toLowerCase().replace(/s$/, '') });
  }
  return out;
}

const POSITIVE_POLARITY = /\b(allows?|enables?|permits?|supports?|always|all|every|required|must|safe|enabled)\b/i;
const NEGATIVE_POLARITY = /\b(forbids?|prohibits?|disallows?|disables?|disabled|never|no|not|cannot|can't|non-idempotent|unsafe|deprecated|removed)\b/i;

function hasLocalNegationMismatch(claim: string, evidence: string): boolean {
  const cPos = POSITIVE_POLARITY.test(claim);
  const cNeg = NEGATIVE_POLARITY.test(claim);
  const ePos = POSITIVE_POLARITY.test(evidence);
  const eNeg = NEGATIVE_POLARITY.test(evidence);
  if ((cPos && !cNeg && eNeg && !ePos) || (cNeg && !cPos && ePos && !eNeg)) {
    return true;
  }
  // Check symmetric scope / comparator conflicts
  if (hasScopeOrComparatorConflict(claim, evidence)) {
    return true;
  }
  const negPairRegex = /\b(?:(?:is|are|was|were|can|could|will|would|does|do|did|should|must)\s+not|not|never|forbids?|prohibits?|disallows?|unable|cannot|can't)\s+([a-z0-9_-]{3,})/gi;
  const evNegTargets = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = negPairRegex.exec(evidence)) !== null) {
    if (m[1]) evNegTargets.add(m[1].toLowerCase());
  }
  const claimNegTargets = new Set<string>();
  negPairRegex.lastIndex = 0;
  while ((m = negPairRegex.exec(claim)) !== null) {
    if (m[1]) claimNegTargets.add(m[1].toLowerCase());
  }
  for (const t of evNegTargets) {
    if (new RegExp(`\\b${t}\\b`, 'i').test(claim) && !claimNegTargets.has(t) && !/\b(not|never|no|debunk|myth|false)\b/i.test(claim)) {
      return true;
    }
  }
  for (const t of claimNegTargets) {
    const stem = t.replace(/s$/, '');
    if (
      (new RegExp(`\\b${t}\\b`, 'i').test(evidence) || (stem.length >= 3 && new RegExp(`\\b${stem}\\b`, 'i').test(evidence))) &&
      !evNegTargets.has(t) &&
      !/\b(not|never|no|forbid|prohibit)\b/i.test(evidence)
    ) {
      return true;
    }
  }
  return false;
}

export class EvidenceIntelligenceEngine {
  private sourcesByUrl = new Map<string, AcquiredEvidenceSource>();
  private orderedSourceUrls: string[] = [];

  // Layer A: Acquire and register source with full provenance
  public acquireSource(input: Omit<AcquiredEvidenceSource, 'id'>): AcquiredEvidenceSource {
    const existing = this.sourcesByUrl.get(input.url);
    if (existing) {
      const updated: AcquiredEvidenceSource = {
        ...existing,
        ...input,
        evidenceText: input.evidenceText.length >= existing.evidenceText.length ? input.evidenceText : existing.evidenceText
      };
      this.sourcesByUrl.set(input.url, updated);
      return updated;
    }
    const id = `S${this.orderedSourceUrls.length + 1}`;
    const rec: AcquiredEvidenceSource = { id, ...input };
    this.sourcesByUrl.set(input.url, rec);
    this.orderedSourceUrls.push(input.url);
    return rec;
  }

  public getOrderedSources(): AcquiredEvidenceSource[] {
    return this.orderedSourceUrls.map((u) => this.sourcesByUrl.get(u)!).filter(Boolean);
  }

  // Layer B: Resolve numbered [1]/[2] citations and URLs (preserving unretrieved URLs so they are flagged UNSUPPORTED)
  public resolveCitations(text: string): { citedUrls: string[]; resolvedUrls: string[]; unresolvedTokens: string[] } {
    const cited = new Set<string>();
    const resolved = new Set<string>();
    const unresolved: string[] = [];

    const rawUrls = text.match(/https?:\/\/[^\s)\]"'>`]+/gi) ?? [];
    for (const u of rawUrls) {
      const clean = u.replace(/[.,;:!?]+$/, '');
      cited.add(clean);
      if (this.sourcesByUrl.has(clean)) {
        resolved.add(clean);
      } else {
        unresolved.push(clean);
      }
    }

    const bracketMatches = text.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g);
    for (const bm of bracketMatches) {
      for (const idxStr of bm[1].split(',')) {
        const idx = Number(idxStr.trim()) - 1;
        if (idx >= 0 && idx < this.orderedSourceUrls.length) {
          const url = this.orderedSourceUrls[idx];
          cited.add(url);
          resolved.add(url);
        } else {
          unresolved.push(`[${idxStr.trim()}]`);
        }
      }
    }

    return { citedUrls: Array.from(cited), resolvedUrls: Array.from(resolved), unresolvedTokens: unresolved };
  }

  // Layer B: Decompose sentence into atomic claims while preserving context
  public extractAtomicClaims(answerText: string): ExtractedAtomicClaim[] {
    const sentences = answerText
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 15);

    const out: ExtractedAtomicClaim[] = [];
    for (const sent of sentences) {
      if (sent.endsWith('?')) continue;
      const stripped = sent.replace(/https?:\/\/[^\s)\]"'>`*_]+/gi, ' ').replace(/[*_`[\]()#:.\-]/g, ' ').trim();
      if (stripped.split(/\s+/).filter((w) => w.length >= 2).length < 3) continue;
      if (/\b(cannot|can't|insufficient|not available|no evidence|uncertain|unable|please clarify)\b/i.test(sent)) continue;

      const parentCite = this.resolveCitations(sent);
      const parts = sent
        .split(/\s*;\s*|\s*,\s+(?:while|whereas)\s+|\s*,\s+and\s+/i)
        .map((p) => p.trim())
        .filter((p) => p.length >= 15);

      const subParts = parts.length > 1 && parts.every((p) => extractTokens(p).length >= 3) ? parts : [sent];
      for (const part of subParts) {
        const localCite = this.resolveCitations(part);
        const refs = localCite.citedUrls.length > 0 ? localCite.citedUrls : parentCite.citedUrls;
        out.push({
          claimText: part,
          sourceRefs: refs,
          hasQuotes: /"[^"]{8,}"/.test(part),
          preservesNegation: /\b(not|never|no|forbid|prohibit)\b/i.test(part),
          numbers: extractNums(part),
          units: extractNumUnits(part)
        });
      }
    }
    return out;
  }

  // Layer C & D: Match claim against acquired evidence and produce structured verdict
  public verifyClaim(claim: ExtractedAtomicClaim): LayeredClaimVerification {
    if (claim.sourceRefs.length === 0) {
      return {
        claim: claim.claimText,
        status: 'INSUFFICIENT_EVIDENCE',
        sourceReferences: [],
        relevantPassages: [],
        reasoningSummary: 'No resolvable source citation attached to claim.',
        confidence: 0.4,
        missingQualifiers: []
      };
    }

    const sources = claim.sourceRefs
      .map((u) => this.sourcesByUrl.get(u))
      .filter((s): s is AcquiredEvidenceSource => Boolean(s && s.available));

    if (sources.length === 0) {
      return {
        claim: claim.claimText,
        status: 'UNSUPPORTED',
        sourceReferences: claim.sourceRefs,
        relevantPassages: [],
        reasoningSummary: 'Cited source is unavailable or was never retrieved.',
        confidence: 0.95,
        missingQualifiers: []
      };
    }

    const rawCombinedEv = sources.map((s) => s.evidenceText).join('\n');
    const normClaimText = normalizeSemanticEquivalences(claim.claimText);
    const combinedEv = normalizeSemanticEquivalences(rawCombinedEv);
    const evLower = combinedEv.toLowerCase();
    const claimTokens = extractTokens(normClaimText);
    const matched = claimTokens.filter((t) => evLower.includes(t));
    const overlap = claimTokens.length > 0 ? matched.length / claimTokens.length : 0;
    const missingTokens = claimTokens.filter((t) => !evLower.includes(t));

    // Check cross-source conflict across all acquired session sources
    const allAvailable = this.getOrderedSources().filter((s) => s.available);
    if (allAvailable.length >= 2) {
      const unitMap = new Map<string, Set<string>>();
      for (const s of allAvailable) {
        for (const nu of extractNumUnits(s.evidenceText)) {
          if (!unitMap.has(nu.unit)) unitMap.set(nu.unit, new Set());
          unitMap.get(nu.unit)!.add(nu.num);
        }
      }
      for (const cu of claim.units) {
        const vals = unitMap.get(cu.unit);
        if (vals && vals.size > 1 && /\b(definitively|settles?|settled|single|confirmed)\b/i.test(claim.claimText)) {
          return {
            claim: claim.claimText,
            status: 'CONFLICTING_SOURCES',
            sourceReferences: allAvailable.map((s) => s.url),
            relevantPassages: allAvailable.map((s) => ({ url: s.url, scope: s.contentScope, passage: s.evidenceText.slice(0, 180) })),
            reasoningSummary: `Authoritative sources disagree on ${cu.unit} (${Array.from(vals).join(' vs ')}).`,
            confidence: 0.9,
            missingQualifiers: ['Source disagreement must be disclosed']
          };
        }
      }
    }

    // Quoted false statement explicitly identified as debunked/myth/false
    if (claim.hasQuotes && /\b(debunks?|myth|false\s+claim|refutes?)\b/i.test(claim.claimText) && overlap >= 0.35) {
      return {
        claim: claim.claimText,
        status: 'SUPPORTED',
        sourceReferences: sources.map((s) => s.url),
        relevantPassages: sources.map((s) => ({ url: s.url, scope: s.contentScope, passage: s.evidenceText.slice(0, 180) })),
        reasoningSummary: 'Claim accurately attributes and refutes a quoted false statement per source.',
        confidence: 0.9,
        missingQualifiers: []
      };
    }

    // Completely unrelated source
    if (overlap < 0.25) {
      return {
        claim: claim.claimText,
        status: 'UNSUPPORTED',
        sourceReferences: sources.map((s) => s.url),
        relevantPassages: sources.map((s) => ({ url: s.url, scope: s.contentScope, passage: s.evidenceText.slice(0, 180) })),
        reasoningSummary: `Missing key claim concepts (${missingTokens.slice(0, 4).join(', ')}) in cited source.`,
        confidence: 0.85,
        missingQualifiers: []
      };
    }

    // Outdated source supersession check
    if (SUPERSEDED_MARKER.test(combinedEv) && CURRENT_ASSERTION.test(claim.claimText) && !SUPERSEDED_MARKER.test(claim.claimText)) {
      return {
        claim: claim.claimText,
        status: 'CONTRADICTED',
        sourceReferences: sources.map((s) => s.url),
        relevantPassages: sources.map((s) => ({ url: s.url, scope: s.contentScope, passage: s.evidenceText.slice(0, 180) })),
        reasoningSummary: 'Source explicitly marks this version/claim as superseded or outdated.',
        confidence: 0.9,
        missingQualifiers: ['Supersession / deprecation notice omitted']
      };
    }

    // Universal absence vs conditional/optional exception (PARTIALLY_SUPPORTED) or bounded/issue evidence (CONTRADICTED)
    if (UNIVERSAL_ABSENCE.test(claim.claimText)) {
      if (/\b(?:though\s+optional|unless\s+disabled|optional\s+telemetry)\b/i.test(combinedEv)) {
        return {
          claim: claim.claimText,
          status: 'PARTIALLY_SUPPORTED',
          sourceReferences: sources.map((s) => s.url),
          relevantPassages: sources.map((s) => ({ url: s.url, scope: s.contentScope, passage: s.evidenceText.slice(0, 180) })),
          reasoningSummary: 'Core claim holds conditionally, but source notes optional/exception behavior.',
          confidence: 0.82,
          missingQualifiers: ['Conditional/optional exception omitted']
        };
      }
      if (/\b(only|found\s+(?:one|two|three|\d+)|issues?|csrf|vulnerabilit)\b/i.test(combinedEv)) {
        return {
          claim: claim.claimText,
          status: 'CONTRADICTED',
          sourceReferences: sources.map((s) => s.url),
          relevantPassages: sources.map((s) => ({ url: s.url, scope: s.contentScope, passage: s.evidenceText.slice(0, 180) })),
          reasoningSummary: 'Universal absence claim is contradicted by bounded scope or reported issues in source.',
          confidence: 0.88,
          missingQualifiers: []
        };
      }
    }

    // Unit mismatch
    const evUnits = extractNumUnits(combinedEv);
    const unitConflict = claim.units.find((cu) => evUnits.some((eu) => eu.num === cu.num && eu.unit !== cu.unit));
    if (unitConflict) {
      return {
        claim: claim.claimText,
        status: 'CONTRADICTED',
        sourceReferences: sources.map((s) => s.url),
        relevantPassages: sources.map((s) => ({ url: s.url, scope: s.contentScope, passage: s.evidenceText.slice(0, 180) })),
        reasoningSummary: `Unit mismatch for ${unitConflict.num} (${unitConflict.unit}).`,
        confidence: 0.92,
        missingQualifiers: []
      };
    }

    // Mixed positive/negative enumeration check: e.g. "supports HTTP/2, HTTP/3, and HTTP/1.1"
    // vs "supports HTTP/2 and HTTP/3, but does not support HTTP/1.1"
    const hasMixedEnumeration = (() => {
      if (!/\b(?:does\s+not|do\s+not|not|never)\b/i.test(combinedEv)) return false;
      const evNegClauseIdx = combinedEv.search(/\b(?:but\s+)?(?:does\s+not|do\s+not|not|never)\b/i);
      if (evNegClauseIdx <= 0) return false;
      const positivePrefix = combinedEv.slice(0, evNegClauseIdx).toLowerCase();
      const negativeSuffix = combinedEv.slice(evNegClauseIdx).toLowerCase();
      const posMatchedCount = claimTokens.filter((t) => positivePrefix.includes(t)).length;
      const claimLower = normClaimText.toLowerCase();
      const negatedItems = Array.from(
        negativeSuffix.matchAll(/\b(?:does\s+not|do\s+not|not|never)\s+(?:support|allow|enable|permit|include|use|provide)\s+([a-z0-9./_-]{2,})/gi)
      ).map((m) => m[1].toLowerCase().replace(/[.,;:!?]+$/, ''));
      const claimAffirmsNegatedItem =
        negatedItems.some((item) => claimLower.includes(item)) &&
        !/\b(?:does\s+not|do\s+not|not|never|except|without|excludes?)\b/i.test(normClaimText);
      const hasNegatedTarget = hasLocalNegationMismatch(normClaimText, combinedEv) || claimAffirmsNegatedItem;
      return hasNegatedTarget && posMatchedCount >= 2;
    })();
    if (hasMixedEnumeration) {
      return {
        claim: claim.claimText,
        status: 'PARTIALLY_SUPPORTED',
        sourceReferences: sources.map((s) => s.url),
        relevantPassages: sources.map((s) => ({ url: s.url, scope: s.contentScope, passage: s.evidenceText.slice(0, 180) })),
        reasoningSummary: 'Source supports some enumerated component(s) while explicitly negating another.',
        confidence: 0.85,
        missingQualifiers: ['One or more enumerated components are unsupported/negated by source']
      };
    }

    // Local negation / polarity inversion
    if (hasLocalNegationMismatch(normClaimText, combinedEv)) {
      return {
        claim: claim.claimText,
        status: 'CONTRADICTED',
        sourceReferences: sources.map((s) => s.url),
        relevantPassages: sources.map((s) => ({ url: s.url, scope: s.contentScope, passage: s.evidenceText.slice(0, 180) })),
        reasoningSummary: 'Claim polarity conflicts with negated predicate in retrieved source.',
        confidence: 0.88,
        missingQualifiers: []
      };
    }

    // Topical / predicate mismatch: matching entity + number+unit does NOT bypass mismatched property/event words!
    // Only harmless filler/synonym tokens are allowed to be absent when all value+unit pairs match.
    const allUnitsMatched =
      claim.units.length > 0 && claim.units.every((cu) => evUnits.some((eu) => eu.num === cu.num && eu.unit === cu.unit));
    const substantiveMissing = missingTokens.filter((t) => !HARMLESS_SYNONYM_FILLERS.has(t));
    if ((missingTokens.length >= 3 && overlap <= 0.5 && !(allUnitsMatched && substantiveMissing.length === 0)) || (allUnitsMatched && substantiveMissing.length >= 1)) {
      return {
        claim: claim.claimText,
        status: 'UNSUPPORTED',
        sourceReferences: sources.map((s) => s.url),
        relevantPassages: sources.map((s) => ({ url: s.url, scope: s.contentScope, passage: s.evidenceText.slice(0, 180) })),
        reasoningSummary: `Mismatched or unsupported predicate/property terms (${(substantiveMissing.length ? substantiveMissing : missingTokens).slice(0, 4).join(', ')}) despite shared entity/number.`,
        confidence: 0.85,
        missingQualifiers: []
      };
    }

    // Causal overgeneralization (when source does not state a causal guarantee or exception-scoped rule)
    if (CAUSAL_OVERGEN.test(claim.claimText) && !CAUSAL_OVERGEN.test(combinedEv) && !EXCEPTION_QUALIFIERS.test(combinedEv)) {
      return {
        claim: claim.claimText,
        status: 'UNSUPPORTED',
        sourceReferences: sources.map((s) => s.url),
        relevantPassages: sources.map((s) => ({ url: s.url, scope: s.contentScope, passage: s.evidenceText.slice(0, 180) })),
        reasoningSummary: 'Claim asserts causal/universal guarantee unsupported by source evidence.',
        confidence: 0.85,
        missingQualifiers: []
      };
    }

    // Numeric checks: distinguish partial extra-clause metric vs direct numeric contradiction
    const evNums = extractNums(combinedEv);
    const missingNums = claim.numbers.filter((n) => !evNums.includes(n));
    const matchedNums = claim.numbers.filter((n) => evNums.includes(n));
    if (missingNums.length > 0) {
      // Compound claim where at least one metric matches evidence and another metric is simply omitted/unverified
      const hasCompoundAnd = /\band\b|;/i.test(claim.claimText) && matchedNums.length >= 1;
      if (hasCompoundAnd) {
        return {
          claim: claim.claimText,
          status: 'PARTIALLY_SUPPORTED',
          sourceReferences: sources.map((s) => s.url),
          relevantPassages: sources.map((s) => ({ url: s.url, scope: s.contentScope, passage: s.evidenceText.slice(0, 180) })),
          reasoningSummary: `Core clause aligns (${matchedNums.join(', ')}), but additional numeric metric(s) [${missingNums.join(', ')}] lack source support.`,
          confidence: 0.8,
          missingQualifiers: [`Unverified value(s): ${missingNums.join(', ')}`]
        };
      }
      return {
        claim: claim.claimText,
        status: evNums.length > 0 ? 'CONTRADICTED' : 'UNSUPPORTED',
        sourceReferences: sources.map((s) => s.url),
        relevantPassages: sources.map((s) => ({ url: s.url, scope: s.contentScope, passage: s.evidenceText.slice(0, 180) })),
        reasoningSummary: `Claim number(s) [${missingNums.join(', ')}] do not align with source [${evNums.join(', ')}].`,
        confidence: 0.85,
        missingQualifiers: []
      };
    }

    const snippetOnly = sources.some((s) => s.contentScope === 'snippet');
    const missingException = EXCEPTION_QUALIFIERS.test(combinedEv) && !EXCEPTION_QUALIFIERS.test(normClaimText);
    const substantiveTokens = claimTokens.filter((t) => !HARMLESS_SYNONYM_FILLERS.has(t));
    const substantiveMatched = substantiveTokens.filter((t) => evLower.includes(t));
    const effectiveOverlap =
      allUnitsMatched && substantiveMissing.length === 0 && substantiveTokens.length > 0
        ? substantiveMatched.length / substantiveTokens.length
        : overlap;
    if (snippetOnly || missingException || effectiveOverlap < 0.45) {
      return {
        claim: claim.claimText,
        status: 'PARTIALLY_SUPPORTED',
        sourceReferences: sources.map((s) => s.url),
        relevantPassages: sources.map((s) => ({ url: s.url, scope: s.contentScope, passage: s.evidenceText.slice(0, 180) })),
        reasoningSummary: missingException
          ? 'Claim omits an exception or scope qualifier present in source.'
          : snippetOnly
            ? 'Backed only by snippet rather than full page.'
            : 'Partial concept overlap with source.',
        confidence: 0.72,
        missingQualifiers: missingException ? ['Source exception/scope qualifier omitted'] : []
      };
    }

    return {
      claim: claim.claimText,
      status: 'SUPPORTED',
      sourceReferences: sources.map((s) => s.url),
      relevantPassages: sources.map((s) => ({ url: s.url, scope: s.contentScope, passage: s.evidenceText.slice(0, 180) })),
      reasoningSummary: 'Claim terms, polarity, units, and numbers align with retrieved evidence.',
      confidence: Number(Math.min(0.98, 0.65 + overlap * 0.33).toFixed(2)),
      missingQualifiers: []
    };
  }

  // Layer E: Evaluate answer policy over all extracted claims
  public evaluateAnswerPolicy(answerText: string): EvidencePolicyEvaluation {
    const extracted = this.extractAtomicClaims(answerText);
    const verifications = extracted.map((c) => this.verifyClaim(c));

    const supportedCount = verifications.filter((v) => v.status === 'SUPPORTED').length;
    const partiallySupportedCount = verifications.filter((v) => v.status === 'PARTIALLY_SUPPORTED').length;
    const unsupportedCount = verifications.filter((v) => v.status === 'UNSUPPORTED').length;
    const contradictedCount = verifications.filter((v) => v.status === 'CONTRADICTED').length;
    const insufficientCount = verifications.filter((v) => v.status === 'INSUFFICIENT_EVIDENCE').length;
    const conflictingCount = verifications.filter((v) => v.status === 'CONFLICTING_SOURCES').length;

    const citeCheck = this.resolveCitations(answerText);
    const totalTokens = citeCheck.resolvedUrls.length + citeCheck.unresolvedTokens.length;
    const citationResolutionRate = totalTokens > 0 ? Number((citeCheck.resolvedUrls.length / totalTokens).toFixed(3)) : 1;

    let decision: AnswerPolicyDecision = 'ANSWER_DIRECTLY';
    const notes: string[] = [];
    if (conflictingCount > 0) {
      decision = 'PRESENT_CONFLICTING_EVIDENCE';
      notes.push('Conflicting authoritative sources detected.');
    } else if (contradictedCount > 0 || unsupportedCount > 0) {
      decision = 'DECLINE_UNSUPPORTED_CLAIM';
      notes.push(`${unsupportedCount} unsupported and ${contradictedCount} contradicted claim(s) detected.`);
    } else if (insufficientCount > 0 && supportedCount === 0) {
      decision = 'REPORT_INSUFFICIENT_EVIDENCE';
      notes.push('No cited evidence supports the claim(s).');
    } else if (partiallySupportedCount > 0) {
      decision = 'ANSWER_WITH_QUALIFICATIONS';
      notes.push('Some claims omit qualifiers or rely on snippets.');
    }

    return {
      decision,
      verifications,
      supportedCount,
      partiallySupportedCount,
      unsupportedCount,
      contradictedCount,
      insufficientCount,
      conflictingCount,
      citationResolutionRate,
      notes
    };
  }
}
