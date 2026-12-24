import type { TaskDomain } from './types';

export type VerificationStatus =
  | 'planned'
  | 'authorized'
  | 'attempted'
  | 'executed'
  | 'verified'
  | 'partially_verified'
  | 'failed'
  | 'outcome_unknown';

export interface OperationVerificationResult {
  status: VerificationStatus;
  domain: TaskDomain;
  evidenceSummary: string;
  verifiedAt: number;
}

/**
 * Standardized verification layer.
 * A model claiming success in prose is NEVER accepted as proof of execution.
 */
export function verifyOperationOutcome(params: {
  domain: TaskDomain;
  executed: boolean;
  observableEvidence?: Record<string, unknown>;
  timedOutAfterSideEffect?: boolean;
  error?: string;
}): OperationVerificationResult {
  const now = Date.now();
  if (params.timedOutAfterSideEffect) {
    return {
      status: 'outcome_unknown',
      domain: params.domain,
      evidenceSummary: 'Operation timed out after dispatch; inspect destination state before retrying.',
      verifiedAt: now
    };
  }
  if (!params.executed || params.error) {
    return {
      status: 'failed',
      domain: params.domain,
      evidenceSummary: params.error ?? 'Operation did not execute.',
      verifiedAt: now
    };
  }
  const ev = params.observableEvidence ?? {};
  const hasEvidenceKeys = Object.keys(ev).length > 0;
  if (!hasEvidenceKeys) {
    return {
      status: 'executed',
      domain: params.domain,
      evidenceSummary: 'Executed without observable post-action verification evidence.',
      verifiedAt: now
    };
  }
  if (ev.verified === true) {
    return {
      status: 'verified',
      domain: params.domain,
      evidenceSummary: String(ev.summary ?? `Observable state verified for domain ${params.domain}.`),
      verifiedAt: now
    };
  }
  if (ev.partial === true) {
    return {
      status: 'partially_verified',
      domain: params.domain,
      evidenceSummary: String(ev.summary ?? 'Partial evidence verified; remaining checks incomplete.'),
      verifiedAt: now
    };
  }
  return {
    status: 'executed',
    domain: params.domain,
    evidenceSummary: String(ev.summary ?? 'Executed; verification check returned unconfirmed.'),
    verifiedAt: now
  };
}
