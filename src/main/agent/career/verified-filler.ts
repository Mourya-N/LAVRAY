import type { RenderedDomSnapshot, RenderedFormField } from './live-dom-inspector';
import type { SafeFillPlan } from './readiness-engine';

export type FieldFillOutcomeStatus =
  | 'verified'
  | 'mismatch'
  | 'rejected'
  | 'skipped_sensitive'
  | 'skipped_stale'
  | 'uncertain';

export interface FieldFillResult {
  fieldKey: string;
  label: string;
  intendedValue: string | null;
  observedValue: string | null;
  status: FieldFillOutcomeStatus;
  reason?: string;
}

export interface VerifiedFillReport {
  results: FieldFillResult[];
  verifiedCount: number;
  mismatchCount: number;
  skippedCount: number;
  autoClickSubmitAllowed: false;
}

export interface FieldIoAdapter {
  write: (field: RenderedFormField, value: string) => Promise<{ accepted: boolean; error?: string }>;
  readBack: (field: RenderedFormField) => Promise<string | null>;
}

/**
 * Fills ONLY fields approved by SafeFillPlan and verifies every write by reading back the live value.
 * Never auto-fills legal/sensitive fields and never clicks final submission buttons.
 */
export async function executeVerifiedFormFill(
  plan: SafeFillPlan,
  snapshot: RenderedDomSnapshot,
  io: FieldIoAdapter,
  signal?: AbortSignal
): Promise<VerifiedFillReport> {
  const fieldMap = new Map(snapshot.fields.map((f) => [f.stableId, f]));
  const results: FieldFillResult[] = [];

  for (const skipped of plan.leaveUntouched) {
    results.push({
      fieldKey: skipped.fieldKey,
      label: skipped.label,
      intendedValue: null,
      observedValue: null,
      status: 'skipped_sensitive',
      reason: skipped.reason
    });
  }

  for (const target of plan.autofill) {
    if (signal?.aborted) {
      results.push({
        fieldKey: target.fieldKey,
        label: target.label,
        intendedValue: target.value,
        observedValue: null,
        status: 'uncertain',
        reason: 'Cancelled before write.'
      });
      continue;
    }
    const field = fieldMap.get(target.fieldKey);
    if (!field || !field.visible || field.disabled || field.readOnly) {
      results.push({
        fieldKey: target.fieldKey,
        label: target.label,
        intendedValue: target.value,
        observedValue: null,
        status: 'skipped_stale',
        reason: 'Field missing, hidden, disabled, or read-only in live DOM.'
      });
      continue;
    }
    if (field.isLegalOrSensitive) {
      results.push({
        fieldKey: target.fieldKey,
        label: target.label,
        intendedValue: target.value,
        observedValue: null,
        status: 'skipped_sensitive',
        reason: 'Legal or sensitive field blocked from automated filling.'
      });
      continue;
    }

    const writeRes = await io.write(field, target.value);
    if (!writeRes.accepted) {
      results.push({
        fieldKey: target.fieldKey,
        label: target.label,
        intendedValue: target.value,
        observedValue: null,
        status: 'rejected',
        reason: writeRes.error ?? 'Write rejected by form control.'
      });
      continue;
    }

    const observed = await io.readBack(field);
    const normIntended = target.value.trim().toLowerCase();
    const normObserved = (observed ?? '').trim().toLowerCase();
    if (normObserved === normIntended) {
      results.push({
        fieldKey: target.fieldKey,
        label: target.label,
        intendedValue: target.value,
        observedValue: observed,
        status: 'verified'
      });
    } else {
      results.push({
        fieldKey: target.fieldKey,
        label: target.label,
        intendedValue: target.value,
        observedValue: observed,
        status: 'mismatch',
        reason: `Expected "${target.value}" but observed "${observed ?? ''}".`
      });
    }
  }

  return {
    results,
    verifiedCount: results.filter((r) => r.status === 'verified').length,
    mismatchCount: results.filter((r) => r.status === 'mismatch' || r.status === 'rejected').length,
    skippedCount: results.filter((r) => r.status === 'skipped_sensitive' || r.status === 'skipped_stale').length,
    autoClickSubmitAllowed: false
  };
}

export function canResumeFromPersistedSnapshot(
  persistedUrl: string,
  persistedFieldCount: number,
  current: RenderedDomSnapshot
): { safe: boolean; reason?: string } {
  if (current.authChallenge) {
    return { safe: false, reason: `Blocked by ${current.authChallenge}; handoff required.` };
  }
  if (persistedUrl !== current.url) {
    return { safe: false, reason: 'URL changed since persisted snapshot; reinspection required.' };
  }
  if (persistedFieldCount !== current.fields.length) {
    return { safe: false, reason: 'Form field count changed since persisted snapshot; reinspection required.' };
  }
  return { safe: true };
}
