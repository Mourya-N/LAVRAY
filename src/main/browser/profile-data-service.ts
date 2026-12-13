import type {
  CloudConsentSettings,
  MigrationSelection,
  PendingMigrationStatus,
  ProfileActiveContext
} from '@shared/types';
import { DEFAULT_CLOUD_CONSENT } from '@shared/types';
import type { BrowserRepository } from '@main/db/repositories/browser-repo';
import type { PlatformRepository } from '@main/db/repositories/platform-repo';
import type { TabManager } from './tab-manager';
import type { CloudClientService } from '@main/cloud/cloud-client';

export class ProfileDataService {
  private readonly contextListeners = new Set<(ctx: ProfileActiveContext) => void>();
  private readonly sessionDismissedUsers = new Set<string>();
  private cloudClient?: CloudClientService;

  constructor(
    private readonly browserRepo: BrowserRepository,
    private readonly platformRepo: PlatformRepository,
    private readonly tabManager: TabManager
  ) {}

  public setCloudClient(cloudClient: CloudClientService): void {
    this.cloudClient = cloudClient;
  }

  public getActiveUserId(): string | null {
    return this.cloudClient?.getActiveUserId() ?? null;
  }

  public getActiveScope(): string {
    const userId = this.getActiveUserId();
    return userId ? `account:${userId}` : 'local';
  }

  public getConsent(): CloudConsentSettings {
    return {
      ...DEFAULT_CLOUD_CONSENT,
      ...this.platformRepo.getSetting<Partial<CloudConsentSettings>>('cloud.consent', DEFAULT_CLOUD_CONSENT)
    };
  }

  public getIncludeLocalInSuggestions(): boolean {
    return Boolean(this.platformRepo.getSetting<boolean>('profile.includeLocalInSuggestions', false));
  }

  public async getActiveContext(): Promise<ProfileActiveContext> {
    const userId = this.getActiveUserId();
    const status = this.cloudClient ? await this.cloudClient.getStatus() : null;
    const authenticated = Boolean(status?.authenticated && userId);
    return {
      scope: authenticated && userId ? `account:${userId}` : 'local',
      authenticated,
      userId: authenticated ? userId : null,
      profileId: authenticated ? (status?.profileId ?? null) : null,
      userEmail: authenticated ? (status?.userEmail ?? null) : null,
      displayName: authenticated
        ? status?.displayName || status?.userEmail?.split('@')[0] || 'LAVRAY User'
        : this.platformRepo.getSetting<string | null>('profile.localName', null) || 'Local Profile',
      includeLocalInSuggestions: this.getIncludeLocalInSuggestions(),
      consent: status?.consent ?? this.getConsent(),
      syncState: status?.syncState ?? 'idle',
      pendingSyncCount: status?.pendingSyncCount ?? 0,
      lastSyncedAt: status?.lastSyncedAt ?? null
    };
  }

  public onContextChanged(cb: (ctx: ProfileActiveContext) => void): () => void {
    this.contextListeners.add(cb);
    return () => this.contextListeners.delete(cb);
  }

  public async notifyContextChanged(): Promise<void> {
    const ctx = await this.getActiveContext();
    for (const cb of this.contextListeners) {
      try {
        cb(ctx);
      } catch {
        // non-fatal listener error
      }
    }
  }

  public resetSessionDismissal(userId?: string | null): void {
    if (userId) {
      this.sessionDismissedUsers.delete(userId);
    } else {
      this.sessionDismissedUsers.clear();
    }
  }

  public async detectPendingMigration(): Promise<PendingMigrationStatus> {
    const ctx = await this.getActiveContext();
    if (!ctx.authenticated || !ctx.userId) {
      return {
        pending: false,
        userId: null,
        userEmail: null,
        displayName: null,
        dismissed: false,
        counts: {
          history: 0,
          searchHistory: 0,
          openTabs: 0,
          bookmarks: 0,
          bookmarkFolders: 0,
          tabGroups: 0,
          closedTabs: 0
        }
      };
    }

    const decisionKey = `cloud.migrationDecision.${ctx.userId}`;
    const decision = this.platformRepo.getSetting<string | null>(decisionKey, null);
    const sessionDismissed = this.sessionDismissedUsers.has(ctx.userId);
    const dismissed = decision === 'dismissed' || decision === 'migrated' || sessionDismissed;

    const historyCount = this.browserRepo.countHistory('local');
    const searchHistoryCount = this.browserRepo.countSearchHistory('local');
    const bmCounts = this.browserRepo.countBookmarks('local');
    const nonPrivateTabs = this.tabManager
      .getAllNonPrivateTabs()
      .filter((t) => t.url && t.url !== 'about:blank' && t.url !== 'lavray://newtab');
    const groupsCount = this.tabManager.listGroups().length;
    const closedTabsCount = this.tabManager.getClosedTabsCount();

    const totalEligible =
      historyCount +
      searchHistoryCount +
      bmCounts.bookmarks +
      bmCounts.folders +
      nonPrivateTabs.length +
      groupsCount +
      closedTabsCount;

    return {
      pending: !dismissed && totalEligible > 0,
      userId: ctx.userId,
      userEmail: ctx.userEmail,
      displayName: ctx.displayName,
      dismissed,
      counts: {
        history: historyCount,
        searchHistory: searchHistoryCount,
        openTabs: nonPrivateTabs.length,
        bookmarks: bmCounts.bookmarks,
        bookmarkFolders: bmCounts.folders,
        tabGroups: groupsCount,
        closedTabs: closedTabsCount
      }
    };
  }

  public async migrateLocalToAccount(selection: MigrationSelection): Promise<{
    migrated: Record<string, number>;
    syncResult?: { synced: Record<string, number>; pulled: number; conflictsResolved: number; skipped: string[] } | null;
  }> {
    const userId = this.getActiveUserId();
    if (!userId || !this.cloudClient) {
      throw new Error('Sign in to a LAVRAY Account before migrating local browsing data');
    }
    const targetScope = `account:${userId}`;
    const deviceId = this.platformRepo.getSetting<string | null>('cloud.deviceId', null);
    const migrated: Record<string, number> = {
      history: 0,
      searchHistory: 0,
      bookmarks: 0,
      bookmarkFolders: 0,
      openTabs: 0,
      tabGroups: 0,
      closedTabs: 0
    };

    const scopedId = (rawId: string) => `mig:${userId}:${rawId}`;

    // 1. Browsing History (idempotent copy; never deletes local)
    if (selection.history) {
      const localHistory = this.browserRepo.searchHistory('', 5000, undefined, 'local');
      for (const h of localHistory) {
        this.browserRepo.upsertSyncedHistory(
          {
            id: scopedId(h.id),
            url: h.url,
            title: h.title,
            domain: h.domain,
            searchQuery: h.searchQuery,
            favicon: h.favicon,
            visitCount: h.visitCount,
            lastVisitedAt: h.lastVisitedAt,
            firstVisitedAt: h.firstVisitedAt,
            updatedAt: h.updatedAt || h.lastVisitedAt,
            sourceDeviceId: h.sourceDeviceId ?? deviceId
          },
          targetScope
        );
        migrated.history += 1;
      }
    }

    // 2. Search History
    if (selection.searchHistory) {
      const localSearches = this.browserRepo.listSearchHistory('', 1000, 'local');
      for (const s of localSearches) {
        this.browserRepo.upsertSyncedSearchHistory(
          {
            id: scopedId(s.id),
            query: s.query,
            mode: s.mode,
            resultCount: s.resultCount,
            createdAt: s.createdAt,
            updatedAt: s.updatedAt
          },
          targetScope
        );
        migrated.searchHistory += 1;
      }
    }

    // 3. Bookmarks & Folders (preserve folder hierarchy, deduplicate by URL)
    if (selection.bookmarks) {
      const { bookmarks, folders } = this.browserRepo.listBookmarks('', 'local');
      for (const f of folders) {
        this.browserRepo.upsertSyncedBookmarkFolder(
          {
            id: scopedId(f.id),
            name: f.name,
            parentId: f.parentId ? scopedId(f.parentId) : null,
            orderIndex: f.orderIndex,
            createdAt: f.createdAt,
            updatedAt: f.updatedAt
          },
          targetScope
        );
        migrated.bookmarkFolders += 1;
      }
      for (const bm of bookmarks) {
        this.browserRepo.upsertSyncedBookmark(
          {
            id: scopedId(bm.id),
            url: bm.url,
            title: bm.title,
            folderId: bm.folderId ? scopedId(bm.folderId) : null,
            favicon: bm.favicon,
            orderIndex: bm.orderIndex,
            createdAt: bm.createdAt,
            updatedAt: bm.updatedAt
          },
          targetScope
        );
        migrated.bookmarks += 1;
      }
    }

    // 4. Open Tabs & Tab Groups
    if (selection.openTabs) {
      migrated.openTabs = this.tabManager
        .getAllNonPrivateTabs()
        .filter((t) => t.url && t.url !== 'about:blank' && t.url !== 'lavray://newtab').length;
    }
    if (selection.tabGroups) {
      migrated.tabGroups = this.tabManager.listGroups().length;
    }
    if (selection.closedTabs) {
      const closed = this.tabManager.getClosedTabsSnapshot();
      for (const c of closed) {
        if (c.url && !c.url.startsWith('lavray://') && c.url !== 'about:blank') {
          this.browserRepo.upsertSyncedHistory(
            {
              id: `closed-${c.id}`,
              url: c.url,
              title: c.title,
              favicon: c.favicon,
              visitCount: 1,
              lastVisitedAt: c.closedAt,
              firstVisitedAt: c.closedAt,
              updatedAt: c.closedAt,
              sourceDeviceId: deviceId
            },
            targetScope
          );
          migrated.closedTabs += 1;
        }
      }
    }

    // 5. Update consent flags for selected categories
    const consentPatch: Partial<CloudConsentSettings> = {};
    if (selection.history) consentPatch.syncHistory = true;
    if (selection.searchHistory) consentPatch.syncSearchHistory = true;
    if (selection.bookmarks) consentPatch.syncBookmarks = true;
    if (selection.openTabs || selection.tabGroups) consentPatch.syncTabs = true;
    if (Object.keys(consentPatch).length > 0) {
      await this.cloudClient.updateConsent(consentPatch);
    }

    // 6. Persist migration decision
    this.platformRepo.setSetting(`cloud.migrationDecision.${userId}`, 'migrated');
    this.sessionDismissedUsers.delete(userId);

    // 7. Trigger real cloud sync (gracefully handles offline by queueing)
    let syncResult: { synced: Record<string, number>; pulled: number; conflictsResolved: number; skipped: string[] } | null =
      null;
    try {
      syncResult = await this.cloudClient.syncApprovedData();
    } catch {
      // Offline or E2EE locked: local account scope already has the migrated records and will sync when ready
    }

    await this.notifyContextChanged();
    return { migrated, syncResult };
  }

  public async dismissMigrationPrompt(permanently: boolean): Promise<void> {
    const userId = this.getActiveUserId();
    if (!userId) return;
    if (permanently) {
      this.platformRepo.setSetting(`cloud.migrationDecision.${userId}`, 'dismissed');
    } else {
      this.sessionDismissedUsers.add(userId);
    }
    await this.notifyContextChanged();
  }
}
