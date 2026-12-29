import { Trans } from "@/i18n/client"
import { ReceiptIcon, UsersIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { PageHeader } from "@/components/layout/page-header"
import { EmptyState } from "@/components/shared/empty-state"
import { ListFilters } from "@/components/shared/list-filters"
import { SimpleTable } from "@/components/shared/simple-table"
import { Button } from "@/components/ui/button"
import { PAYMENT_METHOD_LABELS } from "@/config/labels"
import { invoicePath, receiptPath, routes, studentReceiptsPath } from "@/config/routes"
import { OutsidePaymentButton } from "@/features/tuition/components/outside-payment-button"
import { PaymentStatusBadge } from "@/features/tuition/components/payment-status-badge"
import { PAYMENT_METHOD_VALUES } from "@/features/tuition/schemas"
import { listPayments } from "@/features/tuition/server/payment-service"
import { requireRouteAccess } from "@/lib/auth/session"
import { todayInAcademy } from "@/lib/dates"
import { formatDate } from "@/lib/format"
import { formatVnd } from "@/lib/money"
import { enumParam, firstParam } from "@/lib/search-params"
import { createClient } from "@/lib/supabase/server"
import { getT } from "@/i18n/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Tuition receipts") }
}

const VIEWS = ["students", "receipts"] as const
const PERIODS = ["30d", "month", "year", "all"] as const
const PERIOD_LABELS: Record<(typeof PERIODS)[number], string> = {
  "30d": "Last 30 days",
  month: "This month",
  year: "This year",
  all: "All time",
}

function periodStart(period: (typeof PERIODS)[number], today: string) {
  if (period === "month") return `${today.slice(0, 7)}-01`
  if (period === "year") return `${today.slice(0, 4)}-01-01`
  if (period === "all") return undefined
  const date = new Date(`${today}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - 29)
  return date.toISOString().slice(0, 10)
}

export default async function PaymentsPage({ searchParams }: PageProps<"/tuition/payments">) {
  const t = await getT()
  const user = await requireRouteAccess(routes.payments)
  const params = await searchParams
  const view = enumParam(params, "view", VIEWS) ?? "students"
  const period = enumParam(params, "period", PERIODS) ?? "all"
  const method = enumParam(params, "method", PAYMENT_METHOD_VALUES)
  const q = firstParam(params, "q")?.toLowerCase()

  const payments = (
    await listPayments(await createClient(), { from: periodStart(period, todayInAcademy()), method })
  ).filter(
    (p) =>
      !q ||
      [p.receipt_number, p.student?.full_name, p.student?.student_code, p.transaction_reference, p.invoice?.invoice_number]
        .filter(Boolean)
        .some((value) => value!.toLowerCase().includes(q))
  )
  const total = payments.filter((p) => p.status === "completed").reduce((sum, p) => sum + p.amount, 0)

  // Newest payment first, so each student's first row is their latest receipt.
  const students = new Map<string, { id: string; name: string; code: string; receipts: number; total: number; latest: string }>()
  for (const p of payments) {
    if (p.status !== "completed" || !p.student) continue
    const row = students.get(p.student_id) ?? { id: p.student_id, name: p.student.full_name, code: p.student.student_code, receipts: 0, total: 0, latest: p.paid_on }
    row.receipts += 1
    row.total += p.amount
    students.set(p.student_id, row)
  }
  const viewHref = (target: (typeof VIEWS)[number]) => {
    const query = new URLSearchParams({ view: target, period, ...(method && { method }), ...(q && { q }) })
    return `${routes.payments}?${query}`
  }

  return (
    <>
      <PageHeader
        title={t("Tuition receipts")}
        description={view === "students" ? t("Students who have paid. Open a student to see and print each receipt.") : t("Payment history. Voided payments stay listed with their reason.")}
        actions={
          <>
            <OutsidePaymentButton user={user} />
            <Button variant={view === "students" ? "secondary" : "outline"} asChild>
              <Link href={viewHref("students")} aria-current={view === "students" ? "page" : undefined}>
                <UsersIcon aria-hidden /> {t("By student")}
              </Link>
            </Button>
            <Button variant={view === "receipts" ? "secondary" : "outline"} asChild>
              <Link href={viewHref("receipts")} aria-current={view === "receipts" ? "page" : undefined}>
                <ReceiptIcon aria-hidden /> {t("All receipts")}
              </Link>
            </Button>
          </>
        }
      />
      <ListFilters
        basePath={routes.payments}
        values={{ q, view: view === "students" ? undefined : view, period: period === "all" ? undefined : period, method }}
        searchPlaceholder={t("Receipt, student, reference")}
        filters={[
          { param: "period", allLabel: "Period", defaultValue: "all", options: PERIODS.map((p) => ({ value: p, label: PERIOD_LABELS[p] })) },
          { param: "method", allLabel: "All methods", options: PAYMENT_METHOD_VALUES.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] })) },
        ]}
      />
      {view === "students" ? (
        <SimpleTable
          rows={[...students.values()].sort((a, b) => a.name.localeCompare(b.name, "vi"))}
          rowKey={(s) => s.id}
          empty={<EmptyState icon={ReceiptIcon} title={t("No payments in this period")} />}
          footer={
            students.size > 0 && (
              <p className="text-muted-foreground text-sm tabular-nums">{t("{n} students have paid · collected {total}", { n: students.size, total: formatVnd(total) })}</p>
            )
          }
          columns={[
            {
              header: "Student",
              cell: (s) => (
                <Link href={studentReceiptsPath(s.id)} className="grid hover:underline">
                  <span className="font-medium">{s.name}</span>
                  <span className="text-muted-foreground font-mono text-xs">{s.code}</span>
                </Link>
              ),
            },
            { header: "Receipts", cell: (s) => <span className="tabular-nums">{s.receipts}</span> },
            { header: "Paid", cell: (s) => <span className="font-medium tabular-nums">{formatVnd(s.total)}</span> },
            { header: "Last payment", cell: (s) => formatDate(s.latest) },
            {
              header: "",
              key: "open",
              cell: (s) => (
                <Button variant="outline" size="sm" asChild>
                  <Link href={studentReceiptsPath(s.id)}>{t("View receipts")}</Link>
                </Button>
              ),
            },
          ]}
        />
      ) : (
      <SimpleTable
        rows={payments}
        rowKey={(p) => p.id}
        empty={<EmptyState icon={ReceiptIcon} title={t("No payments in this period")} />}
        footer={
          payments.length > 0 && (
            <p className="text-muted-foreground text-sm tabular-nums">
              {t("{length} payments · collected {vnd} (excluding voided)", { length: payments.length, vnd: formatVnd(total) })}
            </p>
          )
        }
        columns={[
          {
            header: "Receipt",
            cell: (p) => (
              <Link href={receiptPath(p.id)} className="font-mono text-xs hover:underline">
                {p.receipt_number}
              </Link>
            ),
          },
          { header: "Date", cell: (p) => formatDate(p.paid_on) },
          { header: "Student", cell: (p) => p.student?.full_name ?? "—" },
          {
            header: "Invoice",
            cell: (p) => (
              <Link href={invoicePath(p.invoice_id)} className="font-mono text-xs hover:underline">
                {p.invoice?.invoice_number}
              </Link>
            ),
          },
          { header: "Amount", cell: (p) => <span className="tabular-nums">{formatVnd(p.amount)}</span> },
          { header: "Method", cell: (p) => <Trans>{PAYMENT_METHOD_LABELS[p.method]}</Trans> },
          { header: "Reference", cell: (p) => p.transaction_reference ?? "—" },
          { header: "Staff", cell: (p) => p.recorded_by_name || "—" },
          { header: "Status", cell: (p) => <PaymentStatusBadge status={p.status} /> },
        ]}
      />
      )}
    </>
  )
}
