import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { apiRequest } from '../lib/api'

export type AuthedUser = {
  id: string
  role: 'child' | 'guardian'
  nickname: string
}

type AuthState =
  | { status: 'loading' }
  | { status: 'anon' }
  | { status: 'authed'; user: AuthedUser }

type AuthContextValue = AuthState & {
  refresh: () => Promise<void>
  login: (params: { username: string; password: string }) => Promise<void>
  signup: (params: { username: string; password: string; role: AuthedUser['role']; nickname: string }) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })

  const refresh = async () => {
    try {
      const me = await apiRequest<{ user: AuthedUser }>('/api/auth/me')
      setState({ status: 'authed', user: me.user })
    } catch {
      setState({ status: 'anon' })
    }
  }

  useEffect(() => {
    void refresh()
  }, [])

  const login = async (params: { username: string; password: string }) => {
    await apiRequest('/api/auth/login', { method: 'POST', json: params })
    await refresh()
  }

  const signup = async (params: { username: string; password: string; role: AuthedUser['role']; nickname: string }) => {
    await apiRequest('/api/auth/signup', { method: 'POST', json: params })
    await refresh()
  }

  const logout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' })
    } finally {
      setState({ status: 'anon' })
    }
  }

  const value = useMemo<AuthContextValue>(() => {
    return { ...state, refresh, login, signup, logout } as AuthContextValue
  }, [state])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('AuthContext missing')
  return ctx
}

