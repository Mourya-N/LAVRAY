import { describe, it, expect, vi } from 'vitest';
import {
  modelSupportsVision,
  isTimeSensitiveQuery,
  routeHayaModel
} from '../../src/main/agent/model-router';
import {
  generateHayaV3Dataset,
  containsPiiOrUnsafeData
} from '../../src/main/agent/training/haya-v3-dataset';
import { ToolRegistry } from '../../src/main/agent/tool-registry';
import { registerAllBrowserTools } from '../../src/main/agent/tools/browser-tools';

describe('HAYA v3 Model Router', () => {
  it('detects vision capability accurately for gemma4, haya-v2, and text-only models', () => {
    expect(modelSupportsVision('gemma4:e4b')).toBe(true);
    expect(modelSupportsVision('haya-v2:latest')).toBe(true);
    expect(modelSupportsVision('llava:7b')).toBe(true);
    expect(modelSupportsVision('qwen2.5-vl:7b')).toBe(true);
    expect(modelSupportsVision('haya-agent:v1')).toBe(false);
    expect(modelSupportsVision('qwen2.5:3b')).toBe(false);
  });

  it('detects time-sensitive queries requiring live retrieval', () => {
    expect(isTimeSensitiveQuery('What is the latest stable Node.js version today?')).toBe(true);
    expect(isTimeSensitiveQuery('Show me breaking news in 2026')).toBe(true);
    expect(isTimeSensitiveQuery('Explain how B-tree database indexes work')).toBe(false);
  });

  it('routes vision requests to an installed vision-capable model when configured model is text-only', () => {
    const decision = routeHayaModel({
      configuredModel: 'haya-agent:v1',
      availableModels: ['haya-agent:v1', 'haya-v2:latest'],
      mode: 'agent',
      needsVision: true,
      goal: 'Describe the chart in this screenshot'
    });
    expect(decision.model).toBe('haya-v2:latest');
    expect(decision.supportsVision).toBe(true);
    expect(decision.reason).toBe('routed_to_available_vision_model');
  });

  it('falls back to installed preferred model when configured model is missing', () => {
    const decision = routeHayaModel({
      configuredModel: 'nonexistent:model',
      availableModels: ['haya-agent:v1', 'gemma4:e4b', 'haya-v2:latest'],
      mode: 'ask',
      needsVision: false,
      goal: 'Summarize this page'
    });
    expect(decision.model).toBe('haya-v2:latest');
    expect(decision.reason).toBe('fallback_to_installed_model');
  });
});

describe('HAYA v3 Multi-Domain Dataset Generator', () => {
  it('generates clean, leakage-free splits across all 9 domains', () => {
    const res = generateHayaV3Dataset(20261214);
    expect(res.manifest.version).toBe('3.0.0');
    expect(res.manifest.leakageCount).toBe(0);
    expect(res.manifest.rejectedPiiOrUnsafeCount).toBe(0);
    expect(res.train.length).toBeGreaterThan(0);
    expect(res.valid.length).toBeGreaterThan(0);
    expect(res.eval.length).toBeGreaterThan(0);
    expect(res.train.length + res.valid.length + res.eval.length).toBe(res.manifest.acceptedCount);
    expect(Object.keys(res.manifest.domains).length).toBeGreaterThanOrEqual(8);
  });

  it('flags PII and API secret patterns', () => {
    expect(containsPiiOrUnsafeData('My SSN is 123-45-6789')).toBe(true);
    expect(containsPiiOrUnsafeData('Key: ghp_abcdefghijklmnopqrstuvwxyz123456')).toBe(true);
    expect(containsPiiOrUnsafeData('Explain REST vs GraphQL')).toBe(false);
  });
});

describe('HAYA v3 Profile-Scoped Bookmark & Tab Group Browser Tools', () => {
  it('executes add_bookmark, list_tab_groups, create_tab_group, and assign_tab_group', async () => {
    const registry = new ToolRegistry({} as any, {} as any);
    registerAllBrowserTools(registry);

    const addBookmark = vi.fn().mockReturnValue({ id: 'bm-1', url: 'https://example.com', title: 'Example' });
    const groups = [{ id: 'grp-1', title: 'Research', color: '#6366f1' }];
    const listGroups = vi.fn(() => groups);
    const createGroup = vi.fn((title: string, color: string) => {
      const g = { id: 'grp-2', title, color };
      groups.push(g);
      return g;
    });
    const assignTabToGroup = vi.fn().mockReturnValue(true);

    const ctx = {
      tabId: 'tab-1',
      tabManager: {
        getTab: vi.fn().mockReturnValue({
          info: { id: 'tab-1', url: 'https://example.com', title: 'Example', favicon: null, windowId: 'win-1' }
        }),
        listGroups,
        createGroup,
        assignTabToGroup
      },
      browserRepo: {
        addBookmark
      },
      cloudClient: {
        getActiveScope: () => 'account:user-123'
      }
    } as any;

    const bmTool = registry.get('add_bookmark');
    expect(bmTool).toBeDefined();
    const bmRes = await bmTool!.execute({}, ctx);
    expect(bmRes.success).toBe(true);
    expect(addBookmark).toHaveBeenCalledWith('https://example.com', 'Example', null, null, 'account:user-123');

    const listTool = registry.get('list_tab_groups');
    expect((await listTool!.execute({}, ctx)).success).toBe(true);
    expect(listGroups).toHaveBeenCalled();

    const createTool = registry.get('create_tab_group');
    const createRes = await createTool!.execute({ title: 'Work', color: '#10b981', tabIds: ['tab-1'] }, ctx);
    expect(createRes.success).toBe(true);
    expect(createGroup).toHaveBeenCalledWith('Work', '#10b981', 'win-1');
    expect(assignTabToGroup).toHaveBeenCalledWith('tab-1', 'grp-2');

    const assignTool = registry.get('assign_tab_group');
    const assignRes = await assignTool!.execute({ tabId: 'tab-1', groupId: null }, ctx);
    expect(assignRes.success).toBe(true);
    expect(assignTabToGroup).toHaveBeenCalledWith('tab-1', null);
  });
});
