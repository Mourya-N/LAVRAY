-- Persist per-conversation HAYA mode, user-edited title lock, and multimodal attachments

ALTER TABLE agent_conversations ADD COLUMN mode TEXT NOT NULL DEFAULT 'ask';
ALTER TABLE agent_conversations ADD COLUMN title_locked INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS agent_attachments (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('image', 'file', 'folder')),
  name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  file_count INTEGER NOT NULL DEFAULT 1,
  summary TEXT NOT NULL,
  extracted_text TEXT NOT NULL DEFAULT '',
  inline_data_b64 TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (conversation_id) REFERENCES agent_conversations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_agent_attachments_conv
  ON agent_attachments(conversation_id, created_at ASC);
