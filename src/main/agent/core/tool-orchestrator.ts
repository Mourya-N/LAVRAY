import type { AgentMode } from '@shared/types';
import { evaluateOperationAuthorization } from './authorization-policy';
import { verifyOperationOutcome, type OperationVerificationResult } from './execution-verifier';
import type { SideEffectClass, TaskDomain } from './types';

export type ToolOutcomeCategory =
  | 'tool_unavailable'
  | 'invalid_arguments'
  | 'authorization_denied'
  | 'execution_timeout'
  | 'execution_failed'
  | 'partial_result'
  | 'success'
  | 'executed_verification_failed'
  | 'unknown_external_outcome';

export interface OrchestratedToolSpec {
  toolId: string;
  domain: TaskDomain;
  sideEffect: SideEffectClass;
  idempotent: boolean;
  timeoutMs: number;
  maxRetries: number;
  validateArgs?: (args: Record<string, unknown>) => string | null;
  execute: (args: Record<string, unknown>, signal?: AbortSignal) => Promise<{
    ok: boolean;
    partial?: boolean;
    data?: unknown;
    evidence?: Record<string, unknown>;
    error?: string;
  }>;
}

export interface ToolExecutionReport {
  toolId: string;
  category: ToolOutcomeCategory;
  attempts: number;
  data?: unknown;
  verification: OperationVerificationResult;
  error?: string;
}

export class HayaToolOrchestrator {
  private tools = new Map<string, OrchestratedToolSpec>();

  public register(spec: OrchestratedToolSpec): void {
    this.tools.set(spec.toolId, spec);
  }

  public has(toolId: string): boolean {
    return this.tools.has(toolId);
  }

  public listToolIds(): string[] {
    return Array.from(this.tools.keys());
  }

  public async execute(params: {
    toolId: string;
    args: Record<string, unknown>;
    mode: AgentMode;
    userApproved?: boolean;
    signal?: AbortSignal;
  }): Promise<ToolExecutionReport> {
    const spec = this.tools.get(params.toolId);
    if (!spec) {
      return {
        toolId: params.toolId,
        category: 'tool_unavailable',
        attempts: 0,
        verification: verifyOperationOutcome({ domain: 'general', executed: false, error: `Tool unavailable: ${params.toolId}` }),
        error: `Tool unavailable: ${params.toolId}`
      };
    }

    if (!params.args || typeof params.args !== 'object' || Array.isArray(params.args)) {
      return {
        toolId: params.toolId,
        category: 'invalid_arguments',
        attempts: 0,
        verification: verifyOperationOutcome({ domain: spec.domain, executed: false, error: 'Arguments must be an object.' }),
        error: 'Arguments must be an object.'
      };
    }

    const argErr = spec.validateArgs?.(params.args);
    if (argErr) {
      return {
        toolId: params.toolId,
        category: 'invalid_arguments',
        attempts: 0,
        verification: verifyOperationOutcome({ domain: spec.domain, executed: false, error: argErr }),
        error: argErr
      };
    }

    const auth = evaluateOperationAuthorization(spec.sideEffect, params.mode);
    if (!auth.permitted || (auth.requiresUserApproval && !params.userApproved)) {
      return {
        toolId: params.toolId,
        category: 'authorization_denied',
        attempts: 0,
        verification: verifyOperationOutcome({ domain: spec.domain, executed: false, error: auth.reason }),
        error: auth.reason
      };
    }

    const maxAttempts = spec.idempotent ? Math.max(1, 1 + spec.maxRetries) : 1;
    let attempts = 0;
    let lastError = 'Unknown execution failure';

    while (attempts < maxAttempts) {
      if (params.signal?.aborted) {
        return {
          toolId: params.toolId,
          category: 'execution_failed',
          attempts,
          verification: verifyOperationOutcome({ domain: spec.domain, executed: false, error: 'Cancelled by AbortSignal.' }),
          error: 'Cancelled by AbortSignal.'
        };
      }
      attempts++;
      try {
        const res = await Promise.race([
          spec.execute(params.args, params.signal),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error('TIMEOUT')), spec.timeoutMs))
        ]);
        if (!res.ok) {
          lastError = res.error ?? 'Tool returned ok=false';
          if (!spec.idempotent) break;
          continue;
        }
        const verification = verifyOperationOutcome({
          domain: spec.domain,
          executed: true,
          observableEvidence: res.evidence
        });
        if (res.partial) {
          return { toolId: params.toolId, category: 'partial_result', attempts, data: res.data, verification };
        }
        if (res.evidence && res.evidence.verified === false) {
          return { toolId: params.toolId, category: 'executed_verification_failed', attempts, data: res.data, verification };
        }
        return { toolId: params.toolId, category: 'success', attempts, data: res.data, verification };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastError = msg;
        if (msg === 'TIMEOUT') {
          if (!spec.idempotent) {
            return {
              toolId: params.toolId,
              category: 'unknown_external_outcome',
              attempts,
              verification: verifyOperationOutcome({ domain: spec.domain, executed: false, timedOutAfterSideEffect: true }),
              error: 'Timed out after dispatching non-idempotent operation.'
            };
          }
          if (attempts >= maxAttempts) {
            return {
              toolId: params.toolId,
              category: 'execution_timeout',
              attempts,
              verification: verifyOperationOutcome({ domain: spec.domain, executed: false, error: 'Execution timeout.' }),
              error: 'Execution timeout.'
            };
          }
        }
      }
    }

    return {
      toolId: params.toolId,
      category: 'execution_failed',
      attempts,
      verification: verifyOperationOutcome({ domain: spec.domain, executed: false, error: lastError }),
      error: lastError
    };
  }

  public async executeBatch(
    requests: Array<{ toolId: string; args: Record<string, unknown>; mode: AgentMode; userApproved?: boolean }>,
    maxConcurrency = 2
  ): Promise<ToolExecutionReport[]> {
    const out: ToolExecutionReport[] = [];
    for (let i = 0; i < requests.length; i += Math.max(1, maxConcurrency)) {
      const slice = requests.slice(i, i + Math.max(1, maxConcurrency));
      out.push(...(await Promise.all(slice.map((r) => this.execute(r)))));
    }
    return out;
  }
}
