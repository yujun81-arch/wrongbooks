import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { apiRequest } from '../../lib/api'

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

function practiceModeLabel(mode: string) {
  if (mode === 'knowledge') return '按知识点'
  if (mode === 'unmastered') return '未掌握'
  return '随机练习'
}

export function GuardianPracticePage() {
  const { childId } = useParams()
  const [sessions, setSessions] = useState<PracticeHistorySession[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  useEffect(() => {
    if (!childId) return
    let active = true
    void (async () => {
      setErr(null)
      try {
        const res = await apiRequest<ListPracticeSessionsResponse>(
          `/api/practice-sessions?childId=${encodeURIComponent(childId)}&limit=30`,
        )
        if (!active) return
        setSessions(res.sessions)
      } catch (e: any) {
        if (!active) return
        setErr(e?.message ?? '加载失败')
      }
    })()
    return () => {
      active = false
    }
  }, [childId])

  const onDelete = async (sessionId: string) => {
    if (!childId) return
    if (!window.confirm('确认删除这次练习记录吗？用于测试的练习建议删除，删除后不可恢复。')) return
    setDeletingId(sessionId)
    setErr(null)
    try {
      await apiRequest(`/api/practice-sessions/${encodeURIComponent(sessionId)}?childId=${encodeURIComponent(childId)}`, {
        method: 'DELETE',
      })
      setSessions((prev) => (prev ? prev.filter((item) => item.id !== sessionId) : prev))
    } catch (e: any) {
      setErr(e?.message ?? '删除失败')
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="page">
      <div className="rowBetween">
        <h1>孩子练习记录</h1>
        <Link className="btnSecondary" to={`/guardian/children/${childId}/stats`}>
          返回统计
        </Link>
      </div>
      <div className="card">
        <div className="muted">家长可以查看孩子每次练习的逐题情况，也可以删除测试用练习记录。</div>
      </div>
      {err ? <div className="error">{err}</div> : null}
      {!sessions ? (
        <div className="muted">加载中…</div>
      ) : sessions.length === 0 ? (
        <div className="card">
          <div className="muted">还没有练习记录。</div>
        </div>
      ) : (
        <div className="grid">
          {sessions.map((session) => (
            <div key={session.id} className="stat">
              <div className="statLabel">{practiceModeLabel(session.mode)}</div>
              <div className="muted">开始时间：{new Date(session.startedAt).toLocaleString()}</div>
              <div className="metaLine">
                <span className="pill">{session.endedAt ? '已完成' : '进行中'}</span>
                <span className="pill">题数 {session.itemCount}</span>
                <span className="pill">已答 {session.attemptCount}</span>
                <span className="pill">答对 {session.correctCount}</span>
              </div>
              {session.endedAt ? <div className="muted">完成时间：{new Date(session.endedAt).toLocaleString()}</div> : null}
              <div className="row wrapRow" style={{ marginTop: 10 }}>
                <Link className="btnSecondary" to={`/guardian/children/${childId}/practice/${session.id}`}>
                  查看详情
                </Link>
                <button
                  className="btnSecondary btnSmall"
                  type="button"
                  disabled={deletingId === session.id}
                  onClick={() => onDelete(session.id)}
                >
                  {deletingId === session.id ? '删除中…' : '删除记录'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
