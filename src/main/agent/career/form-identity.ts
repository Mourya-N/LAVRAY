import crypto from 'node:crypto';
import type { AtsPlatform } from './ats-adapters';
import type { RenderedDomSnapshot } from './live-dom-inspector';

export interface CanonicalFormIdentity {
  formHash: string;
  atsPlatform: AtsPlatform;
  url: string;
  fieldCount: number;
  requiredKeys: string[];
  duplicateIds: string[];
}

export function computeCanonicalFormIdentity(
  snapshot: RenderedDomSnapshot,
  atsPlatform: AtsPlatform
): CanonicalFormIdentity {
  const seen = new Set<string>();
  const duplicateIds: string[] = [];
  for (const f of snapshot.fields) {
    if (seen.has(f.stableId)) duplicateIds.push(f.stableId);
    seen.add(f.stableId);
  }

  const canonicalFields = snapshot.fields
    .map((f) => ({
      id: f.stableId,
      label: f.label.trim().toLowerCase(),
      type: f.fieldType,
      required: f.required,
      disabled: f.disabled,
      readOnly: f.readOnly,
      visible: f.visible,
      options: [...f.options].sort(),
      isLegal: f.isLegalOrSensitive
    }))
    .sort((a, b) => `${a.id}:${a.label}:${a.type}`.localeCompare(`${b.id}:${b.label}:${b.type}`));

  const payload = JSON.stringify({
    url: snapshot.url,
    atsPlatform,
    stepLabel: snapshot.stepLabel ?? '',
    fields: canonicalFields
  });

  const formHash = crypto.createHash('sha256').update(payload).digest('hex');
  return {
    formHash,
    atsPlatform,
    url: snapshot.url,
    fieldCount: snapshot.fields.length,
    requiredKeys: snapshot.fields.filter((f) => f.required).map((f) => f.stableId).sort(),
    duplicateIds
  };
}

export function isFormIdentityUnchanged(
  previousHash: string,
  current: RenderedDomSnapshot,
  atsPlatform: AtsPlatform
): boolean {
  return previousHash === computeCanonicalFormIdentity(current, atsPlatform).formHash;
}
