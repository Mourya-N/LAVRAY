export type LiveFieldType =
  | 'text'
  | 'email'
  | 'tel'
  | 'number'
  | 'url'
  | 'textarea'
  | 'select'
  | 'multi-select'
  | 'radio'
  | 'checkbox'
  | 'file'
  | 'combobox'
  | 'date';

export interface RenderedFormField {
  stableId: string;
  label: string;
  accessibleName: string;
  placeholder: string;
  fieldType: LiveFieldType;
  required: boolean;
  currentValue: string | null;
  options: string[];
  selectedOptions: string[];
  validationMessage: string | null;
  helpText: string | null;
  visible: boolean;
  disabled: boolean;
  readOnly: boolean;
  isLegalOrSensitive: boolean;
  acceptsFileTypes?: string[];
}

export interface RenderedDomSnapshot {
  url: string;
  title: string;
  readyState: 'loading' | 'interactive' | 'complete';
  hydrated: boolean;
  fields: RenderedFormField[];
  stepLabel: string | null;
  authChallenge: 'captcha' | 'mfa' | 'login_required' | null;
  capturedAt: number;
}

export interface FormSnapshotDiff {
  addedFieldKeys: string[];
  removedFieldKeys: string[];
  labelChangedKeys: string[];
  requiredChangedKeys: string[];
  disabledChangedKeys: string[];
  invalidatedFieldKeys: string[];
  materiallyChanged: boolean;
}

/**
 * Pure, secret-safe in-page DOM extraction script evaluated inside Electron WebContentsView.
 * Never reads password values, hidden fields, cookies, localStorage, or CSRF/session tokens.
 */
export const RENDERED_FORM_INSPECTION_SCRIPT = `(() => {
  const isChallenge = (txt) => {
    const t = (txt || '').toLowerCase();
    if (/\\b(recaptcha|hcaptcha|turnstile|verify you are human|captcha)\\b/.test(t)) return 'captcha';
    if (/\\b(two[- ]factor|2fa|multi[- ]factor|one[- ]time passcode)\\b/.test(t)) return 'mfa';
    if (/\\b(sign in to apply|log in to continue|login required)\\b/.test(t)) return 'login_required';
    return null;
  };
  const labelFor = (el) => {
    if (el.id) {
      const lbl = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (lbl && lbl.textContent) return lbl.textContent.replace(/\\*/g, '').trim();
    }
    const parentLbl = el.closest('label');
    if (parentLbl && parentLbl.textContent) return parentLbl.textContent.replace(/\\*/g, '').trim();
    return (el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name') || el.id || '').trim();
  };
  const nodes = Array.from(document.querySelectorAll('input, select, textarea, [role="combobox"]'));
  const fields = [];
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    const tag = el.tagName.toLowerCase();
    const rawType = (el.getAttribute('type') || '').toLowerCase();
    if (['hidden', 'password', 'submit', 'button', 'reset'].includes(rawType)) continue;
    const role = (el.getAttribute('role') || '').toLowerCase();
    const label = labelFor(el);
    const stableId = el.getAttribute('name') || el.id || ('field_' + i);
    const style = window.getComputedStyle(el);
    const visible = style.display !== 'none' && style.visibility !== 'hidden' && el.offsetParent !== null;
    let fieldType = 'text';
    if (role === 'combobox' || el.getAttribute('aria-haspopup') === 'listbox') fieldType = 'combobox';
    else if (tag === 'textarea') fieldType = 'textarea';
    else if (tag === 'select') fieldType = el.hasAttribute('multiple') ? 'multi-select' : 'select';
    else if (['email', 'tel', 'number', 'url', 'radio', 'checkbox', 'file', 'date'].includes(rawType)) fieldType = rawType;
    const options = tag === 'select' ? Array.from(el.options).map((o) => o.text.trim()).filter(Boolean) : [];
    const selectedOptions = tag === 'select' ? Array.from(el.selectedOptions).map((o) => o.text.trim()).filter(Boolean) : [];
    const isLegal = /\\b(criminal|felony|disability|veteran|declaration|certify|ssn|aadhaar|passport)\\b/i.test(label);
    const safeVal = fieldType === 'file' ? null : (typeof el.value === 'string' && !isLegal ? el.value.slice(0, 200) : null);
    fields.push({
      stableId,
      label,
      accessibleName: (el.getAttribute('aria-label') || label).trim(),
      placeholder: (el.getAttribute('placeholder') || '').trim(),
      fieldType,
      required: Boolean(el.required || el.getAttribute('aria-required') === 'true'),
      currentValue: safeVal,
      options,
      selectedOptions,
      validationMessage: el.validationMessage || null,
      helpText: el.getAttribute('aria-describedby') ? (document.getElementById(el.getAttribute('aria-describedby'))?.textContent?.trim() || null) : null,
      visible,
      disabled: Boolean(el.disabled),
      readOnly: Boolean(el.readOnly),
      isLegalOrSensitive: isLegal,
      acceptsFileTypes: fieldType === 'file' && el.getAttribute('accept') ? el.getAttribute('accept').split(',').map((s) => s.trim()) : undefined
    });
  }
  const bodyText = (document.body?.innerText || '').slice(0, 6000);
  const hydrated = Boolean(document.readyState === 'complete' && (fields.length > 0 || document.querySelector('#__next, #root, [data-reactroot], main form')));
  const stepEl = document.querySelector('[aria-current="step"], .step-indicator');
  return {
    url: location.href,
    title: document.title,
    readyState: document.readyState,
    hydrated,
    fields,
    stepLabel: stepEl?.textContent?.trim() || null,
    authChallenge: isChallenge(bodyText),
    capturedAt: Date.now()
  };
})()`;

export function diffFormSnapshots(prev: RenderedDomSnapshot, next: RenderedDomSnapshot): FormSnapshotDiff {
  const prevMap = new Map(prev.fields.map((f) => [f.stableId, f]));
  const nextMap = new Map(next.fields.map((f) => [f.stableId, f]));

  const addedFieldKeys: string[] = [];
  const removedFieldKeys: string[] = [];
  const labelChangedKeys: string[] = [];
  const requiredChangedKeys: string[] = [];
  const disabledChangedKeys: string[] = [];

  for (const [k, nf] of nextMap) {
    const pf = prevMap.get(k);
    if (!pf) {
      addedFieldKeys.push(k);
      continue;
    }
    if (pf.label !== nf.label) labelChangedKeys.push(k);
    if (pf.required !== nf.required) requiredChangedKeys.push(k);
    if (pf.disabled !== nf.disabled) disabledChangedKeys.push(k);
  }
  for (const k of prevMap.keys()) {
    if (!nextMap.has(k)) removedFieldKeys.push(k);
  }

  const invalidatedFieldKeys = Array.from(
    new Set([...removedFieldKeys, ...labelChangedKeys, ...requiredChangedKeys, ...disabledChangedKeys])
  );
  const materiallyChanged = addedFieldKeys.length > 0 || invalidatedFieldKeys.length > 0;

  return {
    addedFieldKeys,
    removedFieldKeys,
    labelChangedKeys,
    requiredChangedKeys,
    disabledChangedKeys,
    invalidatedFieldKeys,
    materiallyChanged
  };
}

export function classifyStepButton(label: string): 'safe_next' | 'safe_back' | 'possible_submit' | 'ambiguous' {
  const t = label.trim().toLowerCase();
  if (/^(submit|apply|send\s+application|finish|confirm\s+and\s+submit|complete\s+application)\b/.test(t)) {
    return 'possible_submit';
  }
  if (/^(back|previous|prev)\b/.test(t)) return 'safe_back';
  if (/^(next|continue|save\s+&\s+continue|review\s+application)\b/.test(t)) return 'safe_next';
  return 'ambiguous';
}
