const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL?.trim() || '/api').replace(/\/$/, '')

export class ApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly retryAfterSeconds?: number

  constructor(message: string, status: number, code?: string, retryAfterSeconds?: number) {
    super(message)
    this.status = status
    this.code = code
    this.retryAfterSeconds = retryAfterSeconds
    this.name = 'ApiError'
  }
}

function parseRetryAfter(value: string | null, serverDateValue: string | null) {
  if (!value) return undefined
  const seconds = Number(value)
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds)
  const date = Date.parse(value)
  if (!Number.isFinite(date)) return undefined

  const serverDate = serverDateValue ? Date.parse(serverDateValue) : Number.NaN
  const referenceTime = Number.isFinite(serverDate) ? serverDate : Date.now()
  return Math.max(0, Math.ceil((date - referenceTime) / 1000))
}

let csrfToken: string | null = null
let csrfRequest: Promise<string> | null = null
let csrfRateLimitUntil = 0
let csrfRateLimitError: ApiError | null = null

const CSRF_RATE_LIMIT_FALLBACK_SECONDS = 5

async function getCsrfToken() {
  if (csrfToken) return csrfToken
  if (csrfRateLimitError && Date.now() < csrfRateLimitUntil) throw csrfRateLimitError
  csrfRateLimitError = null
  csrfRateLimitUntil = 0

  if (!csrfRequest) {
    csrfRequest = fetch(`${apiBaseUrl}/auth/csrf`, { credentials: 'include' })
      .then(async (response) => {
        if (!response.ok) {
          const retryAfterSeconds = parseRetryAfter(
            response.headers.get('retry-after'),
            response.headers.get('date'),
          )
          const error = new ApiError(
            'The request could not be verified.',
            response.status,
            undefined,
            retryAfterSeconds,
          )
          if (response.status === 429) {
            const backoffSeconds = retryAfterSeconds ?? CSRF_RATE_LIMIT_FALLBACK_SECONDS
            csrfRateLimitError = error
            csrfRateLimitUntil = Date.now() + Math.max(1, backoffSeconds) * 1000
          }
          throw error
        }
        const body = await response.json() as { csrfToken?: string }
        if (!body.csrfToken) throw new ApiError('The request could not be verified.', 503)
        csrfToken = body.csrfToken
        return body.csrfToken
      })
      .finally(() => { csrfRequest = null })
  }
  return csrfRequest
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase()
  const headers = new Headers(init.headers)
  if (init.body && !(init.body instanceof FormData) && !headers.has('content-type')) headers.set('content-type', 'application/json')
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) headers.set('x-csrf-token', await getCsrfToken())
  const response = await fetch(`${apiBaseUrl}${path}`, { ...init, method, headers, credentials: 'include' })
  if (response.status === 204) return undefined as T
  const body = await response.json().catch(() => null) as { error?: { message?: string; code?: string } } | null
  if (!response.ok) {
    if (response.status === 403 && body?.error?.code === 'CSRF_REJECTED') csrfToken = null
    throw new ApiError(
      body?.error?.message ?? 'The request failed. Please try again.',
      response.status,
      body?.error?.code,
      parseRetryAfter(response.headers.get('retry-after'), response.headers.get('date')),
    )
  }
  return body as T
}

export function jsonBody(value: unknown) {
  return JSON.stringify(value)
}
