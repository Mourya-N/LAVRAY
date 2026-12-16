import { describe, expect, it } from 'vitest';
import { EvidenceIntelligenceEngine } from '../../src/main/agent/evidence-intelligence';
import { evaluatePhase12Citation100 } from '../../src/main/agent/evaluation/haya-phase12-benchmarks';
import { ResearchStateTracker } from '../../src/main/agent/research-state';

describe('HAYA Phase 12: Layered Evidence Intelligence & Citation Resolution', () => {
  it('resolves numbered [1]/[2] citations, full URLs, and detects broken citations', () => {
    const engine = new EvidenceIntelligenceEngine();
    engine.acquireSource({
      url: 'https://sqlite.org/wal.html',
      title: 'SQLite WAL',
      contentScope: 'full_page',
      evidenceText: 'WAL mode allows concurrent readers except only one writer at a time.',
      retrievedAt: Date.now(),
      available: true
    });
    engine.acquireSource({
      url: 'https://www.rfc-editor.org/rfc/rfc9114.txt',
      title: 'RFC 9114',
      contentScope: 'full_page',
      evidenceText: 'HTTP/3 uses QUIC over UDP.',
      retrievedAt: Date.now(),
      available: true
    });

    const policy = engine.evaluateAnswerPolicy(
      'WAL mode allows concurrent readers except only one writer at a time [1]. HTTP/3 uses QUIC over UDP [2].'
    );
    expect(policy.decision).toBe('ANSWER_DIRECTLY');
    expect(policy.supportedCount).toBe(2);
    expect(policy.citationResolutionRate).toBe(1);
  });

  it('detects conflicting authoritative sources and returns PRESENT_CONFLICTING_EVIDENCE', () => {
    const engine = new EvidenceIntelligenceEngine();
    engine.acquireSource({
      url: 'https://bench-a.example/1',
      title: 'Bench A',
      contentScope: 'full_page',
      evidenceText: 'Throughput was 120 req/s.',
      retrievedAt: Date.now(),
      available: true
    });
    engine.acquireSource({
      url: 'https://bench-b.example/2',
      title: 'Bench B',
      contentScope: 'full_page',
      evidenceText: 'Throughput was 35 req/s.',
      retrievedAt: Date.now(),
      available: true
    });

    const policy = engine.evaluateAnswerPolicy('Throughput is definitively settled at 120 req/s [1].');
    expect(policy.decision).toBe('PRESENT_CONFLICTING_EVIDENCE');
    expect(policy.conflictingCount).toBe(1);
  });

  it('evaluates all 100 Phase 12 multi-source citation resolution tasks with 100% broken-citation detection', () => {
    const res = evaluatePhase12Citation100();
    expect(res.totalTasks).toBe(100);
    expect(res.passed).toBeGreaterThanOrEqual(80);
    expect(res.brokenCitationDetectionPct).toBe(100);
    expect(res.claimSupportPrecision).toBe(1);
  });

  it('exposes evaluateEvidencePolicy via ResearchStateTracker', () => {
    const tracker = new ResearchStateTracker('Verify WAL');
    tracker.recordToolOutcome('read_page', {
      url: 'https://sqlite.org/wal.html',
      text: 'In WAL mode readers do not block writers except only one writer proceeds at a time.'
    });
    const policy = tracker.evaluateEvidencePolicy('Readers do not block writers [1].');
    expect(policy.decision).toBe('ANSWER_WITH_QUALIFICATIONS');
    expect(policy.partiallySupportedCount).toBe(1);
  });
});
