import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { env } from '../config/env.js'
import type { Database } from '../types/database.js'

const authOptions = {
  autoRefreshToken: false,
  detectSessionInUrl: false,
  persistSession: false,
}

export function createAuthClient(): SupabaseClient<Database> {
  return createClient<Database>(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, { auth: authOptions })
}

export function createPublicClient(): SupabaseClient<Database> {
  return createClient<Database>(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, { auth: authOptions })
}

export function createUserClient(accessToken: string): SupabaseClient<Database> {
  return createClient<Database>(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    auth: authOptions,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  })
}
