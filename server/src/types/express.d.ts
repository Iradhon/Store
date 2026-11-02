import type { SupabaseClient, User } from '@supabase/supabase-js'
import type { Database } from './database.js'

declare global {
  namespace Express {
    interface Request {
      auth?: {
        user: User
        accessToken: string
        refreshToken: string
        role: 'admin' | 'customer'
        displayName: string | null
        phone: string | null
        avatarUrl: string | null
        supabase: SupabaseClient<Database>
      }
    }
  }
}

export {}
