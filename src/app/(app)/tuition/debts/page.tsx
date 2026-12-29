import { CircleCheckIcon, LockIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { PageHeader } from "@/components/layout/page-header"
import { EmptyState } from "@/components/shared/empty-state"
import { SimpleTable } from "@/components/shared/simple-table"
import { StatTiles } from "@/components/shared/stat-tiles"
import { Badge } from "@/components/ui/badge"
import { routes, studentPath } from "@/config/routes"
import { ClaimActions, ExtendDialog, RemindButton, TuitionSettingsDialog } from "@/features/tuition/components/debt-actions"
import { OutsidePaymentButton } from "@/features/tuition/components/outside-payment-button"
import { CopyButton } from "@/features/tuition/components/pay-dialog"
import { getTuitionSettings, listClaims, listDebtors, type Debtor } from "@/features/tuition/server/followup-service"
import { getT } from "@/i18n/server"
import { can } from "@/lib/auth/permissions"
import { requireRouteAccess } from "@/lib/auth/session"
import { formatDate, formatDateTime } from "@/lib/format"
import { formatVnd } from "@/lib/money"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Overdue & reminders") }
}

export default async function TuitionDebtsPage() {
  const t = await getT()
  const user = await requireRouteAccess(routes.tuitionDebts)
  const canWrite = can(user.permissions, "tuition.write")
  const db = await createClient()
  const [debtors, claims, settings] = await Promise.all([listDebtors(db), listClaims(db, { status: "pending" }), getTuitionSettings(db)])

  // Ready to paste into Zalo or a text message, for families who do not open the app.
  const message = (d: Debtor) =>
    d.paused
      ? t("BSmart Academy: tuition of {amount} for {name} has been overdue since {due}. Lessons are paused until it is paid. Please contact us if you need help.", { amount: formatVnd(d.overdue_amount), name: d.student_name, due: formatDate(d.oldest_due_date) })
      : t("BSmart Academy: tuition of {amount} for {name} was due on {due}. Please pay in the Tuition section of the website. Thank you!", { amount: formatVnd(d.overdue_amount), name: d.student_name, due: formatDate(d.oldest_due_date) })

  return (
    <>
      <PageHeader
        title={t("Overdue & reminders")}
        description={
          settings?.pause_enabled
            ? t("Lessons pause {months} months after an unpaid due date, and open again as soon as the payment is recorded.", { months: settings.pause_after_months })
            : t("Lessons are not paused automatically.")
        }
        actions={
          <>
            <OutsidePaymentButton user={user} />
            {canWrite && settings && <TuitionSettingsDialog settings={settings} />}
          </>
        }
      />
      {settings && !settings.bank_account && canWrite && (
        <p className="rounded-xl border border-[#fab219]/50 bg-[#fab219]/12 p-4 text-sm">
          {t("Enter the academy's bank account so that families can pay by scanning a QR code.")}
        </p>
      )}
      <StatTiles
        tiles={[
          { label: "Overdue", value: debtors.reduce((sum, d) => sum + d.overdue_amount, 0), tone: "critical" },
          { label: "Students with overdue fees", value: debtors.length, kind: "count" },
          { label: "Lessons paused", value: debtors.filter((d) => d.paused).length, kind: "count" },
          { label: "Transfers to check", value: claims.length, kind: "count" },
        ]}
      />

      {claims.length > 0 && (
        <section className="grid gap-2">
          <h2 className="font-semibold">{t("Transfers to check")}</h2>
          <SimpleTable
            rows={claims}
            rowKey={(c) => c.id}
            empty={null}
            columns={[
              { header: t("Student"), key: "student", cell: (c) => c.student?.full_name ?? "—" },
              {
                header: t("Invoice"),
                key: "invoice",
                cell: (c) => (
                  <span className="grid">
                    <span className="font-mono text-xs">{c.invoice?.invoice_number}</span>
                    <span className="text-muted-foreground text-xs">{c.invoice?.description}</span>
                  </span>
                ),
              },
              { header: t("Amount"), key: "amount", cell: (c) => <span className="font-medium tabular-nums">{formatVnd(c.amount)}</span> },
              { header: t("Date of transfer"), key: "date", cell: (c) => formatDate(c.transferred_on) },
              {
                header: "",
                key: "actions",
                cell: (c) => can(user.permissions, "payments.write") && <ClaimActions claimId={c.id} amount={c.amount} name={c.student?.full_name ?? ""} />,
              },
            ]}
          />
        </section>
      )}

      <section className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{t("Overdue tuition")}</h2>
          {canWrite && debtors.length > 0 && <RemindButton variant="default" studentIds={debtors.map((d) => d.student_id)} label={t("Remind everyone")} />}
        </div>
        <SimpleTable
          rows={debtors}
          rowKey={(d) => d.student_id}
          empty={<EmptyState icon={CircleCheckIcon} title={t("Nothing is overdue.")} />}
          columns={[
            {
              header: t("Student"),
              key: "student",
              cell: (d) => (
                <span className="grid">
                  <Link href={studentPath(d.student_id, "tuition")} className="font-medium hover:underline">
                    {d.student_name}
                  </Link>
                  <span className="text-muted-foreground text-xs">
                    {d.contact_name}
                    {d.contact_phone && ` · ${d.contact_phone}`}
                  </span>
                </span>
              ),
            },
            { header: t("Overdue"), key: "amount", cell: (d) => <span className="font-medium tabular-nums">{formatVnd(d.overdue_amount)}</span> },
            { header: t("Oldest due date"), key: "due", cell: (d) => formatDate(d.oldest_due_date) },
            {
              header: t("Lessons"),
              key: "pause",
              cell: (d) =>
                d.paused ? (
                  <Badge variant="destructive" className="gap-1">
                    <LockIcon className="size-3" aria-hidden /> {t("Paused")}
                  </Badge>
                ) : (
                  <span className="grid text-sm">
                    {d.pause_date ? t("Pause on {date}", { date: formatDate(d.pause_date) }) : t("Open")}
                    {d.extended_until && <span className="text-muted-foreground text-xs">{t("Extended until {date}", { date: formatDate(d.extended_until) })}</span>}
                  </span>
                ),
            },
            { header: t("Last reminder"), key: "reminded", cell: (d) => (d.last_reminded_at ? formatDateTime(d.last_reminded_at) : "—") },
            {
              header: "",
              key: "actions",
              cell: (d) =>
                canWrite && (
                  <div className="flex items-center gap-1">
                    <RemindButton studentIds={[d.student_id]} label={t("Remind")} />
                    <ExtendDialog studentId={d.student_id} name={d.student_name} />
                    <CopyButton text={message(d)} label={t("Copy a message for Zalo or SMS")} />
                  </div>
                ),
            },
          ]}
        />
      </section>
    </>
  )
}
