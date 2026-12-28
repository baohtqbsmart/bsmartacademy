import { ReceiptIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { PageHeader } from "@/components/layout/page-header"
import { EmptyState } from "@/components/shared/empty-state"
import { ListFilters } from "@/components/shared/list-filters"
import { SimpleTable } from "@/components/shared/simple-table"
import { Badge } from "@/components/ui/badge"
import { EXPENSE_CATEGORY_LABELS, PAYMENT_METHOD_LABELS } from "@/config/labels"
import { routes, teacherVoucherPath } from "@/config/routes"
import { ExpenseDialog, VoidExpenseButton } from "@/features/finance/components/finance-dialogs"
import { EXPENSE_CATEGORIES } from "@/features/finance/schemas"
import { getTaxSettings, listExpenses } from "@/features/finance/server/finance-service"
import { isDeductible } from "@/features/finance/tax"
import { parseFinanceYear, yearOptions } from "@/features/finance/year"
import { getT } from "@/i18n/server"
import { can } from "@/lib/auth/permissions"
import { requireRouteAccess } from "@/lib/auth/session"
import { formatDate } from "@/lib/format"
import { formatVnd } from "@/lib/money"
import { normalizeSearch } from "@/lib/search"
import { enumParam, firstParam } from "@/lib/search-params"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Expenses") }
}

export default async function ExpensesPage({ searchParams }: PageProps<"/finance/expenses">) {
  const t = await getT()
  const user = await requireRouteAccess(routes.expenses)
  const canWrite = can(user.permissions, "finance.write")
  const params = await searchParams
  const year = parseFinanceYear(params)
  const q = firstParam(params, "q")
  const category = enumParam(params, "category", EXPENSE_CATEGORIES)

  const db = await createClient()
  const [all, settings] = await Promise.all([listExpenses(db, { from: `${year}-01-01`, to: `${year}-12-31` }), getTaxSettings(db, year)])
  const term = normalizeSearch(q ?? "")
  const expenses = all.filter(
    (e) => (!category || e.category === category) && (!term || normalizeSearch(`${e.voucher_number} ${e.description} ${e.payee ?? ""} ${e.document_number ?? ""}`).includes(term))
  )
  const live = expenses.filter((e) => e.status === "completed")

  return (
    <>
      <PageHeader
        title={t("Expenses")}
        description={t("Every payment the academy makes, with its invoice or receipt.")}
        actions={canWrite && <ExpenseDialog cashlessFrom={formatVnd(settings.rules.cashlessFrom)} />}
      />
      <ListFilters
        basePath={routes.expenses}
        values={{ q, year: String(year), category }}
        searchPlaceholder={t("Search expenses")}
        filters={[
          { param: "year", allLabel: "Year", defaultValue: String(year), options: yearOptions() },
          { param: "category", allLabel: "All categories", options: EXPENSE_CATEGORIES.map((c) => ({ value: c, label: EXPENSE_CATEGORY_LABELS[c] })) },
        ]}
      />
      <SimpleTable
        rows={expenses}
        rowKey={(e) => e.id}
        empty={<EmptyState icon={ReceiptIcon} title={t("No expenses recorded this year.")} />}
        footer={
          expenses.length > 0 && (
            <p className="text-muted-foreground text-sm tabular-nums">
              {t("{n} expenses · {total}", { n: live.length, total: formatVnd(live.reduce((sum, e) => sum + e.amount, 0)) })}
            </p>
          )
        }
        columns={[
          { header: t("Date"), key: "date", cell: (e) => formatDate(e.spent_on) },
          {
            header: t("Description"),
            key: "description",
            cell: (e) => (
              <span className="grid whitespace-normal">
                <span>{e.description}</span>
                <span className="text-muted-foreground text-xs">
                  {e.voucher_number}
                  {e.payee && ` · ${e.payee}`}
                  {e.payout && (
                    <>
                      {" · "}
                      <Link href={teacherVoucherPath(e.payout.id)} className="underline">
                        {t("View voucher")}
                      </Link>
                    </>
                  )}
                </span>
              </span>
            ),
          },
          { header: t("Category"), key: "category", cell: (e) => t(EXPENSE_CATEGORY_LABELS[e.category]) },
          { header: t("Method"), key: "method", cell: (e) => t(PAYMENT_METHOD_LABELS[e.method]) },
          { header: t("Amount"), key: "amount", cell: (e) => <span className={e.status === "voided" ? "tabular-nums line-through" : "font-medium tabular-nums"}>{formatVnd(e.amount)}</span> },
          {
            header: t("For tax"),
            key: "tax",
            cell: (e) =>
              e.status === "voided" ? (
                <Badge variant="outline" title={e.void_reason ?? undefined}>
                  {t("Voided")}
                </Badge>
              ) : isDeductible(e, settings.rules) ? (
                <Badge variant="secondary">{t("Counts")}</Badge>
              ) : (
                <Badge variant="outline">{e.document_number ? t("Not paid by transfer") : t("No invoice")}</Badge>
              ),
          },
          { header: "", key: "actions", cell: (e) => canWrite && e.status === "completed" && <VoidExpenseButton expenseId={e.id} /> },
        ]}
      />
    </>
  )
}
