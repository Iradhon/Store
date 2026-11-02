import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import { env, isProduction } from '../config/env.js'
import { CSRF_COOKIE } from '../lib/cookies.js'
import { HttpError } from '../lib/errors.js'

function signature(nonce: string) {
  return createHmac('sha256', env.CSRF_SECRET).update(nonce).digest('base64url')
}

function makeToken() {
  const nonce = randomBytes(32).toString('base64url')
  return `${nonce}.${signature(nonce)}`
}

function isValidToken(value: string) {
  const [nonce, suppliedSignature, extra] = value.split('.')
  if (!nonce || !suppliedSignature || extra) return false
  const expected = Buffer.from(signature(nonce))
  const supplied = Buffer.from(suppliedSignature)
  return expected.length === supplied.length && timingSafeEqual(expected, supplied)
}

export function issueCsrfToken(_request: Request, response: Response) {
  const token = makeToken()
  response.cookie(CSRF_COOKIE, token, {
    httpOnly: false,
    secure: isProduction,
    sameSite: 'strict',
    path: '/api',
  })
  response.json({ csrfToken: token })
}

export function csrfProtection(request: Request, _response: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return next()

  const origin = request.get('origin')
  if (!origin || origin !== env.CLIENT_URL) return next(new HttpError(403, 'INVALID_ORIGIN', 'This request origin is not allowed.'))

  const cookieToken = request.cookies?.[CSRF_COOKIE]
  const headerToken = request.get('x-csrf-token')
  if (!cookieToken || !headerToken || cookieToken !== headerToken || !isValidToken(cookieToken)) {
    return next(new HttpError(403, 'CSRF_REJECTED', 'This request could not be verified. Refresh the page and try again.'))
  }
  next()
}
