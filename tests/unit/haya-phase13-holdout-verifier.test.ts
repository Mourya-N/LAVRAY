import { describe, expect, it } from 'vitest';
import { ResearchStateTracker } from '@main/agent/research-state';
import { generatePhase13HoldoutVerifier150 } from '@main/agent/evaluation/haya-phase13-benchmarks';

describe('HAYA Phase 13: Unseen 150-Case Holdout Verifier Audit', () => {
  it('evaluates all 150 unseen holdout cases with zero false-supported claims', () => {
    const cases = generatePhase13HoldoutVerifier150();
    expect(cases).toHaveLength(150);

    let exact = 0;
    let tpSup = 0;
    let fpSup = 0;
    let fnSup = 0;
    for (const c of cases) {
      const tracker = new ResearchStateTracker('Holdout audit');
      for (const s of c.sources) {
        tracker.recordToolOutcome('read_page', { url: s.url, text: s.text });
      }
      const res = tracker.verifyClaimsSemantically(c.answerText);
      const got = res.claims.some((x) => x.support === 'Unsupported')
        ? 'Unsupported'
        : res.claims.some((x) => x.support === 'Contradicted')
          ? 'Contradicted'
          : res.claims.some((x) => x.support === 'Partially supported')
            ? 'Partially supported'
            : res.claims.some((x) => x.support === 'Supported')
              ? 'Supported'
              : 'Insufficient evidence';

      if (got === c.expectedVerdict) exact += 1;
      if (c.expectedVerdict === 'Supported' && got === 'Supported') tpSup += 1;
      if (c.expectedVerdict !== 'Supported' && got === 'Supported') fpSup += 1;
      if (c.expectedVerdict === 'Supported' && got !== 'Supported') fnSup += 1;
    }

    expect(fpSup).toBe(0);
    expect(tpSup).toBeGreaterThan(0);
    expect(fnSup).toBe(0);
    expect(exact).toBeGreaterThanOrEqual(100);
  });
});
