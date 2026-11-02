export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

export function assertSupabase<T>(data: T | null, error: { code?: string; message: string } | null, message: string): T {
  if (error) {
    if (error.code === '23505') throw new HttpError(409, 'CONFLICT', message)
    if (error.code === '23503') throw new HttpError(409, 'REFERENCED_RESOURCE', message)
    if (error.code === '23514' || error.code === '22P02') throw new HttpError(400, 'INVALID_DATA', message)
    throw new HttpError(502, 'DATABASE_ERROR', message)
  }
  if (data === null) throw new HttpError(404, 'NOT_FOUND', message)
  return data
}
