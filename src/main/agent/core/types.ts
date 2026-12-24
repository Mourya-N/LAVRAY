import type { AgentMode } from '@shared/types';

export type TaskDomain =
  | 'browser'
  | 'research'
  | 'developer'
  | 'document'
  | 'career'
  | 'productivity'
  | 'general';

export type SideEffectClass =
  | 'read_only'
  | 'reversible_local'
  | 'external_reversible'
  | 'external_consequential'
  | 'irreversible_high_impact';

export type TaskState =
  | 'planning'
  | 'running'
  | 'awaiting_approval'
  | 'awaiting_user_input'
  | 'paused'
  | 'completed'
  | 'partially_completed'
  | 'failed'
  | 'cancelled'
  | 'recovery_required';

export interface ToolCapabilityMeta {
  toolId: string;
  description: string;
  domain: TaskDomain;
  sideEffect: SideEffectClass;
  idempotent: boolean;
  timeoutMs: number;
  maxRetries: number;
  supportsCancellation: boolean;
  available: boolean;
}

export interface HayaSkill {
  skillId: string;
  name: string;
  description: string;
  domain: TaskDomain;
  requiredTools: string[];
  sideEffect: SideEffectClass;
  version: string;
  available: boolean;
}

export interface TaskEvidenceRecord {
  id: string;
  source: string;
  summary: string;
  verified: boolean;
  recordedAt: number;
}

export interface HayaSubtask {
  id: string;
  title: string;
  domain: TaskDomain;
  skillId: string;
  dependsOn: string[];
  sideEffect: SideEffectClass;
  idempotent: boolean;
  requiresApproval: boolean;
  state: TaskState;
  outputSummary?: string;
  error?: string;
  attemptedAt?: number;
  completedAt?: number;
}

export interface HayaTask {
  id: string;
  objective: string;
  domain: TaskDomain;
  mode: AgentMode;
  selectedSkills: string[];
  subtasks: HayaSubtask[];
  state: TaskState;
  progressPct: number;
  evidence: TaskEvidenceRecord[];
  requiresApproval: boolean;
  cancelled: boolean;
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
}
