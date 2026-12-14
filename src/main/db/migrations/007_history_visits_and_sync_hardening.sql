-- LAVRAY Browser Schema Migration 007
-- Individual chronological history visits table + sync hardening

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS history_visits (
  id TEXT PRIMARY KEY,
  history_id TEXT NOT NULL,
  profile_scope TEXT NOT NULL DEFAULT 'local',
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  search_query TEXT,
  visited_at INTEGER NOT NULL,
  source_device_id TEXT,
  deleted_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_history_visits_scope_time
  ON history_visits(profile_scope, visited_at DESC);

CREATE INDEX IF NOT EXISTS idx_history_visits_history_id
  ON history_visits(history_id, visited_at DESC);
