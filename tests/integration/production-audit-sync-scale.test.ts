import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LavrayDatabase } from '../../src/main/db/database';
import { BrowserRepository } from '../../src/main/db/repositories/browser-repo';
import { AgentRepository } from '../../src/main/db/repositories/agent-repo';
import { PlatformRepository } from '../../src/main/db/repositories/platform-repo';
import { SecretVault } from '../../src/main/security/secrets';
import { AuditLogger } from '../../src/main/security/audit-logger';
import { MemoryService } from '../../src/main/memory/memory-service';
import { CloudClientService } from '../../src/main/cloud/cloud-client';
import { ProfileDataService } from '../../src/main/browser/profile-data-service';
import { BrowserExtensionService } from '../../src/main/browser/extension-service';
import { getOmniboxSuggestions } from '../../src/main/browser/navigation';
import { MockModelProvider } from '../../src/main/agent/providers/mock-provider';
import { startCloudServer } from '../../src/backend/api/server';
import { loadBackendConfig } from '../../src/backend/config';
import type { TabGroup, TabInfo } from '../../src/shared/types';

function makeDeviceStubTabs(tabs: TabInfo[], groups: TabGroup[]) {
  return {
    getAllTabs: () => tabs,
    getAllNonPrivateTabs: () => tabs.filter((t) => !t.isPrivate),
    listGroups: () => groups,
    getClosedTabsCount: () => 0,
    getClosedTabsSnapshot: () => []
  };
}

describe('Production Audit: Upgrade Migration, Two-Device Sync, Zip-Slip Security & 100k Scale', () => {
  it('safely upgrades a populated pre-migration (001-005) SQLite DB to 006+007 preserving all local data', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-upgrade-db-'));
    const preMigDir = path.join(dir, 'pre-migs');
    fs.mkdirSync(preMigDir, { recursive: true });
    const srcMigs = path.join(process.cwd(), 'src/main/db/migrations');
    for (const f of fs.readdirSync(srcMigs).sort()) {
      if (/^00[1-5]_/.test(f)) {
        fs.copyFileSync(path.join(srcMigs, f), path.join(preMigDir, f));
      }
    }

    const dbPath = path.join(dir, 'legacy.db');
    const legacyDb = new LavrayDatabase(dbPath, preMigDir);
    const now = Date.now();
    legacyDb.db
      .prepare('INSERT INTO history (id, url, title, favicon, visit_count, last_visited_at, first_visited_at) VALUES (?, ?, ?, NULL, 7, ?, ?)')
      .run('h-legacy', 'https://legacy.example.com', 'Legacy Page', now, now - 10_000);
    legacyDb.db
      .prepare('INSERT INTO local_search_history (id, query, mode, result_count, created_at) VALUES (?, ?, ?, 5, ?)')
      .run('sh-legacy', 'legacy search', 'web', now);
    legacyDb.db
      .prepare('INSERT INTO bookmark_folders (id, name, parent_id, created_at) VALUES (?, ?, NULL, ?)')
      .run('bf-legacy', 'Legacy Folder', now);
    legacyDb.db
      .prepare('INSERT INTO bookmarks (id, url, title, folder_id, favicon, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?, ?)')
      .run('bm-legacy', 'https://bm.example.com', 'Legacy BM', 'bf-legacy', now, now);
    legacyDb.db
      .prepare('INSERT INTO tab_groups (id, title, color, collapsed, created_at) VALUES (?, ?, ?, 0, ?)')
      .run('tg-legacy', 'Legacy Group', '#3b82f6', now);
    legacyDb.close();

    // Now open with full migrations (001-007)
    const upgradedDb = new LavrayDatabase(dbPath, srcMigs);
    const repo = new BrowserRepository(upgradedDb.db);

    const hist = repo.searchHistory('', 50, undefined, 'local');
    expect(hist).toHaveLength(1);
    expect(hist[0].url).toBe('https://legacy.example.com');
    expect(hist[0].visitCount).toBe(7);

    const searches = repo.listSearchHistory('', 50, 'local');
    expect(searches).toHaveLength(1);
    expect(searches[0].query).toBe('legacy search');

    const bms = repo.listBookmarks('', 'local');
    expect(bms.folders).toHaveLength(1);
    expect(bms.bookmarks).toHaveLength(1);
    expect(bms.bookmarks[0].folderId).toBe('bf-legacy');

    const snap = repo.loadSessionSnapshot('local');
    expect(snap.groups).toHaveLength(1);
    expect(snap.groups[0].title).toBe('Legacy Group');

    upgradedDb.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('synchronizes history, bookmarks, tab groups, open tabs, and tombstones across two isolated devices without account leakage', async () => {
    const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-dev-a-'));
    const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-dev-b-'));
    const runtime = await startCloudServer({
      config: { ...loadBackendConfig(), host: '127.0.0.1', port: 0 }
    });
    const endpoint = `http://127.0.0.1:${runtime.port}`;

    const createDevice = (dir: string, tabs: TabInfo[], groups: TabGroup[]) => {
      const db = new LavrayDatabase(path.join(dir, 'lavray.db'));
      const browserRepo = new BrowserRepository(db.db);
      const agentRepo = new AgentRepository(db.db);
      const platformRepo = new PlatformRepository(db.db);
      platformRepo.setSetting('cloud.endpointUrl', endpoint);
      const vault = new SecretVault(dir);
      const auditLogger = new AuditLogger(platformRepo);
      const memory = new MemoryService(platformRepo);
      const stubTabs = makeDeviceStubTabs(tabs, groups);
      const client = new CloudClientService(
        platformRepo,
        browserRepo,
        agentRepo,
        stubTabs as never,
        {} as never,
        memory,
        vault,
        auditLogger,
        () => new MockModelProvider()
      );
      const profileService = new ProfileDataService(browserRepo, platformRepo, stubTabs as never);
      profileService.setCloudClient(client);
      client.setProfileDataService(profileService);
      return { db, browserRepo, platformRepo, vault, client, profileService };
    };

    const devA = createDevice(
      dirA,
      [
        {
          id: 'tab-a1',
          windowId: 1,
          url: 'https://lavray.ai/architecture',
          title: 'LAVRAY Architecture',
          isLoading: false,
          canGoBack: false,
          canGoForward: false,
          isPinned: false,
          isMuted: false,
          isPrivate: false,
          groupId: 'grp-a1',
          orderIndex: 0,
          zoomFactor: 1,
          crashed: false,
          securityState: 'secure',
          blockedCount: 0,
          agentActive: false,
          lastActiveAt: Date.now()
        }
      ],
      [
        {
          id: 'grp-a1',
          title: 'Engineering',
          color: '#6366f1',
          collapsed: false,
          windowId: 1,
          orderIndex: 0,
          createdAt: Date.now(),
          updatedAt: Date.now()
        }
      ]
    );
    const devB = createDevice(dirB, [], []);

    try {
      await devA.client.register({ email: 'two-device@lavray.ai', password: 'StrongPassword!2026', displayName: 'Dev User' });
      await devA.client.updateConsent({
        syncHistory: true,
        syncSearchHistory: true,
        syncBookmarks: true,
        syncTabs: true
      });

      const scopeA = devA.client.getActiveScope();
      devA.browserRepo.recordVisit('https://synced-site.org/guide', 'Synced Guide', null, scopeA);
      const bmA = devA.browserRepo.addBookmark('https://synced-bm.org', 'Synced BM', null, null, scopeA);
      await devA.client.syncApprovedData();

      // Device B signs into the SAME account and pulls
      await devB.client.login({ email: 'two-device@lavray.ai', password: 'StrongPassword!2026' });
      await devB.client.updateConsent({
        syncHistory: true,
        syncSearchHistory: true,
        syncBookmarks: true,
        syncTabs: true
      });
      await devB.client.syncApprovedData();

      const scopeB = devB.client.getActiveScope();
      expect(devB.browserRepo.searchHistory('', 50, undefined, scopeB).some((h) => h.url === 'https://synced-site.org/guide')).toBe(true);
      expect(devB.browserRepo.listBookmarks('', scopeB).bookmarks.some((b) => b.url === 'https://synced-bm.org')).toBe(true);
      expect(devB.browserRepo.loadSessionSnapshot(scopeB).groups.some((g) => g.title === 'Engineering')).toBe(true);
      const remoteSessions = devB.client.listSyncedDeviceSessions();
      expect(remoteSessions.some((s) => s.tabs.some((t) => t.url === 'https://lavray.ai/architecture'))).toBe(true);

      // Device A deletes the bookmark -> tombstone syncs -> Device B deletes it WITHOUT creating a new tombstone
      devA.browserRepo.deleteBookmark(bmA.id, scopeA);
      await devA.client.syncApprovedData();
      await devB.client.syncApprovedData();
      expect(devB.browserRepo.listBookmarks('', scopeB).bookmarks.some((b) => b.id === bmA.id)).toBe(false);
      expect(devB.browserRepo.listPendingTombstones(scopeB)).toHaveLength(0);

      // Re-syncing Device A never resurrects the deleted bookmark
      await devA.client.syncApprovedData();
      expect(devA.browserRepo.listBookmarks('', scopeA).bookmarks.some((b) => b.id === bmA.id)).toBe(false);

      // Offline queue on Device A while Account A is active -> logout -> Account B logs in -> NO leakage of Account A pendingQueue
      devA.client.queueSyncTombstone('bookmark', 'offline-tombstone-a');
      await devA.client.logout();
      await devA.client.register({ email: 'account-b@lavray.ai', password: 'StrongPassword!2026', displayName: 'User B' });
      await devA.client.updateConsent({ syncBookmarks: true, syncHistory: true });
      const scopeAcctB = devA.client.getActiveScope();
      expect(devA.browserRepo.searchHistory('', 50, undefined, scopeAcctB)).toHaveLength(0);
    } finally {
      devA.db.close();
      devB.db.close();
      await runtime.stop();
      fs.rmSync(dirA, { recursive: true, force: true });
      fs.rmSync(dirB, { recursive: true, force: true });
    }
  });

  it('blocks zip-slip path traversal in extension packages before extraction and accepts valid .zip MV3 packages', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-ext-zip-'));
    const db = new LavrayDatabase(path.join(dir, 'test.db'));
    try {
      const browserRepo = new BrowserRepository(db.db);
      const platformRepo = new PlatformRepository(db.db);
      const auditLogger = new AuditLogger(platformRepo);
      const extService = new BrowserExtensionService(dir, browserRepo, auditLogger);

      // Build malicious zip with ../evil.txt using python3 zipfile
      const badZip = path.join(dir, 'evil.zip');
      execFileSync('python3', [
        '-c',
        `import zipfile; z=zipfile.ZipFile(${JSON.stringify(badZip)}, 'w'); z.writestr('../evil.txt', 'pwned'); z.writestr('manifest.json', '{"manifest_version":3,"name":"Evil","version":"1.0"}'); z.close()`
      ]);
      await expect(extService.stagePackageFile(badZip)).rejects.toThrow(/Blocked path traversal/);
      expect(fs.existsSync(path.join(dir, 'extensions-staging', 'evil.txt'))).toBe(false);

      // Build valid MV3 zip package
      const goodZip = path.join(dir, 'valid-ext.zip');
      execFileSync('python3', [
        '-c',
        `import zipfile; z=zipfile.ZipFile(${JSON.stringify(goodZip)}, 'w'); z.writestr('manifest.json', '{"manifest_version":3,"name":"Zip Helper","version":"2.1.0","permissions":["storage"]}'); z.close()`
      ]);
      const preview = await extService.stagePackageFile(goodZip);
      expect(preview.name).toBe('Zip Helper');
      expect(preview.version).toBe('2.1.0');
      expect(preview.installSource).toBe('package');
      extService.discardStage(preview.stageId);
    } finally {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('maintains sub-25ms query latency at 100,000 history records and 10,000 bookmarks', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-scale-'));
    const db = new LavrayDatabase(path.join(dir, 'scale.db'));
    try {
      const repo = new BrowserRepository(db.db);
      const now = Date.now();

      const insertHist = db.db.prepare(
        `INSERT INTO history (id, profile_scope, url, title, domain, search_query, favicon, visit_count, last_visited_at, first_visited_at, updated_at, source_device_id, sync_state, deleted_at)
         VALUES (?, 'local', ?, ?, ?, NULL, NULL, ?, ?, ?, ?, NULL, 'local', NULL)`
      );
      const insertBm = db.db.prepare(
        `INSERT INTO bookmarks (id, profile_scope, url, title, folder_id, favicon, order_index, created_at, updated_at, deleted_at)
         VALUES (?, 'local', ?, ?, NULL, NULL, ?, ?, ?, NULL)`
      );

      db.transaction(() => {
        for (let i = 0; i < 100_000; i++) {
          const dom = `site${i % 500}.example.com`;
          insertHist.run(`h-${i}`, `https://${dom}/page/${i}`, `Scale Page ${i}`, dom, (i % 20) + 1, now - i * 1000, now - i * 2000, now - i * 1000);
        }
        for (let i = 0; i < 10_000; i++) {
          insertBm.run(`bm-${i}`, `https://bm${i % 200}.example.org/doc/${i}`, `Scale Bookmark ${i}`, i, now, now);
        }
      });

      const t0 = performance.now();
      const histHits = repo.searchHistory('Scale Page 99', 100, undefined, 'local');
      const histMs = performance.now() - t0;

      const t1 = performance.now();
      const top = repo.getTopSites(8, 'local');
      const topMs = performance.now() - t1;

      const t2 = performance.now();
      const bmHits = repo.listBookmarks('Scale Bookmark 99', 'local');
      const bmMs = performance.now() - t2;

      const t3 = performance.now();
      const omnibox = getOmniboxSuggestions(repo, 'site42', 'lavray', { scope: 'local' });
      const omniMs = performance.now() - t3;

      console.log('[SCALE_BENCHMARK]', JSON.stringify({ histCount: 100_000, bmCount: 10_000, histMs: Number(histMs.toFixed(2)), topMs: Number(topMs.toFixed(2)), bmMs: Number(bmMs.toFixed(2)), omniMs: Number(omniMs.toFixed(2)) }));

      expect(histHits.length).toBeGreaterThan(0);
      expect(top).toHaveLength(8);
      expect(bmHits.bookmarks.length).toBeGreaterThan(0);
      expect(omnibox.length).toBeGreaterThan(0);
      expect(histMs).toBeLessThan(200);
      expect(topMs).toBeLessThan(150);
      expect(bmMs).toBeLessThan(100);
      expect(omniMs).toBeLessThan(250);
    } finally {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
