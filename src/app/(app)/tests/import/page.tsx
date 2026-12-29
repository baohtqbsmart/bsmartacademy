import { ArrowLeftIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { PageHeader } from "@/components/layout/page-header"
import { routes } from "@/config/routes"
import { ExamImport } from "@/features/exams/components/exam-import"
import { markingStatus } from "@/features/exams/server/grading-service"
import { listTestClasses } from "@/features/tests/server/test-service"
import { requireRouteAccess } from "@/lib/auth/session"
import { uuidParam } from "@/lib/search-params"
import { createClient } from "@/lib/supabase/server"
import { getT } from "@/i18n/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Exercises from a file") }
}

export default async function ImportPage({ searchParams }: PageProps<"/tests/import">) {
  const t = await getT()
  await requireRouteAccess(routes.testImport)
  const db = await createClient()
  const [classes, marking] = await Promise.all([listTestClasses(db), markingStatus(db)])
  const requested = uuidParam(await searchParams, "class")
  return (
    <>
      <Link href={routes.tests} className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm">
        <ArrowLeftIcon className="size-4" aria-hidden /> {t("Tests")}
      </Link>
      <PageHeader
        title={t("Exercises from a file")}
        description={t("Upload a Word or PDF file. The questions are split and matched with their answers; you check them, then give the exercises to a class.")}
      />
      <ExamImport classes={classes} defaultClassId={classes.some((c) => c.id === requested) ? requested! : classes.length === 1 ? classes[0].id : ""} aiMarking={marking === "on"} />
    </>
  )
}
