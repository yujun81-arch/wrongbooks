import { useEffect, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import './App.css'
import { apiRequest } from './lib/api'
import { AuthProvider, useAuth } from './state/auth'
import { CapturePage } from './views/CapturePage'
import { GrowthPage } from './views/GrowthPage'
import { HelpPage } from './views/HelpPage'
import { HomePage } from './views/HomePage'
import { LoginPage } from './views/LoginPage'
import { PracticePage } from './views/PracticePage'
import { PracticeSessionPage } from './views/PracticeSessionPage'
import { ProblemDetailPage } from './views/ProblemDetailPage'
import { ProblemsPage } from './views/ProblemsPage'
import { SignupPage } from './views/SignupPage'
import { GuardianPage } from './views/guardian/GuardianPage'
import { GuardianModelConfigPage } from './views/guardian/GuardianModelConfigPage'
import { GuardianPracticePage } from './views/guardian/GuardianPracticePage'
import { ChildStatsPage } from './views/guardian/ChildStatsPage'
import { ChildReviewPage } from './views/guardian/ChildReviewPage'

function RequireAuth({ children }: { children: React.ReactNode }) {
  const auth = useAuth()
  const location = useLocation()
  if (auth.status === 'loading') return null
  if (auth.status !== 'authed') {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />
  }
  return children
}

function RequireChild({ children }: { children: React.ReactNode }) {
  const auth = useAuth()
  const location = useLocation()
  if (auth.status === 'loading') return null
  if (auth.status !== 'authed') {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />
  }
  if (auth.user.role !== 'child') return <Navigate to="/guardian" replace />
  return children
}

function HomeRoute() {
  const auth = useAuth()
  if (auth.status === 'loading') return null
  if (auth.status === 'authed' && auth.user.role === 'guardian') {
    return <Navigate to="/guardian" replace />
  }
  return <HomePage />
}

function TopNav() {
  const auth = useAuth()
  const [linkedText, setLinkedText] = useState<string>('')

  useEffect(() => {
    let active = true
    if (auth.status !== 'authed') {
      setLinkedText('')
      return
    }
    void (async () => {
      try {
        const res = await apiRequest<{ linkedRole: 'child' | 'guardian'; accounts: { id: string; nickname: string }[] }>('/api/links')
        if (!active) return
        const names = (res.accounts ?? []).map((a) => a.nickname).filter(Boolean)
        if (names.length === 0) {
          setLinkedText(auth.user.role === 'guardian' ? '未绑定孩子' : '未绑定家长')
          return
        }
        setLinkedText(`${res.linkedRole === 'child' ? '孩子' : '家长'}：${names.join('、')}`)
      } catch {
        if (!active) return
        setLinkedText('')
      }
    })()
    return () => {
      active = false
    }
  }, [auth.status, auth.status === 'authed' ? auth.user.id : ''])

  return (
    <header className="topNav">
      <div className="topNavInner">
        <Link className="brand" to="/">
          错题本
        </Link>
        <nav className="navLinks">
          {auth.status === 'authed' ? (
            <>
              <span className="muted">
                <span className="userName">
                  {auth.user.nickname}（{auth.user.role === 'guardian' ? '家长' : '孩子'}）
                </span>
                {linkedText ? <span className="linkedText"> · {linkedText}</span> : null}
              </span>
              {auth.user.role === 'guardian' ? (
                <>
                  <Link to="/guardian">家长</Link>
                  <Link to="/guardian/model">模型</Link>
                  <Link to="/problems">错题</Link>
                  <Link to="/capture">录入</Link>
                  <Link to="/help">帮助</Link>
                </>
              ) : (
                <>
                  <Link to="/capture">录入</Link>
                  <Link to="/problems">错题</Link>
                  <Link to="/practice">练习</Link>
                  <Link to="/growth">成长</Link>
                  <Link to="/guardian">家长</Link>
                  <Link to="/help">帮助</Link>
                </>
              )}
              <button className="linkBtn" type="button" onClick={auth.logout}>
                退出
              </button>
            </>
          ) : (
            <>
              <Link to="/login">登录</Link>
              <Link to="/signup">注册</Link>
            </>
          )}
        </nav>
      </div>
    </header>
  )
}

function OfflineNotice() {
  const [online, setOnline] = useState(() => window.navigator.onLine)

  useEffect(() => {
    const onOnline = () => setOnline(true)
    const onOffline = () => setOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  if (online) return null
  return <div className="offlineBanner">当前离线中，已缓存页面可继续查看；保存、OCR、练习单生成等联网功能暂不可用。</div>
}

function MobileTabBar() {
  const auth = useAuth()
  const location = useLocation()
  if (auth.status !== 'authed') return null

  const items =
    auth.user.role === 'child'
      ? [
          { to: '/', label: '首页' },
          { to: '/capture', label: '录入' },
          { to: '/practice', label: '练习' },
          { to: '/growth', label: '成长' },
          { to: '/problems', label: '错题' },
        ]
      : [
          { to: '/guardian', label: '家长' },
          { to: '/guardian/model', label: '模型' },
          { to: '/problems', label: '错题' },
          { to: '/capture', label: '录入' },
          { to: '/help', label: '帮助' },
        ]

  const isActive = (to: string) => {
    if (to === '/') return location.pathname === '/'
    return location.pathname === to || location.pathname.startsWith(`${to}/`)
  }

  return (
    <nav className="mobileTabBar" aria-label="底部导航" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((item) => (
        <Link key={item.to} className={isActive(item.to) ? 'mobileTab active' : 'mobileTab'} to={item.to}>
          {item.label}
        </Link>
      ))}
    </nav>
  )
}

function AppShell() {
  return (
    <div className="appShell">
      <TopNav />
      <OfflineNotice />
      <main className="main">
        <Routes>
          <Route path="/" element={<HomeRoute />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/help" element={<HelpPage />} />
          <Route
            path="/capture"
            element={
              <RequireAuth>
                <CapturePage />
              </RequireAuth>
            }
          />
          <Route
            path="/problems"
            element={
              <RequireAuth>
                <ProblemsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/problems/:id"
            element={
              <RequireAuth>
                <ProblemDetailPage />
              </RequireAuth>
            }
          />
          <Route
            path="/practice"
            element={
              <RequireChild>
                <PracticePage />
              </RequireChild>
            }
          />
          <Route
            path="/practice/session/:id"
            element={
              <RequireChild>
                <PracticeSessionPage />
              </RequireChild>
            }
          />
          <Route
            path="/growth"
            element={
              <RequireChild>
                <GrowthPage />
              </RequireChild>
            }
          />
          <Route
            path="/guardian"
            element={
              <RequireAuth>
                <GuardianPage />
              </RequireAuth>
            }
          />
          <Route
            path="/guardian/model"
            element={
              <RequireAuth>
                <GuardianModelConfigPage />
              </RequireAuth>
            }
          />
          <Route
            path="/guardian/children/:childId/stats"
            element={
              <RequireAuth>
                <ChildStatsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/guardian/children/:childId/review"
            element={
              <RequireAuth>
                <ChildReviewPage />
              </RequireAuth>
            }
          />
          <Route
            path="/guardian/children/:childId/practice"
            element={
              <RequireAuth>
                <GuardianPracticePage />
              </RequireAuth>
            }
          />
          <Route
            path="/guardian/children/:childId/practice/:id"
            element={
              <RequireAuth>
                <PracticeSessionPage />
              </RequireAuth>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <MobileTabBar />
    </div>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  )
}
