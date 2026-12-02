import { useEffect, useState, type ReactNode } from 'react'
import type { UserProfile } from '../types'
import { api, ApiError, jsonBody } from '../services/api'
import { AuthContext } from './useAuth'

interface AuthResponse { user: UserProfile | null; needsEmailConfirmation?: boolean }

function authFailure(cause: unknown, fallback: string) {
  return {
    success: false,
    error: cause instanceof Error ? cause.message : fallback,
    code: cause instanceof ApiError ? cause.code : undefined,
    retryAfterSeconds: cause instanceof ApiError && cause.status === 429
      ? cause.retryAfterSeconds
      : undefined,
  }
}

async function acceptCallbackSession() {
  const queryValues = new URLSearchParams(window.location.search)
  const hashValues = new URLSearchParams(window.location.hash.slice(1))
  const values = hashValues.has('access_token') ? hashValues : queryValues
  const providerError = values.get('error_code') ?? values.get('error')
  if (providerError) {
    throw new ApiError('The reset link could not be verified. It may have expired or already been used.', 401, 'RECOVERY_LINK_INVALID')
  }
  const accessToken = values.get('access_token')
  const refreshToken = values.get('refresh_token')
  if (!accessToken || !refreshToken) {
    throw new ApiError('The reset link did not provide recovery credentials.', 400, 'RECOVERY_CREDENTIALS_MISSING')
  }
  const result = await api<AuthResponse>('/auth/session', { method: 'POST', body: jsonBody({ accessToken, refreshToken }) })
  if (!result.user) throw new ApiError('The reset link could not be verified.', 401, 'INVALID_SESSION')

  // Keep the credentials available for a retry if the exchange fails. Remove the
  // fragment only after the backend has accepted the recovery session.
  window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`)
  return result.user
}

function recoveryFailure(cause: unknown) {
  if (cause instanceof ApiError && cause.status === 429) {
    const wait = cause.retryAfterSeconds
      ? ` Please try again in about ${cause.retryAfterSeconds} seconds.`
      : ' Please wait briefly and try again.'
    return { message: `The reset link could not be checked because the account service is rate-limiting requests.${wait}`, canRetry: true }
  }
  if (cause instanceof ApiError && (cause.status === 401 || cause.code === 'RECOVERY_CREDENTIALS_MISSING')) {
    return {
      message: 'The reset link could not be verified. It may have expired, already been used, or been opened automatically by an email security scanner.',
      canRetry: false,
    }
  }
  return {
    message: 'The account service could not verify this reset link right now. Try again before requesting another link.',
    canRetry: true,
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [passwordRecoveryStatus, setPasswordRecoveryStatus] = useState<'none' | 'active' | 'failed'>('none')
  const [passwordRecoveryError, setPasswordRecoveryError] = useState<string | null>(null)
  const [passwordRecoveryCanRetry, setPasswordRecoveryCanRetry] = useState(false)

  useEffect(() => {
    let active = true
    const searchValues = new URLSearchParams(window.location.search)
    const hashValues = new URLSearchParams(window.location.hash.slice(1))
    const isRecoveryCallback = searchValues.get('reset') === '1'
      || searchValues.get('type') === 'recovery'
      || hashValues.get('type') === 'recovery'

    void (async () => {
      if (isRecoveryCallback) {
        try {
          const recoveryUser = await acceptCallbackSession()
          if (active) {
            setUser(recoveryUser)
            setPasswordRecoveryStatus('active')
            setPasswordRecoveryError(null)
            setPasswordRecoveryCanRetry(false)
          }
        } catch (cause) {
          const failure = recoveryFailure(cause)
          if (active) {
            setUser(null)
            setPasswordRecoveryStatus('failed')
            setPasswordRecoveryError(failure.message)
            setPasswordRecoveryCanRetry(failure.canRetry)
          }
        } finally {
          if (active) setIsLoading(false)
        }
        return
      }

      try {
        const result = await api<AuthResponse>('/auth/me')
        if (active) {
          setUser(result.user)
        }
      } catch {
        if (active) {
          setUser(null)
        }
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
      return authFailure(cause, 'Sign in failed.')
    }
  }

  async function signUp(email: string, password: string, fullName: string) {
    try {
      const result = await api<AuthResponse>('/auth/signup', { method: 'POST', body: jsonBody({ email, password, fullName }) })
      if (!result.needsEmailConfirmation) setUser(result.user)
      return { success: true, needsEmailConfirmation: result.needsEmailConfirmation }
    } catch (cause) {
      return authFailure(cause, 'Sign up failed.')
    }
  }

  async function requestPasswordReset(email: string) {
    try {
      await api('/auth/password-reset', { method: 'POST', body: jsonBody({ email }) })
      return { success: true }
    } catch (cause) {
      return authFailure(cause, 'Password reset could not be requested.')
    }
  }

  async function verifyPasswordResetCode(email: string, token: string) {
    try {
      const result = await api<AuthResponse>('/auth/password-reset/verify', {
        method: 'POST',
        body: jsonBody({ email, token }),
      })
      if (!result.user) throw new ApiError('The reset code could not be verified.', 401, 'INVALID_RECOVERY_CODE')
      setUser(result.user)
      setPasswordRecoveryStatus('active')
      setPasswordRecoveryError(null)
      setPasswordRecoveryCanRetry(false)
      return { success: true }
    } catch (cause) {
      return authFailure(cause, 'The reset code could not be verified.')
    }
  }

  async function updatePassword(password: string, signOutAfterUpdate = false) {
    try {
      await api('/auth/password', { method: 'PUT', body: jsonBody({ password, signOutAfterUpdate }) })
      if (signOutAfterUpdate) {
        setUser(null)
        setPasswordRecoveryStatus('none')
        setPasswordRecoveryError(null)
        setPasswordRecoveryCanRetry(false)
      }
      return { success: true }
    } catch (cause) {
      return authFailure(cause, 'Password could not be updated.')
    }
  }

  async function updateProfile(fullName: string, phone: string) {
    try {
      const result = await api<{ profile: { fullName: string; phone: string | null } }>('/auth/profile', { method: 'PATCH', body: jsonBody({ fullName, phone }) })
      setUser((current) => current ? { ...current, fullName: result.profile.fullName, phone: result.profile.phone ?? undefined } : current)
      return { success: true }
    } catch (cause) {
      return authFailure(cause, 'Profile could not be saved.')
    }
  }

  async function signOut() {
    await api('/auth/logout', { method: 'POST', body: '{}' })
    setUser(null)
    setPasswordRecoveryStatus('none')
    setPasswordRecoveryError(null)
    setPasswordRecoveryCanRetry(false)
  }

  function clearPasswordRecovery() {
    setPasswordRecoveryStatus('none')
    setPasswordRecoveryError(null)
    setPasswordRecoveryCanRetry(false)
  }

  return <AuthContext.Provider value={{ user, isLoading, isConfigured: true, passwordRecoveryStatus, passwordRecoveryError, passwordRecoveryCanRetry, clearPasswordRecovery, signIn, signUp, requestPasswordReset, verifyPasswordResetCode, updatePassword, updateProfile, signOut }}>{children}</AuthContext.Provider>
}
