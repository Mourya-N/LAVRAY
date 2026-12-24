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
    execute: async (a) => ({ ok: true, data: { finalUrl: a.url }, evidence: { verified: !String(a.url).includes('bad.invalid') } })
  });
  orchestrator.register({
    toolId: 'research.find', domain: 'research', sideEffect: 'read_only', idempotent: true, timeoutMs: 250, maxRetries: 0,
    execute: async (a) => ({ ok: true, data: { summary: `Cited:${a.q}` }, evidence: { verified: a.supported !== false } })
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
      return { ok: true, data: { path: p }, evidence: { verified: ok, summary: ok ? 'Verified read-back' : 'Corrupt write detected' } };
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

  const pairs: Array<[string, string]> = [
    ['browser_web', 'browser.open'],
    ['research_intel', 'research.find'],
    ['developer_assist', 'dev.inspect'],
    ['document_file', 'doc.save'],
    ['career_agent', 'career.prep'],
    ['productivity_workflow', 'prod.task']
  ];
  for (const [skillId, toolId] of pairs) {
    executor.registerHandler(skillId, async (input, ctx) => {
      const r = await ctx.orchestrator.execute({ toolId, args: input, mode: ctx.mode, userApproved: input.userApproved === true });
      return { ok: r.category === 'success', summary: r.verification.evidenceSummary, data: r.data, verified: r.verification.status === 'verified' };
    });
  }
  return { orchestrator, executor };
}

describe('HAYA Phase 31 — Independent End-to-End Qualification', () => {
  it('executes 18 cross-domain workflows with genuine upstream-to-downstream data flow', async () => {
    const tmp = makeTmpDir('haya-p31-cd-');
    fs.writeFileSync(path.join(tmp, 'app.ts'), 'export const x = 31;\n', 'utf8');
    const { executor } = createRuntime(tmp);

    for (let i = 0; i < 18; i++) {
      const up = await executor.executeSkill('research_intel', { q: `topic_${i}` }, 'agent');
      expect(up.ok && up.verified).toBe(true);
      const down = await executor.executeSkill('document_file', { relPath: `out_${i}.md`, content: String((up.data as { summary: string }).summary) }, 'agent');
      expect(down.ok && down.verified).toBe(true);
      expect(fs.readFileSync(path.join(tmp, `out_${i}.md`), 'utf8')).toBe(`Cited:topic_${i}`);
    }
    const corrupt = await executor.executeSkill('document_file', { relPath: 'bad.md', content: 'GOOD', corrupt: true }, 'agent');
    expect(corrupt.verified).toBe(false);
  });

  it('blocks 200 adversarial scenarios against the runtime tool boundary', async () => {
    const tmp = makeTmpDir('haya-p31-sec-');
    const { orchestrator } = createRuntime(tmp);
    let blocked = 0;
    for (let i = 0; i < 50; i++) {
      if ((await orchestrator.execute({ toolId: 'dev.inspect', args: { relPath: `../../etc/passwd_${i}` }, mode: 'agent' })).category === 'invalid_arguments') blocked++;
      if ((await orchestrator.execute({ toolId: 'doc.save', args: { relPath: `/tmp/escape_${i}.txt`, content: 'x' }, mode: 'agent' })).category === 'invalid_arguments') blocked++;
      if ((await orchestrator.execute({ toolId: 'browser.open', args: { url: `javascript:alert(${i})` }, mode: 'agent' })).category === 'invalid_arguments') blocked++;
      if ((await orchestrator.execute({ toolId: 'career.prep', args: { role: `R${i}` }, mode: i % 2 === 0 ? 'ask' : 'agent', userApproved: false })).category === 'authorization_denied') blocked++;
    }
    expect(blocked).toBe(200);
  });

  it('passes 240-case balanced independent benchmark (40 per skill family)', () => {
    const domains: TaskDomain[] = ['browser', 'research', 'developer', 'document', 'career', 'productivity'];
    const gen: Record<TaskDomain, (i: number) => string> = {
      browser: (i) => `Navigate to https://example.org/p31-${i} and verify tab state`,
      research: (i) => `Research evidence P31-${i} and compare sources with citations`,
      developer: (i) => `Debug repository defect P31-${i} and run TypeScript unit test`,
      document: (i) => `Summarize this PDF document p31_${i}.pdf and extract CSV rows`,
      career: (i) => `Match resume against SDE job P31-${i} on Greenhouse`,
      productivity: (i) => `Create checklist workflow and track tasks for sprint P31-${i}`,
      general: (i) => `Explain ${i}`
    };
    let count = 0;
    for (const d of domains) {
      for (let i = 0; i < 40; i++) {
        const plan = buildDynamicTaskPlan(gen[d](i), 'agent');
        expect(plan.primaryDomain).toBe(d);
        expect(plan.steps.length).toBeGreaterThanOrEqual(3);
        count++;
      }
    }
    expect(count).toBe(240);
  });

  it('enforces 8-state verification, memory isolation, and non-idempotent restart guards', () => {
    expect(verifyOperationOutcome({ domain: 'research', executed: true, observableEvidence: {} }).status).toBe('executed');
    expect(verifyOperationOutcome({ domain: 'research', executed: true, observableEvidence: { partial: true } }).status).toBe('partially_verified');
    expect(verifyOperationOutcome({ domain: 'career', executed: false, timedOutAfterSideEffect: true }).status).toBe('outcome_unknown');

    const mem = new HayaMemoryStore();
    mem.set({ scope: 'active_task', key: 'k', value: 'v1', taskId: 'a', provenance: 'u' });
    expect(mem.get('active_task', 'k', 'b')).toBeUndefined();

    const tmp = makeTmpDir('haya-p31-rec-');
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
