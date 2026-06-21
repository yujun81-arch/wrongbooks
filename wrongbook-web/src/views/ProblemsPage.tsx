import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiRequest } from '../lib/api'
import {
  DEFAULT_SUBJECT_LABEL,
  GRADE_TERM_OPTIONS,
  getKnowledgeTags,
  masteryLabel,
  mistakeReasonLabel,
  normalizeEntryDate,
  parseProblemMeta,
  questionTypeLabel,
} from '../lib/problemMeta'
import { downloadWorksheetAsWord } from '../lib/worksheetExport'
import { useAuth } from '../state/auth'
import type { Problem } from '../types'

type ListProblemsResponse = { problems: Problem[] }
type WorksheetResponse = {
  worksheet: {
    title: string
    summary?: string
    sourceCount?: number
    subjectLabel?: string
    gradeTerm?: string
    entryDate?: string
    exercises: { question: string; answer: string; knowledgeTag: string; mistakeFocus: string; difficulty: number }[]
  }
}

export function ProblemsPage() {
  const PAGE_SIZE = 20
  const auth = useAuth()
  const [items, setItems] = useState<Problem[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState('')
  const [questionTypeFilter, setQuestionTypeFilter] = useState('')
  const [mistakeReasonFilter, setMistakeReasonFilter] = useState('')
  const [masteryFilter, setMasteryFilter] = useState('')
  const [knowledgeFilter, setKnowledgeFilter] = useState('')
  const [gradeTermFilter, setGradeTermFilter] = useState('')
  const [subjectFilter, setSubjectFilter] = useState('')
  const [entryDateFilter, setEntryDateFilter] = useState('')
  const [exportBusy, setExportBusy] = useState(false)
  const [exportCount, setExportCount] = useState('10')
  const [exportTip, setExportTip] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [contentQuery, setContentQuery] = useState('')

  useEffect(() => {
    let active = true
    void (async () => {
      setErr(null)
      try {
        const res = await apiRequest<ListProblemsResponse>('/api/problems?summary=1')
        if (!active) return
        setItems(res.problems)
      } catch (e: any) {
        if (!active) return
        setErr(e?.message ?? '加载失败')
      }
    })()
    return () => {
      active = false
    }
  }, [])

  const onDelete = async (id: string) => {
    if (!confirm('确认删除这道错题吗？删除后不可恢复。')) return
    setDeletingId(id)
    setErr(null)
    try {
      await apiRequest(`/api/problems/${encodeURIComponent(id)}`, { method: 'DELETE' })
      setItems((prev) => (prev ? prev.filter((p) => p.id !== id) : prev))
    } catch (e: any) {
      setErr(e?.message ?? '删除失败')
    } finally {
      setDeletingId(null)
    }
  }

  const knowledgeOptions = Array.from(
    new Set((items ?? []).flatMap((p) => getKnowledgeTags(p.metaJson))),
  ).sort((a, b) => a.localeCompare(b, 'zh-CN'))

  const filtered = (items ?? [])
    .filter((p) => {
      const meta = parseProblemMeta(p.metaJson)
      const tags = getKnowledgeTags(p.metaJson)
      if (statusFilter && p.status !== statusFilter) return false
      if (questionTypeFilter && meta.questionType !== questionTypeFilter) return false
      if (mistakeReasonFilter && meta.mistakeReason !== mistakeReasonFilter) return false
      if (subjectFilter && (meta.subjectLabel || DEFAULT_SUBJECT_LABEL) !== subjectFilter) return false
      if (gradeTermFilter && meta.gradeTerm !== gradeTermFilter) return false
      if (entryDateFilter && meta.entryDate !== normalizeEntryDate(entryDateFilter)) return false
      if (masteryFilter) {
        if (masteryFilter === '__empty__') {
          if (meta.masteryStatus) return false
        } else if (meta.masteryStatus !== masteryFilter) {
          return false
        }
      }
      if (knowledgeFilter) {
        if (knowledgeFilter === '__empty__') {
          if (tags.length > 0) return false
        } else if (!tags.includes(knowledgeFilter)) {
          return false
        }
      }
      if (contentQuery.trim()) {
        const query = contentQuery.trim().toLowerCase()
        const haystack = [
          p.questionText ?? '',
          p.ocrText ?? '',
          p.answerText ?? '',
          meta.questionType,
          meta.mistakeReason,
          meta.subjectLabel,
          meta.gradeTerm,
          ...tags,
        ]
          .join('\n')
          .toLowerCase()
        if (!haystack.includes(query)) return false
      }
      return true
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))

  useEffect(() => {
    setPage(1)
  }, [statusFilter, questionTypeFilter, mistakeReasonFilter, masteryFilter, knowledgeFilter, gradeTermFilter, subjectFilter, entryDateFilter, contentQuery, items])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pagedItems = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  const exportable = filtered.filter((p) => (p.questionText ?? p.ocrText ?? '').trim())

  const onExportWorksheet = async () => {
    if (exportable.length === 0) {
      setErr('当前筛选条件下没有可用于生成练习单的错题')
      return
    }
    setExportBusy(true)
    setErr(null)
    setExportTip(null)
    try {
      const res = await apiRequest<WorksheetResponse>('/api/worksheets/generate', {
        method: 'POST',
        json: {
          problemIds: exportable.map((p) => p.id),
          count: Number(exportCount),
          subjectLabel: subjectFilter || DEFAULT_SUBJECT_LABEL,
          gradeTerm: gradeTermFilter,
          entryDate: entryDateFilter,
        },
      })
      downloadWorksheetAsWord(res.worksheet)
      setExportTip(`已下载 Word 练习单，题目数：${res.worksheet.exercises.length}`)
    } catch (e: any) {
      setErr(e?.message ?? '生成练习单失败')
    } finally {
      setExportBusy(false)
    }
  }

  return (
    <div className="page">
      <h1>错题</h1>
      {err ? <div className="error">{err}</div> : null}
      {items && items.length > 0 ? (
        <div className="card form">
          <div className="muted">筛选</div>
          <div className="muted">支持按错题题干、识别文本、答案和知识点进行查找。</div>
          <div className="row wrapRow">
            <button className="btnSecondary btnSmall" type="button" onClick={() => {
              setStatusFilter('')
              setQuestionTypeFilter('')
              setMistakeReasonFilter('')
              setSubjectFilter('')
              setGradeTermFilter('')
              setEntryDateFilter('')
              setMasteryFilter('')
              setKnowledgeFilter('')
              setContentQuery('')
            }}>
              清空筛选
            </button>
          </div>
          <div className="grid gridFilters">
            <label className="field">
              <span>内容查找</span>
              <input value={contentQuery} onChange={(e) => setContentQuery(e.target.value)} placeholder="按题干、OCR、答案、知识点查找" />
            </label>
            <label className="field">
              <span>审核状态</span>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">全部</option>
                <option value="draft">draft</option>
                <option value="ready">ready</option>
                <option value="archived">archived</option>
              </select>
            </label>
            <label className="field">
              <span>题型</span>
              <select value={questionTypeFilter} onChange={(e) => setQuestionTypeFilter(e.target.value)}>
                <option value="">全部</option>
                <option value="calc">计算题</option>
                <option value="word">应用题</option>
                <option value="geometry">几何</option>
                <option value="stat">统计</option>
              </select>
            </label>
            <label className="field">
              <span>错因</span>
              <select value={mistakeReasonFilter} onChange={(e) => setMistakeReasonFilter(e.target.value)}>
                <option value="">全部</option>
                <option value="careless">粗心</option>
                <option value="concept">概念不清</option>
                <option value="reading">审题</option>
                <option value="calc">计算</option>
                <option value="method">方法不当</option>
              </select>
            </label>
            <label className="field">
              <span>学科</span>
              <select value={subjectFilter} onChange={(e) => setSubjectFilter(e.target.value)}>
                <option value="">全部</option>
                <option value={DEFAULT_SUBJECT_LABEL}>{DEFAULT_SUBJECT_LABEL}</option>
              </select>
            </label>
            <label className="field">
              <span>年级学期</span>
              <select value={gradeTermFilter} onChange={(e) => setGradeTermFilter(e.target.value)}>
                <option value="">全部</option>
                {GRADE_TERM_OPTIONS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>录入日期</span>
              <input
                value={entryDateFilter}
                onChange={(e) => setEntryDateFilter(e.target.value.replace(/\D+/g, '').slice(0, 8))}
                placeholder="YYYYMMDD"
              />
            </label>
            <label className="field">
              <span>掌握状态</span>
              <select value={masteryFilter} onChange={(e) => setMasteryFilter(e.target.value)}>
                <option value="">全部</option>
                <option value="__empty__">未标注</option>
                <option value="unmastered">未掌握</option>
                <option value="practicing">练习中</option>
                <option value="mastered">已掌握</option>
              </select>
            </label>
            <label className="field">
              <span>知识点</span>
              <select value={knowledgeFilter} onChange={(e) => setKnowledgeFilter(e.target.value)}>
                <option value="">全部</option>
                <option value="__empty__">未标注</option>
                {knowledgeOptions.map((tag) => (
                  <option key={tag} value={tag}>
                    {tag}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      ) : null}
      {items && items.length > 0 ? (
        <div className="card form">
          <div className="rowBetween">
            <h2>打印练习单</h2>
            <div className="muted">按当前筛选结果随机生成相似题并导出 Word</div>
          </div>
          <div className="grid worksheetGrid">
            <label className="field">
              <span>可用错题</span>
              <div className="muted">{exportable.length} 道</div>
            </label>
            <label className="field">
              <span>生成范围</span>
              <div className="muted">
                {subjectFilter || DEFAULT_SUBJECT_LABEL} · {gradeTermFilter || '全部学期'} · {entryDateFilter || '全部日期'}
              </div>
            </label>
            <label className="field">
              <span>生成题数</span>
              <select value={exportCount} onChange={(e) => setExportCount(e.target.value)}>
                <option value="6">6</option>
                <option value="8">8</option>
                <option value="10">10</option>
                <option value="12">12</option>
                <option value="16">16</option>
              </select>
            </label>
          </div>
          <button className="btn" type="button" disabled={exportBusy || exportable.length === 0} onClick={onExportWorksheet}>
            {exportBusy ? '生成中…' : '生成并下载 Word 练习单'}
          </button>
          {exportTip ? <div className="muted">{exportTip}</div> : null}
        </div>
      ) : null}
      {!items ? (
        <div className="muted">加载中…</div>
      ) : items.length === 0 ? (
        <div className="card">
          {auth.status === 'authed' && auth.user.role === 'guardian' ? (
            <div>
              <div>还没有孩子错题（或尚未绑定孩子）。</div>
              <div className="muted">
                去 <Link to="/guardian">家长</Link> 页面绑定孩子后再查看。
              </div>
            </div>
          ) : (
            <div>
              还没有错题，先去 <Link to="/capture">录入</Link>。
            </div>
          )}
        </div>
      ) : filtered.length === 0 ? (
        <div className="card">
          <div className="muted">当前筛选条件下没有错题。</div>
        </div>
      ) : (
        <>
          <div className="card">
            <div className="rowBetween">
              <div className="muted">共 {filtered.length} 道错题，优先显示最新录入内容。</div>
              <div className="metaLine">
                <button className="btnSecondary btnSmall" type="button" disabled={currentPage <= 1} onClick={() => setPage((v) => Math.max(1, v - 1))}>
                  上一页
                </button>
                <span className="pill">
                  第 {currentPage} / {pageCount} 页
                </span>
                <button
                  className="btnSecondary btnSmall"
                  type="button"
                  disabled={currentPage >= pageCount}
                  onClick={() => setPage((v) => Math.min(pageCount, v + 1))}
                >
                  下一页
                </button>
              </div>
            </div>
          </div>
          <div className="list">
          {pagedItems.map((p) => {
            const meta = parseProblemMeta(p.metaJson)
            const tags = getKnowledgeTags(p.metaJson)
            return (
            <div key={p.id} className="listItem">
              <div className="listItemRow">
                <div className="listItemLink">
                  <Link className="listItemTitleLink" to={`/problems/${p.id}`}>
                  <div className="listItemTitle">{p.questionText?.slice(0, 18) || '未填写题干'}</div>
                  </Link>
                  <div className="muted">
                    {p.status} · {new Date(p.createdAt).toLocaleDateString()}
                  </div>
                  <div className="metaLine">
                    <span className="pill">{meta.subjectLabel || DEFAULT_SUBJECT_LABEL}</span>
                    <span className="pill">{meta.entryDate}</span>
                    <span className="pill">{meta.gradeTerm}</span>
                    <span className="pill">{questionTypeLabel(meta.questionType)}</span>
                    <span className="pill">{mistakeReasonLabel(meta.mistakeReason)}</span>
                    <span className="pill">{masteryLabel(meta.masteryStatus)}</span>
                    {tags.slice(0, 2).map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        className="pill pillButton"
                        onClick={() => {
                          setKnowledgeFilter(tag)
                        }}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>
                <button className="btnSecondary btnSmall" type="button" disabled={deletingId === p.id} onClick={() => onDelete(p.id)}>
                  {deletingId === p.id ? '删除中…' : '删除'}
                </button>
              </div>
            </div>
            )
          })}
          </div>
        </>
      )}
    </div>
  )
}
