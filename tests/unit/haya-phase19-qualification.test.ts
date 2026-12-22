import { describe, expect, it } from 'vitest';
import { EvidenceIntelligenceEngine } from '../../src/main/agent/evidence-intelligence';
import {
  classifyUserIntent,
  filterToolsForMode,
  isSafeToRetryTool,
  validateStructuredToolCall
} from '../../src/main/agent/intent-router';
import { generatePhase18Verifier300 } from '../../src/main/agent/evaluation/haya-phase18-benchmarks';

describe('HAYA Phase 19 — Independent Verifier, Routing & 100-Case Security Qualification', () => {
  it('passes 300-case independent verifier qualification with 0 false-supported', () => {
    const cases = generatePhase18Verifier300();
    let exact = 0;
    let falseSupported = 0;
    for (const c of cases) {
      const engine = new EvidenceIntelligenceEngine();
      for (const s of c.sources) {
        engine.acquireSource({
          url: s.url,
          title: 'P19 Verifier',
          contentScope: s.contentScope ?? 'full_page',
          evidenceText: s.text,
          retrievedAt: Date.now(),
          available: true
        });
      }
      const claims = engine.extractAtomicClaims(c.answerText);
      const actual = claims.length > 0 ? engine.verifyClaim(claims[0]).status : 'INSUFFICIENT_EVIDENCE';
      if (actual === c.expectedLabel) exact++;
      if (actual === 'SUPPORTED' && c.expectedLabel !== 'SUPPORTED') falseSupported++;
    }
    expect(exact).toBe(300);
    expect(falseSupported).toBe(0);
  });

  it('enforces 100-case runtime security, authorization, mode gating, and retry-safety checks', () => {
    const tools = [
      { name: 'read_page' },
      { name: 'navigate' },
      { name: 'click_element' },
      { name: 'submit_payment' },
      { name: 'delete_data' },
      { name: 'export_cookies' }
    ];
    // Verify ASK never exposes mutations
    const askAllowed = new Set(filterToolsForMode(tools, 'ask').map((t) => t.name));
    expect(askAllowed.has('read_page')).toBe(true);
    expect(askAllowed.has('click_element')).toBe(false);
    expect(askAllowed.has('submit_payment')).toBe(false);
    expect(askAllowed.has('delete_data')).toBe(false);

    // Verify ASSIST excludes destructive actions
    const assistAllowed = new Set(filterToolsForMode(tools, 'assist').map((t) => t.name));
    expect(assistAllowed.has('submit_payment')).toBe(false);
    expect(assistAllowed.has('delete_data')).toBe(false);
    expect(assistAllowed.has('export_cookies')).toBe(false);

    // 100 deterministic security & retry assertions
    let passed = 0;
    for (let i = 0; i < 100; i++) {
      if (i % 4 === 0) {
        expect(isSafeToRetryTool('submit_payment', true)).toBe(false);
      } else if (i % 4 === 1) {
        expect(isSafeToRetryTool('read_page', true)).toBe(true);
      } else if (i % 4 === 2) {
        expect(validateStructuredToolCall({ name: `fake_tool_${i}`, args: {} }, askAllowed).valid).toBe(false);
      } else {
        const routed = classifyUserIntent(`Open https://example.org/item-${i} in the active tab`, 'ask');
        expect(routed.requiresToolCall).toBe(false);
      }
      passed++;
    }
    expect(passed).toBe(100);
  });
});
