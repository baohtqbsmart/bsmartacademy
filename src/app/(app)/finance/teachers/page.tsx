import { HandCoinsIcon, PrinterIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { PageHeader } from "@/components/layout/page-header"
import { EmptyState } from "@/components/shared/empty-state"
import { ListFilters } from "@/components/shared/list-filters"
import { SimpleTable } from "@/components/shared/simple-table"
import { StatTiles } from "@/components/shared/stat-tiles"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { routes, teacherVoucherPath } from "@/config/routes"
import { VoidExpenseButton } from "@/features/finance/components/finance-dialogs"
import { TeacherPayoutDialog, TeacherRateDialog } from "@/features/finance/components/teacher-pay-dialogs"
import { loadTeacherPay } from "@/features/finance/server/teacher-pay-service"
import { teacherMonth } from "@/features/finance/teacher-pay"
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
  return { title: t("Teacher pay") }
}

const monthLabel = (month: string) => `${Number(month.slice(5))}/${month.slice(0, 4)}`
const money = (value: number) => <span className="tabular-nums">{formatVnd(value)}</span>

export default async function TeacherPayPage({ searchParams }: PageProps<"/finance/teachers">) {
  const t = await getT()
  const user = await requireRouteAccess(routes.teacherPay)
  const canWrite = can(user.permissions, "finance.write")
  const current = todayInAcademy().slice(0, 7)
  const requested = firstParam(await searchParams, "month") ?? ""
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) && requested >= `${FIRST_TAX_YEAR}-01` && requested <= current ? requested : current
  const year = Number(month.slice(0, 4))

  // Newest first, back to the first year with records.
  const months: string[] = []
  for (let y = Number(current.slice(0, 4)); y >= FIRST_TAX_YEAR; y--)
    for (let m = y === Number(current.slice(0, 4)) ? Number(current.slice(5)) : 12; m >= 1; m--) months.push(`${y}-${String(m).padStart(2, "0")}`)

  const { teachers, tuition, vouchers, paid } = await loadTeacherPay(await createClient(), year)
  const rows = teachers.map((teacher) => ({ ...teacher, ...teacherMonth(teacher.id, teacher.percent, month, tuition, paid) }))
  const total = (key: "collected" | "gross" | "advances" | "salary") => rows.reduce((sum, row) => sum + row[key], 0)
  const monthVouchers = vouchers.filter((v) => v.month === month)
  const yearRows = months
    .filter((m) => m.startsWith(String(year)))
    .map((m) => {
      const figures = teachers.map((teacher) => teacherMonth(teacher.id, teacher.percent, m, tuition, paid))
      const sum = (key: "collected" | "gross" | "advances" | "salary") => figures.reduce((acc, f) => acc + f[key], 0)
      return { month: m, collected: sum("collected"), gross: sum("gross"), paid: sum("advances") + sum("salary") }
    })
    .filter((row) => row.collected > 0 || row.paid > 0)

  return (
    <>
      <PageHeader title={t("Teacher pay")} description={t("Each teacher receives a share of the tuition collected in the month for their classes, less any advance.")} />
      <ListFilters
        basePath={routes.teacherPay}
        values={{ month }}
        filters={[{ param: "month", allLabel: "Month", defaultValue: current, options: months.map((m) => ({ value: m, label: t("Month {month}", { month: monthLabel(m) }) })) }]}
      />
      <StatTiles
        tiles={[
          { label: "Tuition collected", value: total("collected") },
          { label: "Teacher pay", value: total("gross") },
          { label: "Already paid", value: total("advances") + total("salary"), hint: "Including advances" },
          { label: "Left to pay", value: rows.reduce((sum, row) => sum + Math.max(0, row.remaining), 0) },
        ]}
      />
      <SimpleTable
        rows={rows}
        rowKey={(r) => r.id}
        empty={<EmptyState icon={HandCoinsIcon} title={t("No teachers yet")} />}
        columns={[
          {
            header: "Teacher",
            cell: (r) => (
              <span className="grid">
                <span className="font-medium">{r.name}</span>
                <span className="text-muted-foreground text-xs">{r.classes.join(", ")}</span>
              </span>
            ),
          },
          { header: "Tuition collected", cell: (r) => money(r.collected) },
          { header: "Teacher share", cell: (r) => (canWrite ? <TeacherRateDialog teacherId={r.id} name={r.name} percent={r.percent} /> : r.percent === null ? "—" : `${r.percent}%`) },
          { header: "Month pay", key: "gross", cell: (r) => money(r.gross) },
          { header: "Advances", cell: (r) => money(r.advances) },
          { header: "Paid", cell: (r) => money(r.salary) },
          {
            header: "Left to pay",
            cell: (r) =>
              r.remaining < 0 ? <Badge variant="outline">{t("Advanced {amount} too much", { amount: formatVnd(-r.remaining) })}</Badge> : <span className="font-semibold">{money(r.remaining)}</span>,
          },
          ...(canWrite
            ? [
                {
                  header: "",
                  key: "actions",
                  cell: (r: (typeof rows)[number]) =>
                    r.percent !== null && (
                      <span className="flex justify-end gap-2">
                        <TeacherPayoutDialog kind="advance" teacherId={r.id} name={r.name} month={month} remaining={r.remaining} />
                        {r.remaining > 0 && <TeacherPayoutDialog kind="salary" teacherId={r.id} name={r.name} month={month} remaining={r.remaining} />}
                      </span>
                    ),
                },
              ]
            : []),
        ]}
      />
      <section className="grid gap-2">
        <h2 className="font-semibold">{t("Vouchers for month {month}", { month: monthLabel(month) })}</h2>
        <SimpleTable
          rows={monthVouchers}
          rowKey={(v) => v.id}
          empty={t("No payments to teachers recorded for this month.")}
          columns={[
            { header: "Voucher", cell: (v) => <span className="font-mono text-xs">{v.expense.voucher_number}</span> },
            { header: "Date", cell: (v) => formatDate(v.expense.spent_on) },
            { header: "Teacher", cell: (v) => v.teacher?.full_name ?? "—" },
            { header: "Type", cell: (v) => (v.kind === "advance" ? t("Advance") : t("Month pay")) },
            { header: "Amount", cell: (v) => <span className={v.expense.status === "voided" ? "tabular-nums line-through" : "font-medium tabular-nums"}>{formatVnd(v.expense.amount)}</span> },
            {
              header: "",
              key: "actions",
              cell: (v) => (
                <span className="flex items-center justify-end gap-2">
                  {v.expense.status === "voided" && <Badge variant="outline">{t("Voided")}</Badge>}
                  <Button variant="outline" size="sm" asChild>
                    <Link href={teacherVoucherPath(v.id)}>
                      <PrinterIcon aria-hidden /> {t("View voucher")}
                    </Link>
                  </Button>
                  {canWrite && v.expense.status === "completed" && <VoidExpenseButton expenseId={v.expense.id} />}
                </span>
              ),
            },
          ]}
        />
      </section>
      <section className="grid gap-2">
        <h2 className="font-semibold">{t("Year {year} by month", { year })}</h2>
        <SimpleTable
          rows={yearRows}
          rowKey={(r) => r.month}
          empty={t("No tuition collected this year.")}
          columns={[
            {
              header: "Month",
              cell: (r) => (
                <Link href={`${routes.teacherPay}?month=${r.month}`} className="font-medium hover:underline">
                  {monthLabel(r.month)}
                </Link>
              ),
            },
            { header: "Tuition collected", cell: (r) => money(r.collected) },
            { header: "Teacher pay", cell: (r) => money(r.gross) },
            { header: "Already paid", cell: (r) => money(r.paid) },
            { header: "Difference", cell: (r) => money(r.gross - r.paid) },
          ]}
        />
      </section>
    </>
  )
}
