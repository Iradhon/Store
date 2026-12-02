import 'dotenv/config'
import { z } from 'zod'

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CLIENT_URL: z.string().url(),
  SUPABASE_URL: z.string().url(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  CSRF_SECRET: z.string().min(32),
  PAYMENT_CURRENCY: z.string().regex(/^[A-Z]{3}$/).default('RWF'),
  MTN_MOMO_BASE_URL: z.string().url().default('https://sandbox.momodeveloper.mtn.com'),
  MTN_MOMO_TARGET_ENV: z.string().min(1).default('sandbox'),
  MTN_MOMO_SUBSCRIPTION_KEY: z.string().optional(),
  MTN_MOMO_API_USER: z.string().optional(),
  MTN_MOMO_API_KEY: z.string().optional(),
  MTN_MOMO_CALLBACK_URL: z.string().url().optional(),
})

const parsed = schema.safeParse(process.env)
if (!parsed.success) {
  const problems = parsed.error.issues.map((issue) => issue.path.join('.')).join(', ')
  throw new Error(`Invalid backend environment configuration: ${problems}`)
}

const clientUrl = new URL(parsed.data.CLIENT_URL)
const supabaseUrl = new URL(parsed.data.SUPABASE_URL)
if (parsed.data.NODE_ENV === 'production' && clientUrl.protocol !== 'https:') {
  throw new Error('CLIENT_URL must use HTTPS in production.')
}
if (parsed.data.NODE_ENV === 'production' && supabaseUrl.protocol !== 'https:') {
  throw new Error('SUPABASE_URL must use HTTPS in production.')
}
if (parsed.data.NODE_ENV === 'production' && new URL(parsed.data.MTN_MOMO_BASE_URL).protocol !== 'https:') {
  throw new Error('MTN_MOMO_BASE_URL must use HTTPS in production.')
}
if (parsed.data.NODE_ENV === 'production'
  && !parsed.data.MTN_MOMO_BASE_URL.toLowerCase().includes('sandbox')
  && parsed.data.MTN_MOMO_TARGET_ENV !== 'mtnrwanda') {
  throw new Error('MTN_MOMO_TARGET_ENV must be mtnrwanda for the live Rwanda endpoint.')
}
if (parsed.data.NODE_ENV === 'production' && parsed.data.MTN_MOMO_CALLBACK_URL && new URL(parsed.data.MTN_MOMO_CALLBACK_URL).protocol !== 'https:') {
  throw new Error('MTN_MOMO_CALLBACK_URL must use HTTPS in production.')
}

export const env = { ...parsed.data, CLIENT_URL: clientUrl.origin }
export const isProduction = env.NODE_ENV === 'production'
