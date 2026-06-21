-- 历史错题统一补填以下属性：
-- 1. 年级学期：四年级第二学期
-- 2. 学科标签：数学
-- 3. 录入日期：20260614
-- 4. 顶层 subject 为空时回填为 math
--
-- 说明：
-- - 不改 created_at / updated_at，避免影响现有时间排序与统计
-- - 可直接在 Supabase SQL Editor 中执行

WITH normalized AS (
  SELECT
    id,
    CASE
      WHEN meta_json IS NULL OR btrim(meta_json) = '' THEN '{}'::jsonb
      ELSE meta_json::jsonb
    END AS meta
  FROM problems
)
UPDATE problems AS p
SET
  subject = COALESCE(NULLIF(p.subject, ''), 'math'),
  meta_json = jsonb_set(
    jsonb_set(
      jsonb_set(
        normalized.meta,
        '{gradeTerm}',
        to_jsonb(COALESCE(NULLIF(normalized.meta ->> 'gradeTerm', ''), '四年级第二学期')),
        true
      ),
      '{subjectLabel}',
      to_jsonb(COALESCE(NULLIF(normalized.meta ->> 'subjectLabel', ''), '数学')),
      true
    ),
    '{entryDate}',
    to_jsonb(COALESCE(NULLIF(normalized.meta ->> 'entryDate', ''), '20260614')),
    true
  )::text
FROM normalized
WHERE p.id = normalized.id;
