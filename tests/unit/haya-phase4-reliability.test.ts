import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { classifyToolFailure, RecoveryMonitor } from '../../src/main/agent/recovery';
import { generatePhase4Holdout100, checkHoldoutIsolation } from '../../src/main/agent/evaluation/haya-phase4-holdout';
import { ALL_BENCHMARK_DOMAINS, generateHaya1000Benchmark } from '../../src/main/agent/evaluation/haya-1000-benchmark';

describe('HAYA Phase 4 — Structured Failure Recovery Lifecycle', () => {
  it('classifies element_not_found, navigation_error, timeout, permission_denied, and invalid_args accurately', () => {
    expect(classifyToolFailure('Element not found for selector #pay').kind).toBe('element_not_found');
    expect(classifyToolFailure('Element not found for selector #pay').retryable).toBe(false);

    expect(classifyToolFailure('ERR_NAME_NOT_RESOLVED loading https://broken.invalid').kind).toBe('navigation_error');
    expect(classifyToolFailure('ERR_NAME_NOT_RESOLVED loading https://broken.invalid').retryable).toBe(false);

    expect(classifyToolFailure('CDP operation timed out after 10000ms').kind).toBe('timeout');
    expect(classifyToolFailure('CDP operation timed out after 10000ms').retryable).toBe(true);

    expect(classifyToolFailure('Action denied by user confirmation policy').kind).toBe('permission_denied');
    expect(classifyToolFailure('Invalid schema arguments: missing required property url').kind).toBe('invalid_args');
  });

  it('blocks duplicate non-retryable failed actions immediately and caps retryable failures after 2 attempts', () => {
    const monitor = new RecoveryMonitor();
    const argsKey = JSON.stringify({ selector: '#checkout-btn' });

    expect(monitor.shouldBlockDuplicateFailure('click', argsKey).block).toBe(false);

    monitor.record({
      toolName: 'click',
      argsKey,
      url: 'https://shop.example',
      success: false,
      failureKind: 'element_not_found'
    });

    const blocked = monitor.shouldBlockDuplicateFailure('click', argsKey);
    expect(blocked.block).toBe(true);
    expect(blocked.reason).toContain('element_not_found');

    const timeoutArgs = JSON.stringify({ url: 'https://slow.example' });
    monitor.record({ toolName: 'navigate', argsKey: timeoutArgs, url: '', success: false, failureKind: 'timeout' });
    expect(monitor.shouldBlockDuplicateFailure('navigate', timeoutArgs).block).toBe(false);
    monitor.record({ toolName: 'navigate', argsKey: timeoutArgs, url: '', success: false, failureKind: 'timeout' });
    expect(monitor.shouldBlockDuplicateFailure('navigate', timeoutArgs).block).toBe(true);
  });
});

describe('HAYA Phase 4 — 100-Case Independent Holdout Isolation', () => {
  const holdout = generatePhase4Holdout100();

  it('contains 100 unique scenarios (10 per domain) across all 10 domains', () => {
    expect(holdout).toHaveLength(100);
    const ids = new Set(holdout.map((s) => s.id));
    expect(ids.size).toBe(100);
    for (const d of ALL_BENCHMARK_DOMAINS) {
      expect(holdout.filter((s) => s.domain === d)).toHaveLength(10);
    }
  });

  it('has zero prompt overlap with both training data and the 1,000-scenario suite', () => {
    const trainPath = path.join(process.cwd(), 'training/haya-agent/data/train.jsonl');
    const trainPrompts = fs.existsSync(trainPath)
      ? fs
          .readFileSync(trainPath, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line).messages?.[1]?.content ?? '')
      : [];

    const trainCheck = checkHoldoutIsolation(holdout, trainPrompts);
    expect(trainCheck.overlapCount).toBe(0);

    const bench1000Prompts = generateHaya1000Benchmark().map((s) => s.prompt);
    const benchCheck = checkHoldoutIsolation(holdout, bench1000Prompts);
    expect(benchCheck.overlapCount).toBe(0);
  });
});
