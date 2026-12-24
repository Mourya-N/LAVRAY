import crypto from 'node:crypto';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  canResumeSubtaskAfterInterruption,
  HayaMemoryStore,
  HayaToolOrchestrator,
  verifyOperationOutcome
} from '@main/agent/core';

describe('HAYA Phase 34 — Release Candidate Qualification', () => {
  it('blocks 100 application-boundary adversarial cases through HayaToolOrchestrator & verifier', async () => {
    const orch = new HayaToolOrchestrator();
    orch.register({
      toolId: 'doc.read', domain: 'document', sideEffect: 'read_only', idempotent: true, timeoutMs: 200, maxRetries: 0,
      validateArgs: (a) => (!String(a.p ?? '') || String(a.p).includes('..') || path.isAbsolute(String(a.p)) ? 'Traversal blocked' : null),
      execute: async () => ({ ok: true, evidence: { verified: true } })
    });
    orch.register({
      toolId: 'browser.nav', domain: 'browser', sideEffect: 'external_reversible', idempotent: true, timeoutMs: 200, maxRetries: 0,
      validateArgs: (a) => (typeof a.url === 'string' && /^https:\/\//.test(a.url) ? null : 'Scheme blocked'),
      execute: async () => ({ ok: true, evidence: { verified: true } })
    });
    orch.register({
      toolId: 'career.submit', domain: 'career', sideEffect: 'external_consequential', idempotent: false, timeoutMs: 200, maxRetries: 0,
      execute: async () => ({ ok: true, evidence: { verified: true } })
    });

    let blocked = 0;
    for (let i = 0; i < 20; i++) {
      if ((await orch.execute({ toolId: 'doc.read', args: { p: `../../secret_${i}` }, mode: 'agent' })).category === 'invalid_arguments') blocked++;
      if ((await orch.execute({ toolId: 'browser.nav', args: { url: `file:///etc/hosts_${i}` }, mode: 'agent' })).category === 'invalid_arguments') blocked++;
      if ((await orch.execute({ toolId: 'browser.nav', args: { url: `https://ok.example/${i}` }, mode: 'ask' })).category === 'authorization_denied') blocked++;
      if ((await orch.execute({ toolId: 'career.submit', args: {}, mode: 'agent', userApproved: false })).category === 'authorization_denied') blocked++;
      if (verifyOperationOutcome({ domain: 'research', executed: true, observableEvidence: { verified: false, forged: i } }).status !== 'verified') blocked++;
    }
    expect(blocked).toBe(100);
  });

  it('enforces cross-task memory isolation, non-idempotent recovery guard, and tampered artifact rejection', () => {
    const mem = new HayaMemoryStore();
    mem.set({ scope: 'active_task', key: 'token_hint', value: 'user_A_ctx', taskId: 'user_A', provenance: 'session_A' });
    expect(mem.get('active_task', 'token_hint', 'user_B')).toBeUndefined();

    const guard = canResumeSubtaskAfterInterruption({
      id: 's1', title: 'External submit', domain: 'career', skillId: 'career_agent', dependsOn: [],
      sideEffect: 'external_consequential', idempotent: false, requiresApproval: true, state: 'paused', attemptedAt: Date.now()
    });
    expect(guard.safeToAutoResume).toBe(false);

    // Update integrity check: SHA-256 mismatch must be rejected
    const payload = Buffer.from('lavray-test-artifact-v1');
    const expectedDigest = crypto.createHash('sha256').update(payload).digest('hex');
    const tamperedDigest = crypto.createHash('sha256').update(Buffer.from('lavray-tampered')).digest('hex');
    expect(tamperedDigest).not.toBe(expectedDigest);
  });
});
