"use server"

import { refresh } from "next/cache"
import { redirect } from "next/navigation"

import { supportRequestPath } from "@/config/routes"
import { askAssistantSchema, faqIdSchema, faqSchema, openSupportSchema, replySupportSchema, supportIdSchema } from "@/features/support/schemas"
import { answerQuestion } from "@/features/support/server/assistant"
import { closeSupport, deleteFaq, openSupport, replySupport, saveFaq } from "@/features/support/server/support-service"
import { runAction } from "@/lib/action"
import { requirePermission, requireUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"

export async function askAssistantAction(input: unknown) {
  return runAction(askAssistantSchema, input, async ({ question }) => {
    await requirePermission("support.ask")
    return { answer: await answerQuestion(await createClient(), question) }
  })
}

export async function openSupportAction(input: unknown) {
  return runAction(openSupportSchema, input, async (data) => {
    await requirePermission("support.ask")
    const id = await openSupport(await createClient(), data)
    redirect(supportRequestPath(id))
  })
}

/** The person who asked, or support staff: the database decides which. */
export async function replySupportAction(input: unknown) {
  return runAction(replySupportSchema, input, async ({ requestId, message }) => {
    await requireUser()
    await replySupport(await createClient(), requestId, message)
    refresh()
  })
}

export async function closeSupportAction(input: unknown) {
  return runAction(supportIdSchema, input, async ({ requestId }) => {
    await requireUser()
    await closeSupport(await createClient(), requestId)
    refresh()
  })
}

export async function saveFaqAction(input: unknown) {
  return runAction(faqSchema, input, async (data) => {
    await requirePermission("support.manage")
    await saveFaq(await createClient(), data)
    refresh()
  })
}

export async function deleteFaqAction(input: unknown) {
  return runAction(faqIdSchema, input, async ({ id }) => {
    await requirePermission("support.manage")
    await deleteFaq(await createClient(), id)
    refresh()
  })
}
