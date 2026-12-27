import "server-only"

import type { z } from "zod"

import type { faqSchema, openSupportSchema } from "@/features/support/schemas"
import { fromPostgrestError } from "@/lib/errors"
import type { DbClient } from "@/lib/supabase/types"
import type { Enums } from "@/types/database"

/** RLS: visitors and families get the published ones, support staff all of them. */
export async function listFaqs(db: DbClient) {
  const { data, error } = await db.from("faqs").select("id, topic, question, answer, is_published, sort_order").order("sort_order").order("created_at")
  if (error) throw fromPostgrestError(error)
  return data
}
export type Faq = Awaited<ReturnType<typeof listFaqs>>[number]

export async function saveFaq(db: DbClient, input: z.output<typeof faqSchema>) {
  const row = { topic: input.topic, question: input.question, answer: input.answer, is_published: input.isPublished, sort_order: input.sortOrder }
  const { error } = input.id ? await db.from("faqs").update(row).eq("id", input.id) : await db.from("faqs").insert(row)
  if (error) throw fromPostgrestError(error)
}

export async function deleteFaq(db: DbClient, id: string) {
  const { error } = await db.from("faqs").delete().eq("id", id)
  if (error) throw fromPostgrestError(error)
}

/** The caller's own requests; for support staff everyone's. */
export async function listSupportRequests(db: DbClient, status?: Enums<"support_status">) {
  let query = db
    .from("support_requests")
    .select("id, number, requester_id, requester_name, topic, subject, status, created_at, last_message_at")
    .order("last_message_at", { ascending: false })
    .limit(200)
  if (status) query = query.eq("status", status)
  const { data, error } = await query
  if (error) throw fromPostgrestError(error)
  return data
}

export async function getSupportRequest(db: DbClient, id: string) {
  const { data, error } = await db
    .from("support_requests")
    .select(
      "id, number, requester_id, requester_name, topic, subject, status, created_at, support_messages(id, sender_name, from_staff, body, created_at)"
    )
    .eq("id", id)
    .order("created_at", { referencedTable: "support_messages" })
    .maybeSingle()
  if (error) throw fromPostgrestError(error)
  return data
}

export async function openSupport(db: DbClient, input: z.output<typeof openSupportSchema>) {
  const { data, error } = await db.rpc("open_support", { request_topic: input.topic, request_subject: input.subject, message: input.message })
  if (error) throw fromPostgrestError(error)
  return data
}

export async function replySupport(db: DbClient, requestId: string, message: string) {
  const { error } = await db.rpc("reply_support", { target_request: requestId, message })
  if (error) throw fromPostgrestError(error)
}

export async function closeSupport(db: DbClient, requestId: string) {
  const { error } = await db.rpc("close_support", { target_request: requestId })
  if (error) throw fromPostgrestError(error)
}
