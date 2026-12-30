import { ChevronLeftIcon, ChevronRightIcon, PencilIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { PageHeader } from "@/components/layout/page-header"
import { ListFilters } from "@/components/shared/list-filters"
import { StatTiles } from "@/components/shared/stat-tiles"
import { Button } from "@/components/ui/button"
import { routes } from "@/config/routes"
import { MonthlyTuition } from "@/features/tuition/components/monthly-tuition"
import { RateDialog, SubjectDiscountDialog } from "@/features/tuition/components/rate-dialogs"
import { RateList } from "@/features/tuition/components/rate-list"
import { addMonths, billingMonth, monthLabel } from "@/features/tuition/rates"
import { getSubjectDiscounts, listMonthlyTuition, listRateClasses, listTuitionRates } from "@/features/tuition/server/rate-service"
import { getT } from "@/i18n/server"
import { can } from "@/lib/auth/permissions"
import { requireRouteAccess } from "@/lib/auth/session"
import { todayInAcademy } from "@/lib/dates"
import { normalizeSearch } from "@/lib/search"
import { firstParam, withParams } from "@/lib/search-params"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Monthly tuition") }
}

export default async function MonthlyTuitionPage({ searchParams }: PageProps<"/tuition/monthly">) {
  const t = await getT()
  const user = await requireRouteAccess(routes.tuitionMonthly)
  const canWrite = can(user.permissions, "tuition.write")
  const params = await searchParams
  const asked = firstParam(params, "month")
  const month = asked && /^20\d{2}-(0[1-9]|1[0-2])$/.test(asked) ? asked : billingMonth(todayInAcademy())
  const q = firstParam(params, "q")
  const classId = firstParam(params, "class")

  const db = await createClient()
  const [all, rates, classes, discounts] = await Promise.all([listMonthlyTuition(db, month), listTuitionRates(db), listRateClasses(db), getSubjectDiscounts(db)])
  const lines = all.filter((l) => (!classId || l.class_id === classId) && (!q || normalizeSearch(`${l.student_name} ${l.student_code}`).includes(normalizeSearch(q))))
  const classOptions = classes.map((c) => ({ id: c.id, label: `${c.code} · ${c.name}` }))
  const students = [...new Map(all.map((l) => [l.student_id, { id: l.student_id, label: `${l.student_name} (${l.student_code})` }])).values()].sort((a, b) => a.label.localeCompare(b.label, "vi"))
  const monthHref = (value: string) => withParams(routes.tuitionMonthly, { month: value, q, class: classId })

  return (
    <>
      <PageHeader
        title={t("Monthly tuition")}
        description={t("The fee of every student this month, with scholarships and reductions taken off. Check the list, then make the invoices.")}
        actions={
          canWrite && (
            <>
              <SubjectDiscountDialog discounts={discounts} />
              <RateDialog
                trigger={
                  <Button variant="outline">
                    <PencilIcon aria-hidden /> {t("Change tuition")}
                  </Button>
                }
                classes={classOptions}
                students={students}
                month={month}
              />
            </>
          )
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" asChild>
            <Link href={monthHref(addMonths(month, -1))} aria-label={t("Previous month")}>
              <ChevronLeftIcon aria-hidden />
            </Link>
          </Button>
          <span className="min-w-28 text-center font-medium tabular-nums">{t("Month {month}", { month: monthLabel(month) })}</span>
          <Button variant="outline" size="icon" asChild>
            <Link href={monthHref(addMonths(month, 1))} aria-label={t("Next month")}>
              <ChevronRightIcon aria-hidden />
            </Link>
          </Button>
        </div>
        <ListFilters
          basePath={routes.tuitionMonthly}
          values={{ q, class: classId }}
          preserve={{ month }}
          searchPlaceholder={t("Search students")}
          filters={[{ param: "class", allLabel: "All classes", options: classes.map((c) => ({ value: c.id, label: c.code })) }]}
        />
      </div>
      <StatTiles
        tiles={[
          { label: "Tuition this month", value: all.reduce((sum, l) => sum + (l.invoiced ?? l.fee ?? 0), 0) },
          { label: "Invoices made", value: all.filter((l) => l.invoiced !== null).length, kind: "count" },
          { label: "Still without an invoice", value: all.filter((l) => l.invoiced === null && l.fee !== 0).length, kind: "count" },
          { label: "Scholarship students", value: new Set(all.filter((l) => l.kind === "scholarship").map((l) => l.student_id)).size, kind: "count" },
        ]}
      />
      <MonthlyTuition key={month} lines={lines} month={month} classes={classOptions} canWrite={canWrite} />
      <section className="grid gap-2">
        <h2 className="font-semibold">{t("Scholarships and changed fees")}</h2>
        <RateList rates={rates} />
      </section>
    </>
  )
}
