import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiRequest } from '../lib/api'
import { GROWTH_LEVELS, getGrowthImage, getGrowthLevel, getNextGrowthLevel, growthReasonLabel } from '../lib/growth'

type GrowthSummary = {
  points: number
  streakDays: number
  todayCheckedIn: boolean
  todayBreakdown: {
    checkin: number
    practiceCorrect: number
    practiceComplete: number
    total: number
  }
}

type GrowthEvent = {
  delta: number
  reason: string
  refType: string | null
  refId: string | null
  createdAt: string
}

type GrowthResponse = {
  summary: GrowthSummary
  recentWeek: { day: string; checkedIn: boolean }[]
  recentEvents: GrowthEvent[]
}

function weekLabel(day: string) {
  const date = new Date(`${day}T00:00:00`)
  return ['日', '一', '二', '三', '四', '五', '六'][date.getDay()]
}

export function GrowthPage() {
  const [data, setData] = useState<GrowthResponse | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [celebration, setCelebration] = useState<{ title: string; detail: string; levelName: string; image: string } | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      setErr(null)
      try {
        const res = await apiRequest<GrowthResponse>('/api/growth')
        if (!active) return
        setData(res)
      } catch (e: any) {
        if (!active) return
        setErr(e?.message ?? '加载成长页失败')
      }
    })()
    return () => {
      active = false
    }
  }, [])

  const currentLevel = useMemo(() => getGrowthLevel(data?.summary.points ?? 0), [data?.summary.points])
  const nextLevel = useMemo(() => getNextGrowthLevel(data?.summary.points ?? 0), [data?.summary.points])
  const progressRatio = useMemo(() => {
    if (!data) return 0
    if (!nextLevel) return 1
    const span = Math.max(1, nextLevel.minPoints - currentLevel.minPoints)
    return Math.max(0, Math.min(1, (data.summary.points - currentLevel.minPoints) / span))
  }, [currentLevel.minPoints, data, nextLevel])

  return (
    <div className="page">
      <div className="growthHead">
        <h1>打卡成长</h1>
        <p className="muted">完成练习后自动打卡，持续积累积分，解锁新的昆虫伙伴。</p>
      </div>
      {celebration ? (
        <div className="growthCelebrateMask" role="dialog" aria-modal="true">
          <div className="growthCelebrateCard">
            <img className="growthCelebrateImage" src={celebration.image} alt={celebration.levelName} />
            <div className="growthCelebrateTitle">{celebration.title}</div>
            <div className="growthCelebrateLevel">{celebration.levelName}</div>
            <div className="muted">{celebration.detail}</div>
            <button className="btn" type="button" onClick={() => setCelebration(null)}>
              太棒了
            </button>
          </div>
        </div>
      ) : null}
      {err ? <div className="error">{err}</div> : null}
      {!data ? (
        <div className="muted">加载中…</div>
      ) : (
        <>
          <div className="card growthHeroCard">
            <img className="growthHeroImage" src={getGrowthImage(currentLevel, 'portrait_4_3')} alt={currentLevel.name} />
            <div className="growthHeroBody">
              <div className="metaLine">
                <span className="pill">Lv.{currentLevel.level}</span>
                <span className="pill">{currentLevel.name}</span>
                <span className="pill">{data.summary.todayCheckedIn ? '今日已练习' : '今日待练习'}</span>
              </div>
              <h2>{currentLevel.name}</h2>
              <div className="growthRoleTitle" style={{ color: currentLevel.accent }}>{currentLevel.title}</div>
              <div className="muted">{currentLevel.description}</div>
              <div className="growthRoleMotto">“{currentLevel.motto}”</div>
              <div className="grid growthSummaryGrid">
                <div className="stat">
                  <div className="statLabel">总积分</div>
                  <div className="statValue">{data.summary.points}</div>
                </div>
                <div className="stat">
                  <div className="statLabel">连续练习打卡</div>
                  <div className="statValue">{data.summary.streakDays} 天</div>
                </div>
                <div className="stat">
                  <div className="statLabel">今日成长</div>
                  <div className="statValue">+{data.summary.todayBreakdown.total}</div>
                </div>
              </div>
              <div className="growthCheckinRow">
                <Link className="btn growthCheckinBtn" to="/practice">
                  {data.summary.todayCheckedIn ? '继续练习' : '去做练习并自动打卡'}
                </Link>
                {nextLevel ? (
                  <div className="muted">距离 {nextLevel.name} 还差 {Math.max(0, nextLevel.minPoints - data.summary.points)} 分</div>
                ) : (
                  <div className="muted">已达到最高等级，继续保持。</div>
                )}
              </div>
              <div className="muted">现在改为完成一次练习后自动打卡，不需要每天再点一次。</div>
            </div>
          </div>

          <div className="card form">
            <div className="rowBetween">
              <h2>成长进度</h2>
              <div className="muted">
                {data.summary.points} 分
                {nextLevel ? ` / ${nextLevel.minPoints} 分` : ' / 已满级'}
              </div>
            </div>
            <div className="growthProgressNames">
              <span>{currentLevel.name}</span>
              <span>{nextLevel ? nextLevel.name : '昆虫王国大师'}</span>
            </div>
            <div className="growthProgressTrack">
              <div className="growthProgressFill" style={{ width: `${Math.round(progressRatio * 100)}%`, background: currentLevel.accent }} />
            </div>
          </div>

          <div className="grid growthTodayGrid">
            <div className="stat">
              <div className="statLabel">今日自动打卡</div>
              <div className="statValue">+{data.summary.todayBreakdown.checkin}</div>
            </div>
            <div className="stat">
              <div className="statLabel">答对题目</div>
              <div className="statValue">+{data.summary.todayBreakdown.practiceCorrect}</div>
            </div>
            <div className="stat">
              <div className="statLabel">完成练习</div>
              <div className="statValue">+{data.summary.todayBreakdown.practiceComplete}</div>
            </div>
          </div>

          <div className="card form">
            <div className="rowBetween">
              <h2>最近 7 天练习打卡</h2>
              <div className="muted">连续 {data.summary.streakDays} 天</div>
            </div>
            <div className="growthWeekRow">
              {data.recentWeek.map((item) => (
                <div key={item.day} className={item.checkedIn ? 'growthWeekCell checked' : 'growthWeekCell'}>
                  <div className="growthWeekDay">周{weekLabel(item.day)}</div>
                  <div className="growthWeekMark">{item.checkedIn ? '已练习' : '待练习'}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="card form">
            <div className="rowBetween">
              <h2>昆虫图鉴</h2>
              <div className="muted">解锁越多，成长越明显。</div>
            </div>
            <div className="growthGallery">
              {GROWTH_LEVELS.map((level) => {
                const unlocked = data.summary.points >= level.minPoints
                const current = level.level === currentLevel.level
                return (
                  <div key={level.level} className={current ? 'growthBugCard current' : unlocked ? 'growthBugCard unlocked' : 'growthBugCard locked'}>
                    <img className="growthBugImage" src={getGrowthImage(level, 'square_hd')} alt={level.name} />
                    <div className="growthBugBody">
                      <div className="rowBetween">
                        <strong>Lv.{level.level}</strong>
                        <span className="pill">{current ? '当前等级' : unlocked ? '已解锁' : '未解锁'}</span>
                      </div>
                      <div className="growthBugName">{level.name}</div>
                      <div className="growthRoleTitle" style={{ color: level.accent }}>{level.title}</div>
                      <div className="muted">{level.description}</div>
                      <div className="growthRoleMotto">“{level.motto}”</div>
                      {!unlocked ? <div className="muted">还差 {Math.max(0, level.minPoints - data.summary.points)} 分</div> : null}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="card form">
            <div className="rowBetween">
              <h2>积分记录</h2>
              <div className="muted">最近 20 条</div>
            </div>
            <div className="list">
              {data.recentEvents.map((event, idx) => (
                <div key={`${event.createdAt}-${idx}`} className="stat">
                  <div className="rowBetween">
                    <div>
                      <div className="growthEventTitle">{growthReasonLabel(event.reason)}</div>
                      <div className="muted">{new Date(event.createdAt).toLocaleString()}</div>
                    </div>
                    <div className="growthEventDelta">+{event.delta}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
