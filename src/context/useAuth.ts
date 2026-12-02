import { createContext, useContext } from 'react'
import type { UserProfile } from '../types'

export interface AuthActionResult {
  success: boolean
  error?: string
  code?: string
  retryAfterSeconds?: number
}

export interface AuthContextType {
  user: UserProfile | null
  isLoading: boolean
  isConfigured: boolean
  passwordRecoveryStatus: 'none' | 'active' | 'failed'
  passwordRecoveryError: string | null
  passwordRecoveryCanRetry: boolean
  clearPasswordRecovery: () => void
  signIn: (email: string, password: string) => Promise<AuthActionResult>
  signUp: (email: string, password: string, fullName: string) => Promise<AuthActionResult & { needsEmailConfirmation?: boolean }>
  requestPasswordReset: (email: string) => Promise<AuthActionResult>
  verifyPasswordResetCode: (email: string, token: string) => Promise<AuthActionResult>
  updatePassword: (password: string, signOutAfterUpdate?: boolean) => Promise<AuthActionResult>
  updateProfile: (fullName: string, phone: string) => Promise<AuthActionResult>
  signOut: () => Promise<void>
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
