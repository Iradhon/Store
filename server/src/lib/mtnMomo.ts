import { env } from '../config/env.js'

type MtnPaymentStatus = 'PENDING' | 'SUCCESSFUL' | 'FAILED'

type MtnStatusResponse = {
  status?: MtnPaymentStatus
  financialTransactionId?: string
  externalId?: string
  amount?: string
  currency?: string
}

export class MtnMomoError extends Error {
  constructor(readonly definitive = false) {
    super('The MTN Mobile Money payment could not be processed.')
    this.name = 'MtnMomoError'
  }
}

let cachedToken = ''
let tokenExpiresAt = 0
let tokenRequest: Promise<string> | null = null

export function isMtnMomoConfigured() {
  return Boolean(env.MTN_MOMO_SUBSCRIPTION_KEY && env.MTN_MOMO_API_USER && env.MTN_MOMO_API_KEY)
}

function requiredConfig() {
  if (!isMtnMomoConfigured()) throw new MtnMomoError()
  return {
    baseUrl: env.MTN_MOMO_BASE_URL.replace(/\/$/, ''),
    targetEnvironment: env.MTN_MOMO_TARGET_ENV,
    subscriptionKey: env.MTN_MOMO_SUBSCRIPTION_KEY!,
  }
}

async function getAccessToken() {
  const config = requiredConfig()
  if (cachedToken && Date.now() < tokenExpiresAt - 30_000) return cachedToken
  if (!tokenRequest) {
    const credentials = Buffer.from(`${env.MTN_MOMO_API_USER}:${env.MTN_MOMO_API_KEY}`).toString('base64')
    tokenRequest = fetch(`${config.baseUrl}/collection/token/`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        'Ocp-Apim-Subscription-Key': config.subscriptionKey,
      },
      signal: AbortSignal.timeout(12_000),
    }).then(async (response) => {
      if (!response.ok) throw new MtnMomoError(response.status >= 400 && response.status < 500)
      const body = await response.json() as { access_token?: string; expires_in?: number }
      if (!body.access_token) throw new MtnMomoError(true)
      cachedToken = body.access_token
      tokenExpiresAt = Date.now() + Math.max(60, Number(body.expires_in) || 300) * 1000
      return cachedToken
    }).finally(() => { tokenRequest = null })
  }
  return tokenRequest
}

function momoHeaders(token: string, reference?: string) {
  const config = requiredConfig()
  return {
    Authorization: `Bearer ${token}`,
    'Ocp-Apim-Subscription-Key': config.subscriptionKey,
    'X-Target-Environment': config.targetEnvironment,
    ...(reference ? { 'X-Reference-Id': reference } : {}),
  }
}

export function normalizeRwandaMsisdn(phone: string) {
  const compact = phone.trim().replace(/[\s()-]/g, '')
  const digits = compact.startsWith('+') ? compact.slice(1) : compact
  const international = digits.startsWith('0') ? `250${digits.slice(1)}` : digits
  if (!/^2507\d{8}$/.test(international)) throw new MtnMomoError()
  return international
}

export async function requestMtnPayment(input: {
  reference: string
  orderId: string
  amountMinor: number
  phone: string
}) {
  const config = requiredConfig()
  const token = await getAccessToken()
  const callbackBase = env.MTN_MOMO_CALLBACK_URL?.replace(/\/$/, '')
  const callbackUrl = callbackBase
    ? callbackBase.includes('{reference}')
      ? callbackBase.replace('{reference}', input.reference)
      : `${callbackBase}/${input.reference}`
    : undefined
  const response = await fetch(`${config.baseUrl}/collection/v1_0/requesttopay`, {
    method: 'POST',
    headers: {
      ...momoHeaders(token, input.reference),
      'Content-Type': 'application/json',
      ...(callbackUrl ? { 'X-Callback-Url': callbackUrl } : {}),
    },
    body: JSON.stringify({
      amount: String(input.amountMinor),
      currency: 'RWF',
      externalId: input.orderId,
      payer: { partyIdType: 'MSISDN', partyId: normalizeRwandaMsisdn(input.phone) },
      payerMessage: 'Store order payment',
      payeeNote: 'Store order',
    }),
    signal: AbortSignal.timeout(12_000),
  })
  if (response.status === 202) return
  if (response.status === 409) {
    // An earlier attempt may have reached MTN before the connection was lost.
    const status = await getMtnPaymentStatus(input.reference)
    if (status.status) return
  }
  throw new MtnMomoError(response.status >= 400 && response.status < 500)
}

export async function getMtnPaymentStatus(reference: string): Promise<MtnStatusResponse> {
  const config = requiredConfig()
  const token = await getAccessToken()
  const response = await fetch(`${config.baseUrl}/collection/v1_0/requesttopay/${encodeURIComponent(reference)}`, {
    method: 'GET',
    headers: momoHeaders(token),
    signal: AbortSignal.timeout(12_000),
  })
  if (!response.ok) throw new MtnMomoError()
  const body = await response.json() as MtnStatusResponse
  if (!body.status || !['PENDING', 'SUCCESSFUL', 'FAILED'].includes(body.status)) throw new MtnMomoError()
  return body
}
