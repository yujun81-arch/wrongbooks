import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { apiRequest } from '../../lib/api'
import { DEFAULT_SUBJECT_LABEL, GRADE_TERM_OPTIONS, getKnowledgeTags, normalizeEntryDate, parseProblemMeta, questionTypeLabel } from '../../lib/problemMeta'
import type { Problem } from '../../types'

type ListProblemsResponse = { problems: Problem[] }

export function ChildReviewPage() {
  const { childId } = useParams()
  const [items, setItems] = useState<Problem[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [subjectFilter, setSubjectFilter] = useState('')
  const [gradeTermFilter, setGradeTermFilter] = useState('')
  const [entryDateFilter, setEntryDateFilter] = useState('')
  const draftItems = useMemo(() => (items ?? []).filter((p) => p.status === 'draft'), [items])

  const filtered = useMemo(() => {
    if (!items) return null
    return draftItems.filter((p) => {
      const meta = parseProblemMeta(p.metaJson)
      if (subjectFilter && (meta.subjectLabel || DEFAULT_SUBJECT_LABEL) !== subjectFilter) return false
      if (gradeTermFilter && meta.gradeTerm !== gradeTermFilter) return false
      if (entryDateFilter && meta.entryDate !== normalizeEntryDate(entryDateFilter)) return false
      return true
    })
  }, [draftItems, entryDateFilter, gradeTermFilter, items, subjectFilter])
  const topSubjects = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of draftItems) {
      const label = parseProblemMeta(item.metaJson).subjectLabel || DEFAULT_SUBJECT_LABEL
      counts.set(label, (counts.get(label) ?? 0) + 1)
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([label, count]) => ({ label, count }))
  }, [draftItems])
  const topGradeTerms = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of draftItems) {
      const label = parseProblemMeta(item.metaJson).gradeTerm
      counts.set(label, (counts.get(label) ?? 0) + 1)
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([label, count]) => ({ label, count }))
  }, [draftItems])
  const topEntryDates = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of draftItems) {
      const label = parseProblemMeta(item.metaJson).entryDate
      counts.set(label, (counts.get(label) ?? 0) + 1)
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 8)
      .map(([label, count]) => ({ label, count }))
  }, [draftItems])

  useEffect(() => {
    if (!childId) return
    let active = true
    void (async () => {
      setErr(null)
      try {
        const res = await apiRequest<ListProblemsResponse>(`/api/problems?childId=${encodeURIComponent(childId)}`)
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
  }, [childId])

  return (
    <div className="page">
      <div className="rowBetween">
        <h1>待审核错题</h1>
        <Link className="btnSecondary" to={`/guardian/children/${childId}/stats`}>
          返回统计
        </Link>
      </div>
      {items && items.length > 0 ? (
        <div className="card form">
          <div className="row wrapRow">
            <button
              className="btnSecondary btnSmall"
              type="button"
              onClick={() => {
                setSubjectFilter('')
                setGradeTermFilter('')
                setEntryDateFilter('')
              }}
            >
              清空筛选
            </button>
          </div>
          <div className="grid gridFilters">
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
          </div>
          <div className="metaLine">
            {subjectFilter ? (
              <button type="button" className="pill pillButton" onClick={() => setSubjectFilter('')}>
                学科 {subjectFilter}
              </button>
            ) : null}
            {gradeTermFilter ? (
              <button type="button" className="pill pillButton" onClick={() => setGradeTermFilter('')}>
                学期 {gradeTermFilter}
              </button>
            ) : null}
            {entryDateFilter ? (
              <button type="button" className="pill pillButton" onClick={() => setEntryDateFilter('')}>
                日期 {entryDateFilter}
              </button>
            ) : null}
          </div>
          {topSubjects.length > 0 ? (
            <div className="metaLine">
              {topSubjects.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  className="pill pillButton"
                  onClick={() => setSubjectFilter((current) => (current === item.label ? '' : item.label))}
                >
                  {item.label} {item.count}
                </button>
              ))}
            </div>
          ) : null}
          {topGradeTerms.length > 0 ? (
            <div className="metaLine">
              {topGradeTerms.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  className="pill pillButton"
                  onClick={() => setGradeTermFilter((current) => (current === item.label ? '' : item.label))}
                >
                  {item.label} {item.count}
                </button>
              ))}
            </div>
          ) : null}
          {topEntryDates.length > 0 ? (
            <div className="metaLine">
              {topEntryDates.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  className="pill pillButton"
                  onClick={() => setEntryDateFilter((current) => (current === item.label ? '' : item.label))}
                >
                  {item.label} {item.count}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {err ? <div className="error">{err}</div> : null}
      {!filtered ? (
        <div className="muted">加载中…</div>
      ) : filtered.length === 0 ? (
        <div className="card">
          <div className="muted">暂无待审核错题。</div>
        </div>
      ) : (
        <div className="list reviewGrid">
          {filtered.map((p) => (
            <Link
              key={p.id}
              className="listItem reviewCard"
              to={`/problems/${p.id}`}
              state={{ from: `/guardian/children/${childId}/review` }}
            >
              <div className="reviewImageWrap">
                {p.imageUrl ? <img className="reviewImage" src={p.imageUrl} alt="" /> : <div className="thumbPlaceholder reviewImage">无图</div>}
              </div>
              <div className="listItemBody">
                <div className="listItemTitle">{p.questionText?.slice(0, 28) || '未填写题干'}</div>
                <div className="muted">{new Date(p.createdAt).toLocaleDateString()}</div>
                <div className="metaLine">
                  <span className="pill">待审核</span>
                  {(() => {
                    const meta = parseProblemMeta(p.metaJson)
                    const tags = getKnowledgeTags(p.metaJson)
                    return (
                      <>
                        <span className="pill">{meta.subjectLabel || DEFAULT_SUBJECT_LABEL}</span>
                        <span className="pill">{meta.gradeTerm}</span>
                        <span className="pill">{meta.entryDate}</span>
                        {meta.questionType ? <span className="pill">{questionTypeLabel(meta.questionType)}</span> : null}
                        {tags.slice(0, 2).map((tag) => (
                          <span key={tag} className="pill">
                            {tag}
                          </span>
                        ))}
                      </>
                    )
                  })()}
                </div>
                <div className="reviewAction">去审核</div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
