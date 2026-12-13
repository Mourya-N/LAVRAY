-- LAVRAY Browser Schema Migration 006
-- Profile-scoped history, search history, bookmarks, tab groups, tabs, sync tombstones, and browser extensions

PRAGMA foreign_keys = OFF;

-- 1. Rebuild history table with profile_scope, domain, search_query, source_device_id, sync_state, updated_at, deleted_at
CREATE TABLE IF NOT EXISTS history_v2 (
  id TEXT PRIMARY KEY,
  profile_scope TEXT NOT NULL DEFAULT 'local',
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  domain TEXT NOT NULL DEFAULT '',
  search_query TEXT,
  favicon TEXT,
  visit_count INTEGER NOT NULL DEFAULT 1,
  last_visited_at INTEGER NOT NULL,
  first_visited_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT 0,
  source_device_id TEXT,
  sync_state TEXT NOT NULL DEFAULT 'local',
  deleted_at INTEGER,
  UNIQUE(profile_scope, url)
);

INSERT OR IGNORE INTO history_v2 (
  id, profile_scope, url, title, domain, search_query, favicon,
  visit_count, last_visited_at, first_visited_at, updated_at, source_device_id, sync_state, deleted_at
)
SELECT
  id,
  'local',
  url,
  title,
  '',
  NULL,
  favicon,
  visit_count,
  last_visited_at,
  first_visited_at,
  last_visited_at,
  NULL,
  'local',
  NULL
FROM history;

DROP TABLE IF EXISTS history;
ALTER TABLE history_v2 RENAME TO history;

CREATE INDEX IF NOT EXISTS idx_history_scope_last_visited ON history(profile_scope, last_visited_at DESC);
CREATE INDEX IF NOT EXISTS idx_history_scope_visit_count ON history(profile_scope, visit_count DESC);
CREATE INDEX IF NOT EXISTS idx_history_scope_domain ON history(profile_scope, domain);
CREATE INDEX IF NOT EXISTS idx_history_scope_deleted ON history(profile_scope, deleted_at);

-- 2. Local/Profile-scoped search history (extends table from migration 003)
ALTER TABLE local_search_history ADD COLUMN profile_scope TEXT NOT NULL DEFAULT 'local';
ALTER TABLE local_search_history ADD COLUMN source_device_id TEXT;
ALTER TABLE local_search_history ADD COLUMN sync_state TEXT NOT NULL DEFAULT 'local';
ALTER TABLE local_search_history ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE local_search_history ADD COLUMN deleted_at INTEGER;

UPDATE local_search_history SET updated_at = created_at WHERE updated_at = 0;

CREATE INDEX IF NOT EXISTS idx_local_search_history_scope_created ON local_search_history(profile_scope, created_at DESC);

-- 3. Bookmark folders & bookmarks: add profile_scope, order_index, updated_at, deleted_at
ALTER TABLE bookmark_folders ADD COLUMN profile_scope TEXT NOT NULL DEFAULT 'local';
ALTER TABLE bookmark_folders ADD COLUMN order_index INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bookmark_folders ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bookmark_folders ADD COLUMN deleted_at INTEGER;

UPDATE bookmark_folders SET updated_at = created_at WHERE updated_at = 0;

CREATE INDEX IF NOT EXISTS idx_bookmark_folders_scope ON bookmark_folders(profile_scope, parent_id, order_index);

ALTER TABLE bookmarks ADD COLUMN profile_scope TEXT NOT NULL DEFAULT 'local';
ALTER TABLE bookmarks ADD COLUMN order_index INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bookmarks ADD COLUMN deleted_at INTEGER;

CREATE INDEX IF NOT EXISTS idx_bookmarks_scope_folder ON bookmarks(profile_scope, folder_id, order_index);

-- 4. Tab groups & browser tabs: add profile_scope, window_id, order_index, updated_at, deleted_at
ALTER TABLE tab_groups ADD COLUMN profile_scope TEXT NOT NULL DEFAULT 'local';
ALTER TABLE tab_groups ADD COLUMN window_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE tab_groups ADD COLUMN order_index INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tab_groups ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tab_groups ADD COLUMN deleted_at INTEGER;

UPDATE tab_groups SET updated_at = created_at WHERE updated_at = 0;

CREATE INDEX IF NOT EXISTS idx_tab_groups_scope ON tab_groups(profile_scope, window_id, order_index);

ALTER TABLE browser_tabs ADD COLUMN profile_scope TEXT NOT NULL DEFAULT 'local';
CREATE INDEX IF NOT EXISTS idx_browser_tabs_scope_order ON browser_tabs(profile_scope, window_id, order_index);

-- 5. Sync tombstones (prevents deleted items from reappearing on next sync)
CREATE TABLE IF NOT EXISTS sync_tombstones (
  profile_scope TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  deleted_at INTEGER NOT NULL,
  synced INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (profile_scope, entity_type, entity_id)
);

CREATE INDEX IF NOT EXISTS idx_sync_tombstones_pending ON sync_tombstones(profile_scope, synced);

-- 6. Browser Extensions registry
CREATE TABLE IF NOT EXISTS extensions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  author TEXT NOT NULL DEFAULT '',
  install_source TEXT NOT NULL DEFAULT 'unpacked',
  install_path TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  permissions_json TEXT NOT NULL DEFAULT '[]',
  host_permissions_json TEXT NOT NULL DEFAULT '[]',
  manifest_version INTEGER NOT NULL DEFAULT 3,
  homepage_url TEXT,
  action_popup TEXT,
  action_title TEXT,
  action_icon_path TEXT,
  error_message TEXT,
  installed_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

PRAGMA foreign_keys = ON;
