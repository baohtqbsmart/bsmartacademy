import "server-only"

import { createHmac } from "node:crypto"

import { z } from "zod"

import { buildGradingPrompt, OUTPUT_NAME, readMarks, resultSchema, type EssayTask } from "@/features/exams/writing"
import { aiStatus, getAiProvider, isAiError, withRetry, type AiProvider } from "@/lib/ai"
import { AppError, fromPostgrestError } from "@/lib/errors"
import type { DbClient } from "@/lib/supabase/types"

/**
 * Proof that a mark was written by this server: derived from the AI key,
 * which only the server knows. The database keeps its hash.
 */
function serverToken(): string | null {
  const key = process.env.AI_API_KEY?.trim()
  return key && aiStatus().configured ? createHmac("sha256", key).update("bsmart-writing-marks-v1").digest("hex") : null
}

export type MarkingStatus = "off" | "needs_admin" | "on"

/** "off": no AI key on the server; "needs_admin": a super admin has not switched it on yet. */
export async function markingStatus(db: DbClient): Promise<MarkingStatus> {
  const token = serverToken()
  if (!token) return "off"
  const { data, error } = await db.rpc("ai_grader_ready", { token })
  if (error) throw fromPostgrestError(error)
  return data ? "on" : "needs_admin"
}

export async function enableMarking(db: DbClient) {
  const token = serverToken()
  if (!token) throw new AppError("CONFLICT", "No AI provider key is set on this server.")
  const { error } = await db.rpc("register_ai_grader", { token })
  if (error) throw fromPostgrestError(error)
}

type Reserved = {
  prompt: string
  content: { min_words?: number; max_words?: number }
  instructions: string | null
  passage: string | null
  essay: string
  scheme: EssayTask["scheme"]
  scheme_level: EssayTask["level"]
}

/** Has one essay marked by the AI and saves the marks. On failure it stays with the teacher. */
export async function markEssay(db: DbClient, input: { attemptId: string; questionId: string }, provider?: AiProvider) {
  const token = serverToken()
  if (!token) throw new AppError("CONFLICT", "AI marking is not switched on yet.")
  const target = { token, target_attempt_id: input.attemptId, target_question_id: input.questionId }
  const { data, error } = await db.rpc("begin_writing_grade", target)
  if (error) throw fromPostgrestError(error)

  try {
    const r = data as unknown as Reserved
    const task: EssayTask = {
      prompt: r.prompt,
      instructions: r.instructions,
      passage: r.passage,
      minWords: r.content.min_words ?? null,
      maxWords: r.content.max_words ?? null,
      essay: r.essay,
      scheme: r.scheme,
      level: r.scheme_level,
    }
    const ai = provider ?? getAiProvider()
    const answer = await withRetry(
      () =>
        ai.generateStructured({
          ...buildGradingPrompt(task),
          outputName: OUTPUT_NAME,
          outputDescription: "The marks and comments for the essay.",
          schema: z.toJSONSchema(resultSchema(task.scheme, task.level), { target: "draft-7", io: "input" }) as Record<string, unknown>,
          maxOutputTokens: 8_000,
        }),
      { retries: 1, budgetMs: 20_000 }
    )
    const marks = readMarks(answer.data, task)
    if (!marks) throw new AppError("CONFLICT", "The AI's marks could not be used. Please try again.")
    const { error: saveError } = await db.rpc("finish_writing_grade", {
      ...target,
      result: {
        scheme: task.scheme,
        scheme_level: task.level,
        criteria: marks.criteria,
        summary: marks.summary,
        details: marks.details,
        model: answer.model,
        input_tokens: answer.usage.inputTokens,
        output_tokens: answer.usage.outputTokens,
      },
    })
    if (saveError) throw fromPostgrestError(saveError)
  } catch (error) {
    await db.rpc("fail_writing_grade", target)
    if (isAiError(error)) {
      console.error("[exams] essay marking failed", error.code, error.message)
      throw new AppError("CONFLICT", "The AI could not mark this essay just now. Try again, or wait for your teacher.")
    }
    throw error
  }
}
