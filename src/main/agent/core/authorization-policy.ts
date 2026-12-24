import type { AgentMode } from '@shared/types';
import type { HayaSubtask, SideEffectClass } from './types';

export interface AuthorizationDecision {
  permitted: boolean;
  requiresUserApproval: boolean;
  reason: string;
}

/**
 * Centralized deterministic authorization policy.
 * Mode names are NEVER treated as blanket authorization tokens for consequential/irreversible actions.
 */
export function evaluateOperationAuthorization(
  sideEffect: SideEffectClass,
  mode: AgentMode
): AuthorizationDecision {
  if (sideEffect === 'irreversible_high_impact') {
    return {
      permitted: true,
      requiresUserApproval: true,
      reason: 'Irreversible/high-impact operation always requires explicit per-action user approval.'
    };
  }
  if (sideEffect === 'external_consequential') {
    return {
      permitted: mode !== 'ask',
      requiresUserApproval: true,
      reason: mode === 'ask'
        ? 'External consequential actions are blocked in ASK mode.'
        : 'External consequential action requires explicit user confirmation.'
    };
  }
  if (sideEffect === 'external_reversible') {
    return {
      permitted: mode !== 'ask',
      requiresUserApproval: mode === 'assist',
      reason: mode === 'ask'
        ? 'External actions are blocked in ASK mode.'
        : mode === 'assist'
          ? 'ASSIST mode asks before external mutations.'
          : 'Permitted within AGENT/TAKEOVER runtime policy.'
    };
  }
  if (sideEffect === 'reversible_local') {
    return {
      permitted: true,
      requiresUserApproval: false,
      reason: 'Reversible local operation permitted.'
    };
  }
  return {
    permitted: true,
    requiresUserApproval: false,
    reason: 'Read-only operation permitted.'
  };
}

export function canResumeSubtaskAfterInterruption(subtask: HayaSubtask): {
  safeToAutoResume: boolean;
  reason: string;
} {
  if (subtask.state === 'completed') {
    return { safeToAutoResume: false, reason: 'Already completed; preserve verified result.' };
  }
  if (subtask.attemptedAt && !subtask.idempotent) {
    return {
      safeToAutoResume: false,
      reason: 'Non-idempotent subtask was already attempted; inspect destination or ask user before repeating.'
    };
  }
  if (subtask.requiresApproval) {
    return {
      safeToAutoResume: false,
      reason: 'Requires explicit user approval before executing.'
    };
  }
  return { safeToAutoResume: true, reason: 'Safe idempotent subtask eligible for recovery resume.' };
}
