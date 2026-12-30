import { ArrowLeftIcon, UsersIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { PageHeader } from "@/components/layout/page-header"
import { EmptyState } from "@/components/shared/empty-state"
import { ListFilters } from "@/components/shared/list-filters"
import { SimpleTable } from "@/components/shared/simple-table"
import { StatTiles } from "@/components/shared/stat-tiles"
import { Badge } from "@/components/ui/badge"
import { routes } from "@/config/routes"
import { TeacherPayoutDialog, TeacherRateDialog } from "@/features/finance/components/teacher-pay-dialogs"
import { loadPayPreview, loadTeacherPay } from "@/features/finance/server/teacher-pay-service"
import { payMonths, teacherMonth, type PreviewStatus } from "@/features/finance/teacher-pay"
import { FIRST_TAX_YEAR } from "@/features/finance/year"
import { getT } from "@/i18n/server"
import { can } from "@/lib/auth/permissions"
import { requireRouteAccess } from "@/lib/auth/session"
import { todayInAcademy } from "@/lib/dates"
import { formatDate } from "@/lib/format"
import { formatVnd } from "@/lib/money"
import { firstParam } from "@/lib/search-params"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Preview before paying") }
}

const STATUS: Record<PreviewStatus, { label: string; className: string }> = {
  paid: { label: "Has paid", className: "border-transparent bg-[#e3f3e3] text-[#1f6b2c] dark:bg-[#1f3a24] dark:text-[#9fdba8]" },
  part: { label: "Paid, still owes", className: "border-transparent bg-[#fdf0cf] text-[#7a5200] dark:bg-[#43340f] dark:text-[#f3d27a]" },
  unpaid: { label: "Has not paid", className: "border-transparent bg-[#fbe3e1] text-[#b02a2a] dark:bg-[#45201f] dark:text-[#ef9b9b]" },
  no_invoice: { label: "No invoice yet", className: "" },
  earlier: { label: "Paid in another month", className: "" },
  free: { label: "Full scholarship", className: "" },
}

export default async function TeacherPayPreviewPage({ searchParams }: PageProps<"/finance/teachers/preview">) {
  const t = await getT()
  const user = await requireRouteAccess(routes.teacherPayPreview)
  const canWrite = can(user.permissions, "finance.write")
  const params = await searchParams
  const { month, months } = payMonths(firstParam(params, "month"), todayInAcademy(), FIRST_TAX_YEAR)

  const db = await createClient()
  const { teachers, tuition, paid } = await loadTeacherPay(db, Number(month.slice(0, 4)))
  const requested = firstParam(params, "teacher")
  const teacher = requested ? teachers.find((x) => x.id === requested) : teachers[0]
  if (!teacher) notFound()
  const figures = teacherMonth(teacher.id, teacher.percent, month, tuition, paid)
  const classes = await loadPayPreview(db, teacher.id, month)
  const label = `${Number(month.slice(5))}/${month.slice(0, 4)}`
  const owed = classes.reduce((sum, c) => sum + c.owed, 0)

  return (
    <>
      <Link href={`${routes.teacherPay}?month=${month}`} className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm">
        <ArrowLeftIcon className="size-4" aria-hidden /> {t("Teacher pay")}
      </Link>
      <PageHeader
        title={t("{name}, month {month}", { name: teacher.name, month: label })}
        description={t("The tuition this teacher's pay is worked out from. Check it before paying.")}
        actions={
          canWrite && (
            <>
              <TeacherRateDialog teacherId={teacher.id} name={teacher.name} percent={teacher.percent} />
              {teacher.percent !== null && (
                <>
                  <TeacherPayoutDialog kind="advance" teacherId={teacher.id} name={teacher.name} month={month} remaining={figures.remaining} />
                  {figures.remaining > 0 && <TeacherPayoutDialog kind="salary" teacherId={teacher.id} name={teacher.name} month={month} remaining={figures.remaining} />}
                </>
              )}
            </>
          )
        }
      />
      <ListFilters
        basePath={routes.teacherPayPreview}
        values={{}}
        preserve={{ teacher: teacher.id, month }}
        filters={[
          { param: "teacher", allLabel: "Teacher", defaultValue: teacher.id, options: teachers.map((x) => ({ value: x.id, label: x.name })) },
          { param: "month", allLabel: "Month", defaultValue: month, options: months.map((m) => ({ value: m, label: t("Month {month}", { month: `${Number(m.slice(5))}/${m.slice(0, 4)}` }) })) },
        ]}
      />
      <StatTiles
        tiles={[
          { label: "Tuition collected", value: figures.collected, hint: t("{n} students have paid", { n: new Set(classes.flatMap((c) => c.rows.filter((r) => r.collected > 0).map((r) => r.studentId))).size }) },
          { label: "Teacher pay", value: figures.gross, hint: teacher.percent === null ? t("Set the share first") : t("{percent}% of the tuition collected", { percent: teacher.percent }) },
          { label: "Already paid", value: figures.advances + figures.salary, hint: "Including advances" },
          { label: "Left to pay", value: Math.max(0, figures.remaining), hint: figures.remaining < 0 ? t("Advanced {amount} too much", { amount: formatVnd(-figures.remaining) }) : undefined },
        ]}
      />
      {owed > 0 && (
        <p className="text-muted-foreground text-sm">
          {t("Students still owe {amount}. The teacher's share of it is added in the month it is paid.", { amount: formatVnd(owed) })}
        </p>
      )}
      {classes.length === 0 && <EmptyState icon={UsersIcon} title={t("No students and no tuition for this month")} />}
      {classes.map((c) => (
        <section key={c.code} className="grid gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <h2 className="font-semibold">
              {c.code} {c.name && c.name !== c.code && <span className="text-muted-foreground text-sm font-normal">{c.name}</span>}
            </h2>
            <span className="text-sm">{t("{paid} of {count} students have paid", { paid: c.payers, count: c.rows.length })}</span>
          </div>
          <SimpleTable
            rows={c.rows}
            rowKey={(r) => r.studentId}
            empty="—"
            columns={[
              {
                header: "Student",
                // The state stands under the name, so it is in view on a phone too.
                cell: (r) => (
                  <span className="grid justify-items-start gap-1">
                    <span className="font-medium">{r.student}</span>
                    <Badge variant="outline" className={STATUS[r.status].className}>
                      {t(STATUS[r.status].label)}
                    </Badge>
                  </span>
                ),
              },
              {
                header: "Paid this month",
                cell: (r) =>
                  r.collected > 0 ? (
                    <span className="grid">
                      <span className="font-medium tabular-nums">{formatVnd(r.collected)}</span>
                      {r.payments.map((p) => (
                        <span key={p.receipt} className="text-muted-foreground text-xs">
                          {formatDate(p.date)} · {p.receipt}
                        </span>
                      ))}
                    </span>
                  ) : (
                    "—"
                  ),
              },
              { header: "Outstanding", cell: (r) => (r.owed > 0 ? <span className="tabular-nums">{formatVnd(r.owed)}</span> : "—") },
            ]}
            footer={
              <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 text-sm">
                <span>
                  {t("Class total")}: <strong className="tabular-nums">{formatVnd(c.collected)}</strong>
                </span>
                {teacher.percent !== null && (
                  <span>
                    {t("Teacher's {percent}%", { percent: teacher.percent })}: <strong className="tabular-nums">{formatVnd(Math.round((c.collected * teacher.percent) / 100))}</strong>
                  </span>
                )}
                {c.owed > 0 && (
                  <span>
                    {t("Outstanding")}: <span className="tabular-nums">{formatVnd(c.owed)}</span>
                  </span>
                )}
              </div>
            }
          />
        </section>
      ))}
    </>
  )
}
