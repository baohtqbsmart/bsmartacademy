import "server-only"

import type { z } from "zod"

import { discardUpload, verifyUpload } from "@/features/assignments/server/file-service"
import type { CreateExam, examMediaSchema, restoreFormatSchema } from "@/features/exams/schemas"
import { getT } from "@/i18n/server"
import { AppError, fromPostgrestError } from "@/lib/errors"
import { BUCKETS, createSignedUrl } from "@/lib/storage"
import type { DbClient } from "@/lib/supabase/types"
import type { Json } from "@/types/database"

/** Creates the draft test; the ids come back in the order they were sent. */
export async function createExam(db: DbClient, input: CreateExam) {
  const { data, error } = await db.rpc("create_exam", {
    fields: {
      class_id: input.classId,
      title: input.title,
      scheme: input.scheme,
      scheme_level: input.level,
      time_limit_minutes: input.timeLimitMinutes,
      total_score: input.totalScore,
    },
    sections: input.sections as unknown as Json,
  })
  if (error) {
    // "Question 3: Give the right answer." is translated in its two halves.
    const failure = fromPostgrestError(error)
    const [, n, message] = /^Question (\d+): (.+)$/.exec(failure.message) ?? []
    if (!n) throw failure
    const t = await getT()
    throw new AppError(failure.code, t("Question {n}: {message}", { n, message: t(message) }))
  }
  return data as { test_id: string; section_ids: string[]; question_ids: string[] }
}

/** Attaches an uploaded recording or picture to a part or a question. */
export async function setExamMedia(db: DbClient, input: z.output<typeof examMediaSchema>) {
  const file = await verifyUpload(db, input.objectPath, input.fileName)
  const audio = input.target === "section_audio"
  try {
    if (!file.mimeType.startsWith(audio ? "audio/" : "image/")) {
      throw new AppError("VALIDATION", audio ? "Please upload an audio recording." : "Please upload a picture.")
    }
    const { data, error } =
      input.target === "question_image"
        ? await db.from("test_questions").update({ media_path: input.objectPath }).eq("id", input.targetId).eq("test_id", input.testId).select("id")
        : await db
            .from("test_sections")
            .update(audio ? { audio_path: input.objectPath } : { image_path: input.objectPath })
            .eq("id", input.targetId)
            .eq("test_id", input.testId)
            .select("id")
    if (error) throw fromPostgrestError(error)
    if (data.length === 0) throw new AppError("NOT_FOUND", "Test not found, or you may not change it.")
  } catch (error) {
    await discardUpload(db, input.objectPath)
    throw error
  }
}

/** Puts formatting back; the database refuses any other change to a published test. */
export async function restoreTestFormat(db: DbClient, input: z.output<typeof restoreFormatSchema>) {
  const { data, error } = await db.rpc("restore_test_format", {
    target_test_id: input.testId,
    sections: input.sections as unknown as Json,
    questions: input.questions as unknown as Json,
  })
  if (error) throw fromPostgrestError(error)
  if (data === 0) throw new AppError("NOT_FOUND", "Test not found, or you may not change it.")
}

/** A test's parts (RLS: like its questions), with links to recordings and pictures. */
export async function listSections(db: DbClient, testId: string) {
  const { data, error } = await db.from("test_sections").select("id, position, title, instructions, passage, audio_path, image_path").eq("test_id", testId).order("position")
  if (error) throw fromPostgrestError(error)
  return Promise.all(
    data.map(async (s) => ({
      ...s,
      audioUrl: await createSignedUrl(db, BUCKETS.assignmentFiles, s.audio_path),
      imageUrl: await createSignedUrl(db, BUCKETS.assignmentFiles, s.image_path),
    }))
  )
}

export type SectionRow = Awaited<ReturnType<typeof listSections>>[number]

/** Totals per area of a handed-in attempt. */
export async function attemptAreas(db: DbClient, attemptId: string) {
  const { data, error } = await db.rpc("attempt_areas", { target_attempt_id: attemptId })
  if (error) throw fromPostgrestError(error)
  return data.map((r) => ({ ...r, earned: Number(r.earned), possible: Number(r.possible) }))
}

export type AreaRow = Awaited<ReturnType<typeof attemptAreas>>[number]

export type WritingGrade = {
  questionId: string
  scheme: "moet" | "cambridge" | null
  level: string | null
  criteria: { code: string; band: number; max: number; comment: string }[]
  summary: string
  strengths: string[]
  improvements: string[]
  corrections: { original: string; corrected: string; reason: string }[]
}

/** The AI's marks for the essays of some attempts (RLS: whoever may read the attempt). */
export async function listWritingGrades(db: DbClient, attemptIds: string[]): Promise<(WritingGrade & { attemptId: string })[]> {
  const out: (WritingGrade & { attemptId: string })[] = []
  for (let i = 0; i < attemptIds.length; i += 100) {
    const { data, error } = await db
      .from("writing_grades")
      .select("attempt_id, test_question_id, scheme, scheme_level, criteria, summary, details")
      .in("attempt_id", attemptIds.slice(i, i + 100))
    if (error) throw fromPostgrestError(error)
    for (const g of data) {
      const details = (g.details ?? {}) as Partial<Pick<WritingGrade, "strengths" | "improvements" | "corrections">>
      out.push({
        attemptId: g.attempt_id,
        questionId: g.test_question_id,
        scheme: g.scheme,
        level: g.scheme_level,
        criteria: (g.criteria ?? []) as WritingGrade["criteria"],
        summary: g.summary ?? "",
        strengths: details.strengths ?? [],
        improvements: details.improvements ?? [],
        corrections: details.corrections ?? [],
      })
    }
  }
  return out
}

async function removeFolder(db: DbClient, folder: string) {
  const bucket = db.storage.from(BUCKETS.assignmentFiles)
  const { data } = await bucket.list(folder, { limit: 1000 })
  if (data?.length) await bucket.remove(data.map((f) => `${folder}/${f.name}`))
}

/** Deletes a test for good, with its results; then its recordings and pictures. */
export async function deleteTest(db: DbClient, testId: string, expectedAttempts: number) {
  const { data: attempts, error: readError } = await db.from("test_attempts").select("id, test_answers(response)").eq("test_id", testId)
  if (readError) throw fromPostgrestError(readError)
  const { error } = await db.rpc("delete_test", { target_test_id: testId, expected_attempts: expectedAttempts })
  if (error) throw fromPostgrestError(error)
  try {
    await removeFolder(db, `tests/${testId}`)
    for (const a of attempts) {
      if (a.test_answers.some((x) => (x.response as { file?: unknown } | null)?.file)) await removeFolder(db, `test-attempts/${a.id}`)
    }
  } catch (error) {
    // The test is gone; leftover files are private and only take space.
    console.error("[exams] files of a deleted test were not removed", testId, error)
  }
}
