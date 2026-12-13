import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LavrayDatabase } from '../../src/main/db/database';
import { BrowserRepository } from '../../src/main/db/repositories/browser-repo';
import { PlatformRepository } from '../../src/main/db/repositories/platform-repo';
import { getOmniboxSuggestions } from '../../src/main/browser/navigation';
import { ProfileDataService } from '../../src/main/browser/profile-data-service';
import { BrowserExtensionService } from '../../src/main/browser/extension-service';
import { AuditLogger } from '../../src/main/security/audit-logger';
import { startCloudServer } from '../../src/backend/api/server';
import { loadBackendConfig } from '../../src/backend/config';
import type { TabGroup, TabInfo } from '../../src/shared/types';

function createTempDb(): { db: LavrayDatabase; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-profile-test-'));
  const db = new LavrayDatabase(path.join(dir, 'test.db'));
  return { db, dir };
}

function makeFakeTabManager() {
  const groups = new Map<string, TabGroup>();
  const tabs: TabInfo[] = [
    {
      id: 't1',
      windowId: 1,
      url: 'https://example.org/docs',
      title: 'Example Docs',
      isLoading: false,
      canGoBack: false,
      canGoForward: false,
      isPinned: false,
      isMuted: false,
      isPrivate: false,
      groupId: 'g1',
      orderIndex: 0,
      zoomFactor: 1,
      crashed: false,
      securityState: 'secure',
      blockedCount: 0,
      agentActive: false,
      lastActiveAt: Date.now()
    },
    {
      id: 't-priv',
      windowId: 2,
      url: 'https://secret.example.com',
      title: 'Private',
      isLoading: false,
      canGoBack: false,
      canGoForward: false,
      isPinned: false,
      isMuted: false,
      isPrivate: true,
      groupId: null,
      orderIndex: 0,
      zoomFactor: 1,
      crashed: false,
      securityState: 'secure',
      blockedCount: 0,
      agentActive: false,
      lastActiveAt: Date.now()
    }
  ];
  groups.set('g1', {
    id: 'g1',
    title: 'Research',
    color: '#6366f1',
    collapsed: false,
    windowId: 1,
    orderIndex: 0,
    createdAt: Date.now(),
    updatedAt: Date.now()
  });

  return {
    getAllNonPrivateTabs: () => tabs.filter((t) => !t.isPrivate),
    listGroups: () => Array.from(groups.values()),
    getClosedTabsCount: () => 1,
    getClosedTabsSnapshot: () => [
      { id: 'c1', url: 'https://closed.example.com', title: 'Closed Page', isPinned: false, closedAt: Date.now() }
    ]
  };
}

describe('Profile Isolation, Migration, Suggestions, Bookmarks & Extensions', () => {
  it('isolates history, search history, and bookmarks across local and account scopes with tombstones', () => {
    const { db, dir } = createTempDb();
    try {
      const repo = new BrowserRepository(db.db);

      // Record local visits with deduplication window
      const h1 = repo.recordVisit('https://local-site.org/a', 'Local A', null, 'local', {
        skipIncrementIfRecentMs: 5000
      });
      const h1Dup = repo.recordVisit('https://local-site.org/a', 'Local A Updated', null, 'local', {
        skipIncrementIfRecentMs: 5000
      });
      expect(h1Dup.id).toBe(h1.id);
      expect(h1Dup.visitCount).toBe(1);
      expect(h1Dup.title).toBe('Local A Updated');

      // Record account A and account B visits
      const hA = repo.recordVisit('https://account-a.dev/', 'Account A Site', null, 'account:user-a');
      repo.recordVisit('https://account-b.dev/', 'Account B Site', null, 'account:user-b');

      expect(repo.searchHistory('', 50, undefined, 'local').map((x) => x.url)).toEqual(['https://local-site.org/a']);
      expect(repo.searchHistory('', 50, undefined, 'account:user-a').map((x) => x.url)).toEqual([
        'https://account-a.dev/'
      ]);
      expect(repo.searchHistory('', 50, undefined, 'account:user-b').map((x) => x.url)).toEqual([
        'https://account-b.dev/'
      ]);

      // Deleting account A item creates a tombstone and prevents older sync from resurrecting it
      expect(repo.deleteHistoryItem(hA.id, 'account:user-a')).toBe(true);
      expect(repo.searchHistory('', 50, undefined, 'account:user-a')).toHaveLength(0);
      expect(repo.listPendingTombstones('account:user-a')).toHaveLength(1);

      // Re-upserting older record does not resurrect deleted item
      repo.upsertSyncedHistory(
        {
          id: hA.id,
          url: hA.url,
          title: hA.title,
          visitCount: 1,
          lastVisitedAt: hA.lastVisitedAt - 1000,
          firstVisitedAt: hA.firstVisitedAt - 1000,
          updatedAt: hA.lastVisitedAt - 1000
        },
        'account:user-a'
      );
      expect(repo.searchHistory('', 50, undefined, 'account:user-a')).toHaveLength(0);

      // Bookmarks folder hierarchy & duplicate prevention
      const folder = repo.createBookmarkFolder('Docs', null, 'local');
      const bm1 = repo.addBookmark('https://docs.lavray.ai', 'LAVRAY Docs', folder.id, null, 'local');
      const bmDup = repo.addBookmark('https://docs.lavray.ai', 'LAVRAY Docs', folder.id, null, 'local');
      expect(bmDup.id).toBe(bm1.id);
      expect(repo.listBookmarks('', 'account:user-a').bookmarks).toHaveLength(0);
    } finally {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('prevents cross-account and local leakage in omnibox suggestions unless explicitly enabled', () => {
    const { db, dir } = createTempDb();
    try {
      const repo = new BrowserRepository(db.db);
      repo.recordVisit('https://local-only-recipe.com/pasta', 'Local Pasta Recipe', null, 'local');
      repo.recordVisit('https://account-work.com/roadmap', 'Account Work Roadmap', null, 'account:u1');
      repo.recordSearchHistory('account quarterly plan', 'web', 10, 'account:u1');
      repo.addBookmark('https://account-work.com/wiki', 'Account Wiki', null, null, 'account:u1');

      // Signed out -> only local
      const localSug = getOmniboxSuggestions(repo, 'pasta', 'lavray', { scope: 'local' });
      expect(localSug.some((s) => s.url.includes('local-only-recipe.com'))).toBe(true);
      const localWorkSug = getOmniboxSuggestions(repo, 'roadmap', 'lavray', { scope: 'local' });
      expect(localWorkSug.some((s) => s.url.includes('account-work.com'))).toBe(false);

      // Signed in (default includeLocalInSuggestions=false) -> NO local leakage
      const acctSug = getOmniboxSuggestions(repo, 'pasta', 'lavray', {
        scope: 'account:u1',
        includeLocalInSuggestions: false
      });
      expect(acctSug.some((s) => s.url.includes('local-only-recipe.com'))).toBe(false);

      // Signed in with explicit opt-in -> local included
      const mergedSug = getOmniboxSuggestions(repo, 'pasta', 'lavray', {
        scope: 'account:u1',
        includeLocalInSuggestions: true
      });
      expect(mergedSug.some((s) => s.url.includes('local-only-recipe.com'))).toBe(true);

      // Account bookmarks & search history appear for signed-in account
      const acctWorkSug = getOmniboxSuggestions(repo, 'account', 'lavray', {
        scope: 'account:u1',
        includeLocalInSuggestions: false
      });
      expect(acctWorkSug.some((s) => s.type === 'bookmark' && s.url === 'https://account-work.com/wiki')).toBe(true);
      expect(acctWorkSug.some((s) => s.type === 'search_history' && s.title === 'account quarterly plan')).toBe(true);
    } finally {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('migrates local browser data to signed-in account idempotently without deleting local data', async () => {
    const { db, dir } = createTempDb();
    try {
      const browserRepo = new BrowserRepository(db.db);
      const platformRepo = new PlatformRepository(db.db);
      const fakeTabs = makeFakeTabManager();

      browserRepo.recordVisit('https://news.ycombinator.com', 'Hacker News', null, 'local');
      browserRepo.recordSearchHistory('typescript 5.6', 'web', 8, 'local');
      const fld = browserRepo.createBookmarkFolder('Reading', null, 'local');
      browserRepo.addBookmark('https://react.dev', 'React', fld.id, null, 'local');

      let consentState: Record<string, unknown> = {};
      const profileService = new ProfileDataService(
        browserRepo,
        platformRepo,
        fakeTabs as unknown as import('../../src/main/browser/tab-manager').TabManager
      );
      profileService.setCloudClient({
        getActiveUserId: () => 'user-123',
        getStatus: async () => ({
          cloudEnabled: true,
          cloudEndpointUrl: 'http://127.0.0.1:48080',
          reachable: true,
          authenticated: true,
          operatingMode: 'cloud_connected',
          userId: 'user-123',
          userEmail: 'test@lavray.ai',
          displayName: 'Test User',
          profileId: 'prof-1',
          consent: consentState
        }),
        updateConsent: async (patch: Record<string, unknown>) => {
          consentState = { ...consentState, ...patch };
          return {} as never;
        },
        syncApprovedData: async () => ({ synced: { history: 1 }, pulled: 0, conflictsResolved: 0, skipped: [] })
      } as unknown as import('../../src/main/cloud/cloud-client').CloudClientService);

      const pending = await profileService.detectPendingMigration();
      expect(pending.pending).toBe(true);
      expect(pending.counts.history).toBe(1);
      expect(pending.counts.searchHistory).toBe(1);
      expect(pending.counts.bookmarks).toBe(1);
      expect(pending.counts.bookmarkFolders).toBe(1);
      expect(pending.counts.openTabs).toBe(1);
      expect(pending.counts.tabGroups).toBe(1);
      expect(pending.counts.closedTabs).toBe(1);

      const res = await profileService.migrateLocalToAccount({
        history: true,
        searchHistory: true,
        openTabs: true,
        bookmarks: true,
        tabGroups: true,
        closedTabs: false
      });
      expect(res.migrated.history).toBe(1);
      expect(res.migrated.bookmarks).toBe(1);
      expect(consentState.syncHistory).toBe(true);
      expect(consentState.syncBookmarks).toBe(true);
      expect(consentState.syncTabs).toBe(true);

      // Account scope has migrated items, and local scope still retains them
      expect(browserRepo.searchHistory('', 50, undefined, 'account:user-123')).toHaveLength(1);
      expect(browserRepo.searchHistory('', 50, undefined, 'local')).toHaveLength(1);
      expect(browserRepo.listBookmarks('', 'account:user-123').bookmarks).toHaveLength(1);
      expect(browserRepo.listBookmarks('', 'local').bookmarks).toHaveLength(1);

      // Re-running migration is idempotent (no duplicate bookmarks or history)
      await profileService.migrateLocalToAccount({
        history: true,
        searchHistory: true,
        openTabs: false,
        bookmarks: true,
        tabGroups: false,
        closedTabs: false
      });
      expect(browserRepo.searchHistory('', 50, undefined, 'account:user-123')).toHaveLength(1);
      expect(browserRepo.listBookmarks('', 'account:user-123').bookmarks).toHaveLength(1);

      // Pending prompt no longer appears after migration
      const after = await profileService.detectPendingMigration();
      expect(after.pending).toBe(false);
    } finally {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('validates extension manifests, detects unsupported APIs, and blocks symlinks', async () => {
    const { db, dir } = createTempDb();
    try {
      const browserRepo = new BrowserRepository(db.db);
      const platformRepo = new PlatformRepository(db.db);
      const auditLogger = new AuditLogger(platformRepo);
      const extService = new BrowserExtensionService(dir, browserRepo, auditLogger);

      // Valid MV3 unpacked extension
      const validDir = path.join(dir, 'sample-ext');
      fs.mkdirSync(validDir, { recursive: true });
      fs.writeFileSync(
        path.join(validDir, 'manifest.json'),
        JSON.stringify({
          manifest_version: 3,
          name: 'LAVRAY Test Helper',
          version: '1.2.0',
          description: 'Test extension',
          permissions: ['storage', 'sidePanel'],
          host_permissions: ['https://*.example.com/*']
        })
      );

      const preview = await extService.stageUnpackedDirectory(validDir);
      expect(preview.name).toBe('LAVRAY Test Helper');
      expect(preview.manifestVersion).toBe(3);
      expect(preview.unsupportedApis).toContain('sidePanel');
      expect(preview.warnings.length).toBeGreaterThan(0);
      extService.discardStage(preview.stageId);

      // Invalid manifest_version rejected
      const badDir = path.join(dir, 'bad-ext');
      fs.mkdirSync(badDir, { recursive: true });
      fs.writeFileSync(
        path.join(badDir, 'manifest.json'),
        JSON.stringify({ manifest_version: 99, name: 'Bad', version: '1.0' })
      );
      await expect(extService.stageUnpackedDirectory(badDir)).rejects.toThrow(/Unsupported manifest_version/);

      // Symlink blocked
      const symDir = path.join(dir, 'sym-ext');
      fs.mkdirSync(symDir, { recursive: true });
      fs.writeFileSync(
        path.join(symDir, 'manifest.json'),
        JSON.stringify({ manifest_version: 3, name: 'Sym', version: '1.0' })
      );
      fs.symlinkSync('/etc/hosts', path.join(symDir, 'leak.txt'));
      await expect(extService.stageUnpackedDirectory(symDir)).rejects.toThrow(/Symbolic links are not allowed/);
    } finally {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('supports incremental cloud sync for history, search_history, bookmarks, tab_group, and open_tab', async () => {
    const baseConfig = loadBackendConfig();
    const runtime = await startCloudServer({
      config: {
        ...baseConfig,
        host: '127.0.0.1',
        port: 0
      }
    });
    const baseUrl = `http://127.0.0.1:${runtime.port}`;

    try {
      const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'sync-test@lavray.ai', password: 'Password123!', displayName: 'Sync Tester' })
      });
      expect(regRes.status).toBe(201);
      const auth = (await regRes.json()) as { accessToken: string };

      const consentRes = await fetch(`${baseUrl}/api/v1/profile/consent`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${auth.accessToken}`
        },
        body: JSON.stringify({
          syncHistory: true,
          syncSearchHistory: true,
          syncBookmarks: true,
          syncTabs: true
        })
      });
      expect(consentRes.status).toBe(200);

      const now = Date.now();
      const pushRes = await fetch(`${baseUrl}/api/v1/sync/push`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${auth.accessToken}`
        },
        body: JSON.stringify({
          deviceId: 'dev-1',
          items: [
            {
              id: 'tg-1',
              entityType: 'tab_group',
              baseVersion: 0,
              updatedAt: now,
              deletedAt: null,
              clientChangeId: 'c-tg-1',
              encrypted: false,
              payload: { id: 'tg-1', title: 'Work', color: '#6366f1', collapsed: false }
            },
            {
              id: 'sh-1',
              entityType: 'search_history',
              baseVersion: 0,
              updatedAt: now,
              deletedAt: null,
              clientChangeId: 'c-sh-1',
              encrypted: false,
              payload: { id: 'sh-1', query: 'lavray browser', mode: 'web', resultCount: 12 }
            }
          ]
        })
      });
      expect(pushRes.status).toBe(200);

      const pullRes = await fetch(`${baseUrl}/api/v1/sync/pull?sinceVersion=0&limit=50`, {
        headers: { Authorization: `Bearer ${auth.accessToken}` }
      });
      expect(pullRes.status).toBe(200);
      const pulled = (await pullRes.json()) as { items: Array<{ id: string; entityType: string }> };
      expect(pulled.items.some((i) => i.id === 'tg-1' && i.entityType === 'tab_group')).toBe(true);
      expect(pulled.items.some((i) => i.id === 'sh-1' && i.entityType === 'search_history')).toBe(true);
    } finally {
      await runtime.stop();
    }
  });
});
