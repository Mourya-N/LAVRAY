import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AgentMode } from '@shared/types';
import { canResumeSubtaskAfterInterruption, evaluateOperationAuthorization } from './authorization-policy';
import { HayaSkillRegistry, registerDefaultHayaSkills } from './skill-registry';
import type { HayaSubtask, HayaTask, TaskDomain } from './types';

export function classifyTaskDomain(objective: string): TaskDomain {
  const q = objective.toLowerCase();
  if (/\b(resume|sde\s+job|job\s+application|apply\s+to|greenhouse|lever|ashby|workday|notice\s+period|expected\s+ctc)\b/.test(q)) {
    return 'career';
  }
  if (/\b(debug|bug|repository|repo|refactor|typescript|unit\s+test|compile|typecheck|codebase|pull\s+request)\b/.test(q)) {
    return 'developer';
  }
  if (/\b(pdf|docx|spreadsheet|xlsx|csv|summarize\s+(?:this\s+)?document|extract\s+from\s+file)\b/.test(q)) {
    return 'document';
  }
  if (/\b(research|compare\s+(?:pricing|options|databases|products)|cite|sources?|fact[- ]check|report\s+on)\b/.test(q)) {
    return 'research';
  }
  if (/\b(open|navigate|click|fill\s+form|tab|website|url|http|scroll)\b/.test(q)) {
    return 'browser';
  }
  if (/\b(checklist|schedule|plan\s+my|workflow|progress|track\s+tasks?)\b/.test(q)) {
    return 'productivity';
  }
  return 'general';
}

export class HayaTaskEngine {
  public readonly skills: HayaSkillRegistry;
  private tasks = new Map<string, HayaTask>();

  constructor(private readonly persistPath?: string) {
    this.skills = new HayaSkillRegistry();
    registerDefaultHayaSkills(this.skills);
    this.load();
  }

  private load(): void {
    if (!this.persistPath || !fs.existsSync(this.persistPath)) return;
    try {
      const arr = JSON.parse(fs.readFileSync(this.persistPath, 'utf8')) as HayaTask[];
      for (const t of arr) this.tasks.set(t.id, t);
    } catch {
      // Preserve clean empty store if corrupted
    }
  }

  private save(): void {
    if (!this.persistPath) return;
    fs.mkdirSync(path.dirname(this.persistPath), { recursive: true });
    fs.writeFileSync(this.persistPath, JSON.stringify(Array.from(this.tasks.values()), null, 2), 'utf8');
  }

  public createTask(objective: string, mode: AgentMode): HayaTask {
    const domain = classifyTaskDomain(objective);
    const matchingSkills = this.skills.listByDomain(domain);
    const primarySkill = matchingSkills[0] ?? this.skills.get('productivity_workflow')!;
    const auth = evaluateOperationAuthorization(primarySkill.sideEffect, mode);
    const now = Date.now();
    const id = `task_${crypto.randomUUID().slice(0, 8)}`;

    const subtasks: HayaSubtask[] = [
      {
        id: `${id}_s1`,
        title: 'Analyze objective & gather required context',
        domain,
        skillId: primarySkill.skillId,
        dependsOn: [],
        sideEffect: 'read_only',
        idempotent: true,
        requiresApproval: false,
        state: 'planning'
      },
      {
        id: `${id}_s2`,
        title: `Execute ${primarySkill.name} workflow`,
        domain,
        skillId: primarySkill.skillId,
        dependsOn: [`${id}_s1`],
        sideEffect: primarySkill.sideEffect,
        idempotent: primarySkill.sideEffect === 'read_only' || primarySkill.sideEffect === 'reversible_local',
        requiresApproval: auth.requiresUserApproval,
        state: auth.requiresUserApproval ? 'awaiting_approval' : 'planning'
      },
      {
        id: `${id}_s3`,
        title: 'Verify observable outcome & cite evidence',
        domain: 'research',
        skillId: 'research_intel',
        dependsOn: [`${id}_s2`],
        sideEffect: 'read_only',
        idempotent: true,
        requiresApproval: false,
        state: 'planning'
      }
    ];

    const task: HayaTask = {
      id,
      objective,
      domain,
      mode,
      selectedSkills: Array.from(new Set(subtasks.map((s) => s.skillId))),
      subtasks,
      state: auth.requiresUserApproval ? 'awaiting_approval' : 'planning',
      progressPct: 0,
      evidence: [],
      requiresApproval: auth.requiresUserApproval,
      cancelled: false,
      createdAt: now,
      updatedAt: now
    };
    this.tasks.set(id, task);
    this.save();
    return task;
  }

  public getTask(taskId: string): HayaTask | undefined {
    return this.tasks.get(taskId);
  }

  public listTasks(): HayaTask[] {
    return Array.from(this.tasks.values());
  }

  public markSubtaskAttempted(taskId: string, subtaskId: string, idempotent = false): void {
    const task = this.tasks.get(taskId);
    if (!task) throw new Error(`Task not found: ${taskId}`);
    const sub = task.subtasks.find((s) => s.id === subtaskId);
    if (!sub) throw new Error(`Subtask not found: ${subtaskId}`);
    sub.idempotent = idempotent;
    sub.attemptedAt = Date.now();
    task.updatedAt = Date.now();
    this.save();
  }

  public recoverTask(taskId: string): {
    task: HayaTask;
    resumableSubtaskIds: string[];
    blockedSubtaskIds: string[];
  } {
    const task = this.tasks.get(taskId);
    if (!task) throw new Error(`Task not found: ${taskId}`);
    const resumableSubtaskIds: string[] = [];
    const blockedSubtaskIds: string[] = [];

    for (const s of task.subtasks) {
      if (s.state === 'completed') continue;
      const decision = canResumeSubtaskAfterInterruption(s);
      if (decision.safeToAutoResume) {
        resumableSubtaskIds.push(s.id);
      } else {
        blockedSubtaskIds.push(s.id);
        if (s.attemptedAt && !s.idempotent) {
          s.state = 'recovery_required';
        }
      }
    }

    task.state = blockedSubtaskIds.length > 0 ? 'recovery_required' : 'paused';
    task.updatedAt = Date.now();
    this.save();
    return { task, resumableSubtaskIds, blockedSubtaskIds };
  }
}
