import { createHash, randomUUID } from 'node:crypto'
import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { env, isProduction } from '../config/env.js'
import { asyncHandler } from '../lib/asyncHandler.js'
import { HttpError } from '../lib/errors.js'
import { getMtnPaymentStatus, isMtnMomoConfigured, MtnMomoError, normalizeRwandaMsisdn, requestMtnPayment } from '../lib/mtnMomo.js'
import { setRateLimitRetryAfter } from '../lib/rateLimit.js'
import { createServiceClient } from '../lib/supabase.js'
import { authFrom, requireAuth } from '../middleware/auth.js'
import type { Json } from '../types/json.js'

export const paymentRouter = Router()
export const mtnCallbackRouter = Router()

const addressSchema = z.object({
  addressLine1: z.string().trim().min(1).max(500),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
}).strict().refine(
  (address) => (address.latitude === undefined) === (address.longitude === undefined),
  { message: 'Both location coordinates are required together.' },
)

const checkoutSchema = z.object({
  idempotencyKey: z.string().uuid(),
  provider: z.enum(['mtn', 'airtel']),
  orderType: z.enum(['delivery', 'pickup']),
  deliveryType: z.enum(['motorcycle', 'rifan', 'bus']).optional(),
  deliveryLocationId: z.string().uuid().optional(),
  customerName: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(7).max(30),
  address: addressSchema.optional(),
  deliveryInstructions: z.string().trim().max(500).optional().default(''),
  items: z.array(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(99) }).strict()).min(1).max(100),
}).strict()

const paymentRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (request, response, _next, options) => {
    setRateLimitRetryAfter(request, response, options.windowMs)
    response.status(429).json({ error: { code: 'PAYMENT_RATE_LIMITED', message: 'Too many payment attempts. Wait a moment and try again.' } })
  },
})

const statusRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (request, response, _next, options) => {
    setRateLimitRetryAfter(request, response, options.windowMs)
    response.status(429).json({ error: { code: 'PAYMENT_STATUS_RATE_LIMITED', message: 'Payment status is being checked too often. Wait a moment and try again.' } })
  },
})

const callbackRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
})

function paymentsConfigured() {
  const liveApi = !env.MTN_MOMO_BASE_URL.toLowerCase().includes('sandbox')
  const hasProductionCallback = !isProduction || !liveApi || Boolean(env.MTN_MOMO_CALLBACK_URL)
  return Boolean(env.SUPABASE_SERVICE_ROLE_KEY && isMtnMomoConfigured() && env.PAYMENT_CURRENCY === 'RWF' && hasProductionCallback)
}

function requirePaymentsConfigured() {
  if (!paymentsConfigured()) {
    throw new HttpError(503, 'PAYMENT_NOT_CONFIGURED', 'Mobile Money checkout is not configured yet.')
  }
}

async function readMtnAttempt(reference: string) {
  const service = createServiceClient()
  const { data: attempt, error } = await service.from('payment_attempts')
    .select('*')
    .eq('provider_reference', reference)
    .maybeSingle()
  if (error) throw new HttpError(503, 'PAYMENT_STATUS_UNAVAILABLE', 'Payment status could not be loaded.')
  if (!attempt || attempt.provider !== 'mtn') throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'This payment is unavailable.')
  const { data: order, error: orderError } = await service.from('orders')
    .select('id, total_minor, currency')
    .eq('id', attempt.order_id)
    .maybeSingle()
  if (orderError || !order) throw new HttpError(503, 'PAYMENT_STATUS_UNAVAILABLE', 'Payment status could not be loaded.')
  return { service, attempt, order }
}

async function synchronizeMtnAttempt(reference: string) {
  const { service, attempt, order } = await readMtnAttempt(reference)
  if (attempt.status === 'succeeded' || attempt.status === 'failed' || attempt.status === 'cancelled') return attempt.status

  const providerStatus = await getMtnPaymentStatus(reference)
  let status: 'pending' | 'succeeded' | 'failed' = 'pending'
  if (providerStatus.status === 'SUCCESSFUL') {
    if (providerStatus.externalId !== order.id
      || providerStatus.currency !== order.currency
      || Number(providerStatus.amount) !== Number(order.total_minor)) {
      throw new HttpError(502, 'PAYMENT_STATUS_UNVERIFIED', 'The payment provider returned details that do not match this order.')
    }
    status = 'succeeded'
  } else if (providerStatus.status === 'FAILED') {
    status = 'failed'
  }

  if (status !== attempt.status) {
    const { error } = await service.rpc('set_payment_attempt_status', {
      p_provider_reference: reference,
      p_status: status,
      p_provider_transaction_id: providerStatus.financialTransactionId?.slice(0, 200) ?? null,
    })
    if (error) throw new HttpError(503, 'PAYMENT_STATUS_UNAVAILABLE', 'Payment status could not be saved.')
  }
  return status
}

paymentRouter.get('/methods', (_request, response) => {
  const available = paymentsConfigured()
  response.json({
    currency: env.PAYMENT_CURRENCY,
    providers: {
      mtn: { enabled: available, currency: 'RWF' },
      airtel: { enabled: false, currency: 'RWF' },
    },
  })
})

// The callback itself is not trusted as proof of payment. Re-read the transaction
// from MTN before changing order/payment state.
mtnCallbackRouter.post('/:reference', callbackRateLimit, asyncHandler(async (request, response) => {
  const reference = z.string().uuid().parse(request.params.reference)
  requirePaymentsConfigured()
  await synchronizeMtnAttempt(reference)
  response.sendStatus(204)
}))
mtnCallbackRouter.put('/:reference', callbackRateLimit, asyncHandler(async (request, response) => {
  const reference = z.string().uuid().parse(request.params.reference)
  requirePaymentsConfigured()
  await synchronizeMtnAttempt(reference)
  response.sendStatus(204)
}))

paymentRouter.post('/initialize', paymentRateLimit, requireAuth, asyncHandler(async (request, response) => {
  const input = checkoutSchema.parse(request.body)
  const auth = authFrom(request)
  if (input.orderType === 'delivery') {
    throw new HttpError(503, 'DELIVERY_DISABLED', 'Delivery checkout is currently unavailable. Choose store pickup.')
  }
  if (input.provider === 'airtel') {
    throw new HttpError(503, 'AIRTEL_NOT_CONFIGURED', 'Airtel Money payments are not available yet.')
  }
  requirePaymentsConfigured()
  try {
    normalizeRwandaMsisdn(input.phone)
  } catch {
    throw new HttpError(400, 'INVALID_RWANDA_PHONE', 'Enter a valid Rwanda mobile number, such as 0788 123 456.')
  }
  if (input.orderType === 'delivery' && !input.address) {
    throw new HttpError(400, 'DELIVERY_ADDRESS_REQUIRED', 'Enter a delivery address to continue.')
  }
  if (input.orderType === 'delivery' && !input.deliveryType) {
    throw new HttpError(400, 'DELIVERY_TYPE_REQUIRED', 'Choose a delivery type to continue.')
  }

  const service = createServiceClient()
  let deliveryLocation: { id: string; name: string; fee_minor: number; delivery_type: 'motorcycle' | 'rifan' | 'bus' } | null = null
  if (input.orderType === 'delivery') {
    if (!input.deliveryLocationId) throw new HttpError(400, 'DELIVERY_LOCATION_REQUIRED', 'Choose a delivery area to continue.')
    const { data, error } = await service.from('delivery_locations')
      .select('id, name, fee_minor, delivery_type')
      .eq('id', input.deliveryLocationId)
      .eq('delivery_type', input.deliveryType!)
      .eq('is_available', true)
      .maybeSingle()
    if (error) throw new HttpError(503, 'DELIVERY_LOCATIONS_UNAVAILABLE', 'Delivery prices could not be checked. Try again.')
    if (!data) throw new HttpError(409, 'DELIVERY_LOCATION_UNAVAILABLE', 'That delivery area is no longer available. Choose another area.')
    deliveryLocation = { ...data, fee_minor: Number(data.fee_minor) }
  }

  const items = [...input.items].sort((left, right) => left.productId.localeCompare(right.productId))
  const address = input.orderType === 'delivery' ? input.address! : undefined
  const shippingAddress: Json = {
    fullName: input.customerName,
    email: auth.user.email ?? '',
    phone: input.phone,
    street: address?.addressLine1 ?? '',
    ...(address?.latitude !== undefined && address.longitude !== undefined
      ? { latitude: address.latitude, longitude: address.longitude }
      : {}),
    deliveryLocationId: deliveryLocation?.id ?? null,
    deliveryArea: deliveryLocation?.name ?? null,
    deliveryType: deliveryLocation?.delivery_type ?? null,
  }
  const fingerprint = createHash('sha256').update(JSON.stringify({
    provider: input.provider,
    orderType: input.orderType,
    customerName: input.customerName,
    phone: normalizeRwandaMsisdn(input.phone),
    address: address ?? null,
    deliveryType: deliveryLocation?.delivery_type ?? null,
    deliveryLocationId: deliveryLocation?.id ?? null,
    deliveryInstructions: input.deliveryInstructions,
    items,
  })).digest('hex')
  const paymentReference = randomUUID()
  const { data, error } = await service.rpc('create_checkout_order', {
    p_user_id: auth.user.id,
    p_idempotency_key: input.idempotencyKey,
    p_request_fingerprint: fingerprint,
    p_provider_reference: paymentReference,
    p_payment_provider: input.provider,
    p_currency: env.PAYMENT_CURRENCY,
    p_order_type: input.orderType,
    p_customer_name: input.customerName,
    p_customer_phone: input.phone,
    p_shipping_address: shippingAddress,
    p_delivery_instructions: input.orderType === 'delivery' ? input.deliveryInstructions : null,
    p_shipping_minor: deliveryLocation?.fee_minor ?? 0,
    p_items: items as Json,
  })
  if (error) {
    if (error.message.includes('OUT_OF_STOCK')) throw new HttpError(409, 'OUT_OF_STOCK', 'One or more products no longer have enough stock. Review your cart and try again.')
    if (error.message.includes('PRODUCT_UNAVAILABLE')) throw new HttpError(409, 'PRODUCT_UNAVAILABLE', 'One or more products are no longer available. Review your cart and try again.')
    if (error.message.includes('UNSUPPORTED_PRODUCT_CURRENCY')) throw new HttpError(409, 'UNSUPPORTED_PRODUCT_CURRENCY', 'All products in this checkout must be priced in RWF.')
    if (error.message.includes('IDEMPOTENCY_KEY_REUSED')) throw new HttpError(409, 'IDEMPOTENCY_KEY_REUSED', 'This checkout attempt changed. Refresh checkout before trying again.')
    throw new HttpError(503, 'ORDER_CREATION_FAILED', 'The order could not be prepared. Please try again.')
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new HttpError(503, 'ORDER_CREATION_FAILED', 'The order could not be prepared. Please try again.')
  }
  const result = data as Record<string, Json | undefined>
  const orderId = typeof result.orderId === 'string' ? result.orderId : ''
  const reference = typeof result.paymentReference === 'string' ? result.paymentReference : ''
  const amountMinor = typeof result.amountMinor === 'number' ? result.amountMinor : Number(result.amountMinor)
  const attemptStatus = typeof result.status === 'string' ? result.status : ''
  if (!orderId || !reference || !Number.isSafeInteger(amountMinor) || amountMinor < 1) {
    throw new HttpError(503, 'ORDER_CREATION_FAILED', 'The order could not be prepared. Please try again.')
  }

  if (attemptStatus === 'created') {
    try {
      await requestMtnPayment({ reference, orderId, amountMinor, phone: input.phone })
      const { error: statusError } = await service.rpc('set_payment_attempt_status', {
        p_provider_reference: reference,
        p_status: 'pending',
        p_provider_transaction_id: null,
      })
      if (statusError) throw new Error('Payment state could not be saved.')
    } catch (error) {
      if (error instanceof MtnMomoError && error.definitive) {
        const { error: releaseError } = await service.rpc('set_payment_attempt_status', {
          p_provider_reference: reference,
          p_status: 'failed',
          p_provider_transaction_id: null,
        })
        if (releaseError) throw new HttpError(503, 'PAYMENT_STATE_UNAVAILABLE', 'The payment request was rejected, but the order state could not be updated. Retry this same checkout.')
        throw new HttpError(502, 'PAYMENT_PROVIDER_REJECTED', 'MTN could not accept this payment request. Check the number and try again.')
      }
      // Keep the attempt and stock reservation for an idempotent retry/status check.
      throw new HttpError(502, 'PAYMENT_START_UNCONFIRMED', 'The payment request could not be confirmed. Retry this same checkout in a moment; do not start a new checkout.')
    }
  }

  response.status(202).json({
    orderId,
    paymentReference: reference,
    amountMinor,
    currency: 'RWF',
    status: attemptStatus === 'created' ? 'pending' : attemptStatus,
    reused: result.reused === true,
  })
}))

paymentRouter.get('/:reference', statusRateLimit, requireAuth, asyncHandler(async (request, response) => {
  const reference = z.string().uuid().parse(request.params.reference)
  const auth = authFrom(request)
  requirePaymentsConfigured()
  const service = createServiceClient()
  const { data: attempt, error } = await service.from('payment_attempts')
    .select('*')
    .eq('provider_reference', reference)
    .eq('user_id', auth.user.id)
    .maybeSingle()
  if (error) throw new HttpError(503, 'PAYMENT_STATUS_UNAVAILABLE', 'Payment status could not be loaded.')
  if (!attempt) throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'This payment is not available for this account.')

  let status = attempt.status
  if (attempt.provider === 'mtn' && (status === 'created' || status === 'pending')) {
    status = await synchronizeMtnAttempt(reference)
  }

  response.json({
    orderId: attempt.order_id,
    paymentReference: reference,
    amountMinor: Number(attempt.amount_minor),
    currency: attempt.currency,
    status,
  })
}))
