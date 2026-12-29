import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { resultSheets } from "@/features/exams/results"
import { listWritingGrades } from "@/features/exams/server/exam-service"
import { getTest, listAttempts, listClassStudents, listTestQuestions, loadResults } from "@/features/tests/server/test-service"
import { getT } from "@/i18n/server"
import { can } from "@/lib/auth/permissions"
import { getCurrentUser } from "@/lib/auth/session"
import { formatDateTime } from "@/lib/format"
import { createClient } from "@/lib/supabase/server"
import { toXlsx, XLSX_MIME } from "@/lib/xlsx"

/** The results of a test as an Excel file: for the class's teachers and academy staff. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  const t = await getT()
  if (!user) return new NextResponse(t("Sign in first."), { status: 401 })
  const { id } = await params
  if (!z.uuid().safeParse(id).success || !can(user.permissions, "tests.read", ["all", "assigned"])) return new NextResponse(t("Not found."), { status: 404 })
  const db = await createClient()
  const test = await getTest(db, id)
  if (!test) return new NextResponse(t("Not found."), { status: 404 })

  const [questions, attempts, answers, students] = await Promise.all([
    listTestQuestions(db, id),
    listAttempts(db, id),
    loadResults(db, id),
    test.class ? listClassStudents(db, test.class.id) : [],
  ])
  const handedIn = attempts.filter((a) => a.status !== "in_progress")
  const grades = await listWritingGrades(db, handedIn.map((a) => a.id))
  const done = new Set(handedIn.map((a) => a.student_id))
  const file = toXlsx(
    resultSheets(
      { total: Number(test.total_score), questions, attempts, answers, grades, missing: students.filter((s) => !done.has(s.id)), formatDate: formatDateTime },
      t
    )
  )
  const name = `${t("Results")} - ${test.title}`.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").slice(0, 120)
  return new NextResponse(file, {
    headers: {
      "Content-Type": XLSX_MIME,
      "Content-Disposition": `attachment; filename="results.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}.xlsx`,
      // Children's results: never cached by browsers or proxies.
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
