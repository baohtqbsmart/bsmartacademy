import type { Metadata } from "next"

import { PageHeader } from "@/components/layout/page-header"
import { routes } from "@/config/routes"
import { StudentAccountsPanel } from "@/features/users/components/student-accounts-panel"
import { listStudentAccounts } from "@/features/users/server/user-service"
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
  const students = await listStudentAccounts(await createClient())
  return (
    <>
      <PageHeader title={t("Student accounts")} description={t("Login names and first passwords of current students. Students who have left are not listed.")} />
      <StudentAccountsPanel students={students} loginUrl={new URL(routes.login, getPublicEnv().NEXT_PUBLIC_SITE_URL).toString()} />
    </>
  )
}
