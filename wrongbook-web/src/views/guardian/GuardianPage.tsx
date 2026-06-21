import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { apiRequest } from '../../lib/api'
import { EMPTY_OVERVIEW, type Overview, normalizeOverview } from './ChildStatsOverview'
import { useAuth } from '../../state/auth'

type InviteResponse = { code: string }
type BindRequest = { code: string }
type Child = { id: string; nickname: string }
type ListChildrenResponse = { children: Child[] }
type StatsResponse = { overview: Overview }

export function GuardianPage() {
  const auth = useAuth()
  const [code, setCode] = useState('')
  const [invite, setInvite] = useState<string | null>(null)
  const [children, setChildren] = useState<Child[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [statsErr, setStatsErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [selectedChildId, setSelectedChildId] = useState('')
  const [overview, setOverview] = useState<Overview>(EMPTY_OVERVIEW)
  const [loadingOverview, setLoadingOverview] = useState(false)

  const loadChildren = async () => {
    try {
      const res = await apiRequest<ListChildrenResponse>('/api/guardian/children')
      const nextChildren = res.children ?? []
      setChildren(nextChildren)
      setSelectedChildId((current) => (nextChildren.some((item) => item.id === current) ? current : (nextChildren[0]?.id ?? '')))
    } catch {
      setChildren([])
      setSelectedChildId('')
    }
  }

  useEffect(() => {
    void loadChildren()
  }, [])

  useEffect(() => {
    if (auth.status !== 'authed' || auth.user.role !== 'guardian' || !selectedChildId) {
      setOverview(EMPTY_OVERVIEW)
      setStatsErr(null)
      setLoadingOverview(false)
      return
    }
    let active = true
    void (async () => {
      setLoadingOverview(true)
      setStatsErr(null)
      try {
        const query = new URLSearchParams({ childId: selectedChildId })
        const res = await apiRequest<StatsResponse>(`/api/stats/overview?${query.toString()}`)
        if (!active) return
        setOverview(normalizeOverview(res.overview))
      } catch (e: any) {
        if (!active) return
        setOverview(EMPTY_OVERVIEW)
        setStatsErr(e?.message ?? '统计加载失败')
      } finally {
        if (!active) return
        setLoadingOverview(false)
      }
    })()
    return () => {
      active = false
    }
  }, [auth.status, auth.status === 'authed' ? auth.user.role : '', selectedChildId])

  const genInvite = async () => {
    setBusy(true)
    setErr(null)
    try {
      const res = await apiRequest<InviteResponse>('/api/guardian/invite', { method: 'POST' })
      setInvite(res.code)
    } catch (e: any) {
      setErr(e?.message ?? '生成失败')
    } finally {
      setBusy(false)
    }
  }

  const bind = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    try {
      await apiRequest('/api/guardian/bind', { method: 'POST', json: { code } satisfies BindRequest })
      setCode('')
      await loadChildren()
    } catch (e: any) {
      setErr(e?.message ?? '绑定失败')
    } finally {
      setBusy(false)
    }
  }

  const currentChild = children?.find((item) => item.id === selectedChildId) ?? null

  return (
    <div className="page guardianDashboardPage">
      {err ? <div className="error">{err}</div> : null}

      {auth.status === 'authed' && auth.user.role === 'child' ? (
        <div className="card">
          <div className="guardianSectionTitle">生成邀请码</div>
          <button className="btn" type="button" disabled={busy} onClick={genInvite}>
            {busy ? '生成中…' : '生成邀请码'}
          </button>
          {invite ? <div className="inviteCode">{invite}</div> : null}
        </div>
      ) : null}

      {auth.status === 'authed' && auth.user.role === 'guardian' ? (
        <>
          {!children ? (
            <div className="card">
              <div className="muted">加载孩子信息中…</div>
            </div>
          ) : children.length === 0 ? (
            <>
              <div className="card guardianEmptyCard guardianHeroCard">
                <div className="guardianHeroMain">
                  <span className="pill">家长总览</span>
                  <h2>先绑定孩子，再开始查看学习情况</h2>
                  <div className="muted">绑定完成后，这里会显示练习概览、待审核错题和快捷入口。</div>
                </div>
              </div>
              <div className="guardianToolsGrid">
                <div className="card form guardianToolCard">
                  <div className="guardianSectionTitle">生成邀请码</div>
                  <div className="muted">发给孩子后即可建立关联。</div>
                  <button className="btnSecondary" type="button" disabled={busy} onClick={genInvite}>
                    {busy ? '生成中…' : '生成邀请码（给孩子）'}
                  </button>
                  {invite ? <div className="inviteCode">{invite}</div> : null}
                </div>
                <form className="card form guardianToolCard" onSubmit={bind}>
                  <div className="guardianSectionTitle">绑定孩子</div>
                  <div className="muted">输入孩子提供的绑定码即可加入总览。</div>
                  <label className="field">
                    <span>绑定码</span>
                    <input value={code} onChange={(e) => setCode(e.target.value)} />
                  </label>
                  <button className="btn" type="submit" disabled={busy || !code.trim()}>
                    绑定孩子
                  </button>
                </form>
                <Link className="card form guardianToolCard guardianToolLinkCard" to="/guardian/model">
                  <div className="guardianSectionTitle">模型配置</div>
                  <div className="muted">给家长和已绑定孩子统一配置大模型接口。</div>
                  <span className="btnSecondary btnSmall">去配置</span>
                </Link>
              </div>
            </>
          ) : (
            <>
              <div className="card guardianHeroCard">
                <div className="guardianHeroMain">
                  <span className="pill">家长总览</span>
                  <h2>{currentChild ? `${currentChild.nickname} 的学习情况` : '学习情况'}</h2>
                  <div className="guardianTopBar">
                    <div className="guardianTopMeta">
                      <span className="pill">已绑定 {children.length}</span>
                      <span className="pill">当前 {currentChild?.nickname ?? '未选择'}</span>
                    </div>
                    <div className="guardianTopBarMain">
                      <div className="guardianSectionTitle">孩子切换</div>
                      <div className="guardianChildTabs">
                        {children.map((child) => (
                          <button
                            key={child.id}
                            type="button"
                            className={child.id === selectedChildId ? 'guardianChildTab active' : 'guardianChildTab'}
                            onClick={() => setSelectedChildId(child.id)}
                          >
                            {child.nickname}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="guardianHeroMetricRow">
                    <div className="stat guardianHeroStatCard">
                      <div className="statValue guardianHeroMetricValue">{Math.round(overview.correctRate * 100)}%</div>
                      <div className="statLabel">当前正确率</div>
                    </div>
                    <div className="stat guardianHeroStatCard">
                      <div className="statValue">{overview.draftProblems}</div>
                      <div className="statLabel">待审核</div>
                    </div>
                    <div className="stat guardianHeroStatCard">
                      <div className="statValue">{overview.readyProblems}</div>
                      <div className="statLabel">可练习</div>
                    </div>
                    <div className="stat guardianHeroStatCard">
                      <div className="statValue">{overview.streakDays}</div>
                      <div className="statLabel">连续天数</div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="guardianQuickGrid">
                <Link className="guardianQuickCard" to={`/guardian/children/${selectedChildId}/review`}>
                  <div className="guardianQuickEyebrow">先处理新增内容</div>
                  <div className="guardianQuickTitle">待审核错题</div>
                  <div className="guardianQuickMeta">{overview.draftProblems} 条待确认</div>
                </Link>
                <Link className="guardianQuickCard" to={`/guardian/children/${selectedChildId}/practice`}>
                  <div className="guardianQuickEyebrow">查看最近练习</div>
                  <div className="guardianQuickTitle">练习记录</div>
                  <div className="guardianQuickMeta">{overview.totalSessions} 次练习</div>
                </Link>
                <Link className="guardianQuickCard" to={`/guardian/children/${selectedChildId}/stats`}>
                  <div className="guardianQuickEyebrow">进入详细分析</div>
                  <div className="guardianQuickTitle">完整统计</div>
                  <div className="guardianQuickMeta">查看更多趋势与筛选</div>
                </Link>
              </div>

              {statsErr ? <div className="error">{statsErr}</div> : null}

              {loadingOverview ? (
                <div className="card guardianOverviewCard">
                  <div className="muted">正在加载 {currentChild?.nickname ?? '孩子'} 的统计信息…</div>
                </div>
              ) : (
                <div className="card guardianOverviewCard">
                  <div className="guardianOverviewHead">
                    <div>
                      <div className="guardianSectionTitle">学习概览</div>
                      <div className="muted">首页只看核心数据，详细内容放在完整统计里。</div>
                    </div>
                  </div>
                  <div className="grid guardianOverviewMiniGrid">
                    <div className="stat">
                      <div className="statLabel">练习次数</div>
                      <div className="statValue">{overview.totalSessions}</div>
                    </div>
                    <div className="stat">
                      <div className="statLabel">作答题数</div>
                      <div className="statValue">{overview.totalAttempts}</div>
                    </div>
                  </div>
                  <div className="guardianSummaryNote">
                    <div className="muted">知识点、趋势、错因和筛选统计请进入“完整统计”查看。</div>
                  </div>
                </div>
              )}

              <div className="guardianToolsPanel">
                <div className="guardianSectionTitle">管理工具</div>
                <div className="guardianToolsGrid">
                  <Link className="card form guardianToolCard guardianToolLinkCard" to="/guardian/model">
                    <div className="guardianSectionTitle">模型配置</div>
                    <div className="muted">识图录题、重新解题、组卷统一走这里配置的大模型。</div>
                    <span className="btnSecondary btnSmall">打开配置页</span>
                  </Link>
                  <div className="card form guardianToolCard">
                    <div className="guardianSectionTitle">生成邀请码</div>
                    <div className="muted">用于继续绑定新的孩子账号。</div>
                    <button className="btnSecondary" type="button" disabled={busy} onClick={genInvite}>
                      {busy ? '生成中…' : '生成邀请码（给孩子）'}
                    </button>
                    {invite ? <div className="inviteCode">{invite}</div> : null}
                  </div>
                  <form className="card form guardianToolCard" onSubmit={bind}>
                    <div className="guardianSectionTitle">绑定孩子</div>
                    <div className="muted">输入绑定码后会自动加入顶部切换区。</div>
                    <label className="field">
                      <span>绑定码</span>
                      <input value={code} onChange={(e) => setCode(e.target.value)} />
                    </label>
                    <button className="btn" type="submit" disabled={busy || !code.trim()}>
                      绑定孩子
                    </button>
                  </form>
                </div>
              </div>
            </>
          )}
        </>
      ) : null}
    </div>
  )
}
