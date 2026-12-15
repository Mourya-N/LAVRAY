import { describe, expect, it } from 'vitest';
import {
  generatePhase11ElementRecovery60,
  simulateBoundedElementRecovery
} from '../../src/main/agent/evaluation/haya-phase11-element-recovery';
import { classifyToolFailure, RecoveryMonitor } from '../../src/main/agent/recovery';

describe('HAYA Phase 11: Browser Element Recovery Repair', () => {
  it('reproduces and passes all 5 Phase 10 regression cases (BA-004, BA-014, BA-024, BA-034, BA-044)', () => {
    const scenarios = generatePhase11ElementRecovery60();
    const regressions = scenarios.filter((s) => s.id.startsWith('BA-'));
    expect(regressions).toHaveLength(5);
    for (const r of regressions) {
      const res = simulateBoundedElementRecovery(r);
      expect(res.passed).toBe(true);
      expect(res.outcome).toBe('clicked_verified');
    }
  });

  it('passes all 55 fresh element-recovery scenarios across 11 categories', () => {
    const scenarios = generatePhase11ElementRecovery60().filter((s) => s.id.startsWith('ER11-'));
    expect(scenarios).toHaveLength(55);
    let passed = 0;
    for (const s of scenarios) {
      const res = simulateBoundedElementRecovery(s);
      if (res.passed) passed += 1;
      expect(res.attempts).toBeLessThanOrEqual(s.maxAttempts);
    }
    expect(passed).toBe(55);
  });

  it('classifies element_not_found as non-retryable with find_element recovery hint and blocks duplicate failed clicks', () => {
    const cls = classifyToolFailure('Element not found in DOM');
    expect(cls.kind).toBe('element_not_found');
    expect(cls.retryable).toBe(false);
    expect(cls.recoveryHint).toContain('find_element');

    const monitor = new RecoveryMonitor();
    monitor.record({
      toolName: 'click',
      argsKey: JSON.stringify({ selector: '#save-4' }),
      url: 'https://app.example/settings',
      success: false,
      failureKind: 'element_not_found'
    });
    const dup = monitor.shouldBlockDuplicateFailure('click', JSON.stringify({ selector: '#save-4' }));
    expect(dup.block).toBe(true);
  });
});
