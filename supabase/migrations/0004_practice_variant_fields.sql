ALTER TABLE practice_session_items
ADD COLUMN IF NOT EXISTS variant_question_text TEXT;

ALTER TABLE practice_session_items
ADD COLUMN IF NOT EXISTS variant_answer_text TEXT;

ALTER TABLE practice_session_items
ADD COLUMN IF NOT EXISTS variant_meta_json TEXT;

ALTER TABLE practice_session_items
ADD COLUMN IF NOT EXISTS generation_mode TEXT DEFAULT 'original';
