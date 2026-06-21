export type MasteryStatus = 'unmastered' | 'practicing' | 'mastered'
export type QuestionType = 'calc' | 'word' | 'geometry' | 'stat'
export type MistakeReason = 'careless' | 'concept' | 'reading' | 'calc' | 'method'

export type ProblemMeta = {
  questionType: string
  mistakeReason: string
  difficulty: number
  knowledgeTags: string
  ocrConfidence: number | null
  ocrVariant: string
  masteryStatus: string
  gradeTerm: string
  subjectLabel: string
  entryDate: string
}

export const DEFAULT_GRADE_TERM = '四年级第二学期'
export const DEFAULT_SUBJECT_LABEL = '数学'
export const DEFAULT_ENTRY_DATE = '20260614'
export const GRADE_TERM_OPTIONS = [
  '一年级第一学期',
  '一年级第二学期',
  '二年级第一学期',
  '二年级第二学期',
  '三年级第一学期',
  '三年级第二学期',
  '四年级第一学期',
  '四年级第二学期',
  '五年级第一学期',
  '五年级第二学期',
  '六年级第一学期',
  '六年级第二学期',
]

export const EMPTY_PROBLEM_META: ProblemMeta = {
  questionType: '',
  mistakeReason: '',
  difficulty: 3,
  knowledgeTags: '',
  ocrConfidence: null,
  ocrVariant: '',
  masteryStatus: '',
  gradeTerm: DEFAULT_GRADE_TERM,
  subjectLabel: DEFAULT_SUBJECT_LABEL,
  entryDate: DEFAULT_ENTRY_DATE,
}

export function parseProblemMeta(raw: string | null | undefined): ProblemMeta {
  if (!raw) return { ...EMPTY_PROBLEM_META }
  try {
    const v = JSON.parse(raw) as any
    return {
      questionType: String(v.questionType ?? ''),
      mistakeReason: String(v.mistakeReason ?? ''),
      difficulty: Number(v.difficulty ?? 3),
      knowledgeTags: Array.isArray(v.knowledgeTags) ? v.knowledgeTags.join(',') : String(v.knowledgeTags ?? ''),
      ocrConfidence: v.ocrConfidence == null ? null : Number(v.ocrConfidence),
      ocrVariant: String(v.ocrVariant ?? ''),
      masteryStatus: String(v.masteryStatus ?? ''),
      gradeTerm: String(v.gradeTerm ?? DEFAULT_GRADE_TERM),
      subjectLabel: String(v.subjectLabel ?? DEFAULT_SUBJECT_LABEL),
      entryDate: String(v.entryDate ?? DEFAULT_ENTRY_DATE),
    }
  } catch {
    return { ...EMPTY_PROBLEM_META }
  }
}

export function mergeProblemMeta(
  baseRaw: string | null | undefined,
  next: Partial<ProblemMeta>,
) {
  const baseObj = safeJson(baseRaw)
  const merged = { ...parseProblemMeta(baseRaw), ...next }
  return JSON.stringify({
    ...baseObj,
    questionType: merged.questionType || null,
    mistakeReason: merged.mistakeReason || null,
    difficulty: merged.difficulty,
    knowledgeTags: merged.knowledgeTags
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    ocrConfidence: merged.ocrConfidence,
    ocrVariant: merged.ocrVariant,
    masteryStatus: merged.masteryStatus || null,
    gradeTerm: merged.gradeTerm || DEFAULT_GRADE_TERM,
    subjectLabel: merged.subjectLabel || DEFAULT_SUBJECT_LABEL,
    entryDate: normalizeEntryDate(merged.entryDate),
  })
}

export function safeJson(raw: string | null | undefined) {
  if (!raw) return {}
  try {
    const v = JSON.parse(raw)
    return typeof v === 'object' && v ? v : {}
  } catch {
    return {}
  }
}

export function getKnowledgeTags(raw: string | null | undefined) {
  return parseProblemMeta(raw)
    .knowledgeTags.split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

export function normalizeEntryDate(value: string) {
  const digits = String(value ?? '').replace(/\D+/g, '')
  return digits.length === 8 ? digits : DEFAULT_ENTRY_DATE
}

export function todayEntryDate() {
  const now = new Date()
  const y = String(now.getFullYear())
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}${m}${d}`
}

export function masteryLabel(value: string) {
  if (value === 'unmastered') return '未掌握'
  if (value === 'practicing') return '练习中'
  if (value === 'mastered') return '已掌握'
  return '未标注'
}

export function questionTypeLabel(value: string) {
  if (value === 'calc') return '计算题'
  if (value === 'word') return '应用题'
  if (value === 'geometry') return '几何'
  if (value === 'stat') return '统计'
  return '未分类'
}

export function mistakeReasonLabel(value: string) {
  if (value === 'careless') return '粗心'
  if (value === 'concept') return '概念不清'
  if (value === 'reading') return '审题'
  if (value === 'calc') return '计算'
  if (value === 'method') return '方法不当'
  return '未标注'
}
