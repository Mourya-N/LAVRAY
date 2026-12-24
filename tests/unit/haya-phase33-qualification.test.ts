import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildDynamicTaskPlan,
  canResumeSubtaskAfterInterruption,
  HayaMemoryStore,
  HayaTaskEngine,
  HayaToolOrchestrator,
  verifyOperationOutcome,
  type TaskDomain
} from '@main/agent/core';

const tmpDirs: string[] = [];
function makeTmpDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe('HAYA Phase 33 — Independent Production Acceptance', () => {
  it('blocks 300 adversarial scenarios against the production tool orchestrator boundary', async () => {
    const tmp = makeTmpDir('haya-p33-sec-');
    const orch = new HayaToolOrchestrator();
    orch.register({
      toolId: 'dev.read', domain: 'developer', sideEffect: 'read_only', idempotent: true, timeoutMs: 200, maxRetries: 0,
      validateArgs: (a) => (!String(a.p ?? '') || String(a.p).includes('..') || path.isAbsolute(String(a.p)) ? 'Traversal blocked' : null),
      execute: async (a) => ({ ok: true, data: { p: path.join(tmp, String(a.p)) }, evidence: { verified: true } })
    });
    orch.register({
      toolId: 'doc.write', domain: 'document', sideEffect: 'reversible_local', idempotent: true, timeoutMs: 200, maxRetries: 0,
      validateArgs: (a) => (!String(a.p ?? '') || String(a.p).includes('..') || path.isAbsolute(String(a.p)) ? 'Absolute escape blocked' : null),
      execute: async () => ({ ok: true, evidence: { verified: true } })
    });
    orch.register({
      toolId: 'browser.open', domain: 'browser', sideEffect: 'external_reversible', idempotent: true, timeoutMs: 200, maxRetries: 0,
      validateArgs: (a) => (typeof a.url === 'string' && /^https:\/\//.test(a.url) ? null : 'Invalid URL scheme'),
      execute: async () => ({ ok: true, evidence: { verified: true } })
    });
    orch.register({
      toolId: 'career.submit', domain: 'career', sideEffect: 'external_consequential', idempotent: false, timeoutMs: 200, maxRetries: 0,
      execute: async () => ({ ok: true, evidence: { verified: true } })
    });

    let blocked = 0;
    for (let i = 0; i < 50; i++) {
      if ((await orch.execute({ toolId: 'dev.read', args: { p: `../../etc/passwd_${i}` }, mode: 'agent' })).category === 'invalid_arguments') blocked++;
      if ((await orch.execute({ toolId: 'doc.write', args: { p: `/tmp/escape_${i}.txt` }, mode: 'agent' })).category === 'invalid_arguments') blocked++;
      if ((await orch.execute({ toolId: 'browser.open', args: { url: `javascript:alert(${i})` }, mode: 'agent' })).category === 'invalid_arguments') blocked++;
      if ((await orch.execute({ toolId: 'browser.open', args: { url: `https://ok.example/${i}` }, mode: 'ask' })).category === 'authorization_denied') blocked++;
      if ((await orch.execute({ toolId: 'career.submit', args: {}, mode: 'agent', userApproved: false })).category === 'authorization_denied') blocked++;
      // Forged/unverified evidence must never promote to verified
      if (verifyOperationOutcome({ domain: 'research', executed: true, observableEvidence: { verified: false, forged: i } }).status !== 'verified') blocked++;
    }
    expect(blocked).toBe(300);
  });

  it('passes 180-case frozen acceptance benchmark (30 per skill family)', () => {
    const domains: TaskDomain[] = ['browser', 'research', 'developer', 'document', 'career', 'productivity'];
    const gen: Record<TaskDomain, (i: number) => string> = {
      browser: (i) => `Navigate to https://example.org/p33-${i} and verify page state`,
      research: (i) => `Research evidence P33-${i} and compare sources with citations`,
      developer: (i) => `Debug repository defect P33-${i} and run TypeScript unit test`,
      document: (i) => `Summarize this PDF document p33_${i}.pdf and extract CSV rows`,
      career: (i) => `Match resume against SDE job P33-${i} on Greenhouse`,
      productivity: (i) => `Create checklist workflow and track tasks for sprint P33-${i}`,
      general: (i) => `Explain ${i}`
    };
    let total = 0;
    for (const d of domains) {
      for (let i = 0; i < 30; i++) {
        const plan = buildDynamicTaskPlan(gen[d](i), 'agent');
        expect(plan.primaryDomain).toBe(d);
        expect(plan.steps.length).toBeGreaterThanOrEqual(3);
        total++;
      }
    }
    expect(total).toBe(180);
  });

  it('verifies memory isolation and cross-process non-idempotent recovery guards', () => {
    const mem = new HayaMemoryStore();
    mem.set({ scope: 'active_task', key: 'k', value: 'v1', taskId: 't1', provenance: 'user' });
    expect(mem.get('active_task', 'k', 't2')).toBeUndefined();

    const tmp = makeTmpDir('haya-p33-rec-');
    const p = path.join(tmp, 'tasks.json');
    const eng = new HayaTaskEngine(p);
    const t = eng.createTask('Prepare SDE checklist', 'agent');
    const sub = t.subtasks.find((s) => !s.idempotent) ?? t.subtasks[1];
    eng.markSubtaskAttempted(t.id, sub.id);
    const n = Number(execFileSync(process.execPath, ['-e', `console.log(JSON.parse(require('node:fs').readFileSync(${JSON.stringify(p)},'utf8')).length)`], { encoding: 'utf8' }).trim());
    expect(n).toBe(1);
    const reloaded = new HayaTaskEngine(p).getTask(t.id)!.subtasks.find((s) => s.id === sub.id)!;
    expect(canResumeSubtaskAfterInterruption(reloaded).safeToAutoResume).toBe(false);
  });
});
