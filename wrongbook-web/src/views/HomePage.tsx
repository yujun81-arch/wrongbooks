import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiRequest } from '../lib/api'
import { getGrowthImage, getGrowthLevel, getNextGrowthLevel } from '../lib/growth'
import { usePwaInstall } from '../hooks/usePwaInstall'
import { useAuth } from '../state/auth'

type GrowthPreview = {
  summary: {
    points: number
    streakDays: number
    todayCheckedIn: boolean
    todayBreakdown: {
      total: number
    }
  }
}

export function HomePage() {
  const auth = useAuth()
  const { canInstall, install, installed, isIos } = usePwaInstall()
  const [installTip, setInstallTip] = useState<string | null>(null)
  const [growth, setGrowth] = useState<GrowthPreview | null>(null)

  const onInstall = async () => {
    const ok = await install()
    setInstallTip(ok ? '已触发安装，请按系统提示完成。' : '你取消了安装，稍后还可以再点。')
  }

  useEffect(() => {
    let active = true
    if (auth.status !== 'authed' || auth.user.role !== 'child') {
      setGrowth(null)
      return
    }
    void (async () => {
      try {
        const res = await apiRequest<GrowthPreview>('/api/growth')
        if (!active) return
        setGrowth(res)
      } catch {
        if (!active) return
        setGrowth(null)
      }
    })()
    return () => {
      active = false
    }
  }, [auth.status, auth.status === 'authed' ? auth.user.id : ''])

  const currentLevel = useMemo(() => getGrowthLevel(growth?.summary.points ?? 0), [growth?.summary.points])
  const nextLevel = useMemo(() => getNextGrowthLevel(growth?.summary.points ?? 0), [growth?.summary.points])
  const installCard = !installed ? (
    <div className="card installHintCard">
      <h2>添加到手机主屏幕</h2>
      <div className="muted">安装后可像 App 一样从主屏幕打开，顶部更简洁，使用更顺手。</div>
      {canInstall ? (
        <button className="btnSecondary" type="button" onClick={onInstall}>
          安装应用
        </button>
      ) : isIos ? (
        <div className="muted">iPhone/iPad 请点浏览器分享按钮，再选“添加到主屏幕”。</div>
      ) : (
        <div className="muted">如果浏览器还没出现安装按钮，先正常使用几次后再回来安装。</div>
      )}
      {installTip ? <div className="muted">{installTip}</div> : null}
    </div>
  ) : null

  return (
    <div className="page">
      <h1>错题本</h1>
      <p className="muted">四年级数学优先：拍照录入 → 本地 OCR → 练习 → 奖励</p>

      {auth.status === 'authed' ? (
        <>
          {auth.user.role === 'child' && growth ? (
            <Link className="card growthHomeCard" to="/growth">
              <img className="growthHomeImage" src={getGrowthImage(currentLevel, 'square_hd')} alt={currentLevel.name} />
              <div className="growthHomeBody">
                <div className="rowBetween">
                  <div>
                    <div className="growthEventTitle">今日成长卡</div>
                    <div className="muted">
                      Lv.{currentLevel.level} {currentLevel.name}
                    </div>
                  </div>
                  <span className="pill">{growth.summary.todayCheckedIn ? '已练习' : '待练习'}</span>
                </div>
                <div className="growthHomeStats">
                  <span>总积分 {growth.summary.points}</span>
                  <span>连续 {growth.summary.streakDays} 天</span>
                  <span>今日 +{growth.summary.todayBreakdown.total}</span>
                </div>
                <div className="muted">
                  {nextLevel ? `距离 ${nextLevel.name} 还差 ${Math.max(0, nextLevel.minPoints - growth.summary.points)} 分` : '已达到最高等级'}
                </div>
              </div>
            </Link>
          ) : null}
          <div className="card">
            <div className="row">
              <Link className="btn" to="/capture">
                录入错题
              </Link>
              <Link className="btn" to="/practice">
                开始练习
              </Link>
            </div>
            <div className="row">
              {auth.user.role === 'child' ? (
                <Link className="btnSecondary" to="/growth">
                  打卡成长
                </Link>
              ) : null}
              <Link className="btnSecondary" to="/problems">
                查看错题
              </Link>
              <Link className="btnSecondary" to="/guardian">
                家长统计
              </Link>
            </div>
            {installCard ? (
              <div className="installEntryRow">
                <span className="muted">添加到手机主屏幕</span>
                {canInstall ? (
                  <button className="btnSecondary btnSmall" type="button" onClick={onInstall}>
                    安装应用
                  </button>
                ) : isIos ? (
                  <span className="muted">请点浏览器分享按钮后添加</span>
                ) : (
                  <span className="muted">稍后可再安装</span>
                )}
              </div>
            ) : null}
          </div>
          {installCard}
        </>
      ) : (
        <>
          <div className="card">
            <div className="row">
              <Link className="btn" to="/login">
                登录
              </Link>
              <Link className="btnSecondary" to="/signup">
                注册
              </Link>
            </div>
          </div>
          {installCard}
        </>
      )}
    </div>
  )
}
