import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../state/auth'

export function SignupPage() {
  const auth = useAuth()
  const nav = useNavigate()
  const [role, setRole] = useState<'child' | 'guardian'>('child')
  const [nickname, setNickname] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const authedDefault = auth.status === 'authed' ? (auth.user.role === 'guardian' ? '/guardian' : '/capture') : '/'

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setErr(null)
    try {
      await auth.signup({ username, password, role, nickname: nickname.trim() || username })
      nav(role === 'guardian' ? '/guardian' : '/capture', { replace: true })
    } catch (e: any) {
      setErr(e?.message ?? '注册失败')
    }
  }

  if (auth.status === 'authed') return <Navigate to={authedDefault} replace />

  return (
    <div className="page">
      <h1>注册</h1>
      <form className="card form" onSubmit={onSubmit}>
        <label className="field">
          <span>身份</span>
          <select value={role} onChange={(e) => setRole(e.target.value as any)}>
            <option value="child">孩子</option>
            <option value="guardian">家长</option>
          </select>
        </label>
        <label className="field">
          <span>昵称</span>
          <input value={nickname} onChange={(e) => setNickname(e.target.value)} />
        </label>
        <label className="field">
          <span>用户名</span>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
        </label>
        <label className="field">
          <span>密码</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </label>
        {err ? <div className="error">{err}</div> : null}
        <button className="btn" type="submit">
          创建账号
        </button>
        <div className="muted">
          已有账号？<Link to="/login">去登录</Link>
        </div>
      </form>
    </div>
  )
}
