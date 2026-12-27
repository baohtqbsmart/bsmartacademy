"use server"

import { refresh } from "next/cache"

import { rateClassSchema } from "@/features/reviews/schemas"
import { rateClass } from "@/features/reviews/server/review-service"
import { runAction } from "@/lib/action"
import { requirePermission } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"

export async function rateClassAction(input: unknown) {
  return runAction(rateClassSchema, input, async (data) => {
    await requirePermission("reviews.write")
    await rateClass(await createClient(), data)
    refresh()
  })
}
