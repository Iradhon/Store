import type { NextFunction, Request, Response } from 'express'
import type { Session, SupabaseClient, User } from '@supabase/supabase-js'
import { ACCESS_COOKIE, REFRESH_COOKIE, setSessionCookies } from '../lib/cookies.js'
import { HttpError } from '../lib/errors.js'
import { createAuthClient, createUserClient } from '../lib/supabase.js'
import type { Database } from '../types/database.js'

async function restoreUserSession(request: Request, response: Response) {
  let accessToken = request.cookies?.[ACCESS_COOKIE] as string | undefined
  let refreshToken = request.cookies?.[REFRESH_COOKIE] as string | undefined
  if (!accessToken && !refreshToken) throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in to continue.')

  const authClient = createAuthClient()
  let result: { user: User | null; session: Session | null } = { user: null, session: null }
  if (accessToken) {
    const { data, error } = await authClient.auth.getUser(accessToken)
    if (!error && data.user) result.user = data.user
  }

  if (!result.user && refreshToken) {
    const { data, error } = await authClient.auth.refreshSession({ refresh_token: refreshToken })
    if (!error && data.session && data.user) {
      result = { user: data.user, session: data.session }
      accessToken = data.session.access_token
      refreshToken = data.session.refresh_token
      setSessionCookies(response, data.session)
    }
  }

  if (!result.user || !accessToken || !refreshToken) throw new HttpError(401, 'SESSION_EXPIRED', 'Your session has expired. Sign in again.')
  return { user: result.user, accessToken, refreshToken }
}

export async function requireAuth(request: Request, response: Response, next: NextFunction) {
  try {
    const { user, accessToken, refreshToken } = await restoreUserSession(request, response)
    const supabase = createUserClient(accessToken)
    const { data: profile, error } = await supabase
      .from('profiles')
      .select('display_name, avatar_url, phone, role')
      .eq('id', user.id)
      .maybeSingle()

    if (error) throw new HttpError(503, 'PROFILE_UNAVAILABLE', 'Your account profile could not be loaded.')
    request.auth = {
      user,
      accessToken,
      refreshToken,
      role: profile?.role === 'admin' ? 'admin' : 'customer',
      displayName: profile?.display_name ?? null,
      phone: profile?.phone ?? null,
      avatarUrl: profile?.avatar_url ?? null,
      supabase,
    }
    next()
  } catch (error) {
    next(error)
  }
}

export function requireAdmin(request: Request, _response: Response, next: NextFunction) {
  if (request.auth?.role !== 'admin') return next(new HttpError(403, 'FORBIDDEN', 'Administrator access is required.'))
  next()
}

export function authFrom(request: Request) {
  if (!request.auth) throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in to continue.')
  return request.auth as NonNullable<Request['auth']> & { supabase: SupabaseClient<Database> }
}
