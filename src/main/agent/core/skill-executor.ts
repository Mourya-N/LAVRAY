import type { AgentMode } from '@shared/types';
import type { HayaMemoryStore } from './memory-store';
import { classifyTaskDomain } from './task-engine';
import type { HayaSkillRegistry } from './skill-registry';
import type { HayaToolOrchestrator } from './tool-orchestrator';
import type { TaskDomain } from './types';

export interface DynamicPlanStep {
  id: string;
  title: string;
  domain: TaskDomain;
  skillId: string;
  dependsOn: string[];
  parallelizable: boolean;
  requiresApproval: boolean;
}

export interface DynamicExecutionPlan {
  objective: string;
  primaryDomain: TaskDomain;
  memoryContextKeys: string[];
  steps: DynamicPlanStep[];
}

export type SkillHandler = (
  input: Record<string, unknown>,
  ctx: { orchestrator: HayaToolOrchestrator; mode: AgentMode; signal?: AbortSignal }
) => Promise<{ ok: boolean; summary: string; data?: unknown; verified: boolean }>;

export class HayaSkillExecutor {
  private handlers = new Map<string, SkillHandler>();

  constructor(
    private readonly registry: HayaSkillRegistry,
    private readonly orchestrator: HayaToolOrchestrator
  ) {}

  public registerHandler(skillId: string, handler: SkillHandler): void {
    if (!this.registry.get(skillId)) {
      throw new Error(`Cannot register handler for unknown skill: ${skillId}`);
    }
    this.handlers.set(skillId, handler);
  }

  public hasHandler(skillId: string): boolean {
    return this.handlers.has(skillId);
  }

  public listExecutableSkillIds(): string[] {
    return Array.from(this.handlers.keys());
  }

  public async executeSkill(
    skillId: string,
    input: Record<string, unknown>,
    mode: AgentMode,
    signal?: AbortSignal
  ): Promise<{ ok: boolean; summary: string; data?: unknown; verified: boolean }> {
    const handler = this.handlers.get(skillId);
    if (!handler) {
      return { ok: false, summary: `Skill "${skillId}" has no live execution handler registered.`, verified: false };
    }
    if (signal?.aborted) {
      return { ok: false, summary: `Skill "${skillId}" cancelled before execution.`, verified: false };
    }
    return handler(input, { orchestrator: this.orchestrator, mode, signal });
  }
}

/**
 * Generates a dynamic dependency-tracked plan from natural-language objective clauses
 * and scoped memory context (not hardcoded to a single example).
 */
export function buildDynamicTaskPlan(
  objective: string,
  mode: AgentMode,
  memory?: HayaMemoryStore,
  taskId?: string
): DynamicExecutionPlan {
  const primaryDomain = classifyTaskDomain(objective);
  const memoryContextKeys: string[] = [];
  if (memory && taskId) {
    for (const m of memory.listForTask(taskId)) {
      memoryContextKeys.push(`${m.scope}:${m.key}`);
    }
  }

  const clauses = objective
    .split(/\s*(?:,|;|\band\s+then\b|\bthen\b|\band\b)\s*/i)
    .map((c) => c.trim())
    .filter((c) => c.length >= 6);

  const steps: DynamicPlanStep[] = [
    {
      id: 'step_1',
      title: `Understand objective & scope context (${primaryDomain})`,
      domain: primaryDomain,
      skillId: 'productivity_workflow',
      dependsOn: [],
      parallelizable: false,
      requiresApproval: false
    }
  ];

  const actionClauses = clauses.length > 0 ? clauses.slice(0, 6) : [objective];
  let prevId = 'step_1';
  actionClauses.forEach((clause, idx) => {
    const d = classifyTaskDomain(clause) === 'general' ? primaryDomain : classifyTaskDomain(clause);
    const skillId =
      d === 'browser'
        ? 'browser_web'
        : d === 'research'
          ? 'research_intel'
          : d === 'developer'
            ? 'developer_assist'
            : d === 'document'
              ? 'document_file'
              : d === 'career'
                ? 'career_agent'
                : 'productivity_workflow';
    const id = `step_${idx + 2}`;
    steps.push({
      id,
      title: clause,
      domain: d,
      skillId,
      dependsOn: [prevId],
      parallelizable: d === 'research' || d === 'document',
      requiresApproval: skillId === 'career_agent' && mode !== 'ask'
    });
    prevId = id;
  });

  steps.push({
    id: `step_${steps.length + 1}`,
    title: 'Verify observable outputs & produce grounded summary',
    domain: 'research',
    skillId: 'research_intel',
    dependsOn: [prevId],
    parallelizable: false,
    requiresApproval: false
  });

  return { objective, primaryDomain, memoryContextKeys, steps };
}
