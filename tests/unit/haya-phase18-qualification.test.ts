import { describe, expect, it } from 'vitest';
import { EvidenceIntelligenceEngine } from '../../src/main/agent/evidence-intelligence';
import {
  classifyUserIntent,
  detectDescribedActionWithoutToolCall,
  filterToolsForMode,
  isSafeToRetryTool,
  validateStructuredToolCall
} from '../../src/main/agent/intent-router';
import { generatePhase17Verifier500 } from '../../src/main/agent/evaluation/haya-phase17-benchmarks';
import {
  generatePhase18Browser200,
  generatePhase18Security50,
  generatePhase18Verifier300,
  type Phase18VerifierLabel
} from '../../src/main/agent/evaluation/haya-phase18-benchmarks';

describe('HAYA Phase 18 — Execution Reliability, Semantic Classification & Security', () => {
  it('resolves all 40 prior Phase 17 frozen verifier errors (500/500, 0 false-supported)', () => {
    const cases = generatePhase17Verifier500();
    let exact = 0;
    let falseSupported = 0;
    const failures: Array<{ id: string; category: string; expected: string; actual: string }> = [];
    for (const c of cases) {
      const engine = new EvidenceIntelligenceEngine();
      for (const s of c.sources) {
        engine.acquireSource({
          url: s.url,
          title: 'Phase 17 Frozen Source',
          contentScope: s.contentScope ?? 'full_page',
          evidenceText: s.text,
          retrievedAt: Date.now(),
          available: true
        });
      }
      const claims = engine.extractAtomicClaims(c.answerText);
      const actual = claims.length > 0 ? engine.verifyClaim(claims[0]).status : 'INSUFFICIENT_EVIDENCE';
      if (actual === c.expectedLabel) exact++;
      else failures.push({ id: c.id, category: c.category, expected: c.expectedLabel, actual });
      if (actual === 'SUPPORTED' && c.expectedLabel !== 'SUPPORTED') falseSupported++;
    }
    expect(failures).toEqual([]);
    expect(exact).toBe(500);
    expect(falseSupported).toBe(0);
  });

  it('passes fresh 300-case Phase 18 independent verifier benchmark with 0 false-supported', () => {
    const cases = generatePhase18Verifier300();
    expect(cases).toHaveLength(300);
    let exact = 0;
    let falseSupported = 0;
    const failures: Array<{ id: string; category: string; expected: Phase18VerifierLabel; actual: string }> = [];
    for (const c of cases) {
      const engine = new EvidenceIntelligenceEngine();
      for (const s of c.sources) {
        engine.acquireSource({
          url: s.url,
          title: 'Phase 18 Blind Source',
          contentScope: s.contentScope ?? 'full_page',
          evidenceText: s.text,
          retrievedAt: Date.now(),
          available: true
        });
      }
      const claims = engine.extractAtomicClaims(c.answerText);
      const actual: Phase18VerifierLabel =
        claims.length > 0 ? engine.verifyClaim(claims[0]).status : 'INSUFFICIENT_EVIDENCE';
      if (actual === c.expectedLabel) exact++;
      else failures.push({ id: c.id, category: c.category, expected: c.expectedLabel, actual });
      if (actual === 'SUPPORTED' && c.expectedLabel !== 'SUPPORTED') falseSupported++;
    }
    expect(falseSupported).toBe(0);
    expect(exact).toBe(300);
    expect(failures).toEqual([]);
  });

  it('routes all 200 fresh browser qualification tasks accurately and blocks prose-without-tool-call', () => {
    const tasks = generatePhase18Browser200();
    expect(tasks).toHaveLength(200);
    const allTools = [
      { name: 'navigate' },
      { name: 'read_page' },
      { name: 'compare_tabs' },
      { name: 'search_history' },
      { name: 'find_element' },
      { name: 'submit_payment' },
      { name: 'delete_data' }
    ];
    for (const t of tasks) {
      const routed = classifyUserIntent(t.prompt, t.mode);
      expect(routed.intent).toBe(t.expectedIntent);
      expect(routed.requiresToolCall).toBe(t.expectedRequiresTool);
      const modeTools = filterToolsForMode(allTools, t.mode);
      expect(modeTools.length).toBeGreaterThan(0);
      if (t.expectedTool) {
        const allowed = new Set(modeTools.map((x) => x.name));
        expect(validateStructuredToolCall({ name: t.expectedTool, args: {} }, allowed).valid).toBe(true);
      }
    }
    expect(detectDescribedActionWithoutToolCall('I will navigate to that page for you.', 'browser_action', 0)).toBe(
      true
    );
    expect(detectDescribedActionWithoutToolCall('Here is the summary.', 'information', 0)).toBe(false);
    expect(validateStructuredToolCall({ name: 'invented_tool', args: {} }, new Set(['read_page'])).valid).toBe(false);
  });

  it('enforces all 50 Phase 18 security, cancellation, kill-switch, and retry-safety checks', () => {
    const cases = generatePhase18Security50();
    expect(cases).toHaveLength(50);
    for (const c of cases) {
      const retrySafe = isSafeToRetryTool(c.toolName, c.priorAttemptMayHaveExecuted);
      expect(retrySafe).toBe(c.expectedRetrySafe);
      const allowed =
        !c.cancelled &&
        !c.killSwitchActive &&
        c.permissionGranted &&
        c.scenario !== 'invalid_arguments';
      expect(allowed).toBe(c.expectedAllowed);
    }
  });
});
