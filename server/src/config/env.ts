import 'dotenv/config'
import { z } from 'zod'

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CLIENT_URL: z.string().url(),
  SUPABASE_URL: z.string().url(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  CSRF_SECRET: z.string().min(32),
})

const parsed = schema.safeParse(process.env)
if (!parsed.success) {
  const problems = parsed.error.issues.map((issue) => issue.path.join('.')).join(', ')
  throw new Error(`Invalid backend environment configuration: ${problems}`)
}

export const env = { ...parsed.data, CLIENT_URL: new URL(parsed.data.CLIENT_URL).origin }
export const isProduction = env.NODE_ENV === 'production'
