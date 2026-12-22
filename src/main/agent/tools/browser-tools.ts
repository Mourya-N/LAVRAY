import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { WebContents } from 'electron';
import { isAllowedNavigationUrl } from '@main/browser/tab-manager';
import type { CloudClientService } from '@main/cloud/cloud-client';
import type { InjectionGuard } from '@main/security/injection-guard';
import { isSensitiveTarget } from '@main/security/permission-gate';
import type { SearchFilterOptions, SearchMode } from '@shared/types';
import type { ModelProvider } from '../providers/model-provider';
import type { ResearchEngine } from '../research-engine';
import type { RegisteredTool, ToolExecutionContext, ToolOutcome, ToolRegistry } from '../tool-registry';

export interface BrowserToolsResearchDeps {
  cloudClient?: CloudClientService;
  researchEngine?: ResearchEngine;
  injectionGuard?: InjectionGuard;
  getModel?: () => ModelProvider;
}

function requireTabWc(ctx: ToolExecutionContext, requestedTabId?: unknown): { tabId: string; wc: WebContents } {
  const tabId = typeof requestedTabId === 'string' && requestedTabId ? requestedTabId : ctx.tabId;
  const wc = ctx.tabManager.getWebContents(tabId);
  if (!wc) {
    throw new Error(`Invalid or closed tab ID: ${tabId}`);
  }
  return { tabId, wc };
}

function isSensitiveHostFilePath(filePath: string): boolean {
  const resolved = path.resolve(filePath);
  const home = os.homedir();
  const forbiddenPrefixes = [
    path.join(home, '.ssh'),
    path.join(home, '.aws'),
    path.join(home, '.gnupg'),
    '/etc',
    '/System',
    '/private/etc',
    'C:\\Windows'
  ];
  return forbiddenPrefixes.some((p) => resolved === p || resolved.startsWith(p + path.sep));
}

async function waitForTabSettled(wc: WebContents, maxMs = 1500): Promise<void> {
  if (wc.isDestroyed()) return;
  if (!wc.isLoading()) {
    await new Promise((r) => setTimeout(r, 90));
    return;
  }
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      wc.removeListener('did-stop-loading', finish);
      resolve();
    };
    const timer = setTimeout(finish, maxMs);
    wc.once('did-stop-loading', finish);
  });
}

async function resolveAndVerifyElement(
  ctx: ToolExecutionContext,
  tabId: string,
  wc: WebContents,
  args: Record<string, unknown>
) {
  const lavrayId = typeof args.lavrayId === 'string' ? args.lavrayId : undefined;
  const selector = typeof args.selector === 'string' ? args.selector : undefined;
  const text = typeof args.text === 'string' ? args.text : undefined;
  if (!lavrayId && !selector && !text) {
    throw new Error('Provide at least one target identifier: lavrayId, selector, or text');
  }
  const check = await ctx.resolver.resolveTarget(tabId, wc, { lavrayId, selector, text });
  if (!check.exists) {
    throw new Error(check.reason || 'Target element no longer exists (stale reference)');
  }
  if (!check.visible) {
    throw new Error(`Target element <${check.tag}> is not visible`);
  }
  if (!check.interactable) {
    throw new Error(`Target element <${check.tag}> is disabled or non-interactable`);
  }
  if (check.coveredByOverlay) {
    throw new Error(`Target element is covered by overlay "${check.overlayDescription}"`);
  }
  return check;
}

export function registerAllBrowserTools(
  registry: ToolRegistry,
  getResearchDeps?: () => BrowserToolsResearchDeps
): void {
  const tools: RegisteredTool[] = [
    {
      name: 'navigate',
      description: 'Navigate the active or specified tab to a URL or search query.',
      baseTier: 'interact',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', minLength: 1 },
          tabId: { type: 'string' }
        },
        required: ['url'],
        additionalProperties: false
      },
      validate: (args) => {
        const u = String(args.url || '').trim();
        if (!u) return 'URL cannot be empty';
        if (/^(javascript|vbscript|electron):/i.test(u)) return 'Unsafe URL scheme rejected';
        return null;
      },
      execute: async (args, ctx): Promise<ToolOutcome> => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const before = ctx.lastPerception;
        const target = String(args.url);
        if (!isAllowedNavigationUrl(target) && !target.includes(' ') && target.includes('.')) {
          // Will be resolved by TabManager.navigate
        }
        const finalUrl = await ctx.tabManager.navigate(tabId, target);
        await waitForTabSettled(wc, 1800);
        const after = await ctx.perception.capture(tabId, wc);
        ctx.updateLastPerception(after);
        return {
          success: true,
          data: { url: finalUrl, title: after.title },
          pageDiff: ctx.perception.computeDiff(before, after)
        };
      }
    },
    {
      name: 'click',
      description: 'Click an element on the page identified by lavrayId, CSS selector, or visible text.',
      baseTier: 'interact',
      parameters: {
        type: 'object',
        properties: {
          lavrayId: { type: 'string' },
          selector: { type: 'string' },
          text: { type: 'string' },
          tabId: { type: 'string' }
        },
        additionalProperties: false
      },
      resolveTier: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const check = await ctx.resolver.resolveTarget(tabId, wc, {
          lavrayId: args.lavrayId as string | undefined,
          selector: args.selector as string | undefined,
          text: args.text as string | undefined
        });
        const label = check.text || String(args.text || args.selector || args.lavrayId || 'element');
        const sensitive = Boolean(check.isSensitiveAction) || isSensitiveTarget(label);
        return {
          tier: sensitive ? 'sensitive' : 'interact',
          targetDescription: `<${check.tag || 'element'}> "${label}"`,
          submittedDataSummary: 'Click action',
          expectedConsequence: sensitive
            ? 'May submit a form, trigger a purchase, delete data, or send a message.'
            : 'Triggers click navigation or UI state update.',
          reversible: !sensitive
        };
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const before = ctx.lastPerception ?? (await ctx.perception.capture(tabId, wc));
        const check = await resolveAndVerifyElement(ctx, tabId, wc, args);
        if (!check.center) throw new Error('Could not resolve element coordinates');
        await ctx.cdp.clickAt(tabId, wc, check.center.x, check.center.y);
        await waitForTabSettled(wc, 1500);
        let after: Awaited<ReturnType<typeof ctx.perception.capture>>;
        try {
          after = await ctx.perception.capture(tabId, wc);
        } catch {
          // If click triggered navigation and context rotated mid-capture, retry once after settle
          await new Promise((r) => setTimeout(r, 250));
          await waitForTabSettled(wc, 1500);
          after = await ctx.perception.capture(tabId, wc);
        }
        ctx.updateLastPerception(after);
        return {
          success: true,
          data: { clicked: check.text || check.tag, url: after.url, title: after.title },
          pageDiff: ctx.perception.computeDiff(before, after)
        };
      }
    },
    {
      name: 'type',
      description: 'Focus an input element and type text into it.',
      baseTier: 'interact',
      parameters: {
        type: 'object',
        properties: {
          lavrayId: { type: 'string' },
          selector: { type: 'string' },
          text: { type: 'string' },
          value: { type: 'string' },
          clearFirst: { type: 'boolean' },
          pressEnter: { type: 'boolean' },
          tabId: { type: 'string' }
        },
        required: ['value'],
        additionalProperties: false
      },
      resolveTier: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const check = await ctx.resolver.resolveTarget(tabId, wc, {
          lavrayId: args.lavrayId as string | undefined,
          selector: args.selector as string | undefined,
          text: args.text as string | undefined
        });
        const sensitive = Boolean(check.isSensitiveField);
        return {
          tier: sensitive ? 'sensitive' : 'interact',
          targetDescription: `<${check.tag || 'input'}> ${check.text || String(args.selector || args.lavrayId || '')}`,
          submittedDataSummary: sensitive ? '[REDACTED SENSITIVE INPUT]' : String(args.value).slice(0, 80),
          expectedConsequence: sensitive
            ? 'Enters sensitive credential or payment data into a form field.'
            : 'Populates text into the form field.',
          reversible: true
        };
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const before = ctx.lastPerception ?? (await ctx.perception.capture(tabId, wc));
        const check = await resolveAndVerifyElement(ctx, tabId, wc, args);
        if (!check.center) throw new Error('Missing element center');
        await ctx.cdp.clickAt(tabId, wc, check.center.x, check.center.y);
        if (args.clearFirst !== false) {
          const selectorExpr = args.lavrayId
            ? `[data-lavray-id="${String(args.lavrayId).replace(/"/g, '')}"]`
            : String(args.selector || '');
          if (selectorExpr) {
            await ctx.cdp.evaluateInternal(
              tabId,
              wc,
              `(() => { const el = document.querySelector(${JSON.stringify(selectorExpr)}); if (el && 'value' in el) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } })()`
            );
          }
        }
        await ctx.cdp.insertText(tabId, wc, String(args.value));
        if (args.pressEnter) {
          await ctx.cdp.pressKey(tabId, wc, 'Enter');
          await new Promise((r) => setTimeout(r, 250));
        }
        const after = await ctx.perception.capture(tabId, wc);
        ctx.updateLastPerception(after);
        return {
          success: true,
          data: { typedLength: String(args.value).length, url: after.url },
          pageDiff: ctx.perception.computeDiff(before, after)
        };
      }
    },
    {
      name: 'select',
      description: 'Select an option in a <select> dropdown by value or visible label.',
      baseTier: 'interact',
      parameters: {
        type: 'object',
        properties: {
          lavrayId: { type: 'string' },
          selector: { type: 'string' },
          optionValue: { type: 'string' },
          tabId: { type: 'string' }
        },
        required: ['optionValue'],
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const before = ctx.lastPerception ?? (await ctx.perception.capture(tabId, wc));
        await resolveAndVerifyElement(ctx, tabId, wc, args);
        const targetSel = args.lavrayId
          ? `[data-lavray-id="${String(args.lavrayId).replace(/"/g, '')}"]`
          : String(args.selector);
        const selected = await ctx.cdp.evaluateInternal<string | null>(
          tabId,
          wc,
          `(() => {
            const sel = document.querySelector(${JSON.stringify(targetSel)});
            if (!sel || sel.tagName !== 'SELECT') return null;
            const target = ${JSON.stringify(String(args.optionValue))};
            for (const opt of sel.options) {
              if (opt.value === target || opt.text.trim() === target) {
                sel.value = opt.value;
                sel.dispatchEvent(new Event('change', { bubbles: true }));
                return opt.value;
              }
            }
            return null;
          })()`
        );
        if (selected === null) {
          return { success: false, error: `Option "${args.optionValue}" not found in <select>` };
        }
        const after = await ctx.perception.capture(tabId, wc);
        ctx.updateLastPerception(after);
        return {
          success: true,
          data: { selected },
          pageDiff: ctx.perception.computeDiff(before, after)
        };
      }
    },
    {
      name: 'scroll',
      description: 'Scroll the page up, down, to top, or to bottom.',
      baseTier: 'interact',
      parameters: {
        type: 'object',
        properties: {
          direction: { type: 'string', enum: ['down', 'up', 'top', 'bottom'] },
          amountPx: { type: 'number', minimum: 50, maximum: 5000 },
          tabId: { type: 'string' }
        },
        required: ['direction'],
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const before = ctx.lastPerception ?? (await ctx.perception.capture(tabId, wc));
        const px = Number(args.amountPx ?? 600);
        const dir = String(args.direction);
        await ctx.cdp.evaluateInternal(
          tabId,
          wc,
          `(() => {
            if ('${dir}' === 'top') window.scrollTo({ top: 0, behavior: 'instant' });
            else if ('${dir}' === 'bottom') window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
            else if ('${dir}' === 'up') window.scrollBy({ top: -${px}, behavior: 'instant' });
            else window.scrollBy({ top: ${px}, behavior: 'instant' });
          })()`
        );
        await new Promise((r) => setTimeout(r, 150));
        const after = await ctx.perception.capture(tabId, wc);
        ctx.updateLastPerception(after);
        return {
          success: true,
          data: { viewport: after.viewport },
          pageDiff: ctx.perception.computeDiff(before, after)
        };
      }
    },
    {
      name: 'hover',
      description: 'Hover the pointer over an element.',
      baseTier: 'interact',
      parameters: {
        type: 'object',
        properties: {
          lavrayId: { type: 'string' },
          selector: { type: 'string' },
          text: { type: 'string' },
          tabId: { type: 'string' }
        },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const check = await resolveAndVerifyElement(ctx, tabId, wc, args);
        if (!check.center) throw new Error('Missing element center');
        await ctx.cdp.hoverAt(tabId, wc, check.center.x, check.center.y);
        return { success: true, data: { hovered: check.text || check.tag } };
      }
    },
    {
      name: 'drag',
      description: 'Drag from one element to another element.',
      baseTier: 'interact',
      parameters: {
        type: 'object',
        properties: {
          sourceSelector: { type: 'string' },
          targetSelector: { type: 'string' },
          tabId: { type: 'string' }
        },
        required: ['sourceSelector', 'targetSelector'],
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const src = await ctx.resolver.resolveTarget(tabId, wc, { selector: String(args.sourceSelector) });
        const dst = await ctx.resolver.resolveTarget(tabId, wc, { selector: String(args.targetSelector) });
        if (!src.exists || !src.center || !dst.exists || !dst.center) {
          return { success: false, error: 'Source or target element for drag could not be resolved' };
        }
        await ctx.cdp.dragBetween(tabId, wc, src.center.x, src.center.y, dst.center.x, dst.center.y);
        return { success: true, data: { from: src.center, to: dst.center } };
      }
    },
    {
      name: 'press_key',
      description: 'Press a keyboard key such as Enter, Tab, Escape, ArrowDown, ArrowUp.',
      baseTier: 'interact',
      parameters: {
        type: 'object',
        properties: {
          key: { type: 'string', minLength: 1, maxLength: 32 },
          tabId: { type: 'string' }
        },
        required: ['key'],
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const before = ctx.lastPerception;
        await ctx.cdp.pressKey(tabId, wc, String(args.key));
        await new Promise((r) => setTimeout(r, 150));
        const after = await ctx.perception.capture(tabId, wc);
        ctx.updateLastPerception(after);
        return {
          success: true,
          data: { pressed: args.key },
          pageDiff: ctx.perception.computeDiff(before, after)
        };
      }
    },
    {
      name: 'wait_for',
      description: 'Wait for a fixed duration (ms) or condition.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {
          ms: { type: 'number', minimum: 50, maximum: 15000 }
        },
        required: ['ms'],
        additionalProperties: false
      },
      execute: async (args) => {
        const ms = Math.min(15000, Math.max(50, Number(args.ms)));
        await new Promise((r) => setTimeout(r, ms));
        return { success: true, data: { waitedMs: ms } };
      }
    },
    {
      name: 'wait_for_element',
      description: 'Wait until a CSS selector appears and becomes visible on the page.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string', minLength: 1 },
          timeoutMs: { type: 'number', minimum: 200, maximum: 15000 },
          tabId: { type: 'string' }
        },
        required: ['selector'],
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const deadline = Date.now() + Number(args.timeoutMs ?? 6000);
        while (Date.now() < deadline) {
          const check = await ctx.resolver.resolveTarget(tabId, wc, { selector: String(args.selector) });
          if (check.exists && check.visible) {
            return { success: true, data: { found: true, tag: check.tag, text: check.text } };
          }
          await new Promise((r) => setTimeout(r, 250));
        }
        return { success: false, error: `Timed out waiting for element "${args.selector}"` };
      }
    },
    {
      name: 'wait_for_navigation',
      description: 'Wait until the current tab finishes loading.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {
          timeoutMs: { type: 'number', minimum: 200, maximum: 15000 },
          tabId: { type: 'string' }
        },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { wc } = requireTabWc(ctx, args.tabId);
        const deadline = Date.now() + Number(args.timeoutMs ?? 8000);
        while (Date.now() < deadline) {
          if (!wc.isLoading()) {
            return { success: true, data: { url: wc.getURL(), title: wc.getTitle() } };
          }
          await new Promise((r) => setTimeout(r, 200));
        }
        return { success: false, error: 'Timed out waiting for navigation to finish' };
      }
    },
    {
      name: 'read_page',
      description: 'Read structured text, headings, tables, and links from the active or specified tab.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {
          tabId: { type: 'string' }
        },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const p = await ctx.perception.capture(tabId, wc);
        ctx.updateLastPerception(p);
        return {
          success: true,
          data: {
            url: p.url,
            title: p.title,
            headings: p.headings,
            tablesSummary: p.tablesSummary,
            mainText: p.mainText,
            injectionWarnings: p.injectionWarnings
          }
        };
      }
    },
    {
      name: 'read_selected_text',
      description: 'Read the currently highlighted/selected text on the active tab.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {
          tabId: { type: 'string' }
        },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const selectedText = await ctx.cdp.evaluateInternal<string>(
          tabId,
          wc,
          'window.getSelection ? window.getSelection().toString() : ""'
        );
        return { success: true, data: { selectedText: selectedText.trim() } };
      }
    },
    {
      name: 'extract',
      description: 'Extract structured content matching a CSS selector or page sections.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string' },
          limit: { type: 'number', minimum: 1, maximum: 100 },
          tabId: { type: 'string' }
        },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const limit = Number(args.limit ?? 30);
        if (args.selector) {
          const items = await ctx.cdp.evaluateInternal<Array<{ text: string; href?: string }>>(
            tabId,
            wc,
            `Array.from(document.querySelectorAll(${JSON.stringify(String(args.selector))})).slice(0, ${limit}).map((el) => ({
              text: (el.innerText || el.textContent || '').trim(),
              href: el.getAttribute ? el.getAttribute('href') || undefined : undefined
            }))`
          );
          return { success: true, data: { count: items.length, items } };
        }
        const p = await ctx.perception.capture(tabId, wc);
        ctx.updateLastPerception(p);
        return {
          success: true,
          data: { url: p.url, title: p.title, headings: p.headings, tables: p.tablesSummary, text: p.mainText }
        };
      }
    },
    {
      name: 'screenshot',
      description: 'Capture a visual screenshot of the current page with Set-of-Marks target coordinates.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {
          tabId: { type: 'string' }
        },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const p = await ctx.perception.capture(tabId, wc, { includeScreenshot: true });
        ctx.updateLastPerception(p);
        if (p.screenshotBase64 && ctx.onScreenshotCaptured) {
          ctx.onScreenshotCaptured(p.screenshotBase64, p.url, p.viewport.width, p.viewport.height);
        }
        return {
          success: Boolean(p.screenshotBase64),
          data: {
            url: p.url,
            title: p.title,
            somTargetsCount: p.somTargets?.length ?? 0,
            captured: Boolean(p.screenshotBase64)
          },
          error: p.screenshotBase64 ? undefined : 'Failed to capture screenshot'
        };
      }
    },
    {
      name: 'inspect_accessibility',
      description: 'Inspect the browser Accessibility Tree for the current page.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {
          tabId: { type: 'string' }
        },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const p = await ctx.perception.capture(tabId, wc, { includeAxTree: true });
        ctx.updateLastPerception(p);
        return { success: true, data: { axSummary: p.axSummary } };
      }
    },
    {
      name: 'inspect_dom',
      description: 'Inspect interactive DOM elements (including Shadow DOM and same-origin iframes).',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {
          tabId: { type: 'string' }
        },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const p = await ctx.perception.capture(tabId, wc, { includeAxTree: false });
        ctx.updateLastPerception(p);
        return {
          success: true,
          data: {
            count: p.interactiveElements.length,
            elements: p.interactiveElements.slice(0, 60)
          }
        };
      }
    },
    {
      name: 'find_element',
      description:
        'Find interactive elements on the active page by selector, visible text, ARIA role, or accessibility label. Use this or read_page to recover when a selector fails instead of asking the user for page content.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {
          lavrayId: { type: 'string' },
          selector: { type: 'string' },
          text: { type: 'string' },
          role: { type: 'string' },
          query: { type: 'string' },
          tabId: { type: 'string' }
        },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const check = await ctx.resolver.resolveTarget(tabId, wc, {
          lavrayId: args.lavrayId as string | undefined,
          selector: args.selector as string | undefined,
          text: args.text as string | undefined,
          role: args.role as string | undefined,
          query: args.query as string | undefined
        });
        const ok = check.exists && !check.ambiguous;
        return { success: ok, data: check, error: ok ? undefined : check.reason };
      }
    },
    {
      name: 'get_element_text',
      description: 'Get the text content of a specific element.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string' },
          lavrayId: { type: 'string' },
          tabId: { type: 'string' }
        },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const check = await ctx.resolver.resolveTarget(tabId, wc, {
          lavrayId: args.lavrayId as string | undefined,
          selector: args.selector as string | undefined
        });
        return { success: check.exists, data: { text: check.text ?? '' }, error: check.reason };
      }
    },
    {
      name: 'get_element_attributes',
      description: 'Get attributes of a specific element.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string', minLength: 1 },
          tabId: { type: 'string' }
        },
        required: ['selector'],
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const attrs = await ctx.cdp.evaluateInternal<Record<string, string> | null>(
          tabId,
          wc,
          `(() => {
            const el = document.querySelector(${JSON.stringify(String(args.selector))});
            if (!el) return null;
            const out = {};
            for (const a of el.attributes) {
              out[a.name] = el.type === 'password' && a.name === 'value' ? '[MASKED]' : a.value;
            }
            return out;
          })()`
        );
        return attrs
          ? { success: true, data: attrs }
          : { success: false, error: `Element "${args.selector}" not found` };
      }
    },
    {
      name: 'get_current_url',
      description: 'Get the current URL of the active or specified tab.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: { tabId: { type: 'string' } },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { wc } = requireTabWc(ctx, args.tabId);
        return { success: true, data: { url: wc.getURL() } };
      }
    },
    {
      name: 'get_page_title',
      description: 'Get the current title of the active or specified tab.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: { tabId: { type: 'string' } },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { wc } = requireTabWc(ctx, args.tabId);
        return { success: true, data: { title: wc.getTitle() } };
      }
    },
    {
      name: 'capture_page_diff',
      description: 'Capture current page perception and compute diff from previous observation.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: { tabId: { type: 'string' } },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const before = ctx.lastPerception;
        const after = await ctx.perception.capture(tabId, wc);
        ctx.updateLastPerception(after);
        const diff = ctx.perception.computeDiff(before, after);
        return { success: true, data: diff, pageDiff: diff };
      }
    },
    {
      name: 'open_tab',
      description: 'Open a new browser tab, optionally navigating to a URL.',
      baseTier: 'interact',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string' },
          activate: { type: 'boolean' }
        },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const currentTab = ctx.tabManager.getTab(ctx.tabId);
        const windowId = currentTab?.info.windowId ?? ctx.tabManager.getDefaultWindowId();
        if (windowId === null) throw new Error('No active browser window');
        const created = ctx.tabManager.createTab(windowId, {
          url: args.url ? String(args.url) : 'about:blank',
          activate: args.activate !== false
        });
        if (args.activate !== false) {
          ctx.setActiveTabId(created.id);
        }
        return { success: true, data: { tabId: created.id, url: created.url } };
      }
    },
    {
      name: 'switch_tab',
      description: 'Switch focus to another open tab by tabId.',
      baseTier: 'interact',
      parameters: {
        type: 'object',
        properties: {
          tabId: { type: 'string', minLength: 1 }
        },
        required: ['tabId'],
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const targetId = String(args.tabId);
        const ok = ctx.tabManager.activateTab(targetId);
        if (!ok) return { success: false, error: `Tab not found: ${targetId}` };
        ctx.setActiveTabId(targetId);
        const wc = ctx.tabManager.getWebContents(targetId);
        if (wc) {
          const p = await ctx.perception.capture(targetId, wc);
          ctx.updateLastPerception(p);
        }
        return { success: true, data: { activeTabId: targetId } };
      }
    },
    {
      name: 'close_tab',
      description: 'Close an open tab by tabId.',
      baseTier: 'interact',
      parameters: {
        type: 'object',
        properties: {
          tabId: { type: 'string', minLength: 1 }
        },
        required: ['tabId'],
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const targetId = String(args.tabId);
        const ok = ctx.tabManager.closeTab(targetId);
        return ok
          ? { success: true, data: { closedTabId: targetId } }
          : { success: false, error: `Tab not found: ${targetId}` };
      }
    },
    {
      name: 'compare_tabs',
      description:
        'Automatically discover, read, and compare all currently open browser tabs (call with {} — no tabIds required unless filtering specific tabs).',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {
          tabIds: { type: 'array', items: { type: 'string' } }
        },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const allTabs = ctx.tabManager.getAllTabs();
        const requestedIds = Array.isArray(args.tabIds) && args.tabIds.length > 0
          ? args.tabIds.map(String)
          : allTabs.map((t) => t.id).slice(0, 6);

        const comparisons: Array<{
          tabId: string;
          url: string;
          title: string;
          contentScope: 'full_page_excerpt';
          headings: string[];
          excerpt: string;
        }> = [];
        for (const id of requestedIds) {
          const wc = ctx.tabManager.getWebContents(id);
          if (!wc) continue;
          const p = await ctx.perception.capture(id, wc, { includeAxTree: false });
          comparisons.push({
            tabId: id,
            url: p.url,
            title: p.title,
            contentScope: 'full_page_excerpt',
            headings: p.headings.slice(0, 8),
            excerpt: p.mainText.slice(0, 2500)
          });
        }
        return {
          success: true,
          data: {
            totalOpenTabs: allTabs.length,
            comparedCount: comparisons.length,
            comparedTabs: comparisons
          }
        };
      }
    },
    {
      name: 'search_history',
      description: 'Search local browser history (disabled in private browsing).',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          limit: { type: 'number', minimum: 1, maximum: 50 }
        },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        if (ctx.isPrivate) {
          return { success: true, data: { entries: [], note: 'History search disabled in private browsing' } };
        }
        const scope = ctx.cloudClient?.getActiveScope() ?? 'local';
        const entries = ctx.browserRepo.searchHistory(String(args.query ?? ''), Number(args.limit ?? 15), undefined, scope);
        return { success: true, data: { entries } };
      }
    },
    {
      name: 'search_bookmarks',
      description: 'Search saved bookmarks.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' }
        },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const scope = ctx.cloudClient?.getActiveScope() ?? 'local';
        const res = ctx.browserRepo.listBookmarks(String(args.query ?? ''), scope);
        return { success: true, data: res };
      }
    },
    {
      name: 'add_bookmark',
      description: 'Save a URL (or the current tab URL) as a bookmark in the active profile.',
      baseTier: 'interact',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string' },
          title: { type: 'string' },
          folderId: { type: 'string' }
        },
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const tab = ctx.tabManager.getTab(ctx.tabId);
        const url = String(args.url || tab?.info.url || '').trim();
        if (!url || url === 'about:blank' || url.startsWith('lavray://')) {
          return { success: false, error: 'No valid webpage URL to bookmark' };
        }
        const title = String(args.title || tab?.info.title || url).trim();
        const scope = ctx.cloudClient?.getActiveScope() ?? 'local';
        const bm = ctx.browserRepo.addBookmark(url, title, args.folderId ? String(args.folderId) : null, tab?.info.favicon ?? null, scope);
        return { success: true, data: bm };
      }
    },
    {
      name: 'list_tab_groups',
      description: 'List all Chrome-like tab groups in the current browser session.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false
      },
      execute: async (_args, ctx) => {
        return { success: true, data: ctx.tabManager.listGroups() };
      }
    },
    {
      name: 'create_tab_group',
      description: 'Create (or reuse an existing) Chrome-like tab group with a title and optional hex color, and optionally assign tabs to it.',
      baseTier: 'interact',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', minLength: 1 },
          color: { type: 'string' },
          tabIds: { type: 'array', items: { type: 'string' } },
          allowDuplicate: { type: 'boolean' }
        },
        required: ['title'],
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const title = String(args.title).trim();
        if (!title) {
          return { success: false, error: 'Tab group title cannot be empty' };
        }
        const tab = ctx.tabManager.getTab(ctx.tabId);
        const color = typeof args.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(args.color) ? args.color : '#6366f1';
        const existingGroups = ctx.tabManager.listGroups();
        const existing = !args.allowDuplicate
          ? existingGroups.find((g) => g.title.trim().toLowerCase() === title.toLowerCase())
          : undefined;
        const group = existing ?? ctx.tabManager.createGroup(title, color, tab?.info.windowId);
        const tabIds = Array.isArray(args.tabIds) ? args.tabIds.map(String) : [];
        const assignedTabIds: string[] = [];
        for (const tid of tabIds) {
          if (ctx.tabManager.assignTabToGroup(tid, group.id)) {
            assignedTabIds.push(tid);
          }
        }
        const verified = ctx.tabManager.listGroups().some((g) => g.id === group.id);
        if (!verified) {
          return { success: false, error: `Failed to verify tab group "${title}" in browser state` };
        }
        return {
          success: true,
          data: {
            group,
            reusedExisting: Boolean(existing),
            assignedTabIds,
            verified: true
          }
        };
      }
    },
    {
      name: 'assign_tab_group',
      description: 'Assign a tab to an existing tab group, or pass null groupId to ungroup it.',
      baseTier: 'interact',
      parameters: {
        type: 'object',
        properties: {
          tabId: { type: 'string' },
          groupId: { type: ['string', 'null'] }
        },
        required: ['groupId'],
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        const tid = String(args.tabId || ctx.tabId);
        const gid = args.groupId === null ? null : String(args.groupId);
        const ok = ctx.tabManager.assignTabToGroup(tid, gid);
        return ok ? { success: true, data: { tabId: tid, groupId: gid } } : { success: false, error: 'Tab not found' };
      }
    },
    {
      name: 'upload_file',
      description: 'Attach a local file to a file input element (requires sensitive confirmation).',
      baseTier: 'sensitive',
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string', minLength: 1 },
          filePath: { type: 'string', minLength: 1 },
          tabId: { type: 'string' }
        },
        required: ['selector', 'filePath'],
        additionalProperties: false
      },
      validate: (args) => {
        const fp = String(args.filePath);
        if (isSensitiveHostFilePath(fp)) return `Refusing sensitive host file path: ${fp}`;
        if (!fs.existsSync(fp)) return `File does not exist: ${fp}`;
        return null;
      },
      resolveTier: async (args) => ({
        tier: 'sensitive',
        targetDescription: `File input ${String(args.selector)}`,
        submittedDataSummary: path.basename(String(args.filePath)),
        expectedConsequence: 'Uploads a local file from disk to the remote website.',
        reversible: false
      }),
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const doc = await ctx.cdp.sendCommand<{ root: { nodeId: number } }>(tabId, wc, 'DOM.getDocument', {});
        const queried = await ctx.cdp.sendCommand<{ nodeId: number }>(tabId, wc, 'DOM.querySelector', {
          nodeId: doc.root.nodeId,
          selector: String(args.selector)
        });
        if (!queried.nodeId) {
          return { success: false, error: `File input "${args.selector}" not found` };
        }
        await ctx.cdp.sendCommand(tabId, wc, 'DOM.setFileInputFiles', {
          nodeId: queried.nodeId,
          files: [path.resolve(String(args.filePath))]
        });
        return { success: true, data: { uploaded: path.basename(String(args.filePath)) } };
      }
    },
    {
      name: 'download_file',
      description: 'Trigger download of a URL into the configured downloads directory.',
      baseTier: 'sensitive',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', minLength: 1 },
          tabId: { type: 'string' }
        },
        required: ['url'],
        additionalProperties: false
      },
      validate: (args) => {
        const u = String(args.url);
        if (!/^https?:\/\//i.test(u)) return 'Only http/https downloads are permitted';
        return null;
      },
      resolveTier: async (args) => ({
        tier: 'sensitive',
        targetDescription: String(args.url),
        submittedDataSummary: 'Download file',
        expectedConsequence: 'Downloads a remote file to local disk (subject to download safety checks).',
        reversible: true
      }),
      execute: async (args, ctx) => {
        const { wc } = requireTabWc(ctx, args.tabId);
        wc.downloadURL(String(args.url));
        return { success: true, data: { initiated: String(args.url) } };
      }
    },
    {
      name: 'run_page_script',
      description: 'Experimental: run a read-only DOM query expression when explicitly enabled & confirmed.',
      baseTier: 'sensitive',
      parameters: {
        type: 'object',
        properties: {
          expression: { type: 'string', minLength: 1, maxLength: 1000 },
          tabId: { type: 'string' }
        },
        required: ['expression'],
        additionalProperties: false
      },
      resolveTier: async (args) => ({
        tier: 'sensitive',
        targetDescription: 'Experimental page-context JavaScript execution',
        submittedDataSummary: String(args.expression).slice(0, 120),
        expectedConsequence: 'Executes limited page-context JavaScript (cannot access Electron internals or local filesystem).',
        reversible: false
      }),
      execute: async (args, ctx) => {
        if (!ctx.experimentalScriptingEnabled) {
          return {
            success: false,
            error: 'Experimental page scripting is disabled by default. Enable it in Settings → Security to use.'
          };
        }
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const result = await ctx.cdp.evaluateInternal(tabId, wc, String(args.expression));
        return { success: true, data: { result } };
      }
    },
    {
      name: 'visual_click',
      description: 'Click at visual viewport coordinates (x, y) after validating against live DOM elementFromPoint.',
      baseTier: 'interact',
      parameters: {
        type: 'object',
        properties: {
          x: { type: 'number', minimum: 0, maximum: 10000 },
          y: { type: 'number', minimum: 0, maximum: 10000 },
          expectedDescription: { type: 'string' },
          tabId: { type: 'string' }
        },
        required: ['x', 'y'],
        additionalProperties: false
      },
      resolveTier: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const check = await ctx.resolver.resolveAtPoint(tabId, wc, Number(args.x), Number(args.y));
        const label = check.text || String(args.expectedDescription || `(${args.x},${args.y})`);
        const sensitive = Boolean(check.isSensitiveAction) || isSensitiveTarget(label);
        return {
          tier: sensitive ? 'sensitive' : 'interact',
          targetDescription: `Visual target <${check.tag || 'element'}> "${label}" at (${args.x},${args.y})`,
          submittedDataSummary: 'Visual coordinate click',
          expectedConsequence: sensitive
            ? 'Clicks a potentially sensitive control (submit/purchase/delete).'
            : 'Clicks validated visual element.',
          reversible: !sensitive
        };
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const before = ctx.lastPerception ?? (await ctx.perception.capture(tabId, wc));
        const x = Number(args.x);
        const y = Number(args.y);
        const check = await ctx.resolver.resolveAtPoint(tabId, wc, x, y);
        if (!check.exists || !check.visible || !check.interactable) {
          return {
            success: false,
            error: check.reason || `No visible interactable element at visual coordinate (${x}, ${y})`
          };
        }
        await ctx.cdp.clickAt(tabId, wc, x, y);
        await new Promise((r) => setTimeout(r, 250));
        const after = await ctx.perception.capture(tabId, wc);
        ctx.updateLastPerception(after);
        return {
          success: true,
          data: { clickedAt: { x, y }, tag: check.tag, text: check.text, confidence: check.confidence },
          pageDiff: ctx.perception.computeDiff(before, after)
        };
      }
    },
    {
      name: 'fill_form',
      description: 'Smart form fill: populate multiple form inputs by selector, lavrayId, or label text without submitting.',
      baseTier: 'interact',
      parameters: {
        type: 'object',
        properties: {
          fields: {
            type: 'array',
            minItems: 1,
            maxItems: 20,
            items: {
              type: 'object',
              properties: {
                selector: { type: 'string' },
                lavrayId: { type: 'string' },
                text: { type: 'string' },
                value: { type: 'string' }
              },
              required: ['value']
            }
          },
          tabId: { type: 'string' }
        },
        required: ['fields'],
        additionalProperties: false
      },
      resolveTier: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const fields = Array.isArray(args.fields) ? (args.fields as Array<Record<string, unknown>>) : [];
        let hasSensitive = false;
        for (const f of fields) {
          const check = await ctx.resolver.resolveTarget(tabId, wc, {
            lavrayId: f.lavrayId as string | undefined,
            selector: f.selector as string | undefined,
            text: f.text as string | undefined
          });
          if (check.isSensitiveField) {
            hasSensitive = true;
            break;
          }
        }
        return {
          tier: hasSensitive ? 'sensitive' : 'interact',
          targetDescription: `${fields.length} form field(s)`,
          submittedDataSummary: hasSensitive ? '[REDACTED SENSITIVE FORM DATA]' : `${fields.length} field value(s)`,
          expectedConsequence: 'Populates form fields without submitting the form.',
          reversible: true
        };
      },
      execute: async (args, ctx) => {
        const { tabId, wc } = requireTabWc(ctx, args.tabId);
        const before = ctx.lastPerception ?? (await ctx.perception.capture(tabId, wc));
        const fields = args.fields as Array<{ selector?: string; lavrayId?: string; text?: string; value: string }>;
        let filledCount = 0;
        for (const f of fields) {
          const check = await resolveAndVerifyElement(ctx, tabId, wc, f);
          if (!check.center) continue;
          await ctx.cdp.clickAt(tabId, wc, check.center.x, check.center.y);
          const sel = f.lavrayId ? `[data-lavray-id="${f.lavrayId.replace(/"/g, '')}"]` : f.selector;
          if (sel) {
            await ctx.cdp.evaluateInternal(
              tabId,
              wc,
              `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (el && 'value' in el) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } })()`
            );
          }
          await ctx.cdp.insertText(tabId, wc, String(f.value));
          filledCount += 1;
        }
        const after = await ctx.perception.capture(tabId, wc);
        ctx.updateLastPerception(after);
        return {
          success: filledCount === fields.length,
          data: { filledCount, totalFields: fields.length },
          pageDiff: ctx.perception.computeDiff(before, after)
        };
      }
    },
    {
      name: 'lavray_search',
      description:
        'Execute LAVRAY intelligent & scholarly search across web, academic papers (OpenAlex, arXiv, Crossref, Europe PMC), docs, news, or personal knowledge. Returns ranked results with scholarly metadata and grounded citations.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', minLength: 1, maxLength: 1000 },
          mode: {
            type: 'string',
            enum: ['web', 'research', 'docs', 'news', 'personal_knowledge', 'cross_tab']
          },
          limit: { type: 'number', minimum: 1, maximum: 20 },
          publicationYearFrom: { type: 'number', minimum: 1800, maximum: 2100 },
          publicationYearTo: { type: 'number', minimum: 1800, maximum: 2100 },
          openAccessOnly: { type: 'boolean' },
          peerReviewedOnly: { type: 'boolean' },
          author: { type: 'string', maxLength: 200 },
          venue: { type: 'string', maxLength: 200 }
        },
        required: ['query'],
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        if (ctx.abortSignal?.aborted) {
          return { success: false, error: 'Search cancelled' };
        }
        const deps = getResearchDeps?.();
        const cloudClient = ctx.cloudClient ?? deps?.cloudClient;
        if (!cloudClient) {
          return { success: false, error: 'LAVRAY search service is not available in this context' };
        }
        const guard = ctx.injectionGuard ?? deps?.injectionGuard;
        const filters: SearchFilterOptions = {
          limit: typeof args.limit === 'number' ? Math.min(20, Math.max(1, args.limit)) : 10,
          includeAiAnswer: false,
          includePersonalKnowledge: !ctx.isPrivate,
          includeOpenTabs: !ctx.isPrivate,
          publicationYearFrom: typeof args.publicationYearFrom === 'number' ? args.publicationYearFrom : undefined,
          publicationYearTo: typeof args.publicationYearTo === 'number' ? args.publicationYearTo : undefined,
          openAccessOnly: typeof args.openAccessOnly === 'boolean' ? args.openAccessOnly : undefined,
          peerReviewedOnly: typeof args.peerReviewedOnly === 'boolean' ? args.peerReviewedOnly : undefined,
          author: typeof args.author === 'string' ? args.author : undefined,
          venue: typeof args.venue === 'string' ? args.venue : undefined
        };
        const resp = await cloudClient.executeSearch({
          query: String(args.query),
          mode: typeof args.mode === 'string' ? (args.mode as SearchMode) : undefined,
          filters
        });
        const safeResults = resp.results.map((r, idx) => {
          const rawText = r.scholarly?.abstract || r.snippet || '';
          const wrappedText = guard ? guard.wrapUntrustedContent(r.url, rawText) : rawText;
          return {
            index: idx + 1,
            title: r.title,
            url: r.url,
            domain: r.domain,
            sourceProvider: r.sourceProvider,
            publishedAt: r.publishedAt,
            relevanceScore: r.relevanceScore,
            contentScope: r.scholarly?.abstract ? 'abstract' : 'snippet',
            scholarly: r.scholarly ?? null,
            evidenceText: wrappedText
          };
        });
        return {
          success: true,
          data: {
            query: resp.query,
            mode: resp.mode,
            totalResults: resp.pagination.totalResults,
            providersQueried: resp.providersQueried,
            understanding: {
              intent: resp.understanding.intent,
              isComplexResearch: resp.understanding.isComplexResearch ?? false,
              researchSubIntent: resp.understanding.researchSubIntent ?? null,
              subquestions: resp.understanding.subquestions ?? []
            },
            results: safeResults
          }
        };
      }
    },
    {
      name: 'deep_research',
      description:
        'Conduct bounded multi-query scholarly & web research, retrieve trusted sources, wrap untrusted content against prompt injection, and synthesize a structured evidence-based report with grounded citations.',
      baseTier: 'read_only',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', minLength: 1, maxLength: 1000 },
          subqueries: {
            type: 'array',
            items: { type: 'string', minLength: 1, maxLength: 400 },
            maxItems: 3
          },
          openAccessOnly: { type: 'boolean' },
          peerReviewedOnly: { type: 'boolean' },
          publicationYearFrom: { type: 'number', minimum: 1800, maximum: 2100 },
          maxSources: { type: 'number', minimum: 2, maximum: 12 }
        },
        required: ['query'],
        additionalProperties: false
      },
      execute: async (args, ctx) => {
        if (ctx.abortSignal?.aborted) {
          return { success: false, error: 'Deep research cancelled' };
        }
        const deps = getResearchDeps?.();
        const cloudClient = ctx.cloudClient ?? deps?.cloudClient;
        if (!cloudClient) {
          return { success: false, error: 'LAVRAY search service is not available for deep_research' };
        }
        const guard = ctx.injectionGuard ?? deps?.injectionGuard;
        const researchEngine = ctx.researchEngine ?? deps?.researchEngine;
        const mainQuery = String(args.query);
        const maxSources = typeof args.maxSources === 'number' ? Math.min(12, Math.max(2, args.maxSources)) : 8;
        const extraSubs = Array.isArray(args.subqueries)
          ? args.subqueries.map((s) => String(s)).filter(Boolean).slice(0, 3)
          : [];

        const primaryResp = await cloudClient.executeSearch({
          query: mainQuery,
          mode: 'research',
          filters: {
            limit: maxSources,
            includeAiAnswer: false,
            includePersonalKnowledge: !ctx.isPrivate,
            includeOpenTabs: false,
            openAccessOnly: typeof args.openAccessOnly === 'boolean' ? args.openAccessOnly : undefined,
            peerReviewedOnly: typeof args.peerReviewedOnly === 'boolean' ? args.peerReviewedOnly : undefined,
            publicationYearFrom: typeof args.publicationYearFrom === 'number' ? args.publicationYearFrom : undefined
          }
        });

        const queriesToRun =
          extraSubs.length > 0
            ? extraSubs
            : (primaryResp.understanding.subquestions ?? []).slice(0, 2);

        const seenUrls = new Set<string>();
        const collected = [...primaryResp.results];
        for (const r of collected) seenUrls.add(r.canonicalUrl || r.url);

        for (const sq of queriesToRun) {
          if (ctx.abortSignal?.aborted || collected.length >= maxSources * 2) break;
          const subResp = await cloudClient.executeSearch({
            query: sq,
            mode: 'research',
            filters: {
              limit: 6,
              includeAiAnswer: false,
              includePersonalKnowledge: false,
              includeOpenTabs: false,
              openAccessOnly: typeof args.openAccessOnly === 'boolean' ? args.openAccessOnly : undefined,
              peerReviewedOnly: typeof args.peerReviewedOnly === 'boolean' ? args.peerReviewedOnly : undefined,
              publicationYearFrom: typeof args.publicationYearFrom === 'number' ? args.publicationYearFrom : undefined
            }
          });
          for (const item of subResp.results) {
            const key = item.canonicalUrl || item.url;
            if (!seenUrls.has(key)) {
              seenUrls.add(key);
              collected.push(item);
            }
          }
        }

        if (ctx.abortSignal?.aborted) {
          return { success: false, error: 'Deep research cancelled' };
        }

        const topSources = collected.slice(0, maxSources).map((r) => ({
          url: r.url,
          title: r.title,
          text: guard
            ? guard.wrapUntrustedContent(r.url, r.scholarly?.abstract || r.snippet || r.title)
            : (r.scholarly?.abstract || r.snippet || r.title),
          scholarly: r.scholarly ?? null
        }));

        if (researchEngine) {
          try {
            const report = await researchEngine.buildReport({
              query: mainQuery,
              sources: topSources.map((s) => ({ url: s.url, title: s.title, text: s.text, headings: [] })),
              model: 'default',
              isPrivate: ctx.isPrivate
            });
            return {
              success: true,
              data: {
                report,
                queriesExecuted: [mainQuery, ...queriesToRun],
                sources: topSources.map((s, i) => ({
                  index: i + 1,
                  title: s.title,
                  url: s.url,
                  scholarly: s.scholarly
                }))
              }
            };
          } catch {
            // Fall through to deterministic grounded evidence synthesis if LLM is offline
          }
        }

        return {
          success: true,
          data: {
            report: {
              title: `Research Evidence: ${mainQuery}`,
              executiveSummary:
                topSources.length > 0
                  ? `Retrieved ${topSources.length} sources across ${primaryResp.providersQueried.join(', ') || 'search providers'}.`
                  : 'No matching sources were found.',
              keyFindings: topSources.slice(0, 5).map((s, idx) => ({
                claim: `${s.title} (${s.scholarly?.publicationYear ?? 'n.d.'})`,
                sourceUrls: [s.url],
                evidenceIndex: idx + 1
              })),
              generatedOfflineFallback: true
            },
            queriesExecuted: [mainQuery, ...queriesToRun],
            sources: topSources.map((s, i) => ({
              index: i + 1,
              title: s.title,
              url: s.url,
              scholarly: s.scholarly
            }))
          }
        };
      }
    }
  ];

  for (const tool of tools) {
    registry.register(tool);
  }
}
