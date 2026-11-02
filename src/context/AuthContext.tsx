import { useEffect, useState, type ReactNode } from 'react'
import type { UserProfile } from '../types'
import { api, jsonBody } from '../services/api'
import { AuthContext } from './useAuth'

interface AuthResponse { user: UserProfile | null; needsEmailConfirmation?: boolean }

async function acceptCallbackSession() {
  const values = new URLSearchParams(window.location.hash.slice(1))
  const accessToken = values.get('access_token')
  const refreshToken = values.get('refresh_token')
  if (!accessToken || !refreshToken) return false
  window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`)
  await api<AuthResponse>('/auth/session', { method: 'POST', body: jsonBody({ accessToken, refreshToken }) })
  return true
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        await acceptCallbackSession()
        const result = await api<AuthResponse>('/auth/me')
        if (active) setUser(result.user)
      } catch {
        if (active) setUser(null)
      } finally {
        if (active) setIsLoading(false)
      }
    })()
    return () => { active = false }
  }, [])

  async function signIn(email: string, password: string) {
    try {
      const result = await api<AuthResponse>('/auth/login', { method: 'POST', body: jsonBody({ email, password }) })
      setUser(result.user)
      return { success: true }
    } catch (cause) {
      return { success: false, error: cause instanceof Error ? cause.message : 'Sign in failed.' }
    }
  }

  async function signUp(email: string, password: string, fullName: string) {
    try {
      const result = await api<AuthResponse>('/auth/signup', { method: 'POST', body: jsonBody({ email, password, fullName }) })
      if (!result.needsEmailConfirmation) setUser(result.user)
      return { success: true, needsEmailConfirmation: result.needsEmailConfirmation }
    } catch (cause) {
      return { success: false, error: cause instanceof Error ? cause.message : 'Sign up failed.' }
    }
  }

  async function requestPasswordReset(email: string) {
    try {
      await api('/auth/password-reset', { method: 'POST', body: jsonBody({ email }) })
      return { success: true }
    } catch (cause) {
      return { success: false, error: cause instanceof Error ? cause.message : 'Password reset could not be requested.' }
    }
  }

  async function updatePassword(password: string) {
    try {
      await api('/auth/password', { method: 'PUT', body: jsonBody({ password }) })
      return { success: true }
    } catch (cause) {
      return { success: false, error: cause instanceof Error ? cause.message : 'Password could not be updated.' }
    }
  }

  async function updateProfile(fullName: string, phone: string) {
    try {
      const result = await api<{ profile: { fullName: string; phone: string | null } }>('/auth/profile', { method: 'PATCH', body: jsonBody({ fullName, phone }) })
      setUser((current) => current ? { ...current, fullName: result.profile.fullName, phone: result.profile.phone ?? undefined } : current)
      return { success: true }
    } catch (cause) {
      return { success: false, error: cause instanceof Error ? cause.message : 'Profile could not be saved.' }
    }
  }

  async function signOut() {
    await api('/auth/logout', { method: 'POST', body: '{}' })
    setUser(null)
  }

  return <AuthContext.Provider value={{ user, isLoading, isConfigured: true, signIn, signUp, requestPasswordReset, updatePassword, updateProfile, signOut }}>{children}</AuthContext.Provider>
}
