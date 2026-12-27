import "server-only"

import type { z } from "zod"

import type { rateClassSchema } from "@/features/reviews/schemas"
import { fromPostgrestError } from "@/lib/errors"
import type { DbClient } from "@/lib/supabase/types"

/** The signed-in student's own rating of a class (RLS: nobody else's), or null. */
export async function getMyReview(db: DbClient, classId: string) {
  const { data, error } = await db.from("class_reviews").select("rating, comment").eq("class_id", classId).maybeSingle()
  if (error) throw fromPostgrestError(error)
  return data
}

export async function listReviews(db: DbClient) {
  const { data, error } = await db
    .from("class_reviews")
    .select("id, rating, comment, updated_at, class:classes(id, name, code), student:students(full_name)")
    .order("updated_at", { ascending: false })
    .limit(500)
  if (error) throw fromPostgrestError(error)
  return data
}

export async function rateClass(db: DbClient, input: z.output<typeof rateClassSchema>) {
  const { error } = await db.rpc("rate_class", { target_class: input.classId, stars: input.rating, words: input.comment })
  if (error) throw fromPostgrestError(error)
}
