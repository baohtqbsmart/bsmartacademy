import "server-only"

import { createClient } from "@supabase/supabase-js"

import { getPublicEnv } from "@/lib/env"
import type { Database } from "@/types/database"

/**
 * Client for requests that send an e-mail link (password reset, sign-up).
 *
 * The cookie-based client uses PKCE: its links only work in the browser that
 * asked for them. People often ask in one browser and open the e-mail in
 * another (usual on phones), so these links carry the session in the URL
 * fragment instead and land on /auth/link. Holds no session of its own.
 */
export function createEmailLinkClient() {
  const env = getPublicEnv()
  return createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}
