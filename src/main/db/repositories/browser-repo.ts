import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  BookmarkEntry,
  BookmarkFolder,
  BrowserExtensionInfo,
  DownloadItem,
  HistoryEntry,
  LocalSearchHistoryEntry,
  ReadingListItem,
  SyncEntityType,
  TabGroup,
  TabInfo
} from '@shared/types';

export interface SavedTabRow {
  id: string;
  windowId: number;
  url: string;
  title: string;
  customTitle: string | null;
  favicon: string | null;
  isPinned: boolean;
  isMuted: boolean;
  groupId: string | null;
  orderIndex: number;
  zoomFactor: number;
  isActive: boolean;
  lastActiveAt: number;
  profileScope?: string;
}

export interface SyncTombstoneRow {
  profileScope: string;
  entityType: SyncEntityType;
  entityId: string;
  deletedAt: number;
  synced: boolean;
}

function extractDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function extractSearchQuery(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'lavray:' && parsed.hostname === 'search') {
      return parsed.searchParams.get('q')?.trim() || null;
    }
    const q = parsed.searchParams.get('q') || parsed.searchParams.get('p') || parsed.searchParams.get('query');
    if (q && /google\.|bing\.|duckduckgo\.|search\.brave\.|startpage\./i.test(parsed.hostname)) {
      return q.trim() || null;
    }
    return null;
  } catch {
    return null;
  }
}

export class BrowserRepository {
  constructor(private readonly db: Database.Database) {}

  // --- History (Profile-Scoped) ---
  recordVisit(
    url: string,
    title: string,
    favicon?: string | null,
    scope = 'local',
    options?: {
      sourceDeviceId?: string | null;
      searchQuery?: string | null;
      skipIncrementIfRecentMs?: number;
    }
  ): HistoryEntry {
    const now = Date.now();
    const domain = extractDomain(url);
    const searchQuery = options?.searchQuery ?? extractSearchQuery(url);
    const existing = this.db
      .prepare('SELECT * FROM history WHERE profile_scope = ? AND url = ?')
      .get(scope, url) as Record<string, unknown> | undefined;

    if (existing) {
      const prevVisitedAt = Number(existing.last_visited_at);
      const dedupeWindow = options?.skipIncrementIfRecentMs ?? 0;
      const shouldIncrement =
        Boolean(existing.deleted_at) || dedupeWindow <= 0 || now - prevVisitedAt >= dedupeWindow;
      const newCount = existing.deleted_at
        ? 1
        : shouldIncrement
          ? Number(existing.visit_count) + 1
          : Number(existing.visit_count);
      const resolvedTitle = title || String(existing.title);
      const resolvedFavicon = favicon ?? (existing.favicon as string | null);
      this.db
        .prepare(
          `UPDATE history
           SET title = ?, domain = ?, search_query = COALESCE(?, search_query), favicon = ?,
               visit_count = ?, last_visited_at = ?, updated_at = ?,
               source_device_id = COALESCE(?, source_device_id),
               sync_state = CASE WHEN ? = 'local' THEN 'local' ELSE 'pending' END,
               deleted_at = NULL
           WHERE id = ?`
        )
        .run(
          resolvedTitle,
          domain,
          searchQuery,
          resolvedFavicon,
          newCount,
          now,
          now,
          options?.sourceDeviceId ?? null,
          scope,
          existing.id
        );
      // Clear any tombstone if the user revisited the URL
      this.clearTombstone(scope, 'history', String(existing.id));
      if (shouldIncrement) {
        this.db
          .prepare(
            `INSERT INTO history_visits (id, history_id, profile_scope, url, title, search_query, visited_at, source_device_id, deleted_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`
          )
          .run(randomUUID(), existing.id, scope, url, resolvedTitle, searchQuery, now, options?.sourceDeviceId ?? null);
      }
      return {
        id: String(existing.id),
        url,
        title: resolvedTitle,
        domain,
        searchQuery: searchQuery ?? ((existing.search_query as string | null) ?? null),
        favicon: resolvedFavicon,
        visitCount: newCount,
        lastVisitedAt: now,
        firstVisitedAt: Number(existing.first_visited_at),
        updatedAt: now,
        sourceDeviceId: options?.sourceDeviceId ?? ((existing.source_device_id as string | null) ?? null),
        profileScope: scope,
        syncState: scope === 'local' ? 'local' : 'pending'
      };
    }

    const id = randomUUID();
    const syncState = scope === 'local' ? 'local' : 'pending';
    this.db
      .prepare(
        `INSERT INTO history (
          id, profile_scope, url, title, domain, search_query, favicon,
          visit_count, last_visited_at, first_visited_at, updated_at, source_device_id, sync_state, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, NULL)`
      )
      .run(
        id,
        scope,
        url,
        title || url,
        domain,
        searchQuery,
        favicon ?? null,
        now,
        now,
        now,
        options?.sourceDeviceId ?? null,
        syncState
      );

    this.db
      .prepare(
        `INSERT INTO history_visits (id, history_id, profile_scope, url, title, search_query, visited_at, source_device_id, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      )
      .run(randomUUID(), id, scope, url, title || url, searchQuery, now, options?.sourceDeviceId ?? null);

    return {
      id,
      url,
      title: title || url,
      domain,
      searchQuery,
      favicon: favicon ?? null,
      visitCount: 1,
      lastVisitedAt: now,
      firstVisitedAt: now,
      updatedAt: now,
      sourceDeviceId: options?.sourceDeviceId ?? null,
      profileScope: scope,
      syncState
    };
  }

  upsertSyncedHistory(entry: {
    id: string;
    url: string;
    title: string;
    domain?: string;
    searchQuery?: string | null;
    favicon?: string | null;
    visitCount: number;
    lastVisitedAt: number;
    firstVisitedAt: number;
    updatedAt?: number;
    sourceDeviceId?: string | null;
  }, scope: string): HistoryEntry {
    const domain = entry.domain || extractDomain(entry.url);
    const updatedAt = entry.updatedAt || entry.lastVisitedAt || Date.now();
    const existing = this.db
      .prepare('SELECT * FROM history WHERE profile_scope = ? AND (id = ? OR url = ?)')
      .get(scope, entry.id, entry.url) as Record<string, unknown> | undefined;

    if (existing) {
      if (existing.deleted_at && Number(existing.deleted_at) >= updatedAt) {
        return this.mapHistoryRow(existing);
      }
      const mergedCount = Math.max(Number(existing.visit_count), entry.visitCount || 1);
      const lastVisited = Math.max(Number(existing.last_visited_at), entry.lastVisitedAt);
      const firstVisited = Math.min(Number(existing.first_visited_at), entry.firstVisitedAt || lastVisited);
      this.db
        .prepare(
          `UPDATE history
           SET title = ?, domain = ?, search_query = COALESCE(?, search_query),
               favicon = COALESCE(?, favicon), visit_count = ?,
               last_visited_at = ?, first_visited_at = ?, updated_at = ?,
               source_device_id = COALESCE(?, source_device_id), sync_state = 'synced', deleted_at = NULL
           WHERE id = ?`
        )
        .run(
          entry.title || String(existing.title),
          domain,
          entry.searchQuery ?? null,
          entry.favicon ?? null,
          mergedCount,
          lastVisited,
          firstVisited,
          updatedAt,
          entry.sourceDeviceId ?? null,
          existing.id
        );
      return this.mapHistoryRow(
        this.db.prepare('SELECT * FROM history WHERE id = ?').get(existing.id) as Record<string, unknown>
      );
    }

    const id = entry.id || randomUUID();
    this.db
      .prepare(
        `INSERT INTO history (
          id, profile_scope, url, title, domain, search_query, favicon,
          visit_count, last_visited_at, first_visited_at, updated_at, source_device_id, sync_state, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced', NULL)`
      )
      .run(
        id,
        scope,
        entry.url,
        entry.title || entry.url,
        domain,
        entry.searchQuery ?? null,
        entry.favicon ?? null,
        Math.max(1, entry.visitCount || 1),
        entry.lastVisitedAt || updatedAt,
        entry.firstVisitedAt || entry.lastVisitedAt || updatedAt,
        updatedAt,
        entry.sourceDeviceId ?? null
      );
    return this.mapHistoryRow(
      this.db.prepare('SELECT * FROM history WHERE id = ?').get(id) as Record<string, unknown>
    );
  }

  searchHistory(
    query = '',
    limit = 100,
    sinceMs?: number,
    scope = 'local',
    offset = 0,
    domainFilter?: string
  ): HistoryEntry[] {
    const pattern = `%${query.trim()}%`;
    const clauses = ['profile_scope = ?', 'deleted_at IS NULL', '(url LIKE ? OR title LIKE ? OR domain LIKE ?)'];
    const params: unknown[] = [scope, pattern, pattern, pattern];

    if (sinceMs) {
      clauses.push('last_visited_at >= ?');
      params.push(sinceMs);
    }
    if (domainFilter?.trim()) {
      clauses.push('domain = ?');
      params.push(domainFilter.trim().toLowerCase());
    }
    params.push(limit, offset);

    const rows = this.db
      .prepare(
        `SELECT * FROM history WHERE ${clauses.join(' AND ')} ORDER BY last_visited_at DESC LIMIT ? OFFSET ?`
      )
      .all(...params) as Record<string, unknown>[];

    return rows.map((r) => this.mapHistoryRow(r));
  }

  countHistory(scope = 'local'): number {
    const row = this.db
      .prepare('SELECT COUNT(*) as cnt FROM history WHERE profile_scope = ? AND deleted_at IS NULL')
      .get(scope) as { cnt: number };
    return Number(row?.cnt ?? 0);
  }

  getTopSites(limit = 8, scope = 'local'): HistoryEntry[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM history WHERE profile_scope = ? AND deleted_at IS NULL ORDER BY visit_count DESC, last_visited_at DESC LIMIT ?'
      )
      .all(scope, limit) as Record<string, unknown>[];
    return rows.map((r) => this.mapHistoryRow(r));
  }

  updateHistoryMetadata(url: string, title?: string | null, favicon?: string | null, scope = 'local'): void {
    const existing = this.db
      .prepare('SELECT id, title, favicon FROM history WHERE profile_scope = ? AND url = ? AND deleted_at IS NULL')
      .get(scope, url) as { id: string; title: string; favicon: string | null } | undefined;
    if (!existing) return;
    const nextTitle = title?.trim() || existing.title;
    const nextFavicon = favicon ?? existing.favicon;
    this.db
      .prepare('UPDATE history SET title = ?, favicon = ?, updated_at = ? WHERE id = ?')
      .run(nextTitle, nextFavicon, Date.now(), existing.id);
  }

  deleteHistoryItem(id: string, scope?: string, opts?: { fromSync?: boolean }): boolean {
    const existing = (scope
      ? this.db.prepare('SELECT id, profile_scope FROM history WHERE id = ? AND profile_scope = ?').get(id, scope)
      : this.db.prepare('SELECT id, profile_scope FROM history WHERE id = ?').get(id)) as
      | { id: string; profile_scope: string }
      | undefined;
    if (!existing) return false;
    const now = Date.now();
    this.db
      .prepare('UPDATE history SET deleted_at = ?, updated_at = ? WHERE id = ?')
      .run(now, now, existing.id);
    this.db
      .prepare('UPDATE history_visits SET deleted_at = ? WHERE history_id = ? AND profile_scope = ?')
      .run(now, existing.id, existing.profile_scope);
    if (existing.profile_scope !== 'local' && !opts?.fromSync) {
      this.recordTombstone(existing.profile_scope, 'history', existing.id, now);
    }
    return true;
  }

  clearHistory(beforeMs?: number, scope = 'local', opts?: { fromSync?: boolean }): string[] {
    const now = Date.now();
    const rows = (beforeMs
      ? this.db
          .prepare('SELECT id FROM history WHERE profile_scope = ? AND deleted_at IS NULL AND last_visited_at >= ?')
          .all(scope, beforeMs)
      : this.db
          .prepare('SELECT id FROM history WHERE profile_scope = ? AND deleted_at IS NULL')
          .all(scope)) as Array<{ id: string }>;

    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);

    const tx = this.db.transaction(() => {
      if (beforeMs) {
        this.db
          .prepare('UPDATE history SET deleted_at = ?, updated_at = ? WHERE profile_scope = ? AND last_visited_at >= ?')
          .run(now, now, scope, beforeMs);
        this.db
          .prepare('UPDATE history_visits SET deleted_at = ? WHERE profile_scope = ? AND visited_at >= ?')
          .run(now, scope, beforeMs);
      } else {
        this.db
          .prepare('UPDATE history SET deleted_at = ?, updated_at = ? WHERE profile_scope = ?')
          .run(now, now, scope);
        this.db
          .prepare('UPDATE history_visits SET deleted_at = ? WHERE profile_scope = ?')
          .run(now, scope);
      }
      if (scope !== 'local' && !opts?.fromSync) {
        for (const id of ids) {
          this.recordTombstone(scope, 'history', id, now);
        }
      }
    });
    tx();
    return ids;
  }

  markHistorySynced(ids: string[], scope: string): void {
    if (ids.length === 0) return;
    const stmt = this.db.prepare(`UPDATE history SET sync_state = 'synced' WHERE id = ? AND profile_scope = ?`);
    const tx = this.db.transaction(() => {
      for (const id of ids) stmt.run(id, scope);
    });
    tx();
  }

  private mapHistoryRow(r: Record<string, unknown>): HistoryEntry {
    return {
      id: String(r.id),
      url: String(r.url),
      title: String(r.title),
      domain: String(r.domain || extractDomain(String(r.url))),
      searchQuery: (r.search_query as string | null) ?? null,
      favicon: (r.favicon as string | null) ?? null,
      visitCount: Number(r.visit_count),
      lastVisitedAt: Number(r.last_visited_at),
      firstVisitedAt: Number(r.first_visited_at),
      updatedAt: Number(r.updated_at || r.last_visited_at),
      sourceDeviceId: (r.source_device_id as string | null) ?? null,
      profileScope: String(r.profile_scope || 'local'),
      syncState: (r.sync_state as HistoryEntry['syncState']) || 'local'
    };
  }

  // --- Search History (Profile-Scoped) ---
  recordSearchHistory(
    query: string,
    mode = 'web',
    resultCount = 0,
    scope = 'local',
    sourceDeviceId?: string | null
  ): LocalSearchHistoryEntry {
    const clean = query.trim().slice(0, 500);
    const now = Date.now();
    const id = randomUUID();
    const syncState = scope === 'local' ? 'local' : 'pending';
    this.db
      .prepare(
        `INSERT INTO local_search_history (
          id, profile_scope, query, mode, result_count, source_device_id, sync_state, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      )
      .run(id, scope, clean, mode, resultCount, sourceDeviceId ?? null, syncState, now, now);
    return {
      id,
      query: clean,
      mode,
      resultCount,
      createdAt: now,
      updatedAt: now,
      profileScope: scope,
      syncState
    };
  }

  upsertSyncedSearchHistory(
    entry: { id: string; query: string; mode: string; resultCount: number; createdAt: number; updatedAt?: number },
    scope: string
  ): void {
    const existing = this.db
      .prepare('SELECT id, deleted_at FROM local_search_history WHERE profile_scope = ? AND id = ?')
      .get(scope, entry.id) as { id: string; deleted_at: number | null } | undefined;
    if (existing?.deleted_at) return;
    const updatedAt = entry.updatedAt || entry.createdAt || Date.now();
    if (existing) {
      this.db
        .prepare(`UPDATE local_search_history SET query = ?, mode = ?, result_count = ?, updated_at = ?, sync_state = 'synced' WHERE id = ?`)
        .run(entry.query, entry.mode, entry.resultCount, updatedAt, entry.id);
      return;
    }
    this.db
      .prepare(
        `INSERT INTO local_search_history (
          id, profile_scope, query, mode, result_count, source_device_id, sync_state, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, NULL, 'synced', ?, ?, NULL)`
      )
      .run(entry.id, scope, entry.query, entry.mode, entry.resultCount, entry.createdAt, updatedAt);
  }

  listSearchHistory(query = '', limit = 50, scope = 'local'): LocalSearchHistoryEntry[] {
    const pattern = `%${query.trim()}%`;
    const rows = query.trim()
      ? (this.db
          .prepare(
            `SELECT * FROM local_search_history
             WHERE profile_scope = ? AND deleted_at IS NULL AND query LIKE ?
             ORDER BY created_at DESC LIMIT ?`
          )
          .all(scope, pattern, limit) as Record<string, unknown>[])
      : (this.db
          .prepare(
            `SELECT * FROM local_search_history
             WHERE profile_scope = ? AND deleted_at IS NULL
             ORDER BY created_at DESC LIMIT ?`
          )
          .all(scope, limit) as Record<string, unknown>[]);
    return rows.map((r) => ({
      id: String(r.id),
      query: String(r.query),
      mode: String(r.mode || 'web'),
      resultCount: Number(r.result_count ?? 0),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at || r.created_at),
      profileScope: String(r.profile_scope || 'local'),
      syncState: (r.sync_state as LocalSearchHistoryEntry['syncState']) || 'local'
    }));
  }

  countSearchHistory(scope = 'local'): number {
    const row = this.db
      .prepare('SELECT COUNT(*) as cnt FROM local_search_history WHERE profile_scope = ? AND deleted_at IS NULL')
      .get(scope) as { cnt: number };
    return Number(row?.cnt ?? 0);
  }

  deleteSearchHistoryItem(id: string, scope = 'local', opts?: { fromSync?: boolean }): void {
    const now = Date.now();
    this.db
      .prepare('UPDATE local_search_history SET deleted_at = ?, updated_at = ? WHERE id = ? AND profile_scope = ?')
      .run(now, now, id, scope);
    if (scope !== 'local' && !opts?.fromSync) {
      this.recordTombstone(scope, 'search_history', id, now);
    }
  }

  clearSearchHistory(scope = 'local', opts?: { fromSync?: boolean }): string[] {
    const now = Date.now();
    const rows = this.db
      .prepare('SELECT id FROM local_search_history WHERE profile_scope = ? AND deleted_at IS NULL')
      .all(scope) as Array<{ id: string }>;
    const ids = rows.map((r) => r.id);
    const tx = this.db.transaction(() => {
      this.db
        .prepare('UPDATE local_search_history SET deleted_at = ?, updated_at = ? WHERE profile_scope = ?')
        .run(now, now, scope);
      if (scope !== 'local' && !opts?.fromSync) {
        for (const id of ids) {
          this.recordTombstone(scope, 'search_history', id, now);
        }
      }
    });
    tx();
    return ids;
  }

  // --- Bookmarks (Profile-Scoped) ---
  listBookmarks(
    query = '',
    scope = 'local'
  ): { bookmarks: BookmarkEntry[]; folders: BookmarkFolder[] } {
    const foldersRows = this.db
      .prepare(
        'SELECT * FROM bookmark_folders WHERE profile_scope = ? AND deleted_at IS NULL ORDER BY order_index ASC, created_at ASC'
      )
      .all(scope) as Record<string, unknown>[];

    const pattern = `%${query.trim()}%`;
    const bmRows = query.trim()
      ? (this.db
          .prepare(
            `SELECT * FROM bookmarks
             WHERE profile_scope = ? AND deleted_at IS NULL AND (url LIKE ? OR title LIKE ?)
             ORDER BY order_index ASC, created_at DESC`
          )
          .all(scope, pattern, pattern) as Record<string, unknown>[])
      : (this.db
          .prepare(
            `SELECT * FROM bookmarks
             WHERE profile_scope = ? AND deleted_at IS NULL
             ORDER BY order_index ASC, created_at DESC`
          )
          .all(scope) as Record<string, unknown>[]);

    return {
      folders: foldersRows.map((f) => ({
        id: String(f.id),
        name: String(f.name),
        parentId: (f.parent_id as string | null) ?? null,
        orderIndex: Number(f.order_index ?? 0),
        createdAt: Number(f.created_at),
        updatedAt: Number(f.updated_at || f.created_at),
        profileScope: String(f.profile_scope || 'local')
      })),
      bookmarks: bmRows.map((b) => ({
        id: String(b.id),
        url: String(b.url),
        title: String(b.title),
        folderId: (b.folder_id as string | null) ?? null,
        favicon: (b.favicon as string | null) ?? null,
        orderIndex: Number(b.order_index ?? 0),
        createdAt: Number(b.created_at),
        updatedAt: Number(b.updated_at),
        profileScope: String(b.profile_scope || 'local')
      }))
    };
  }

  countBookmarks(scope = 'local'): { bookmarks: number; folders: number } {
    const bm = this.db
      .prepare('SELECT COUNT(*) as cnt FROM bookmarks WHERE profile_scope = ? AND deleted_at IS NULL')
      .get(scope) as { cnt: number };
    const fl = this.db
      .prepare('SELECT COUNT(*) as cnt FROM bookmark_folders WHERE profile_scope = ? AND deleted_at IS NULL')
      .get(scope) as { cnt: number };
    return { bookmarks: Number(bm?.cnt ?? 0), folders: Number(fl?.cnt ?? 0) };
  }

  addBookmark(
    url: string,
    title: string,
    folderId?: string | null,
    favicon?: string | null,
    scope = 'local',
    explicitId?: string
  ): BookmarkEntry {
    const existing = this.db
      .prepare(
        'SELECT * FROM bookmarks WHERE profile_scope = ? AND url = ? AND COALESCE(folder_id, \'\') = COALESCE(?, \'\') AND deleted_at IS NULL'
      )
      .get(scope, url, folderId ?? null) as Record<string, unknown> | undefined;
    if (existing) {
      return {
        id: String(existing.id),
        url: String(existing.url),
        title: String(existing.title),
        folderId: (existing.folder_id as string | null) ?? null,
        favicon: (existing.favicon as string | null) ?? null,
        orderIndex: Number(existing.order_index ?? 0),
        createdAt: Number(existing.created_at),
        updatedAt: Number(existing.updated_at),
        profileScope: scope
      };
    }

    const now = Date.now();
    const id = explicitId || randomUUID();
    const maxOrder = this.db
      .prepare('SELECT COALESCE(MAX(order_index), -1) as m FROM bookmarks WHERE profile_scope = ? AND deleted_at IS NULL')
      .get(scope) as { m: number };
    const orderIndex = Number(maxOrder?.m ?? -1) + 1;

    this.db
      .prepare(
        `INSERT INTO bookmarks (id, profile_scope, url, title, folder_id, favicon, order_index, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      )
      .run(id, scope, url, title || url, folderId ?? null, favicon ?? null, orderIndex, now, now);
    this.clearTombstone(scope, 'bookmark', id);
    return {
      id,
      url,
      title: title || url,
      folderId: folderId ?? null,
      favicon: favicon ?? null,
      orderIndex,
      createdAt: now,
      updatedAt: now,
      profileScope: scope
    };
  }

  upsertSyncedBookmark(
    bm: {
      id: string;
      url: string;
      title: string;
      folderId?: string | null;
      favicon?: string | null;
      orderIndex?: number;
      createdAt?: number;
      updatedAt?: number;
    },
    scope: string
  ): void {
    const now = bm.updatedAt || Date.now();
    const existing = this.db
      .prepare('SELECT * FROM bookmarks WHERE profile_scope = ? AND id = ?')
      .get(scope, bm.id) as Record<string, unknown> | undefined;
    if (existing) {
      if (existing.deleted_at && Number(existing.deleted_at) >= now) return;
      if (Number(existing.updated_at) > now) return;
      this.db
        .prepare(
          `UPDATE bookmarks
           SET url = ?, title = ?, folder_id = ?, favicon = COALESCE(?, favicon),
               order_index = ?, updated_at = ?, deleted_at = NULL
           WHERE id = ?`
        )
        .run(
          bm.url,
          bm.title || bm.url,
          bm.folderId ?? null,
          bm.favicon ?? null,
          bm.orderIndex ?? Number(existing.order_index ?? 0),
          now,
          bm.id
        );
      return;
    }

    const dupByUrl = this.db
      .prepare('SELECT id FROM bookmarks WHERE profile_scope = ? AND url = ? AND deleted_at IS NULL')
      .get(scope, bm.url) as { id: string } | undefined;
    if (dupByUrl) return;

    this.db
      .prepare(
        `INSERT INTO bookmarks (id, profile_scope, url, title, folder_id, favicon, order_index, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      )
      .run(
        bm.id,
        scope,
        bm.url,
        bm.title || bm.url,
        bm.folderId ?? null,
        bm.favicon ?? null,
        bm.orderIndex ?? 0,
        bm.createdAt || now,
        now
      );
  }

  updateBookmark(
    id: string,
    patch: { title?: string; url?: string; folderId?: string | null; orderIndex?: number },
    scope?: string
  ): BookmarkEntry | null {
    const existing = (scope
      ? this.db.prepare('SELECT * FROM bookmarks WHERE id = ? AND profile_scope = ?').get(id, scope)
      : this.db.prepare('SELECT * FROM bookmarks WHERE id = ?').get(id)) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return null;
    const now = Date.now();
    const nextTitle = patch.title ?? String(existing.title);
    const nextUrl = patch.url ?? String(existing.url);
    const nextFolderId = patch.folderId === undefined ? (existing.folder_id as string | null) : patch.folderId;
    const nextOrder = patch.orderIndex ?? Number(existing.order_index ?? 0);
    this.db
      .prepare(
        'UPDATE bookmarks SET title = ?, url = ?, folder_id = ?, order_index = ?, updated_at = ? WHERE id = ?'
      )
      .run(nextTitle, nextUrl, nextFolderId, nextOrder, now, id);
    return {
      id,
      url: nextUrl,
      title: nextTitle,
      folderId: nextFolderId,
      favicon: (existing.favicon as string | null) ?? null,
      orderIndex: nextOrder,
      createdAt: Number(existing.created_at),
      updatedAt: now,
      profileScope: String(existing.profile_scope || 'local')
    };
  }

  deleteBookmark(id: string, scope?: string, opts?: { fromSync?: boolean }): void {
    const existing = (scope
      ? this.db.prepare('SELECT id, profile_scope FROM bookmarks WHERE id = ? AND profile_scope = ?').get(id, scope)
      : this.db.prepare('SELECT id, profile_scope FROM bookmarks WHERE id = ?').get(id)) as
      | { id: string; profile_scope: string }
      | undefined;
    if (!existing) return;
    const now = Date.now();
    this.db.prepare('UPDATE bookmarks SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, existing.id);
    if (existing.profile_scope !== 'local' && !opts?.fromSync) {
      this.recordTombstone(existing.profile_scope, 'bookmark', existing.id, now);
    }
  }

  reorderBookmarks(orderedIds: string[], scope = 'local'): void {
    const now = Date.now();
    const stmt = this.db.prepare(
      'UPDATE bookmarks SET order_index = ?, updated_at = ? WHERE id = ? AND profile_scope = ?'
    );
    const tx = this.db.transaction(() => {
      orderedIds.forEach((id, idx) => stmt.run(idx, now, id, scope));
    });
    tx();
  }

  createBookmarkFolder(
    name: string,
    parentId?: string | null,
    scope = 'local',
    explicitId?: string
  ): BookmarkFolder {
    const id = explicitId || randomUUID();
    const now = Date.now();
    const maxOrder = this.db
      .prepare('SELECT COALESCE(MAX(order_index), -1) as m FROM bookmark_folders WHERE profile_scope = ? AND deleted_at IS NULL')
      .get(scope) as { m: number };
    const orderIndex = Number(maxOrder?.m ?? -1) + 1;

    this.db
      .prepare(
        `INSERT INTO bookmark_folders (id, profile_scope, name, parent_id, order_index, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`
      )
      .run(id, scope, name, parentId ?? null, orderIndex, now, now);
    this.clearTombstone(scope, 'bookmark_folder', id);
    return {
      id,
      name,
      parentId: parentId ?? null,
      orderIndex,
      createdAt: now,
      updatedAt: now,
      profileScope: scope
    };
  }

  upsertSyncedBookmarkFolder(
    folder: { id: string; name: string; parentId?: string | null; orderIndex?: number; createdAt?: number; updatedAt?: number },
    scope: string
  ): void {
    const now = folder.updatedAt || folder.createdAt || Date.now();
    const existing = this.db
      .prepare('SELECT * FROM bookmark_folders WHERE profile_scope = ? AND id = ?')
      .get(scope, folder.id) as Record<string, unknown> | undefined;
    if (existing) {
      if (existing.deleted_at && Number(existing.deleted_at) >= now) return;
      this.db
        .prepare(
          'UPDATE bookmark_folders SET name = ?, parent_id = ?, order_index = ?, updated_at = ?, deleted_at = NULL WHERE id = ?'
        )
        .run(
          folder.name,
          folder.parentId ?? null,
          folder.orderIndex ?? Number(existing.order_index ?? 0),
          now,
          folder.id
        );
      return;
    }
    this.db
      .prepare(
        `INSERT INTO bookmark_folders (id, profile_scope, name, parent_id, order_index, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`
      )
      .run(
        folder.id,
        scope,
        folder.name,
        folder.parentId ?? null,
        folder.orderIndex ?? 0,
        folder.createdAt || now,
        now
      );
  }

  updateBookmarkFolder(
    id: string,
    patch: { name?: string; parentId?: string | null },
    scope = 'local'
  ): BookmarkFolder | null {
    const existing = this.db
      .prepare('SELECT * FROM bookmark_folders WHERE id = ? AND profile_scope = ?')
      .get(id, scope) as Record<string, unknown> | undefined;
    if (!existing) return null;
    const now = Date.now();
    const name = patch.name ?? String(existing.name);
    const parentId = patch.parentId === undefined ? (existing.parent_id as string | null) : patch.parentId;
    this.db
      .prepare('UPDATE bookmark_folders SET name = ?, parent_id = ?, updated_at = ? WHERE id = ?')
      .run(name, parentId, now, id);
    return {
      id,
      name,
      parentId,
      orderIndex: Number(existing.order_index ?? 0),
      createdAt: Number(existing.created_at),
      updatedAt: now,
      profileScope: scope
    };
  }

  deleteBookmarkFolder(id: string, scope = 'local', opts?: { fromSync?: boolean }): void {
    const now = Date.now();
    const tx = this.db.transaction(() => {
      this.db
        .prepare('UPDATE bookmarks SET folder_id = NULL, updated_at = ? WHERE folder_id = ? AND profile_scope = ?')
        .run(now, id, scope);
      this.db
        .prepare('UPDATE bookmark_folders SET deleted_at = ?, updated_at = ? WHERE id = ? AND profile_scope = ?')
        .run(now, now, id, scope);
      if (scope !== 'local' && !opts?.fromSync) {
        this.recordTombstone(scope, 'bookmark_folder', id, now);
      }
    });
    tx();
  }

  // --- Synced Tab Groups ---
  upsertSyncedTabGroup(
    group: {
      id: string;
      title: string;
      color: string;
      collapsed: boolean;
      windowId?: number;
      orderIndex?: number;
      createdAt?: number;
      updatedAt?: number;
    },
    scope: string
  ): void {
    const now = group.updatedAt || group.createdAt || Date.now();
    const existing = this.db
      .prepare('SELECT * FROM tab_groups WHERE profile_scope = ? AND id = ?')
      .get(scope, group.id) as Record<string, unknown> | undefined;
    if (existing) {
      if (existing.deleted_at && Number(existing.deleted_at) >= now) return;
      if (Number(existing.updated_at || existing.created_at) > now) return;
      this.db
        .prepare(
          'UPDATE tab_groups SET title = ?, color = ?, collapsed = ?, order_index = ?, updated_at = ?, deleted_at = NULL WHERE id = ?'
        )
        .run(group.title, group.color, group.collapsed ? 1 : 0, group.orderIndex ?? 0, now, group.id);
      return;
    }
    this.db
      .prepare(
        `INSERT INTO tab_groups (id, profile_scope, title, color, collapsed, window_id, order_index, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      )
      .run(
        group.id,
        scope,
        group.title,
        group.color,
        group.collapsed ? 1 : 0,
        group.windowId ?? 1,
        group.orderIndex ?? 0,
        group.createdAt || now,
        now
      );
  }

  deleteTabGroupRecord(id: string, scope = 'local', opts?: { fromSync?: boolean }): void {
    const now = Date.now();
    this.db
      .prepare('UPDATE tab_groups SET deleted_at = ?, updated_at = ? WHERE id = ? AND profile_scope = ?')
      .run(now, now, id, scope);
    if (scope !== 'local' && !opts?.fromSync) {
      this.recordTombstone(scope, 'tab_group', id, now);
    }
  }

  // --- Sync Tombstones ---
  recordTombstone(profileScope: string, entityType: SyncEntityType, entityId: string, deletedAt = Date.now()): void {
    this.db
      .prepare(
        `INSERT INTO sync_tombstones (profile_scope, entity_type, entity_id, deleted_at, synced)
         VALUES (?, ?, ?, ?, 0)
         ON CONFLICT(profile_scope, entity_type, entity_id) DO UPDATE SET
           deleted_at = excluded.deleted_at,
           synced = 0`
      )
      .run(profileScope, entityType, entityId, deletedAt);
  }

  clearTombstone(profileScope: string, entityType: SyncEntityType, entityId: string): void {
    this.db
      .prepare('DELETE FROM sync_tombstones WHERE profile_scope = ? AND entity_type = ? AND entity_id = ?')
      .run(profileScope, entityType, entityId);
  }

  listPendingTombstones(profileScope: string): SyncTombstoneRow[] {
    const rows = this.db
      .prepare('SELECT * FROM sync_tombstones WHERE profile_scope = ? AND synced = 0')
      .all(profileScope) as Record<string, unknown>[];
    return rows.map((r) => ({
      profileScope: String(r.profile_scope),
      entityType: r.entity_type as SyncEntityType,
      entityId: String(r.entity_id),
      deletedAt: Number(r.deleted_at),
      synced: Boolean(r.synced)
    }));
  }

  markTombstonesSynced(profileScope: string, items: Array<{ entityType: SyncEntityType; entityId: string }>): void {
    if (items.length === 0) return;
    const stmt = this.db.prepare(
      'UPDATE sync_tombstones SET synced = 1 WHERE profile_scope = ? AND entity_type = ? AND entity_id = ?'
    );
    const tx = this.db.transaction(() => {
      for (const item of items) {
        stmt.run(profileScope, item.entityType, item.entityId);
      }
    });
    tx();
  }

  // --- Downloads ---
  upsertDownload(item: DownloadItem): void {
    this.db
      .prepare(
        `INSERT INTO downloads (id, url, filename, save_path, mime_type, total_bytes, received_bytes, state, is_dangerous, started_at, completed_at, error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           save_path = excluded.save_path,
           total_bytes = excluded.total_bytes,
           received_bytes = excluded.received_bytes,
           state = excluded.state,
           completed_at = excluded.completed_at,
           error = excluded.error`
      )
      .run(
        item.id,
        item.url,
        item.filename,
        item.savePath,
        item.mimeType,
        item.totalBytes,
        item.receivedBytes,
        item.state,
        item.isDangerous ? 1 : 0,
        item.startedAt,
        item.completedAt ?? null,
        item.error ?? null
      );
  }

  listDownloads(limit = 100): DownloadItem[] {
    const rows = this.db
      .prepare('SELECT * FROM downloads ORDER BY started_at DESC LIMIT ?')
      .all(limit) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      url: String(r.url),
      filename: String(r.filename),
      savePath: String(r.save_path),
      mimeType: String(r.mime_type),
      totalBytes: Number(r.total_bytes),
      receivedBytes: Number(r.received_bytes),
      state: r.state as DownloadItem['state'],
      isDangerous: Boolean(r.is_dangerous),
      startedAt: Number(r.started_at),
      completedAt: (r.completed_at as number | null) ?? null,
      error: (r.error as string | null) ?? null
    }));
  }

  // --- Session Restore (Tabs & Groups, Profile-Scoped) ---
  saveSessionSnapshot(
    tabs: TabInfo[],
    activeTabId: string | null,
    groups: TabGroup[],
    scope = 'local'
  ): void {
    const nonPrivateTabs = tabs.filter((t) => !t.isPrivate);
    const tx = this.db.transaction(() => {
      this.db.prepare('DELETE FROM browser_tabs WHERE profile_scope = ?').run(scope);
      this.db.prepare('DELETE FROM tab_groups WHERE profile_scope = ?').run(scope);

      const insertGroup = this.db.prepare(
        `INSERT INTO tab_groups (id, profile_scope, title, color, collapsed, window_id, order_index, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      );
      groups.forEach((g, idx) => {
        insertGroup.run(
          g.id,
          scope,
          g.title,
          g.color,
          g.collapsed ? 1 : 0,
          g.windowId ?? 1,
          g.orderIndex ?? idx,
          g.createdAt,
          g.updatedAt ?? g.createdAt
        );
      });

      const insertTab = this.db.prepare(
        `INSERT INTO browser_tabs (id, profile_scope, window_id, url, title, custom_title, favicon, is_pinned, is_muted, group_id, order_index, zoom_factor, is_active, last_active_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const t of nonPrivateTabs) {
        insertTab.run(
          t.id,
          scope,
          t.windowId,
          t.url,
          t.title,
          t.customTitle ?? null,
          t.favicon ?? null,
          t.isPinned ? 1 : 0,
          t.isMuted ? 1 : 0,
          t.groupId ?? null,
          t.orderIndex,
          t.zoomFactor,
          t.id === activeTabId ? 1 : 0,
          t.lastActiveAt
        );
      }
    });
    tx();
  }

  loadSessionSnapshot(scope = 'local'): { tabs: SavedTabRow[]; groups: TabGroup[] } {
    const groupRows = this.db
      .prepare('SELECT * FROM tab_groups WHERE profile_scope = ? AND deleted_at IS NULL ORDER BY order_index ASC, created_at ASC')
      .all(scope) as Record<string, unknown>[];
    const tabRows = this.db
      .prepare('SELECT * FROM browser_tabs WHERE profile_scope = ? ORDER BY order_index ASC')
      .all(scope) as Record<string, unknown>[];

    return {
      groups: groupRows.map((g) => ({
        id: String(g.id),
        title: String(g.title),
        color: String(g.color),
        collapsed: Boolean(g.collapsed),
        windowId: Number(g.window_id ?? 1),
        orderIndex: Number(g.order_index ?? 0),
        createdAt: Number(g.created_at),
        updatedAt: Number(g.updated_at || g.created_at)
      })),
      tabs: tabRows.map((t) => ({
        id: String(t.id),
        windowId: Number(t.window_id),
        url: String(t.url),
        title: String(t.title),
        customTitle: (t.custom_title as string | null) ?? null,
        favicon: (t.favicon as string | null) ?? null,
        isPinned: Boolean(t.is_pinned),
        isMuted: Boolean(t.is_muted),
        groupId: (t.group_id as string | null) ?? null,
        orderIndex: Number(t.order_index),
        zoomFactor: Number(t.zoom_factor),
        isActive: Boolean(t.is_active),
        lastActiveAt: Number(t.last_active_at),
        profileScope: String(t.profile_scope || 'local')
      }))
    };
  }

  // --- Reading List ---
  listReadingList(limit = 100): ReadingListItem[] {
    const rows = this.db
      .prepare('SELECT * FROM reading_list ORDER BY saved_at DESC LIMIT ?')
      .all(limit) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      url: String(r.url),
      title: String(r.title),
      siteName: (r.site_name as string | null) ?? null,
      excerpt: (r.excerpt as string | null) ?? null,
      status: (r.status as ReadingListItem['status']) || 'unread',
      progress: Number(r.progress ?? 0),
      savedAt: Number(r.saved_at),
      updatedAt: Number(r.updated_at)
    }));
  }

  saveReadingListItem(input: {
    url: string;
    title: string;
    siteName?: string | null;
    excerpt?: string | null;
    progress?: number;
  }): ReadingListItem {
    const now = Date.now();
    const existing = this.db
      .prepare('SELECT * FROM reading_list WHERE url = ?')
      .get(input.url) as Record<string, unknown> | undefined;

    if (existing) {
      const progress = input.progress ?? Number(existing.progress ?? 0);
      const status: ReadingListItem['status'] =
        progress >= 95 ? 'read' : progress > 5 ? 'reading' : ((existing.status as ReadingListItem['status']) || 'unread');
      this.db
        .prepare('UPDATE reading_list SET title = ?, site_name = ?, excerpt = ?, status = ?, progress = ?, updated_at = ? WHERE id = ?')
        .run(
          input.title || String(existing.title),
          input.siteName ?? existing.site_name ?? null,
          input.excerpt ?? existing.excerpt ?? null,
          status,
          progress,
          now,
          existing.id
        );
      return {
        id: String(existing.id),
        url: input.url,
        title: input.title || String(existing.title),
        siteName: input.siteName ?? (existing.site_name as string | null) ?? null,
        excerpt: input.excerpt ?? (existing.excerpt as string | null) ?? null,
        status,
        progress,
        savedAt: Number(existing.saved_at),
        updatedAt: now
      };
    }

    const id = randomUUID();
    const progress = input.progress ?? 0;
    const status: ReadingListItem['status'] = progress >= 95 ? 'read' : progress > 5 ? 'reading' : 'unread';
    this.db
      .prepare(
        'INSERT INTO reading_list (id, url, title, site_name, excerpt, status, progress, saved_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(id, input.url, input.title || input.url, input.siteName ?? null, input.excerpt ?? null, status, progress, now, now);

    return {
      id,
      url: input.url,
      title: input.title || input.url,
      siteName: input.siteName ?? null,
      excerpt: input.excerpt ?? null,
      status,
      progress,
      savedAt: now,
      updatedAt: now
    };
  }

  updateReadingListStatus(id: string, patch: { status?: ReadingListItem['status']; progress?: number }): void {
    const existing = this.db.prepare('SELECT * FROM reading_list WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) return;
    const progress = patch.progress ?? Number(existing.progress ?? 0);
    const status = patch.status ?? (existing.status as ReadingListItem['status']);
    this.db
      .prepare('UPDATE reading_list SET status = ?, progress = ?, updated_at = ? WHERE id = ?')
      .run(status, progress, Date.now(), id);
  }

  deleteReadingListItem(id: string): void {
    this.db.prepare('DELETE FROM reading_list WHERE id = ?').run(id);
  }

  // --- Browser Extensions ---
  listExtensions(): BrowserExtensionInfo[] {
    const rows = this.db
      .prepare('SELECT * FROM extensions ORDER BY installed_at ASC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      version: String(r.version),
      description: String(r.description ?? ''),
      author: String(r.author ?? ''),
      installSource: (r.install_source as BrowserExtensionInfo['installSource']) || 'unpacked',
      installPath: String(r.install_path),
      enabled: Boolean(r.enabled),
      loaded: false,
      permissions: JSON.parse(String(r.permissions_json || '[]')) as string[],
      hostPermissions: JSON.parse(String(r.host_permissions_json || '[]')) as string[],
      manifestVersion: Number(r.manifest_version ?? 3),
      homepageUrl: (r.homepage_url as string | null) ?? null,
      actionPopup: (r.action_popup as string | null) ?? null,
      actionTitle: (r.action_title as string | null) ?? null,
      actionIconDataUrl: (r.action_icon_path as string | null) ?? null,
      errorMessage: (r.error_message as string | null) ?? null,
      installedAt: Number(r.installed_at),
      updatedAt: Number(r.updated_at)
    }));
  }

  upsertExtension(ext: Omit<BrowserExtensionInfo, 'loaded' | 'runtimeId' | 'unsupportedApis'>): void {
    this.db
      .prepare(
        `INSERT INTO extensions (
          id, name, version, description, author, install_source, install_path, enabled,
          permissions_json, host_permissions_json, manifest_version, homepage_url,
          action_popup, action_title, action_icon_path, error_message, installed_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          version = excluded.version,
          description = excluded.description,
          author = excluded.author,
          install_path = excluded.install_path,
          enabled = excluded.enabled,
          permissions_json = excluded.permissions_json,
          host_permissions_json = excluded.host_permissions_json,
          manifest_version = excluded.manifest_version,
          homepage_url = excluded.homepage_url,
          action_popup = excluded.action_popup,
          action_title = excluded.action_title,
          action_icon_path = excluded.action_icon_path,
          error_message = excluded.error_message,
          updated_at = excluded.updated_at`
      )
      .run(
        ext.id,
        ext.name,
        ext.version,
        ext.description,
        ext.author,
        ext.installSource,
        ext.installPath,
        ext.enabled ? 1 : 0,
        JSON.stringify(ext.permissions ?? []),
        JSON.stringify(ext.hostPermissions ?? []),
        ext.manifestVersion,
        ext.homepageUrl ?? null,
        ext.actionPopup ?? null,
        ext.actionTitle ?? null,
        ext.actionIconDataUrl ?? null,
        ext.errorMessage ?? null,
        ext.installedAt,
        ext.updatedAt
      );
  }

  setExtensionEnabled(id: string, enabled: boolean, errorMessage: string | null = null): void {
    this.db
      .prepare('UPDATE extensions SET enabled = ?, error_message = ?, updated_at = ? WHERE id = ?')
      .run(enabled ? 1 : 0, errorMessage, Date.now(), id);
  }

  deleteExtension(id: string): void {
    this.db.prepare('DELETE FROM extensions WHERE id = ?').run(id);
  }
}
