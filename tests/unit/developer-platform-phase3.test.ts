import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { interpolateTemplate } from '../../src/shared/dev-workbench-utils';
import { ApiWorkbenchService } from '../../src/main/cloud/api-workbench-service';
import { CDPManager } from '../../src/main/cdp/cdp-manager';
import { DevInspectorService } from '../../src/main/cdp/dev-inspector';
import { LavrayDatabase } from '../../src/main/db/database';
import { PlatformRepository } from '../../src/main/db/repositories/platform-repo';
import { SecretVault } from '../../src/main/security/secrets';

describe('LAVRAY Developer Platform Phase 3 — DOM Picker, API Environments & Security Regressions', () => {
  it('interpolates {{var}} in a single non-recursive pass and redacts secrets in previews', () => {
    const vars = {
      baseUrl: 'https://api.example.com',
      apiVersion: 'v2',
      recursiveTrap: '{{nestedSecret}}'
    };
    const secrets = {
      token: 'secret-bearer-xyz',
      nestedSecret: 'MUST_NOT_EXPAND'
    };

    const urlRes = interpolateTemplate('{{baseUrl}}/{{apiVersion}}/users?missing={{nope}}', vars, secrets);
    expect(urlRes.resolved).toBe('https://api.example.com/v2/users?missing={{nope}}');
    expect(urlRes.missingVars).toEqual(['nope']);

    const hdrRes = interpolateTemplate('Bearer {{token}} {{recursiveTrap}}', vars, secrets);
    expect(hdrRes.resolved).toBe('Bearer secret-bearer-xyz {{nestedSecret}}');
    expect(hdrRes.redactedPreview).toBe('Bearer [SECRET:token] {{nestedSecret}}');
    expect(hdrRes.usedSecrets).toEqual(['token']);
  });

  it('validates fully resolved {{baseUrl}} against SSRF and injects Vault secrets only in main-process outbound fetch', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-env-ssrf-'));
    const db = new LavrayDatabase(path.join(dir, 'lavray.db'));
    const repo = new PlatformRepository(db.db);
    const vault = new SecretVault(dir);

    vault.setApiSecret('env:prod:apiToken', 'prod-secret-999');
    repo.setSetting('dev.api.environments', {
      prod: { baseUrl: 'https://8.8.8.8', apiVersion: 'v3' },
      ssrf: { baseUrl: 'http://169.254.169.254' },
      local: { baseUrl: 'http://127.0.0.1:9000' }
    });

    let seenUrl = '';
    let seenAuth = '';
    const mockFetch: typeof fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      seenUrl = String(url);
      seenAuth = ((init?.headers ?? {}) as Record<string, string>).Authorization || '';
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const svc = new ApiWorkbenchService(repo, vault, mockFetch);

    try {
      // SSRF via {{baseUrl}} must be blocked
      await expect(
        svc.executeRequest({
          method: 'GET',
          url: '{{baseUrl}}/latest/meta-data/',
          environmentName: 'ssrf'
        })
      ).rejects.toThrow();

      // Localhost via {{baseUrl}} blocked unless allowLocalhost is true
      await expect(
        svc.executeRequest({
          method: 'GET',
          url: '{{baseUrl}}/health',
          environmentName: 'local',
          allowLocalhost: false
        })
      ).rejects.toThrow();

      // Missing variable fails fast
      await expect(
        svc.executeRequest({
          method: 'GET',
          url: '{{unknownVar}}/items',
          environmentName: 'prod'
        })
      ).rejects.toThrow(/Unresolved URL variables/);

      // Valid env + secret interpolation
      const ok = await svc.executeRequest({
        method: 'GET',
        url: '{{baseUrl}}/{{apiVersion}}/status',
        headers: { Authorization: 'Bearer {{apiToken}}' },
        environmentName: 'prod'
      });
      expect(ok.status).toBe(200);
      expect(seenUrl).toBe('https://8.8.8.8/v3/status');
      expect(seenAuth).toBe('Bearer prod-secret-999');
    } finally {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('manages interactive DOM picker lifecycle, inspectNodeRequested resolution, and navigation/cancel cleanup', async () => {
    const sentCommands: Array<{ method: string; params: Record<string, unknown> }> = [];
    class FakeDebugger extends EventEmitter {
      attached = false;
      isAttached() {
        return this.attached;
      }
      attach() {
        this.attached = true;
      }
      async sendCommand(method: string, params: Record<string, unknown> = {}) {
        sentCommands.push({ method, params });
        if (method === 'DOM.pushNodesByBackendIdsToFrontend') return { nodeIds: [42] };
        if (method === 'DOM.describeNode') {
          return { node: { backendNodeId: 777, nodeName: 'BUTTON', childNodeCount: 0, attributes: ['id', 'save-btn', 'class', 'primary btn'] } };
        }
        if (method === 'DOM.getOuterHTML') return { outerHTML: '<button id="save-btn" class="primary btn">Save</button>' };
        return {};
      }
    }
    class FakeWebContents extends EventEmitter {
      debugger = new FakeDebugger();
      destroyed = false;
      isDestroyed() {
        return this.destroyed;
      }
    }

    const cdp = new CDPManager();
    const inspector = new DevInspectorService(cdp);
    const wc = new FakeWebContents();

    let pickedNode: { tag: string; id: string; cssSelector: string } | null = null;
    await inspector.startDomPicker('tab-1', wc as never, (node) => {
      pickedNode = node;
    });

    expect(inspector.isPickerActive('tab-1')).toBe(true);
    expect(sentCommands.some((c) => c.method === 'Overlay.setInspectMode' && c.params.mode === 'searchForNode')).toBe(true);

    // Simulate user clicking element in page
    wc.debugger.emit('message', {}, 'Overlay.inspectNodeRequested', { backendNodeId: 777 });
    await new Promise((r) => setTimeout(r, 20));

    expect(inspector.isPickerActive('tab-1')).toBe(false);
    expect(pickedNode).not.toBeNull();
    const resolvedPick = pickedNode!;
    expect(resolvedPick.tag).toBe('button');
    expect(resolvedPick.id).toBe('save-btn');
    expect(resolvedPick.cssSelector).toBe('#save-btn');
    expect(sentCommands.some((c) => c.method === 'Overlay.setInspectMode' && c.params.mode === 'none')).toBe(true);

    // Verify navigation while picker active exits inspect mode cleanly
    await inspector.startDomPicker('tab-1', wc as never, () => {});
    expect(inspector.isPickerActive('tab-1')).toBe(true);
    wc.emit('did-start-navigation');
    expect(inspector.isPickerActive('tab-1')).toBe(false);
  });
});
