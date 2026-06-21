ALTER TABLE guardian_model_configs
  ADD COLUMN IF NOT EXISTS enable_practice_variants INTEGER NOT NULL DEFAULT 0;
