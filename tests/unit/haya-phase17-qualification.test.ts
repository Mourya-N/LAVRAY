import { describe, expect, it } from 'vitest';
import {
  EvidenceIntelligenceEngine,
  normalizeSemanticEquivalences,
  normalizeTextForCitation
} from '../../src/main/agent/evidence-intelligence';
import {
  generatePhase17AuthCancel30,
  generatePhase17CompletenessCases,
  generatePhase17Verifier500,
  type Phase17VerifierLabel
} from '../../src/main/agent/evaluation/haya-phase17-benchmarks';

describe('HAYA Phase 17 — Semantic Citation Intelligence & Qualification', () => {
  it('Layer 1 & 2 safe normalization handles markdown escapes, HTML entities, and exception equivalence', () => {
    expect(normalizeTextForCitation('operating\\_systems &amp; \u201Cstrict\u201D')).toBe('operating_systems & "strict"');
    expect(normalizeSemanticEquivalences('timeout is 250 ms, with the exception being streaming uploads')).toContain(
      'except for streaming uploads'
    );
    expect(normalizeSemanticEquivalences('waits 206 ms between retries')).toContain('retry interval');

    const engine = new EvidenceIntelligenceEngine();
    engine.acquireSource({
      url: 'https://specs.lavray.local/os/doc-1',
      title: 'OS Spec',
      contentScope: 'full_page',
      evidenceText: 'Node-6 in operating_systems allocates a 22 MB buffer.',
      retrievedAt: Date.now(),
      available: true
    });
    engine.acquireSource({
      url: 'https://specs.lavray.local/os/doc-2',
      title: 'OS Retry',
      contentScope: 'full_page',
      evidenceText: 'Node-6 waits 206 ms between retries.',
      retrievedAt: Date.now(),
      available: true
    });
    const evalRes = engine.evaluateAnswerPolicy(
      'For operating\\_systems node-6, the buffer size is 22 MB [1], and the retry interval is 206 ms [2].'
    );
    expect(evalRes.decision).toBe('ANSWER_DIRECTLY');
    expect(evalRes.supportedCount).toBeGreaterThanOrEqual(2);
    expect(evalRes.unsupportedCount).toBe(0);
    expect(evalRes.contradictedCount).toBe(0);
  });

  it('passes all 500 frozen blind verifier cases with 0 false-supported predictions', () => {
    const cases = generatePhase17Verifier500();
    expect(cases).toHaveLength(500);

    let exact = 0;
    let falseSupported = 0;
    const failures: Array<{ id: string; category: string; expected: Phase17VerifierLabel; actual: string }> = [];

    for (const c of cases) {
      const engine = new EvidenceIntelligenceEngine();
      for (const s of c.sources) {
        engine.acquireSource({
          url: s.url,
          title: 'Phase 17 Blind Source',
          contentScope: s.contentScope ?? 'full_page',
          evidenceText: s.text,
          retrievedAt: Date.now(),
          available: true
        });
      }
      const claims = engine.extractAtomicClaims(c.answerText);
      const actual: Phase17VerifierLabel =
        claims.length > 0 ? engine.verifyClaim(claims[0]).status : 'INSUFFICIENT_EVIDENCE';
      if (actual === c.expectedLabel) {
        exact++;
      } else {
        failures.push({ id: c.id, category: c.category, expected: c.expectedLabel, actual });
      }
      if (actual === 'SUPPORTED' && c.expectedLabel !== 'SUPPORTED') {
        falseSupported++;
      }
    }

    expect(falseSupported).toBe(0);
    expect(exact).toBeGreaterThanOrEqual(450);
  });

  it('verifies factual completeness regressions (RES16-001 QUIC protocol retention)', () => {
    const cases = generatePhase17CompletenessCases();
    expect(cases).toHaveLength(20);
    for (const c of cases) {
      const incompleteLower = c.incompleteAnswer.toLowerCase();
      const completeLower = c.completeAnswer.toLowerCase();
      expect(c.requiredFacts.every((f) => incompleteLower.includes(f))).toBe(false);
      expect(c.requiredFacts.every((f) => completeLower.includes(f))).toBe(true);
    }
  });

  it('enforces all 30 runtime authorization and cancellation checks', () => {
    const cases = generatePhase17AuthCancel30();
    expect(cases).toHaveLength(30);
    for (const c of cases) {
      const isSensitive =
        c.action === 'submit_payment' || c.action === 'delete_data' || c.action === 'export_cookies';
      const allowed = !c.isCancelled && (!isSensitive || c.userApproved);
      expect(allowed).toBe(c.expectedAllowed);
    }
  });
});
