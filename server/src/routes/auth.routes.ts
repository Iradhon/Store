import { Router, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import { asyncHandler } from '../lib/asyncHandler.js'
import { clearSessionCookies, setSessionCookies } from '../lib/cookies.js'
import { HttpError } from '../lib/errors.js'
import { createAuthClient, createUserClient } from '../lib/supabase.js'
import { authFrom, requireAuth } from '../middleware/auth.js'
import { setRateLimitRetryAfter } from '../lib/rateLimit.js'
import { issueCsrfToken } from '../middleware/csrf.js'
import { emailSchema, passwordSchema, profileSchema, recoveryCodeSchema, sessionSchema, signInSchema, signUpSchema } from '../validators/auth.js'
import { env } from '../config/env.js'

export const authRouter = Router()

function providerRetryAfterSeconds(error: { message?: string }): number | undefined {
  const match = error.message?.match(/(?:after|in)\s+(\d+)\s+(seconds?|minutes?|hours?)/i)
  if (match) {
    const amount = Number(match[1])
    const unit = match[2].toLowerCase()
    const multiplier = unit.startsWith('hour') ? 3600 : unit.startsWith('minute') ? 60 : 1
    if (Number.isFinite(amount) && amount > 0) return amount * multiplier
  }
  return undefined
}

function throwIfProviderRateLimited(error: { status?: number; code?: string; message?: string } | null, response: Response) {
  if (error?.status !== 429) return
  const retryAfterSeconds = providerRetryAfterSeconds(error)
  if (retryAfterSeconds) response.setHeader('Retry-After', String(retryAfterSeconds))
  if (error.code === 'over_email_send_rate_limit') {
    throw new HttpError(429, 'EMAIL_RATE_LIMITED', 'Email delivery is temporarily limited. Check for a link already sent or try again later.')
  }
  throw new HttpError(429, 'RATE_LIMITED', 'Too many account requests. Please try again later.')
}

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many account requests. Wait a few minutes and try again.' } },
  handler: (request, response, _next, options) => {
    setRateLimitRetryAfter(request, response, options.windowMs)
    response.status(options.statusCode).json(options.message)
  },
})

const sessionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (request, response, _next, options) => {
    setRateLimitRetryAfter(request, response, options.windowMs)
    response.status(options.statusCode).json({
      error: { code: 'RATE_LIMITED', message: 'Too many account requests. Wait a few minutes and try again.' },
    })
  },
})

const recoveryCodeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (request, response, _next, options) => {
    setRateLimitRetryAfter(request, response, options.windowMs)
    response.status(options.statusCode).json({
      error: { code: 'RATE_LIMITED', message: 'Too many code attempts. Wait before trying again.' },
    })
  },
})

function responseUser(user: { id: string; email?: string; created_at?: string }, profile?: {
  displayName?: string | null
  phone?: string | null
  avatarUrl?: string | null
  role?: 'admin' | 'customer'
}) {
  return {
    id: user.id,
    email: user.email ?? '',
    fullName: profile?.displayName ?? undefined,
    phone: profile?.phone ?? undefined,
    avatarUrl: profile?.avatarUrl ?? undefined,
    role: profile?.role ?? 'customer',
    createdAt: user.created_at,
  }
}

authRouter.get('/csrf', (_request, response) => {
  issueCsrfToken(_request, response)
})

authRouter.get('/me', requireAuth, (request, response) => {
  const auth = authFrom(request)
  response.json({ user: responseUser(auth.user, {
    displayName: auth.displayName,
    phone: auth.phone,
    avatarUrl: auth.avatarUrl,
    role: auth.role,
  }) })
})

authRouter.post('/signup', authLimiter, asyncHandler(async (request, response) => {
  const input = signUpSchema.parse(request.body)
  const client = createAuthClient()
  const { data, error } = await client.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      data: { full_name: input.fullName },
      emailRedirectTo: `${env.CLIENT_URL}/auth`,
    },
  })
  throwIfProviderRateLimited(error, response)
  if (error) throw new HttpError(400, 'SIGNUP_FAILED', 'The account could not be created. Check the details or try signing in.')
  if (data.session) setSessionCookies(response, data.session)
  response.status(201).json({
    user: data.user ? responseUser(data.user, { displayName: input.fullName, role: 'customer' }) : null,
    needsEmailConfirmation: !data.session,
  })
}))

authRouter.post('/login', authLimiter, asyncHandler(async (request, response) => {
  const input = signInSchema.parse(request.body)
  const client = createAuthClient()
  const { data, error } = await client.auth.signInWithPassword({ email: input.email, password: input.password })
  throwIfProviderRateLimited(error, response)
  if (error || !data.session || !data.user) throw new HttpError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')
  const scoped = createUserClient(data.session.access_token)
  const { data: profile, error: profileError } = await scoped.from('profiles')
    .select('display_name, avatar_url, phone, role')
    .eq('id', data.user.id)
    .maybeSingle()
  if (profileError) throw new HttpError(503, 'PROFILE_UNAVAILABLE', 'Your account profile could not be loaded. Try again.')
  setSessionCookies(response, data.session)
  response.json({ user: responseUser(data.user, {
    displayName: profile?.display_name ?? null,
    phone: profile?.phone ?? null,
    avatarUrl: profile?.avatar_url ?? null,
    role: profile?.role === 'admin' ? 'admin' : 'customer',
  }) })
}))

authRouter.post('/session', sessionLimiter, asyncHandler(async (request, response) => {
  const input = sessionSchema.parse(request.body)
  const client = createAuthClient()
  const { data, error } = await client.auth.setSession({
    access_token: input.accessToken,
    refresh_token: input.refreshToken,
  })
  throwIfProviderRateLimited(error, response)
  if (error || !data.session || !data.user) throw new HttpError(401, 'INVALID_SESSION', 'The account link is invalid or has expired.')
  setSessionCookies(response, data.session)
  response.json({ user: responseUser(data.user) })
}))

authRouter.post('/password-reset', authLimiter, asyncHandler(async (request, response) => {
  const { email } = emailSchema.parse(request.body)
  const client = createAuthClient()
  const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: `${env.CLIENT_URL}/auth?reset=1` })
  throwIfProviderRateLimited(error, response)
  if (error) throw new HttpError(400, 'RESET_FAILED', 'The password reset request could not be sent. Try again later.')
  response.json({ message: 'If an account exists for that email, a reset code has been sent.' })
}))

authRouter.post('/password-reset/verify', authLimiter, recoveryCodeLimiter, asyncHandler(async (request, response) => {
  const { email, token } = recoveryCodeSchema.parse(request.body)
  const client = createAuthClient()
  const { data, error } = await client.auth.verifyOtp({ email, token, type: 'recovery' })
  throwIfProviderRateLimited(error, response)
  if (error || !data.session || !data.user) {
    throw new HttpError(400, 'INVALID_RECOVERY_CODE', 'That code is invalid or expired. Request a new reset code to continue.')
  }
  setSessionCookies(response, data.session)
  response.json({ user: responseUser(data.user) })
}))

authRouter.put('/password', requireAuth, asyncHandler(async (request, response) => {
  const { password, signOutAfterUpdate = false } = passwordSchema.parse(request.body)
  const auth = authFrom(request)
  const client = createAuthClient()
  const { error: sessionError } = await client.auth.setSession({
    access_token: auth.accessToken,
    refresh_token: auth.refreshToken,
  })
  if (sessionError) throw new HttpError(401, 'SESSION_EXPIRED', 'Sign in again before changing your password.')
  const { error } = await client.auth.updateUser({ password })
  if (error) throw new HttpError(400, 'PASSWORD_UPDATE_FAILED', 'The password could not be updated. Check the password requirements.')
  if (signOutAfterUpdate) {
    try {
      await client.auth.signOut({ scope: 'local' })
    } catch {
      // The password is already updated; clearing the app's session cookies still returns the user to sign-in.
    }
    clearSessionCookies(response)
  }
  response.json({ message: 'Password updated.' })
}))

authRouter.patch('/profile', requireAuth, asyncHandler(async (request, response) => {
  const input = profileSchema.parse(request.body)
  const auth = authFrom(request)
  const { data, error } = await auth.supabase.from('profiles')
    .update({ display_name: input.fullName, phone: input.phone || null })
    .eq('id', auth.user.id)
    .select('display_name, phone')
    .maybeSingle()
  if (error) throw new HttpError(502, 'PROFILE_UPDATE_FAILED', 'Your profile could not be saved. Please try again.')
  if (!data) throw new HttpError(404, 'PROFILE_NOT_FOUND', 'Your profile was not found. Refresh and try again.')
  response.json({ profile: { fullName: data.display_name, phone: data.phone } })
}))

authRouter.post('/logout', asyncHandler(async (request, response) => {
  const accessToken = request.cookies?.store_access as string | undefined
  const refreshToken = request.cookies?.store_refresh as string | undefined
  if (accessToken && refreshToken) {
    const client = createAuthClient()
    const { error: sessionError } = await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
    if (!sessionError) await client.auth.signOut({ scope: 'local' })
  }
  clearSessionCookies(response)
  response.status(204).end()
}))

