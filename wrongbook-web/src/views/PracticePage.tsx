import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiRequest } from '../lib/api'
import { DEFAULT_SUBJECT_LABEL, GRADE_TERM_OPTIONS, getKnowledgeTags, parseProblemMeta } from '../lib/problemMeta'
import type { Problem } from '../types'

type StartPracticeResponse = { sessionId: string }
type ListProblemsResponse = { problems: Problem[] }
type PracticeHistorySession = {
  id: string
  mode: string
  startedAt: string
  endedAt: string | null
  itemCount: number
  attemptCount: number
  correctCount: number
}
type ListPracticeSessionsResponse = { sessions: PracticeHistorySession[] }

function practiceModeLabel(value: string) {
  if (value === 'unmastered') return '未掌握练习'
  if (value === 'knowledge') return '知识点练习'
  return '随机练习'
}

export function PracticePage() {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [items, setItems] = useState<Problem[] | null>(null)
  const [history, setHistory] = useState<PracticeHistorySession[] | null>(null)
  const [mode, setMode] = useState<'random' | 'unmastered' | 'knowledge'>('random')
  const [knowledgeTag, setKnowledgeTag] = useState('')
  const [subjectLabel, setSubjectLabel] = useState('')
  const [gradeTerm, setGradeTerm] = useState('')
  const [entryDateStart, setEntryDateStart] = useState('')
  const [entryDateEnd, setEntryDateEnd] = useState('')

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const [problemsRes, historyRes] = await Promise.all([
          apiRequest<ListProblemsResponse>('/api/problems'),
          apiRequest<ListPracticeSessionsResponse>('/api/practice-sessions?limit=12'),
        ])
        if (!active) return
        setItems(problemsRes.problems)
        setHistory(historyRes.sessions)
      } catch {
        if (!active) return
        setItems([])
        setHistory([])
      }
    })()
    return () => {
      active = false
    }
  }, [])

  const readyItems = useMemo(() => (items ?? []).filter((p) => p.status === 'ready'), [items])
  const filteredReadyItems = useMemo(
    () =>
      readyItems.filter((p) => {
        const meta = parseProblemMeta(p.metaJson)
        if (subjectLabel && (meta.subjectLabel || DEFAULT_SUBJECT_LABEL) !== subjectLabel) return false
        if (gradeTerm && meta.gradeTerm !== gradeTerm) return false
        if (entryDateStart && meta.entryDate < entryDateStart) return false
        if (entryDateEnd && meta.entryDate > entryDateEnd) return false
        return true
      }),
    [entryDateEnd, entryDateStart, gradeTerm, readyItems, subjectLabel],
  )
  const knowledgeOptions = useMemo(
    () => Array.from(new Set(filteredReadyItems.flatMap((p) => getKnowledgeTags(p.metaJson)))).sort((a, b) => a.localeCompare(b, 'zh-CN')),
    [filteredReadyItems],
  )
  const unmasteredCount = useMemo(
    () =>
      filteredReadyItems.filter((p) => {
        const mastery = parseProblemMeta(p.metaJson).masteryStatus
        return mastery !== 'mastered'
      }).length,
    [filteredReadyItems],
  )

  const start = async () => {
    setBusy(true)
    setErr(null)
    try {
      if (filteredReadyItems.length === 0) {
        setErr('当前筛选条件下没有可练习的错题')
        return
      }
      if (mode === 'knowledge' && !knowledgeTag) {
        setErr('请选择知识点后再开始')
        return
      }
      const res = await apiRequest<StartPracticeResponse>('/api/practice-sessions', {
        method: 'POST',
        json: { mode, limit: 10, knowledgeTag: knowledgeTag || null, subjectLabel, gradeTerm, entryDateStart, entryDateEnd },
      })
      setSessionId(res.sessionId)
      const historyRes = await apiRequest<ListPracticeSessionsResponse>('/api/practice-sessions?limit=12')
      setHistory(historyRes.sessions)
    } catch (e: any) {
      setErr(e?.message ?? '开始失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <h1>练习</h1>
      <div className="card">
        <div className="row wrapRow">
          <button
            className="btnSecondary btnSmall"
            type="button"
            onClick={() => {
              setSubjectLabel('')
              setGradeTerm('')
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
            <select value={subjectLabel} onChange={(e) => setSubjectLabel(e.target.value)}>
              <option value="">全部</option>
              <option value={DEFAULT_SUBJECT_LABEL}>{DEFAULT_SUBJECT_LABEL}</option>
            </select>
          </label>
          <label className="field">
            <span>年级学期</span>
            <select value={gradeTerm} onChange={(e) => setGradeTerm(e.target.value)}>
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
            <input value={entryDateStart} onChange={(e) => setEntryDateStart(e.target.value.replace(/\D+/g, '').slice(0, 8))} placeholder="YYYYMMDD" />
          </label>
          <label className="field">
            <span>录入日期止</span>
            <input value={entryDateEnd} onChange={(e) => setEntryDateEnd(e.target.value.replace(/\D+/g, '').slice(0, 8))} placeholder="YYYYMMDD" />
          </label>
        </div>
        <div className="metaLine">
          {subjectLabel ? (
            <button type="button" className="pill pillButton" onClick={() => setSubjectLabel('')}>
              学科 {subjectLabel}
            </button>
          ) : null}
          {gradeTerm ? (
            <button type="button" className="pill pillButton" onClick={() => setGradeTerm('')}>
              学期 {gradeTerm}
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
        <label className="field">
          <span>练习模式</span>
          <select value={mode} onChange={(e) => setMode(e.target.value as any)}>
            <option value="random">随机练习（从 ready 题中抽题）</option>
            <option value="unmastered">只练未掌握/未标注</option>
            <option value="knowledge">按知识点练习</option>
          </select>
        </label>
        {mode === 'knowledge' ? (
          <label className="field">
            <span>知识点</span>
            <select value={knowledgeTag} onChange={(e) => setKnowledgeTag(e.target.value)}>
              <option value="">请选择知识点</option>
              {knowledgeOptions.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <div className="muted">
          筛选后 ready 题数：{filteredReadyItems.length}
          {mode === 'unmastered' ? ` · 可练未掌握：${unmasteredCount}` : ''}
          {mode === 'knowledge' && knowledgeTag
            ? ` · 当前知识点题数：${filteredReadyItems.filter((p) => getKnowledgeTags(p.metaJson).includes(knowledgeTag)).length}`
            : ''}
        </div>
        <div className="muted">掌握状态变化：答错会回到未掌握；未掌握或未标注答对一次进入练习中；练习中再答对一次升级为已掌握。</div>
        <div className="muted">开始后会优先基于原错题生成同类变形题；如果某题暂时无法稳定变形，会自动回退为原题练习。</div>
        <button className="btn" type="button" disabled={busy} onClick={start}>
          {busy ? '准备中…' : '开始生成练习（10题）'}
        </button>
        {err ? <div className="error">{err}</div> : null}
        {sessionId ? (
          <div>
            <div className="muted">已创建练习会话</div>
            <Link className="btn" to={`/practice/session/${sessionId}`} style={{ marginTop: 10, width: '100%' }}>
              开始练习
            </Link>
          </div>
        ) : null}
      </div>
      <div className="card">
        <div className="rowBetween">
          <h2>练习历史</h2>
          <div className="muted">最近 12 次</div>
        </div>
        {!history ? (
          <div className="muted">加载中…</div>
        ) : history.length === 0 ? (
          <div className="muted">还没有练习记录。</div>
        ) : (
          <div className="grid">
            {history.map((session) => (
              <div key={session.id} className="stat">
                <div className="statLabel">{practiceModeLabel(session.mode)}</div>
                <div className="muted">{new Date(session.startedAt).toLocaleString()}</div>
                <div className="metaLine">
                  <span className="pill">{session.endedAt ? '已完成' : '进行中'}</span>
                  <span className="pill">题数 {session.itemCount}</span>
                  <span className="pill">已答 {session.attemptCount}</span>
                  <span className="pill">答对 {session.correctCount}</span>
                </div>
                {session.endedAt ? (
                  <>
                    <div className="muted">完成时间：{new Date(session.endedAt).toLocaleString()}</div>
                    <Link className="btnSecondary" to={`/practice/session/${session.id}`} style={{ marginTop: 10 }}>
                      查看详情
                    </Link>
                  </>
                ) : (
                  <Link className="btnSecondary" to={`/practice/session/${session.id}`} style={{ marginTop: 10 }}>
                    继续练习
                  </Link>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
