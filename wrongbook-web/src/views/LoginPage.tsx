import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../state/auth'

export function LoginPage() {
  const auth = useAuth()
  const nav = useNavigate()
  const location = useLocation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const from = String((location.state as any)?.from ?? '')
  const authedDefault = auth.status === 'authed' ? (auth.user.role === 'guardian' ? '/guardian' : '/capture') : '/'
  const dest = from && from !== '/' ? from : authedDefault

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setErr(null)
    try {
      await auth.login({ username, password })
      nav(dest, { replace: true })
    } catch (e: any) {
      setErr(e?.message ?? '登录失败')
    }
  }

  if (auth.status === 'authed') return <Navigate to={dest} replace />

  return (
    <div className="page">
      <h1>登录</h1>
      <form className="card form" onSubmit={onSubmit}>
        <label className="field">
          <span>用户名</span>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
        </label>
        <label className="field">
          <span>密码</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </label>
        {err ? <div className="error">{err}</div> : null}
        <button className="btn" type="submit">
          登录
        </button>
        <div className="muted">
          还没有账号？<Link to="/signup">去注册</Link>
        </div>
      </form>
    </div>
  )
}
