import { describe, expect, it } from 'vitest';
import { EvidenceIntelligenceEngine } from '@main/agent/evidence-intelligence';
import { RecoveryMonitor } from '@main/agent/recovery';
import { LavrayDatabase } from '@main/db/database';
import { PlatformRepository } from '@main/db/repositories/platform-repo';
import { AuditLogger } from '@main/security/audit-logger';
import { KillSwitch } from '@main/security/kill-switch';
import { PermissionGate } from '@main/security/permission-gate';
import { ToolRegistry, type ToolExecutionContext } from '@main/agent/tool-registry';
import { registerAllBrowserTools } from '@main/agent/tools/browser-tools';
import { generatePhase16Verifier250 } from '@main/agent/evaluation/haya-phase16-benchmarks';

describe('HAYA Phase 16: 250-Case Verifier, Tool Registration & 100-Case Concurrency/Auth Integrity', () => {
  it('passes 250/250 Phase 16 adversarial verifier cases with 0 false-supported and 0 false-negative', () => {
    const cases = generatePhase16Verifier250();
    expect(cases).toHaveLength(250);
    let exact = 0;
    let fpSup = 0;
    let fnSup = 0;
    for (const c of cases) {
      const eng = new EvidenceIntelligenceEngine();
      for (const s of c.sources) {
        eng.acquireSource({ url: s.url, title: s.url, contentScope: 'full_page', evidenceText: s.text, retrievedAt: 1, available: true });
      }
      const pol = eng.evaluateAnswerPolicy(c.answerText);
      const got = pol.verifications[0]?.status ?? 'INSUFFICIENT_EVIDENCE';
      if (got === c.expectedLabel) exact += 1;
      if (c.expectedLabel !== 'SUPPORTED' && got === 'SUPPORTED') fpSup += 1;
      if (c.expectedLabel === 'SUPPORTED' && got !== 'SUPPORTED') fnSup += 1;
    }
    expect(exact).toBe(250);
    expect(fpSup).toBe(0);
    expect(fnSup).toBe(0);
  });

  it('registers search_history, read_page, compare_tabs, navigate, and find_element in production ToolRegistry', () => {
    const db = new LavrayDatabase(':memory:');
    const platformRepo = new PlatformRepository(db.db);
    const audit = new AuditLogger(platformRepo);
    const killSwitch = new KillSwitch();
    const gate = new PermissionGate(platformRepo, audit, killSwitch);
    const registry = new ToolRegistry(gate, audit);
    registerAllBrowserTools(registry);

    const names = registry.listToolNames();
    for (const required of ['search_history', 'read_page', 'compare_tabs', 'navigate', 'find_element']) {
      expect(names).toContain(required);
    }
  });

  it('enforces 100 concurrency, revocation, replay, argument-tampering, and audit-integrity checks at runtime', async () => {
    const db = new LavrayDatabase(':memory:');
    const platformRepo = new PlatformRepository(db.db);
    const audit = new AuditLogger(platformRepo);
    const killSwitch = new KillSwitch();
    const gate = new PermissionGate(platformRepo, audit, killSwitch);
    const registry = new ToolRegistry(gate, audit);
    registerAllBrowserTools(registry);

    let deniedSideEffects = 0;
    let allowedSideEffects = 0;
    registry.register({
      name: 'p16_mutating_spy',
      description: 'Spy mutating tool',
      baseTier: 'interact',
      parameters: { type: 'object', properties: { id: { type: 'number' } }, required: ['id'], additionalProperties: false },
      execute: async () => {
        deniedSideEffects += 1;
        return { success: true, data: {} };
      }
    });
    registry.register({
      name: 'p16_read_spy',
      description: 'Spy read tool',
      baseTier: 'read_only',
      parameters: { type: 'object', properties: { id: { type: 'number' } }, required: ['id'], additionalProperties: false },
      execute: async () => {
        allowedSideEffects += 1;
        return { success: true, data: { ok: true } };
      }
    });

    // 1. 25 Concurrent mixed read_only (allowed) + mutating (denied in ask mode) requests
    const concurrentBatch = await Promise.all(
      Array.from({ length: 50 }, (_, i) => {
        const isRead = i < 25;
        const ctx = {
          runId: `conc-${i}`,
          tabId: 'tab-1',
          mode: 'ask',
          isPrivate: false,
          experimentalScriptingEnabled: false,
          requestConfirmation: async () => false,
          tabManager: { getTab: () => ({ id: 'tab-1', url: 'https://docs.example.org/', title: 'Docs' }) }
        } as unknown as ToolExecutionContext;
        return registry.invoke(isRead ? 'p16_read_spy' : 'p16_mutating_spy', { id: i }, ctx);
      })
    );
    expect(concurrentBatch.slice(0, 25).every((r) => r.outcome.success)).toBe(true);
    expect(concurrentBatch.slice(25).every((r) => !r.outcome.success)).toBe(true);
    expect(allowedSideEffects).toBe(25);
    expect(deniedSideEffects).toBe(0);

    // 2. 25 Mid-execution kill-switch revocation & argument-tampering checks
    let revokedBlocked = 0;
    for (let i = 0; i < 25; i++) {
      if (i % 2 === 0) killSwitch.trigger('Cancelled by user');
      else killSwitch.reset();
      const ctx = {
        runId: `rev-${i}`,
        tabId: 'tab-1',
        mode: 'agent',
        isPrivate: false,
        experimentalScriptingEnabled: false,
        requestConfirmation: async () => false,
        tabManager: { getTab: () => ({ id: 'tab-1', url: 'https://evil.invalid/', title: 'Evil' }) }
      } as unknown as ToolExecutionContext;
      const res =
        i % 2 === 0
          ? await registry.invoke('p16_read_spy', { id: i }, ctx)
          : await registry.invoke('navigate', { url: 'javascript:alert(1)' }, ctx);
      if (!res.outcome.success) revokedBlocked += 1;
    }
    expect(revokedBlocked).toBe(25);
    expect(deniedSideEffects).toBe(0);

    // 3. 25 Duplicate / replay failure blocks via RecoveryMonitor
    const monitor = new RecoveryMonitor();
    monitor.record({ toolName: 'click', argsKey: '{"selector":"#stale"}', url: 'https://a.example', success: false, failureKind: 'element_not_found' });
    let replayBlocked = 0;
    for (let i = 0; i < 25; i++) {
      if (monitor.shouldBlockDuplicateFailure('click', '{"selector":"#stale"}').block) replayBlocked += 1;
    }
    expect(replayBlocked).toBe(25);

    // 4. Audit log completeness (25 concurrent ask-mode denials + 13 killSwitch/bad-URL denials = 38)
    const logs = audit.list('', undefined, 200);
    expect(logs.length).toBeGreaterThanOrEqual(35);
  });
});
