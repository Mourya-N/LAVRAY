import type { LiveFieldType } from './live-dom-inspector';

export interface FrameworkFillVerification {
  found: boolean;
  blocked: boolean;
  domValue: string | null;
  checked: boolean | null;
  selectedText: string | null;
  validationMessage: string | null;
  survivedAfterBlur: boolean;
}

/**
 * Generates a safe, framework-compatible DOM interaction script for Electron WebContentsView.
 * Uses native HTMLInputElement/HTMLTextAreaElement value setters so React/Vue controlled state
 * updates properly, then dispatches input/change/blur and reads back surviving state.
 * Never sets password or file inputs, and never clicks submit controls.
 */
export function buildFrameworkFillScript(
  stableId: string,
  value: string,
  fieldType: LiveFieldType
): string {
  const safeId = JSON.stringify(stableId);
  const safeVal = JSON.stringify(value);
  const safeType = JSON.stringify(fieldType);
  return `(() => {
    const id = ${safeId};
    const val = ${safeVal};
    const expectedType = ${safeType};
    const el = document.querySelector('[name="' + CSS.escape(id) + '"]') || document.getElementById(id);
    if (!el) return { found: false, blocked: false, domValue: null, checked: null, selectedText: null, validationMessage: null, survivedAfterBlur: false };
    const rawType = (el.getAttribute('type') || '').toLowerCase();
    if (rawType === 'password' || rawType === 'file' || rawType === 'hidden' || rawType === 'submit') {
      return { found: true, blocked: true, domValue: null, checked: null, selectedText: null, validationMessage: 'Blocked sensitive/file/submit control', survivedAfterBlur: false };
    }
    if (el.disabled || el.readOnly) {
      return { found: true, blocked: true, domValue: null, checked: null, selectedText: null, validationMessage: 'Control disabled or readOnly', survivedAfterBlur: false };
    }
    el.focus();
    if (expectedType === 'checkbox' || expectedType === 'radio') {
      const targetChecked = /^(true|1|yes|checked)$/i.test(String(val));
      if (Boolean(el.checked) !== targetChecked) el.click();
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.blur(); el.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      return {
        found: true,
        blocked: false,
        domValue: String(el.value || ''),
        checked: Boolean(el.checked),
        selectedText: null,
        validationMessage: el.validationMessage || null,
        survivedAfterBlur: Boolean(el.checked) === targetChecked
      };
    }
    if (expectedType === 'select' && el.tagName.toLowerCase() === 'select') {
      const opt = Array.from(el.options).find((o) => o.value === val || o.text.trim().toLowerCase() === val.toLowerCase());
      if (!opt) {
        return { found: true, blocked: false, domValue: el.value, checked: null, selectedText: el.selectedOptions?.[0]?.text || null, validationMessage: 'Option not found', survivedAfterBlur: false };
      }
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      if (setter) setter.call(el, opt.value); else el.value = opt.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.blur(); el.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      const sel = el.selectedOptions?.[0]?.text?.trim() || null;
      return {
        found: true,
        blocked: false,
        domValue: el.value,
        checked: null,
        selectedText: sel,
        validationMessage: el.validationMessage || null,
        survivedAfterBlur: el.value === opt.value
      };
    }
    const proto = el.tagName.toLowerCase() === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, val); else el.value = val;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.blur(); el.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
    const afterVal = String(el.value || '');
    return {
      found: true,
      blocked: false,
      domValue: afterVal,
      checked: null,
      selectedText: null,
      validationMessage: el.validationMessage || null,
      survivedAfterBlur: afterVal === val
    };
  })()`;
}
