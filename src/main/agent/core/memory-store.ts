import crypto from 'node:crypto';

export type MemoryScope =
  | 'user_preference'
  | 'stable_profile'
  | 'active_task'
  | 'completed_summary'
  | 'skill_context'
  | 'temporary_context'
  | 'evidence';

export interface MemoryEntry {
  id: string;
  scope: MemoryScope;
  key: string;
  value: string;
  taskId?: string;
  provenance: string;
  updatedAt: number;
}

/**
 * General-purpose scoped persistent memory store.
 * Isolates task-specific context so private state never leaks across unrelated tasks.
 * Memory is strictly for continuity and is NEVER treated as an authorization mechanism.
 */
export class HayaMemoryStore {
  private entries = new Map<string, MemoryEntry>();

  private compositeKey(scope: MemoryScope, key: string, taskId?: string): string {
    return `${scope}:${taskId ?? 'global'}:${key}`;
  }

  public set(input: {
    scope: MemoryScope;
    key: string;
    value: string;
    taskId?: string;
    provenance: string;
  }): { entry: MemoryEntry; conflictDetected: boolean; previousValue?: string } {
    const ck = this.compositeKey(input.scope, input.key, input.taskId);
    const existing = this.entries.get(ck);
    const conflictDetected = Boolean(existing && existing.value !== input.value);
    const entry: MemoryEntry = {
      id: existing?.id ?? `mem_${crypto.randomUUID().slice(0, 8)}`,
      scope: input.scope,
      key: input.key,
      value: input.value,
      ...(input.taskId ? { taskId: input.taskId } : {}),
      provenance: input.provenance,
      updatedAt: Date.now()
    };
    this.entries.set(ck, entry);
    return { entry, conflictDetected, ...(existing ? { previousValue: existing.value } : {}) };
  }

  public get(scope: MemoryScope, key: string, taskId?: string): MemoryEntry | undefined {
    return this.entries.get(this.compositeKey(scope, key, taskId));
  }

  public listForTask(taskId: string): MemoryEntry[] {
    return Array.from(this.entries.values()).filter((e) => e.taskId === taskId);
  }

  public delete(scope: MemoryScope, key: string, taskId?: string): boolean {
    return this.entries.delete(this.compositeKey(scope, key, taskId));
  }

  public clearTemporary(): number {
    let removed = 0;
    for (const [k, v] of this.entries.entries()) {
      if (v.scope === 'temporary_context') {
        this.entries.delete(k);
        removed++;
      }
    }
    return removed;
  }
}
