import type { Response } from 'express'
import type { Session } from '@supabase/supabase-js'
import { isProduction } from '../config/env.js'

export const ACCESS_COOKIE = 'store_access'
export const REFRESH_COOKIE = 'store_refresh'
export const CSRF_COOKIE = 'store_csrf'

const authCookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: 'lax' as const,
  path: '/api',
}

export function setSessionCookies(response: Response, session: Session) {
  response.cookie(ACCESS_COOKIE, session.access_token, {
    ...authCookieOptions,
    maxAge: Math.max(60, session.expires_in) * 1000,
  })
  response.cookie(REFRESH_COOKIE, session.refresh_token, {
    ...authCookieOptions,
    maxAge: 30 * 24 * 60 * 60 * 1000,
  })
}

export function clearSessionCookies(response: Response) {
  response.clearCookie(ACCESS_COOKIE, authCookieOptions)
  response.clearCookie(REFRESH_COOKIE, authCookieOptions)
}
