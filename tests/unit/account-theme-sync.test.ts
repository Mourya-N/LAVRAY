import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startCloudServer, type BackendRuntime } from '../../src/backend/api/server';
import { loadBackendConfig } from '../../src/backend/config';
import { InMemoryCloudRepository } from '../../src/backend/db/memory-repository';
import { LavrayDatabase } from '@main/db/database';
import { BrowserRepository } from '@main/db/repositories/browser-repo';
import { AgentRepository } from '@main/db/repositories/agent-repo';
import { PlatformRepository } from '@main/db/repositories/platform-repo';
import { SecretVault } from '@main/security/secrets';
import { AuditLogger } from '@main/security/audit-logger';
import { MemoryService } from '@main/memory/memory-service';
import { MockModelProvider } from '@main/agent/providers/mock-provider';
import { SearchBackgroundService } from '@main/browser/search-background-service';
import { CloudClientService } from '@main/cloud/cloud-client';
import { DEFAULT_NEW_TAB_WIDGETS } from '@shared/types';
import { VALID_1X1_PNG } from './search-background.test';

describe('account theme, widget & search background sync', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()?.();
    }
  });

  it('does not sync in guest mode, saves theme/widgets/background when logged in, clears on logout, and restores on login', async () => {
    const repo = new InMemoryCloudRepository();
    const config = loadBackendConfig({
      NODE_ENV: 'test',
      LAVRAY_BACKEND_PORT: '0',
      LAVRAY_BACKEND_HOST: '127.0.0.1',
      LAVRAY_JWT_SECRET: 'test-jwt-secret-at-least-32-chars-long',
      LAVRAY_ALLOW_MOCK_SEARCH: 'true',
      LAVRAY_ALLOW_MOCK_AI: 'true'
    });
    const runtime: BackendRuntime = await startCloudServer({ config, repo });
    cleanups.push(() => runtime.stop());

    const apiBaseUrl = `http://127.0.0.1:${runtime.port}`;
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-acct-theme-sync-'));
    cleanups.push(() => fs.rmSync(tempDir, { recursive: true, force: true }));

    const db = new LavrayDatabase(path.join(tempDir, 'lavray.db'));
    cleanups.push(() => db.close());

    const browserRepo = new BrowserRepository(db.db);
    const agentRepo = new AgentRepository(db.db);
    const platformRepo = new PlatformRepository(db.db);
    const vault = new SecretVault(tempDir);
    const auditLogger = new AuditLogger(platformRepo);
    const memory = new MemoryService(platformRepo);
    const searchBgService = new SearchBackgroundService(platformRepo, tempDir);
    searchBgService.init();

    const fakeTabManager = { getAllTabs: () => [] } as never;
    const fakePerception = {} as never;

    const client = new CloudClientService(
      platformRepo,
      browserRepo,
      agentRepo,
      fakeTabManager,
      fakePerception,
      memory,
      vault,
      auditLogger,
      () => new MockModelProvider()
    );
    client.setSearchBackgroundService(searchBgService);
    platformRepo.setSetting('cloud.endpointUrl', apiBaseUrl);

    // 1. Guest mode (not logged in): changes stay local-only and never sync
    platformRepo.setSetting('ui.theme', 'orchid_glow');
    await client.syncPreferencesIfLoggedIn();
    expect(platformRepo.getSetting<number>('cloud.prefUpdatedAt', 0)).toBe(0);

    // 2. Register & log in -> update theme, widgets, and search background image -> sync to account
    await client.register({
      email: 'theme-sync@lavray.test',
      password: 'StrongPassword!2026',
      displayName: 'Theme Tester'
    });

    const samplePng = path.join(tempDir, 'wallpaper.png');
    fs.writeFileSync(samplePng, VALID_1X1_PNG);
    const staged = searchBgService.validateAndStageFile(samplePng);
    const appliedBg = searchBgService.applyStagedImage(staged.stageId, {
      position: 'cover',
      dimming: 30,
      blurPx: 4,
      enabled: true
    });
    expect(appliedBg.assetUrl).toBeTruthy();

    platformRepo.setSetting('ui.theme', 'midnight_horizon');
    platformRepo.setSetting('ui.newTabWidgets', {
      ...DEFAULT_NEW_TAB_WIDGETS,
      showAdTrackerStats: true,
      showShortcuts: true
    });

    await client.syncPreferencesIfLoggedIn();
    expect(platformRepo.getSetting<number>('cloud.prefUpdatedAt', 0)).toBeGreaterThan(0);

    // Update profile avatar while logged in -> synced to localProfileAvatarUrl
    await client.updateProfile({ avatarUrl: 'data:image/png;base64,iVBORw0KGgo=' });
    expect(platformRepo.getSetting<string | null>('profile.localAvatarUrl', null)).toBe(
      'data:image/png;base64,iVBORw0KGgo='
    );

    // 3. Sign out -> local appearance AND profile photo reset cleanly to guest defaults
    await client.logout();
    expect(platformRepo.getSetting('ui.theme', 'light')).toBe('light');
    expect(platformRepo.getSetting('ui.newTabWidgets', DEFAULT_NEW_TAB_WIDGETS).showAdTrackerStats).toBe(false);
    expect(platformRepo.getSetting<string | null>('profile.localAvatarUrl', null)).toBeNull();
    expect(platformRepo.getSetting<string | null>('profile.localName', null)).toBeNull();
    expect(searchBgService.getResolvedState().assetUrl).toBeNull();

    // 4. Sign back in -> account automatically restores theme, widgets, and uploaded search background image
    await client.login({
      email: 'theme-sync@lavray.test',
      password: 'StrongPassword!2026'
    });

    expect(platformRepo.getSetting('ui.theme', 'light')).toBe('midnight_horizon');
    const restoredWidgets = platformRepo.getSetting('ui.newTabWidgets', DEFAULT_NEW_TAB_WIDGETS);
    expect(restoredWidgets.showAdTrackerStats).toBe(true);
    expect(restoredWidgets.showShortcuts).toBe(true);

    const restoredBg = searchBgService.getResolvedState();
    expect(restoredBg.settings.enabled).toBe(true);
    expect(restoredBg.settings.originalName).toBe('wallpaper.png');
    expect(restoredBg.settings.dimming).toBe(30);
    expect(restoredBg.settings.blurPx).toBe(4);
    expect(restoredBg.assetUrl).toMatch(/^lavray-asset:\/\/bg\/bg-[a-f0-9]+\.png$/);
    expect(platformRepo.getSetting<string | null>('profile.localAvatarUrl', null)).toBe(
      'data:image/png;base64,iVBORw0KGgo='
    );
  });
});
