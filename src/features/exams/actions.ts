"use server"

import { refresh } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import { routes } from "@/config/routes"
import { createExamSchema, deleteTestSchema, essaySchema, examMediaSchema, restoreFormatSchema } from "@/features/exams/schemas"
import { createExam, deleteTest, restoreTestFormat, setExamMedia } from "@/features/exams/server/exam-service"
import { enableMarking, markEssay } from "@/features/exams/server/grading-service"
import { runAction } from "@/lib/action"
import { requirePermission } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"

export async function createExamAction(input: unknown) {
  return runAction(createExamSchema, input, async (data) => {
    await requirePermission("tests.write")
    return createExam(await createClient(), data)
  })
}

export async function setExamMediaAction(input: unknown) {
  return runAction(examMediaSchema, input, async (data) => {
    await requirePermission("tests.write")
    await setExamMedia(await createClient(), data)
    refresh()
  })
}

export async function restoreFormatAction(input: unknown) {
  return runAction(restoreFormatSchema, input, async (data) => {
    await requirePermission("tests.write")
    await restoreTestFormat(await createClient(), data)
    refresh()
  })
}

export async function deleteTestAction(input: unknown) {
  return runAction(deleteTestSchema, input, async ({ testId, attempts }) => {
    await requirePermission("tests.write")
    await deleteTest(await createClient(), testId, attempts)
    redirect(routes.tests)
  })
}

/** The student after handing in, or a teacher of the class (the database decides). */
export async function markEssayAction(input: unknown) {
  return runAction(essaySchema, input, async (data) => {
    await requirePermission("tests.read")
    await markEssay(await createClient(), data)
    refresh()
  })
}

export async function enableMarkingAction() {
  return runAction(z.object({}), {}, async () => {
    // The database accepts this from super administrators only.
    await requirePermission("tests.write", ["all"])
    await enableMarking(await createClient())
    refresh()
  })
}
