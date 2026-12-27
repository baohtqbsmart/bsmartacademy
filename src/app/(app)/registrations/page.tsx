import { ClipboardPenIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { PageHeader } from "@/components/layout/page-header"
import { EmptyState } from "@/components/shared/empty-state"
import { TabNav } from "@/components/shared/tab-nav"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { routes, studentPath } from "@/config/routes"
import { listOpenClasses } from "@/features/classes/server/class-service"
import { RegistrationActions } from "@/features/registrations/components/registration-actions"
import { REGISTRATION_STATUSES } from "@/features/registrations/schemas"
import { listRegistrations } from "@/features/registrations/server/registration-service"
import { getT } from "@/i18n/server"
import { requireRouteAccess } from "@/lib/auth/session"
import { formatDate, formatDateTime } from "@/lib/format"
import { enumParam, withParams } from "@/lib/search-params"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Registrations") }
}

const LABELS = { new: "New", contacted: "Contacted", approved: "Approved", rejected: "Declined" } as const

export default async function RegistrationsPage({ searchParams }: PageProps<"/registrations">) {
  const t = await getT()
  await requireRouteAccess(routes.registrations)
  const status = enumParam(await searchParams, "status", REGISTRATION_STATUSES) ?? "new"
  const db = await createClient()
  const [registrations, classes] = await Promise.all([listRegistrations(db, status), listOpenClasses(db)])

  return (
    <>
      <PageHeader title={t("Registrations")} description={t("People who registered on the website. Approving one creates the student.")} />
      <TabNav
        label="Registrations"
        active={status}
        tabs={REGISTRATION_STATUSES.map((s) => ({ value: s, label: LABELS[s], href: withParams(routes.registrations, { status: s === "new" ? undefined : s }) }))}
      />
      {registrations.length === 0 ? (
        <EmptyState icon={ClipboardPenIcon} title={t("Nothing here right now")} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {registrations.map((r) => (
            <Card key={r.id} className="gap-3">
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center gap-2">
                  {r.student_name}
                  {r.course && <Badge variant="secondary">{r.course.name}</Badge>}
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                  <Item label={t("Phone")}>
                    <a href={`tel:${r.phone.replace(/[^\d+]/g, "")}`} className="font-medium underline">
                      {r.phone}
                    </a>
                  </Item>
                  <Item label={t("Parent")}>{r.parent_name}</Item>
                  <Item label={t("Email")}>{r.email}</Item>
                  <Item label={t("Date of birth")}>{r.date_of_birth && formatDate(r.date_of_birth)}</Item>
                  <Item label={t("School")}>{r.school_name}</Item>
                  <Item label={t("Sent")}>{formatDateTime(r.created_at)}</Item>
                </dl>
                {r.message && <p className="bg-muted rounded-lg p-3 whitespace-pre-line">{r.message}</p>}
                {r.staff_note && <p className="text-muted-foreground">{t("Note")}: {r.staff_note}</p>}
                {r.status === "approved" ? (
                  r.student_id && (
                    <Button size="sm" variant="outline" className="justify-self-start" asChild>
                      <Link href={studentPath(r.student_id)}>{t("Open the student")}</Link>
                    </Button>
                  )
                ) : (
                  <RegistrationActions registration={r} classes={classes.map((c) => ({ id: c.id, label: c.name }))} />
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </>
  )
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="break-words">{children || "—"}</dd>
    </div>
  )
}
