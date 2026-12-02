import type { Request, Response } from 'express'

type RequestWithRateLimit = Request & {
  rateLimit?: { resetTime?: Date }
}

export function setRateLimitRetryAfter(request: Request, response: Response, fallbackWindowMs: number) {
  const resetTime = (request as RequestWithRateLimit).rateLimit?.resetTime
  const retryAfterSeconds = resetTime
    ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000))
    : Math.max(1, Math.ceil(fallbackWindowMs / 1000))

  response.setHeader('Retry-After', String(retryAfterSeconds))
}
