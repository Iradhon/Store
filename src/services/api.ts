const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL?.trim() || '/api').replace(/\/$/, '')

export class ApiError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
    this.name = 'ApiError'
  }
}

let csrfToken: string | null = null
let csrfRequest: Promise<string> | null = null

async function getCsrfToken() {
  if (csrfToken) return csrfToken
  if (!csrfRequest) {
    csrfRequest = fetch(`${apiBaseUrl}/auth/csrf`, { credentials: 'include' })
      .then(async (response) => {
        if (!response.ok) throw new ApiError('The request could not be verified.', response.status)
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
    throw new ApiError(body?.error?.message ?? 'The request failed. Please try again.', response.status, body?.error?.code)
  }
  return body as T
}

export function jsonBody(value: unknown) {
  return JSON.stringify(value)
}
