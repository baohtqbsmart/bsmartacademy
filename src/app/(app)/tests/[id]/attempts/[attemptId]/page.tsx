import { ArrowLeftIcon, CircleCheckIcon, LockIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { z } from "zod"

import { PageHeader } from "@/components/layout/page-header"
import { ReopenButton } from "@/components/shared/reopen-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Card, CardContent } from "@/components/ui/card"
import { routes, testPath } from "@/config/routes"
import { setRetakeAction } from "@/features/tests/actions"
import { AreaSummary } from "@/features/exams/components/area-summary"
import { EssayMarker } from "@/features/exams/components/essay-marker"
import { areaScores } from "@/features/exams/results"
import { attemptAreas, listWritingGrades } from "@/features/exams/server/exam-service"
import { markingStatus } from "@/features/exams/server/grading-service"
import { AttemptReview } from "@/features/tests/components/attempt-review"
import { LeaveNote } from "@/features/tests/components/test-status-badge"
import { asResponse, lockedForLeaving, reopenedAttempt, REVIEW_POLICY_LABELS } from "@/features/tests/questions"
import { getAttempt, getAttemptDetails } from "@/features/tests/server/attempt-service"
import { getTest, listAttempts } from "@/features/tests/server/test-service"
import { can } from "@/lib/auth/permissions"
import { requireRouteAccess } from "@/lib/auth/session"
import { formatDateTime } from "@/lib/format"
import { firstParam } from "@/lib/search-params"
import { createClient } from "@/lib/supabase/server"
import { getT } from "@/i18n/server"

// The AI marks essays in a Server Action of this page.
export const maxDuration = 300

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Test attempt") }
}

export default async function AttemptPage({ params, searchParams }: PageProps<"/tests/[id]/attempts/[attemptId]">) {
  const t = await getT()
  const user = await requireRouteAccess(routes.testAttempt)
  const { id, attemptId } = await params
  if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(attemptId).success) notFound()

  const db = await createClient()
  // RLS: the student's own, a parent's children's, a teacher's class's.
  const [test, attempt] = await Promise.all([getTest(db, id), getAttempt(db, attemptId)])
  if (!test || !attempt || attempt.test_id !== test.id) notFound()
  if (attempt.status === "in_progress") {
    return (
      <>
        <PageHeader title={test.title} description={t("{value} · attempt {attempt_number}", { value: attempt.student?.full_name ?? "", attempt_number: attempt.attempt_number })} />
        <p className="text-muted-foreground text-sm">{t("This attempt is still in progress.")}</p>
      </>
    )
  }

  // The database decides what this viewer may see (review policy).
  const [details, areas, grades, attempts] = await Promise.all([
    getAttemptDetails(db, attempt.id), attemptAreas(db, attempt.id), listWritingGrades(db, [attempt.id]),
    listAttempts(db, test.id, attempt.student_id),
  ])
  const reviewOpen = details.some((d) => d.review_open)
  const canGrade = can(user.permissions, "tests.write")
  const canReopen = canGrade && (test.status === "published" || test.status === "closed") && attempts[0]?.id === attempt.id
  const total = Number(test.total_score)
  const justSubmitted = firstParam(await searchParams, "submitted") === "1"
  const toMark = details.filter((d) => d.needs_review && d.manual_score === null).length

  // Essays nobody has marked yet: the AI does it, when it is switched on.
  const unmarked = details.filter(
    (d) => d.question_type === "essay" && d.manual_score === null && asResponse(d.response).text?.trim() && !grades.some((g) => g.questionId === d.test_question_id)
  )
  const canAsk = can(user.permissions, "test_attempts.write", ["own"]) || canGrade
  const marking = attempt.status === "submitted" && unmarked.length > 0 && canAsk ? await markingStatus(db) : "off"

  return (
    <>
      <Link href={testPath(test.id, canGrade ? "results" : undefined)} className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm">
        <ArrowLeftIcon className="size-4" aria-hidden /> {test.title}
      </Link>
      <PageHeader title={t("{value} · attempt {attempt_number}", { value: attempt.student?.full_name ?? "Attempt", attempt_number: attempt.attempt_number })}
        description={test.title}
        actions={
          canReopen && (
            <ReopenButton
              student={attempt.student?.full_name ?? ""}
              reopened={attempt.retake_allowed}
              description={t("The student may take this test once more, even after it has closed. Earlier attempts are kept, and the best result counts.")}
              action={setRetakeAction.bind(null, { attemptId: attempt.id, allowed: !attempt.retake_allowed })}
            />
          )
        }
      />

      {justSubmitted && (
        <Alert>
          <CircleCheckIcon />
          <AlertTitle>{t("Test submitted")}</AlertTitle>
          <AlertDescription>
            {t("Handed in {dateTime}. Reference: {value}.{value2}", { dateTime: formatDateTime(attempt.submitted_at), value: attempt.id.slice(0, 8).toUpperCase(), value2: attempt.status === "graded" ? ` ${t("It has been marked automatically.")}` : ` ${t("Some answers will be marked by your teacher.")}` })}
          </AlertDescription>
        </Alert>
      )}

      {lockedForLeaving(attempt) && (
        <Alert>
          <LockIcon />
          <AlertTitle>{t("The test was locked and handed in")}</AlertTitle>
          <AlertDescription>{t("The test screen was left twice. The answers saved until then have been handed in.")}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardContent className="grid gap-4 sm:grid-cols-4">
          <Fact label={t("Result")}>
            {attempt.status === "graded" ? (
              <span className="text-2xl font-semibold tabular-nums">{`${Number(attempt.score)} / ${total}`}</span>
            ) : (
              <span>{t("Waiting for marking")}{canGrade && t(" ({toMark} to mark)", { toMark })}</span>
            )}
          </Fact>
          {canGrade && attempt.raw_max !== null && (
            <Fact label={t("Points")}>
              <span className="tabular-nums">{`${Number(attempt.raw_score)} / ${Number(attempt.raw_max)}`}</span>
            </Fact>
          )}
          <Fact label={t("Handed in")}>
            {formatDateTime(attempt.submitted_at)}
            {attempt.auto_submitted && (lockedForLeaving(attempt) ? t(" (locked: left the test screen twice)") : t(" (time ran out)"))}
            {!lockedForLeaving(attempt) && <LeaveNote attempt={attempt} />}
          </Fact>
          <Fact label={t("Started")}>{formatDateTime(attempt.started_at)}</Fact>
        </CardContent>
      </Card>

      {marking === "on" && <EssayMarker attemptId={attempt.id} questionIds={unmarked.map((d) => d.test_question_id)} auto={!canGrade} />}

      <AreaSummary areas={areaScores(areas)} scheme={test.scheme} />

      {!reviewOpen && (
        <Alert>
          <LockIcon />
          <AlertTitle>{t("Marks and answers are not shown yet")}</AlertTitle>
          <AlertDescription>{reopenedAttempt(attempts) ? t("They are shown once the reopened attempt has been handed in.") : t("Correct answers and marks per question are shown {value}.", { value: t(REVIEW_POLICY_LABELS[test.review_policy]).toLowerCase() })}</AlertDescription>
        </Alert>
      )}

      <AttemptReview rows={details} attemptId={attempt.id} canGrade={canGrade} grades={grades} />
    </>
  )
}

async function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  const t = await getT()
  return (
    <div className="grid gap-0.5">
      <span className="text-muted-foreground text-xs">{t(label)}</span>
      <span className="text-sm">{children}</span>
    </div>
  )
}
