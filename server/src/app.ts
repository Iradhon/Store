import express from 'express'
import cookieParser from 'cookie-parser'
import cors from 'cors'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { env, isProduction } from './config/env.js'
import { setRateLimitRetryAfter } from './lib/rateLimit.js'
import { csrfProtection } from './middleware/csrf.js'
import { errorHandler } from './middleware/errorHandler.js'
import { authRouter } from './routes/auth.routes.js'
import { catalogRouter } from './routes/catalog.routes.js'
import { accountRouter } from './routes/account.routes.js'
import { orderRouter, adminRouter } from './routes/order.routes.js'
import { mtnCallbackRouter, paymentRouter } from './routes/payment.routes.js'
import { deliveryRouter } from './routes/delivery.routes.js'

export const app = express()
app.disable('x-powered-by')
app.set('trust proxy', isProduction ? 1 : false)
app.use(helmet({
  strictTransportSecurity: isProduction
    ? { maxAge: 31_536_000, includeSubDomains: false }
    : false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      'img-src': ["'self'", 'data:', 'blob:', 'https:', 'http:'],
    },
  },
}))
app.use(cors({
  origin: env.CLIENT_URL,
  credentials: true,
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
  exposedHeaders: ['Retry-After', 'RateLimit', 'RateLimit-Policy', 'Date'],
}))
app.use(express.json({ limit: '32kb' }))
app.use(cookieParser())
app.use('/api', rateLimit({
  windowMs: 60_000,
  limit: 180,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (request, response, _next, options) => {
    setRateLimitRetryAfter(request, response, options.windowMs)
    response.status(options.statusCode).json({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' } })
  },
}))
app.get('/api/health', (_request, response) => response.json({ status: 'ok' }))
app.use('/api/auth', csrfProtection, authRouter)
app.use('/api/payments/callbacks/mtn', mtnCallbackRouter)
app.use('/api', csrfProtection, catalogRouter)
app.use('/api', csrfProtection, deliveryRouter)
app.use('/api/account', csrfProtection, accountRouter)
app.use('/api/payments', csrfProtection, paymentRouter)
app.use('/api/orders', csrfProtection, orderRouter)
app.use('/api/admin', csrfProtection, adminRouter)
app.use('/api', (_request, response) => response.status(404).json({ error: { code: 'NOT_FOUND', message: 'The requested API route was not found.' } }))
app.use(errorHandler)
