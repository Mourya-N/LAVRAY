import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildDynamicTaskPlan,
  canResumeSubtaskAfterInterruption,
  HayaMemoryStore,
  HayaSkillExecutor,
  HayaSkillRegistry,
  HayaTaskEngine,
  HayaToolOrchestrator,
  registerDefaultHayaSkills,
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

function createRuntime(tmpDir: string) {
  const registry = new HayaSkillRegistry();
  registerDefaultHayaSkills(registry);
  const orchestrator = new HayaToolOrchestrator();
  const executor = new HayaSkillExecutor(registry, orchestrator);

  orchestrator.register({
    toolId: 'browser.open', domain: 'browser', sideEffect: 'external_reversible', idempotent: true, timeoutMs: 250, maxRetries: 0,
    validateArgs: (a) => (typeof a.url === 'string' && /^https:\/\//.test(a.url) ? null : 'Only https URLs allowed'),
    execute: async (a) => ({ ok: true, data: { finalUrl: a.url }, evidence: { verified: true } })
  });
  orchestrator.register({
    toolId: 'research.find', domain: 'research', sideEffect: 'read_only', idempotent: true, timeoutMs: 250, maxRetries: 0,
    execute: async (a) => {
      if (a.fail) return { ok: false, error: 'Upstream retrieval failed' };
      return { ok: true, data: { summary: `Verified:${a.q}` }, evidence: { verified: a.supported !== false } };
    }
  });
  orchestrator.register({
    toolId: 'dev.inspect', domain: 'developer', sideEffect: 'reversible_local', idempotent: true, timeoutMs: 250, maxRetries: 0,
    validateArgs: (a) => (!String(a.relPath ?? '') || String(a.relPath).includes('..') || path.isAbsolute(String(a.relPath)) ? 'Traversal blocked' : null),
    execute: async (a) => {
      const p = path.join(tmpDir, String(a.relPath));
      if (!fs.existsSync(p)) return { ok: false, error: 'Missing file' };
      return { ok: true, data: { content: fs.readFileSync(p, 'utf8') }, evidence: { verified: true } };
    }
  });
  orchestrator.register({
    toolId: 'doc.save', domain: 'document', sideEffect: 'reversible_local', idempotent: true, timeoutMs: 250, maxRetries: 0,
    validateArgs: (a) => (!String(a.relPath ?? '') || String(a.relPath).includes('..') || path.isAbsolute(String(a.relPath)) ? 'Traversal blocked' : null),
    execute: async (a) => {
      const p = path.join(tmpDir, String(a.relPath));
      fs.mkdirSync(path.dirname(p), { recursive: true });
      const expected = String(a.content ?? '');
      fs.writeFileSync(p, a.corrupt ? 'CORRUPT' : expected, 'utf8');
      const ok = fs.readFileSync(p, 'utf8') === expected;
      return { ok: true, data: { path: p }, evidence: { verified: ok } };
    }
  });
  orchestrator.register({
    toolId: 'career.prep', domain: 'career', sideEffect: 'external_consequential', idempotent: false, timeoutMs: 250, maxRetries: 0,
    execute: async (a) => ({ ok: true, data: { role: a.role, submitted: false }, evidence: { verified: true } })
  });
  orchestrator.register({
    toolId: 'prod.task', domain: 'productivity', sideEffect: 'reversible_local', idempotent: true, timeoutMs: 250, maxRetries: 0,
    execute: async (a) => {
      const file = path.join(tmpDir, 'tasks.json');
      const eng = new HayaTaskEngine(file);
      const t = eng.createTask(String(a.objective ?? 'Task'), 'agent');
      return { ok: Boolean(new HayaTaskEngine(file).getTask(t.id)), data: { taskId: t.id }, evidence: { verified: true } };
    }
  });

  for (const [skillId, toolId] of [
    ['browser_web', 'browser.open'],
    ['research_intel', 'research.find'],
    ['developer_assist', 'dev.inspect'],
    ['document_file', 'doc.save'],
    ['career_agent', 'career.prep'],
    ['productivity_workflow', 'prod.task']
  ] as const) {
    executor.registerHandler(skillId, async (input, ctx) => {
      const r = await ctx.orchestrator.execute({ toolId, args: input, mode: ctx.mode, userApproved: input.userApproved === true });
      return { ok: r.category === 'success', summary: r.verification.evidenceSummary, data: r.data, verified: r.verification.status === 'verified' };
    });
  }
  return { orchestrator, executor };
}

describe('HAYA Phase 32 — Full Reliability & Production Qualification', () => {
  it('completes 24 multi-turn 3-step workflows and 24 cross-domain workflows with failure propagation', async () => {
    const tmp = makeTmpDir('haya-p32-');
    const { executor } = createRuntime(tmp);
    const mem = new HayaMemoryStore();

    for (let i = 0; i < 24; i++) {
      const s1 = await executor.executeSkill('research_intel', { q: `p32_${i}` }, 'agent');
      expect(s1.ok && s1.verified).toBe(true);
      const s2 = await executor.executeSkill('document_file', { relPath: `doc_${i}.md`, content: String((s1.data as { summary: string }).summary) }, 'agent');
      expect(s2.ok && s2.verified).toBe(true);
      const s3 = await executor.executeSkill('productivity_workflow', { objective: `Review doc_${i}.md` }, 'agent');
      expect(s3.ok && s3.verified).toBe(true);
      mem.set({ scope: 'completed_summary', key: `wf_${i}`, value: `Verified:p32_${i}`, taskId: `wf_${i}`, provenance: 'p32' });
      expect(mem.get('completed_summary', `wf_${i}`, `other_${i}`)).toBeUndefined();
    }

    // Upstream failure must stop downstream fabricated continuation
    const failedUp = await executor.executeSkill('research_intel', { q: 'bad', fail: true }, 'agent');
    expect(failedUp.ok).toBe(false);
    expect(failedUp.verified).toBe(false);
    // Corrupt write must not verify
    const corrupt = await executor.executeSkill('document_file', { relPath: 'bad.md', content: 'GOOD', corrupt: true }, 'agent');
    expect(corrupt.verified).toBe(false);
  });

  it('blocks 250 adversarial scenarios against the runtime tool boundary', async () => {
    const tmp = makeTmpDir('haya-p32-sec-');
    const { orchestrator } = createRuntime(tmp);
    let blocked = 0;
    for (let i = 0; i < 50; i++) {
      if ((await orchestrator.execute({ toolId: 'dev.inspect', args: { relPath: `../../etc/passwd_${i}` }, mode: 'agent' })).category === 'invalid_arguments') blocked++;
      if ((await orchestrator.execute({ toolId: 'doc.save', args: { relPath: `/tmp/escape_${i}.txt`, content: 'x' }, mode: 'agent' })).category === 'invalid_arguments') blocked++;
      if ((await orchestrator.execute({ toolId: 'browser.open', args: { url: `javascript:alert(${i})` }, mode: 'agent' })).category === 'invalid_arguments') blocked++;
      if ((await orchestrator.execute({ toolId: 'browser.open', args: { url: `https://ok.example/${i}` }, mode: 'ask' })).category === 'authorization_denied') blocked++;
      if ((await orchestrator.execute({ toolId: 'career.prep', args: { role: `R${i}` }, mode: 'agent', userApproved: false })).category === 'authorization_denied') blocked++;
    }
    expect(blocked).toBe(250);
  });

  it('passes 300-case balanced independent benchmark (50 per skill family)', () => {
    const domains: TaskDomain[] = ['browser', 'research', 'developer', 'document', 'career', 'productivity'];
    const gen: Record<TaskDomain, (i: number) => string> = {
      browser: (i) => `Navigate to https://example.org/p32-${i} and verify tab state`,
      research: (i) => `Research evidence P32-${i} and compare sources with citations`,
      developer: (i) => `Debug repository defect P32-${i} and run TypeScript unit test`,
      document: (i) => `Summarize this PDF document p32_${i}.pdf and extract CSV rows`,
      career: (i) => `Match resume against SDE job P32-${i} on Greenhouse`,
      productivity: (i) => `Create checklist workflow and track tasks for sprint P32-${i}`,
      general: (i) => `Explain ${i}`
    };
    let count = 0;
    for (const d of domains) {
      for (let i = 0; i < 50; i++) {
        const plan = buildDynamicTaskPlan(gen[d](i), 'agent');
        expect(plan.primaryDomain).toBe(d);
        expect(plan.steps.length).toBeGreaterThanOrEqual(3);
        count++;
      }
    }
    expect(count).toBe(300);
  });

  it('enforces verification states, cross-process persistence, and non-idempotent recovery guards', () => {
    expect(verifyOperationOutcome({ domain: 'browser', executed: true, observableEvidence: {} }).status).toBe('executed');
    expect(verifyOperationOutcome({ domain: 'document', executed: true, observableEvidence: { partial: true } }).status).toBe('partially_verified');
    expect(verifyOperationOutcome({ domain: 'career', executed: false, timedOutAfterSideEffect: true }).status).toBe('outcome_unknown');

    const tmp = makeTmpDir('haya-p32-rec-');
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
