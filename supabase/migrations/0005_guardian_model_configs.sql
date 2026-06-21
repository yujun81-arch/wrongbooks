CREATE TABLE IF NOT EXISTS guardian_model_configs (
  guardian_user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  provider_label TEXT NOT NULL DEFAULT '自定义模型',
  base_url TEXT NOT NULL,
  model TEXT NOT NULL,
  api_key TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_guardian_model_configs_updated
  ON guardian_model_configs(updated_at DESC);
