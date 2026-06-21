import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { apiRequest } from '../../lib/api'
import { DEFAULT_SUBJECT_LABEL, GRADE_TERM_OPTIONS } from '../../lib/problemMeta'
import { ChildStatsOverview, type Overview, normalizeOverview } from './ChildStatsOverview'

type StatsResponse = { overview: Overview }

export function ChildStatsPage() {
  const { childId } = useParams()
  const [overview, setOverview] = useState<Overview | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [subjectFilter, setSubjectFilter] = useState('')
  const [gradeTermFilter, setGradeTermFilter] = useState('')
  const [entryDateStart, setEntryDateStart] = useState('')
  const [entryDateEnd, setEntryDateEnd] = useState('')

  useEffect(() => {
    if (!childId) return
    let active = true
    void (async () => {
      setErr(null)
      try {
        const query = new URLSearchParams({ childId })
        if (subjectFilter) query.set('subjectLabel', subjectFilter)
        if (gradeTermFilter) query.set('gradeTerm', gradeTermFilter)
        if (entryDateStart) query.set('entryDateStart', entryDateStart.replace(/\D+/g, '').slice(0, 8))
        if (entryDateEnd) query.set('entryDateEnd', entryDateEnd.replace(/\D+/g, '').slice(0, 8))
        const res = await apiRequest<StatsResponse>(`/api/stats/overview?${query.toString()}`)
        if (!active) return
        setOverview(normalizeOverview(res.overview))
      } catch (e: any) {
        if (!active) return
        setErr(e?.message ?? '加载失败')
      }
    })()
    return () => {
      active = false
    }
  }, [childId, entryDateEnd, entryDateStart, gradeTermFilter, subjectFilter])

  return (
    <div className="page">
      <div className="rowBetween">
        <h1>孩子统计</h1>
        <Link className="btnSecondary" to="/guardian">
          返回
        </Link>
      </div>
      <div className="row">
        <Link className="btnSecondary" to={`/guardian/children/${childId}/review`}>
          待审核错题
        </Link>
        <Link className="btnSecondary" to={`/guardian/children/${childId}/practice`}>
          练习记录
        </Link>
      </div>
      <div className="card form">
        <div className="row wrapRow">
          <button
            className="btnSecondary btnSmall"
            type="button"
            onClick={() => {
              setSubjectFilter('')
              setGradeTermFilter('')
              setEntryDateStart('')
              setEntryDateEnd('')
            }}
          >
            重置筛选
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
            <span>录入日期起</span>
            <input
              value={entryDateStart}
              onChange={(e) => setEntryDateStart(e.target.value.replace(/\D+/g, '').slice(0, 8))}
              placeholder="YYYYMMDD"
            />
          </label>
          <label className="field">
            <span>录入日期止</span>
            <input
              value={entryDateEnd}
              onChange={(e) => setEntryDateEnd(e.target.value.replace(/\D+/g, '').slice(0, 8))}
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
          {entryDateStart || entryDateEnd ? (
            <button
              type="button"
              className="pill pillButton"
              onClick={() => {
                setEntryDateStart('')
                setEntryDateEnd('')
              }}
            >
              日期 {entryDateStart || '最早'} - {entryDateEnd || '最新'}
            </button>
          ) : null}
        </div>
      </div>
      {err ? <div className="error">{err}</div> : null}
      {!overview ? (
        <div className="muted">加载中…</div>
      ) : (
        <ChildStatsOverview
          overview={overview}
          onGradeTermSelect={(label) => setGradeTermFilter((current) => (current === label ? '' : label))}
          onSubjectSelect={(label) => setSubjectFilter((current) => (current === label ? '' : label))}
        />
      )}
    </div>
  )
}
