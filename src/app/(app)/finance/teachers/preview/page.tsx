import { ArrowLeftIcon, FileDownIcon, UsersIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { PageHeader } from "@/components/layout/page-header"
import { EmptyState } from "@/components/shared/empty-state"
import { ListFilters } from "@/components/shared/list-filters"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { routes, teacherPayPdfPath } from "@/config/routes"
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
import { cn } from "@/lib/utils"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Preview before paying") }
}

/** Shown in place of an amount. */
const STATUS: Record<PreviewStatus, string> = {
  paid: "Has paid",
  part: "Paid, still owes",
  unpaid: "Has not paid",
  no_invoice: "No invoice yet",
  earlier: "Paid in another month",
  free: "Full scholarship",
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
  const summary: [string, number, string?][] = [
    [t("Tuition collected"), figures.collected],
    [t("Teacher pay"), figures.gross, teacher.percent === null ? t("Set the share first") : t("{percent}% of the tuition collected", { percent: teacher.percent })],
    [t("Already paid"), figures.advances + figures.salary, t("Including advances")],
    [t("Left to pay"), Math.max(0, figures.remaining), figures.remaining < 0 ? t("Advanced {amount} too much", { amount: formatVnd(-figures.remaining) }) : undefined],
  ]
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
          <>
            <Button variant="outline" size="sm" asChild>
              <a href={teacherPayPdfPath(teacher.id, month)}>
                <FileDownIcon aria-hidden /> {t("Download PDF")}
              </a>
            </Button>
            {canWrite && (
              <>
                <TeacherRateDialog teacherId={teacher.id} name={teacher.name} percent={teacher.percent} />
                {teacher.percent !== null && (
                  <>
                    <TeacherPayoutDialog kind="advance" teacherId={teacher.id} name={teacher.name} month={month} remaining={figures.remaining} />
                    {figures.remaining > 0 && <TeacherPayoutDialog kind="salary" teacherId={teacher.id} name={teacher.name} month={month} remaining={figures.remaining} />}
                  </>
                )}
              </>
            )}
          </>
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
      <Card className="py-3">
        <CardContent className="grid grid-cols-2 gap-x-4 gap-y-3 px-4 md:grid-cols-4">
          {summary.map(([name, value, hint]) => (
            <div key={name} className="grid content-start">
              <span className="text-muted-foreground text-xs">{name}</span>
              <span className="font-semibold tabular-nums md:text-lg">{formatVnd(value)}</span>
              {hint && <span className="text-muted-foreground text-xs">{hint}</span>}
            </div>
          ))}
        </CardContent>
      </Card>
      {classes.length === 0 ? (
        <EmptyState icon={UsersIcon} title={t("No students and no tuition for this month")} />
      ) : (
        <div className="grid grid-cols-2 items-start gap-2 md:gap-4">
          <Column title={t("Students this month")} total={formatVnd(figures.collected)} className="bg-[#1f6e3d]">
            {classes.map((c) => (
              <Group key={c.code} name={c.code} detail={t("{paid} of {count} have paid", { paid: c.payers, count: c.rows.length })}>
                {c.rows.map((r) => (
                  <Line key={r.studentId} name={r.student} title={r.payments.map((p) => `${formatDate(p.date)} · ${p.receipt}`).join("\n")}>
                    {r.collected > 0 ? <span className="font-medium tabular-nums">{formatVnd(r.collected)}</span> : <span className={r.status === "unpaid" ? "text-[#b02a2a] dark:text-[#ef9b9b]" : "text-muted-foreground"}>{t(STATUS[r.status])}</span>}
                  </Line>
                ))}
              </Group>
            ))}
          </Column>
          <Column title={t("Tuition still owed")} total={formatVnd(owed)} className="bg-[#a52a1f]">
            {owed === 0 && <p className="text-muted-foreground px-3 py-3 text-sm">{t("Nobody owes tuition.")}</p>}
            {classes
              .filter((c) => c.owed > 0)
              .map((c) => (
                <Group key={c.code} name={c.code} detail={formatVnd(c.owed)}>
                  {c.rows
                    .filter((r) => r.owed > 0)
                    .map((r) => (
                      <Line key={r.studentId} name={r.student}>
                        <span className="font-medium tabular-nums">{formatVnd(r.owed)}</span>
                      </Line>
                    ))}
                </Group>
              ))}
          </Column>
        </div>
      )}
      <p className="text-muted-foreground text-xs">{t("Tuition counts in the month it is paid. What is still owed adds to the teacher's pay once it is paid.")}</p>
    </>
  )
}

function Column({ title, total, className, children }: { title: string; total: string; className: string; children: React.ReactNode }) {
  return (
    <Card className="gap-0 overflow-hidden py-0">
      <div className={cn("flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-2 text-white", className)}>
        <h2 className="text-sm font-semibold">{title}</h2>
        <span className="text-sm font-semibold tabular-nums">{total}</span>
      </div>
      {children}
    </Card>
  )
}

function Group({ name, detail, children }: { name: string; detail: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="bg-muted flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-1">
        <h3 className="text-sm font-semibold">{name}</h3>
        <span className="text-muted-foreground text-xs tabular-nums">{detail}</span>
      </div>
      <ul className="divide-y">{children}</ul>
    </section>
  )
}

function Line({ name, title, children }: { name: string; title?: string; children: React.ReactNode }) {
  return (
    <li title={title || undefined} className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-1.5 text-sm">
      <span>{name}</span>
      {children}
    </li>
  )
}
