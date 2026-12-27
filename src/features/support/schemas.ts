import { z } from "zod"

import { optionalUuid, requiredText } from "@/lib/validation"

export const SUPPORT_TOPICS = ["learning", "schedule", "tuition", "technical", "other"] as const

export const openSupportSchema = z.object({
  topic: z.enum(SUPPORT_TOPICS, "Choose a topic."),
  subject: requiredText(150, "Say in a few words what it is about."),
  message: requiredText(4000, "Write your question."),
})
export const replySupportSchema = z.object({ requestId: z.uuid(), message: requiredText(4000, "Write your message.") })
export const supportIdSchema = z.object({ requestId: z.uuid() })
export const askAssistantSchema = z.object({ question: requiredText(500, "Write your question.") })
export const faqSchema = z.object({
  id: optionalUuid,
  topic: z.enum(SUPPORT_TOPICS),
  question: requiredText(300, "Write the question."),
  answer: requiredText(3000, "Write the answer."),
  isPublished: z.boolean(),
  sortOrder: z.coerce.number().int("Order must be a whole number.").min(0).max(999),
})
export const faqIdSchema = z.object({ id: z.uuid() })
