import type { Metadata } from "next"

import { PageHeader } from "@/components/layout/page-header"
import { routes } from "@/config/routes"
import { SampleAccountsCard } from "@/features/users/components/sample-accounts-card"
import { StudentAccountsPanel } from "@/features/users/components/student-accounts-panel"
import { listSampleAccounts, listStudentAccounts } from "@/features/users/server/user-service"
import { getT } from "@/i18n/server"
import { requireRouteAccess } from "@/lib/auth/session"
import { getPublicEnv } from "@/lib/env"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Student accounts") }
}

export default async function StudentAccountsPage() {
  const t = await getT()
  await requireRouteAccess(routes.studentAccounts)
  const db = await createClient()
  const [students, samples] = await Promise.all([listStudentAccounts(db), listSampleAccounts(db)])
  const loginUrl = new URL(routes.login, getPublicEnv().NEXT_PUBLIC_SITE_URL).toString()
  return (
    <>
      <PageHeader title={t("Student accounts")} description={t("Login names and first passwords of current students. Students who have left are not listed.")} />
      <StudentAccountsPanel students={students} loginUrl={loginUrl} />
      <SampleAccountsCard accounts={samples} loginUrl={loginUrl} />
    </>
  )
}
