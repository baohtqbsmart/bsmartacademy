import { ArrowLeftIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { z } from "zod"

import { PageHeader } from "@/components/layout/page-header"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { assignmentPath, routes } from "@/config/routes"
import { FileList } from "@/features/assignments/components/file-list"
import { WorkForm } from "@/features/assignments/components/work-form"
import { getAssignment } from "@/features/assignments/server/assignment-service"
import { listAttempts } from "@/features/assignments/server/submission-service"
import { Passage } from "@/features/exams/components/passage"
import { requireRouteAccess } from "@/lib/auth/session"
import { formatDateTime } from "@/lib/format"
import { createClient } from "@/lib/supabase/server"
import { getT } from "@/i18n/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Work on assignment") }
}

export default async function AssignmentWorkPage({ params }: PageProps<"/assignments/[id]/work">) {
  const t = await getT()
  await requireRouteAccess(routes.assignmentWork)
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()

  const db = await createClient()
  const assignment = await getAssignment(db, id)
  if (!assignment) notFound()

  // RLS: only the student's own attempts. Work happens only on an open attempt;
  // otherwise the assignment page explains why (submitted, closed...).
  const attempts = await listAttempts(db, assignment.id)
  const open = attempts.find((a) => a.status === "in_progress")
  if (!open) redirect(assignmentPath(assignment.id))

  const instructions = assignment.instructions || assignment.description

  return (
    <>
      <Link href={assignmentPath(assignment.id)} className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm">
        <ArrowLeftIcon className="size-4" aria-hidden /> {assignment.title}
      </Link>
      <PageHeader
        title={assignment.title}
        description={t("{value}{value2}", { value: assignment.class?.name ?? "", value2: assignment.due_at ? ` · due ${formatDateTime(assignment.due_at)}` : "" })}
      />
      {/* With questions, the instructions stand beside each of them. */}
      {assignment.questions.length === 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t("Instructions")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {instructions ? <Passage text={instructions} className="text-sm" /> : "—"}
            {assignment.attachments.length > 0 && <FileList files={assignment.attachments} />}
          </CardContent>
        </Card>
      )}
      <WorkForm
        title={assignment.title}
        instructions={instructions}
        attachments={assignment.attachments}
        assignmentId={assignment.id}
        submission={{
          id: open.id,
          attempt: open.attempt,
          answers: open.answers,
          response_text: open.response_text,
          deadline_at: open.deadline_at,
        }}
        questions={assignment.questions}
        files={open.files}
        requiresFile={assignment.requires_file}
      />
    </>
  )
}
