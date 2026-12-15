import type { WebContents } from 'electron';
import type { CDPManager } from './cdp-manager';

export interface ResolvedElementCheck {
  exists: boolean;
  visible: boolean;
  interactable: boolean;
  coveredByOverlay: boolean;
  overlayDescription?: string;
  tag?: string;
  text?: string;
  role?: string;
  center?: { x: number; y: number };
  boundingBox?: { x: number; y: number; width: number; height: number };
  isSensitiveField?: boolean;
  isSensitiveAction?: boolean;
  ambiguous?: boolean;
  matchCount?: number;
  candidates?: Array<{ tag: string; role: string; text: string; selectorHint: string }>;
  confidence?: number;
  reason?: string;
}

export class ElementResolver {
  constructor(private readonly cdp: CDPManager) {}

  public async resolveAtPoint(
    tabId: string,
    webContents: WebContents,
    x: number,
    y: number
  ): Promise<ResolvedElementCheck> {
    const expr = `(() => {
      let el = document.elementFromPoint(${Number(x)}, ${Number(y)});
      while (el && el.shadowRoot && typeof el.shadowRoot.elementFromPoint === 'function') {
        const inner = el.shadowRoot.elementFromPoint(${Number(x)}, ${Number(y)});
        if (!inner || inner === el) break;
        el = inner;
      }
      if (!el) {
        return { exists: false, visible: false, interactable: false, coveredByOverlay: false, confidence: 0, reason: 'No DOM element at visual coordinates' };
      }
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      const visible = rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
      const disabled = Boolean(el.disabled) || el.getAttribute('aria-disabled') === 'true';
      const labelText = (el.innerText || el.textContent || el.getAttribute('aria-label') || el.value || '').trim();
      const inputType = (el.getAttribute('type') || '').toLowerCase();
      const isSensitiveField = inputType === 'password' || /card|cvv|cvc|ssn|secret|token/i.test((el.name || '') + ' ' + (el.id || ''));
      const isSensitiveAction = (el.tagName === 'BUTTON' && el.type === 'submit') || /submit|checkout|pay|purchase|buy now|place order|delete|remove|send|confirm/i.test(labelText);
      return {
        exists: true,
        visible,
        interactable: visible && !disabled,
        coveredByOverlay: false,
        tag: el.tagName.toLowerCase(),
        role: el.getAttribute('role') || el.tagName.toLowerCase(),
        text: labelText.slice(0, 200),
        center: { x: Math.round(${Number(x)}), y: Math.round(${Number(y)}) },
        boundingBox: { x: Math.round(rect.left), y: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) },
        isSensitiveField,
        isSensitiveAction,
        confidence: visible && !disabled ? 0.85 : 0.3
      };
    })()`;
    return this.cdp.evaluateInternal<ResolvedElementCheck>(tabId, webContents, expr);
  }

  public async resolveTarget(
    tabId: string,
    webContents: WebContents,
    target: { lavrayId?: string; selector?: string; text?: string; role?: string; query?: string }
  ): Promise<ResolvedElementCheck> {
    const payload = JSON.stringify(target);
    const expr = `(() => {
      const target = ${payload};
      const collectDeep = (root, predicate, limit = 30) => {
        const matches = [];
        const stack = [root];
        while (stack.length > 0 && matches.length < limit) {
          const cur = stack.shift();
          if (!cur) continue;
          const all = cur.querySelectorAll ? cur.querySelectorAll('*') : [];
          for (const el of all) {
            if (predicate(el)) {
              matches.push(el);
              if (matches.length >= limit) break;
            }
            if (el.shadowRoot) stack.push(el.shadowRoot);
            if (el.tagName === 'IFRAME') {
              try {
                if (el.contentDocument) stack.push(el.contentDocument);
              } catch (_) {}
            }
          }
        }
        return matches;
      };
      const findDeep = (root, predicate) => collectDeep(root, predicate, 1)[0] || null;
      const getAccessibleLabel = (n) => {
        const labelledBy = n.getAttribute && n.getAttribute('aria-labelledby');
        let labelledText = '';
        if (labelledBy) {
          labelledText = labelledBy.split(/\\s+/).map((id) => {
            const ref = (n.ownerDocument || document).getElementById(id);
            return ref ? (ref.innerText || ref.textContent || '') : '';
          }).join(' ').trim();
        }
        return (
          labelledText ||
          (n.getAttribute && n.getAttribute('aria-label')) ||
          n.innerText ||
          n.textContent ||
          (n.getAttribute && n.getAttribute('title')) ||
          (n.getAttribute && n.getAttribute('placeholder')) ||
          n.value ||
          ''
        ).trim();
      };
      const isInteractiveEl = (n) => {
        const tag = n.tagName;
        if (['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL', 'SUMMARY'].includes(tag)) return true;
        const role = (n.getAttribute && (n.getAttribute('role') || '').toLowerCase()) || '';
        if (['button', 'link', 'menuitem', 'tab', 'checkbox', 'switch', 'option', 'radio', 'combobox', 'textbox'].includes(role)) return true;
        return n.hasAttribute && n.hasAttribute('tabindex') && n.getAttribute('tabindex') !== '-1';
      };
      const isVisibleEl = (n) => {
        const r = n.getBoundingClientRect();
        const st = window.getComputedStyle(n);
        return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none' && parseFloat(st.opacity || '1') > 0;
      };
      const makeHint = (n) => {
        if (n.id) return '#' + n.id;
        const testId = n.getAttribute && n.getAttribute('data-testid');
        if (testId) return '[data-testid="' + testId + '"]';
        const role = (n.getAttribute && n.getAttribute('role')) || n.tagName.toLowerCase();
        return n.tagName.toLowerCase() + '[role="' + role + '"]';
      };

      let el = null;
      const effectiveSelector = target.selector || (target.query && /^[#.\\[]/.test(target.query.trim()) ? target.query.trim() : undefined);
      const effectiveText = target.text || (target.query && !/^[#.\\[]/.test(target.query.trim()) ? target.query.trim() : undefined);

      if (target.lavrayId) {
        el = findDeep(document, (n) => n.getAttribute && n.getAttribute('data-lavray-id') === target.lavrayId);
      }
      if (!el && effectiveSelector) {
        try {
          el = document.querySelector(effectiveSelector);
        } catch (_) {}
        if (!el) {
          el = findDeep(document, (n) => {
            try { return n.matches && n.matches(effectiveSelector); } catch (_) { return false; }
          });
        }
      }
      if (!el && (effectiveText || target.role)) {
        const needle = (effectiveText || '').trim().toLowerCase();
        const roleNeedle = (target.role || '').trim().toLowerCase();
        const rawMatches = collectDeep(document, (n) => {
          if (!isInteractiveEl(n)) return false;
          const elRole = ((n.getAttribute && n.getAttribute('role')) || n.tagName).toLowerCase();
          if (roleNeedle && elRole !== roleNeedle) return false;
          if (!needle) return true;
          const txt = getAccessibleLabel(n).toLowerCase();
          return txt === needle || txt.includes(needle);
        }, 25);

        if (rawMatches.length > 0) {
          const scored = rawMatches.map((n) => {
            const vis = isVisibleEl(n);
            const dis = Boolean(n.disabled) || (n.getAttribute && n.getAttribute('aria-disabled') === 'true');
            const txt = getAccessibleLabel(n).toLowerCase();
            const exact = needle ? txt === needle : true;
            const score = (vis ? 100 : 0) + (!dis ? 20 : 0) + (exact ? 10 : 0);
            return { n, vis, dis, score };
          }).sort((a, b) => b.score - a.score);

          const topScore = scored[0].score;
          const topVisibleTies = scored.filter((s) => s.score === topScore && s.vis && !s.dis);
          if (topVisibleTies.length > 1) {
            return {
              exists: true,
              visible: true,
              interactable: false,
              coveredByOverlay: false,
              ambiguous: true,
              matchCount: topVisibleTies.length,
              candidates: topVisibleTies.slice(0, 5).map((s) => ({
                tag: s.n.tagName.toLowerCase(),
                role: (s.n.getAttribute && s.n.getAttribute('role')) || s.n.tagName.toLowerCase(),
                text: getAccessibleLabel(s.n).slice(0, 80),
                selectorHint: makeHint(s.n)
              })),
              confidence: 0.4,
              reason: 'Multiple visible matching elements found; disambiguate before clicking'
            };
          }
          el = scored[0].n;
        }
      }

      if (!el) {
        return { exists: false, visible: false, interactable: false, coveredByOverlay: false, reason: 'Element not found in DOM/ShadowDOM/same-origin iframes' };
      }

      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      const visible =
        rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== 'hidden' &&
        style.display !== 'none' &&
        parseFloat(style.opacity || '1') > 0;

      const disabled = Boolean(el.disabled) || el.getAttribute('aria-disabled') === 'true';
      const interactable = visible && !disabled;

      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let coveredByOverlay = false;
      let overlayDescription = undefined;
      const doc = el.ownerDocument || document;
      // Pierce Shadow DOM boundaries recursively so shadow hosts are not misclassified as overlays
      let topEl = doc.elementFromPoint(cx, cy);
      while (topEl && topEl.shadowRoot && typeof topEl.shadowRoot.elementFromPoint === 'function') {
        const inner = topEl.shadowRoot.elementFromPoint(cx, cy);
        if (!inner || inner === topEl) break;
        topEl = inner;
      }
      if (topEl && topEl !== el && !el.contains(topEl) && !topEl.contains(el)) {
        coveredByOverlay = true;
        overlayDescription = topEl.tagName.toLowerCase() + (topEl.id ? '#' + topEl.id : '');
      }

      // Compute iframe offset if element is inside a same-origin iframe
      let offsetX = 0;
      let offsetY = 0;
      let win = el.ownerDocument.defaultView;
      while (win && win !== window && win.frameElement) {
        const fRect = win.frameElement.getBoundingClientRect();
        offsetX += fRect.left;
        offsetY += fRect.top;
        win = win.parent;
      }

      const inputType = (el.getAttribute('type') || '').toLowerCase();
      const isSensitiveField =
        inputType === 'password' ||
        /card|cvv|cvc|ssn|secret|token/i.test((el.name || '') + ' ' + (el.id || '') + ' ' + (el.placeholder || ''));
      const labelText = (el.innerText || el.textContent || el.getAttribute('aria-label') || el.value || '').trim();
      const isSensitiveAction =
        el.tagName === 'BUTTON' && el.type === 'submit' ||
        /submit|checkout|pay|purchase|buy now|place order|delete|remove|send|confirm/i.test(labelText);

      return {
        exists: true,
        visible,
        interactable,
        coveredByOverlay,
        overlayDescription,
        tag: el.tagName.toLowerCase(),
        role: el.getAttribute('role') || el.tagName.toLowerCase(),
        text: labelText.slice(0, 200),
        center: { x: Math.round(cx + offsetX), y: Math.round(cy + offsetY) },
        boundingBox: {
          x: Math.round(rect.left + offsetX),
          y: Math.round(rect.top + offsetY),
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        },
        isSensitiveField,
        isSensitiveAction,
        confidence: (visible && !disabled && !coveredByOverlay ? 0.7 : 0.25) + (target.lavrayId ? 0.25 : 0.15)
      };
    })()`;

    return this.cdp.evaluateInternal<ResolvedElementCheck>(tabId, webContents, expr);
  }
}
