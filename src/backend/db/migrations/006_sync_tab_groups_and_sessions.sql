-- LAVRAY Cloud PostgreSQL Migration 006
-- Indexes for cross-device open tab sessions and sync entity types (tab_group, search_history, open_tab)

CREATE INDEX IF NOT EXISTS idx_sync_records_entity_type
  ON sync_records(user_id, profile_id, entity_type, updated_at DESC);
