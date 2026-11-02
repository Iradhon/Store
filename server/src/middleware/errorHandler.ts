import type { ErrorRequestHandler, RequestHandler } from 'express'
import { MulterError } from 'multer'
import { ZodError } from 'zod'
import { HttpError } from '../lib/errors.js'

export const notFound: RequestHandler = (_request, _response, next) => {
  next(new HttpError(404, 'ROUTE_NOT_FOUND', 'The requested API route was not found.'))
}

export const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (typeof error === 'object' && error !== null && 'type' in error && error.type === 'entity.too.large') {
    response.status(413).json({ error: { code: 'BODY_TOO_LARGE', message: 'This request is larger than the allowed limit.' } })
    return
  }
  if (typeof error === 'object' && error !== null && 'type' in error && error.type === 'entity.parse.failed') {
    response.status(400).json({ error: { code: 'INVALID_JSON', message: 'The request body is not valid JSON.' } })
    return
  }
  if (error instanceof ZodError) {
    response.status(400).json({ error: { code: 'VALIDATION_ERROR', message: error.issues[0]?.message ?? 'Check the submitted fields.' } })
    return
  }
  if (error instanceof MulterError) {
    response.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
      error: { code: error.code, message: error.code === 'LIMIT_FILE_SIZE' ? 'Each image must be 5 MB or smaller.' : 'The uploaded image could not be accepted.' },
    })
    return
  }
  if (error instanceof HttpError) {
    response.status(error.status).json({ error: { code: error.code, message: error.message } })
    return
  }
  response.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed. Please try again.' } })
}
