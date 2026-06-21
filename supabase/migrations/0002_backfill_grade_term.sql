-- 为历史错题补填年级学期，默认统一写为“四年级第二学期”
-- 可直接在 Supabase SQL Editor 中执行

UPDATE problems
SET meta_json = jsonb_set(
  CASE
    WHEN meta_json IS NULL OR btrim(meta_json) = '' THEN '{}'::jsonb
    ELSE meta_json::jsonb
  END,
  '{gradeTerm}',
  to_jsonb('四年级第二学期'::text),
  true
)::text
WHERE COALESCE(
  CASE
    WHEN meta_json IS NULL OR btrim(meta_json) = '' THEN NULL
    ELSE meta_json::jsonb ->> 'gradeTerm'
  END,
  ''
) = '';
