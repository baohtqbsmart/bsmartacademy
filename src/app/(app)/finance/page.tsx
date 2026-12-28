import type { Metadata } from "next"
import Link from "next/link"

import { PageHeader } from "@/components/layout/page-header"
import { ListFilters } from "@/components/shared/list-filters"
import { SimpleTable } from "@/components/shared/simple-table"
import { StatTiles } from "@/components/shared/stat-tiles"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { EXPENSE_CATEGORY_LABELS } from "@/config/labels"
import { routes } from "@/config/routes"
import { IncomeChart } from "@/features/finance/components/income-chart"
import { EXPENSE_CATEGORIES } from "@/features/finance/schemas"
import { listExpenses, listRevenue } from "@/features/finance/server/finance-service"
import { byMonth } from "@/features/finance/tax"
import { parseFinanceYear, yearOptions } from "@/features/finance/year"
import { getT } from "@/i18n/server"
import { requireRouteAccess } from "@/lib/auth/session"
import { formatVnd } from "@/lib/money"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Income & expenses") }
}

export default async function FinancePage({ searchParams }: PageProps<"/finance">) {
  const t = await getT()
  await requireRouteAccess(routes.finance)
  const year = parseFinanceYear(await searchParams)
  const db = await createClient()
  const range = { from: `${year}-01-01`, to: `${year}-12-31` }
  // Cash view: what came in and went out. The tax page applies the tax basis.
  const [revenue, allExpenses] = await Promise.all([listRevenue(db, "collected", range), listExpenses(db, range)])
  const expenses = allExpenses.filter((e) => e.status === "completed")
  const months = byMonth(
    revenue.map((r) => ({ date: r.entry_date, amount: r.amount })),
    expenses.map((e) => ({ date: e.spent_on, amount: e.amount }))
  )
  const moneyIn = revenue.reduce((sum, r) => sum + r.amount, 0)
  const moneyOut = expenses.reduce((sum, e) => sum + e.amount, 0)
  const categories = EXPENSE_CATEGORIES.map((category) => ({ category, amount: expenses.filter((e) => e.category === category).reduce((sum, e) => sum + e.amount, 0) }))
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount)

  return (
    <>
      <PageHeader
        title={t("Income & expenses")}
        description={t("Money received from families and money spent by the academy.")}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href={routes.expenses}>{t("Expenses")}</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href={routes.teacherPay}>{t("Teacher pay")}</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href={routes.tax}>{t("Household tax")}</Link>
            </Button>
          </>
        }
      />
      <ListFilters basePath={routes.finance} values={{ year: String(year) }} filters={[{ param: "year", allLabel: "Year", defaultValue: String(year), options: yearOptions() }]} />
      <StatTiles
        tiles={[
          { label: "Money in", value: moneyIn },
          { label: "Money out", value: moneyOut },
          { label: "Left over", value: moneyIn - moneyOut, hint: "Before tax" },
        ]}
      />
      <Card>
        <CardHeader>
          <CardTitle>{t("By month, {year}", { year })}</CardTitle>
          <CardDescription>{t("Payments received and expenses paid.")}</CardDescription>
        </CardHeader>
        <CardContent>
          <IncomeChart data={months} />
        </CardContent>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="grid content-start gap-2">
          <h2 className="font-semibold">{t("Months")}</h2>
          <SimpleTable
            rows={months}
            rowKey={(m) => String(m.month)}
            empty={null}
            columns={[
              { header: t("Month"), key: "month", cell: (m) => m.label },
              { header: t("Money in"), key: "in", cell: (m) => <span className="tabular-nums">{formatVnd(m.income)}</span> },
              { header: t("Money out"), key: "out", cell: (m) => <span className="tabular-nums">{formatVnd(m.costs)}</span> },
              { header: t("Left over"), key: "left", cell: (m) => <span className="font-medium tabular-nums">{formatVnd(m.income - m.costs)}</span> },
            ]}
          />
        </section>
        <section className="grid content-start gap-2">
          <h2 className="font-semibold">{t("Where the money goes")}</h2>
          <SimpleTable
            rows={categories}
            rowKey={(c) => c.category}
            empty={t("No expenses recorded this year.")}
            columns={[
              { header: t("Category"), key: "category", cell: (c) => t(EXPENSE_CATEGORY_LABELS[c.category]) },
              { header: t("Amount"), key: "amount", cell: (c) => <span className="tabular-nums">{formatVnd(c.amount)}</span> },
              { header: t("Share"), key: "share", cell: (c) => <span className="tabular-nums">{Math.round((c.amount / moneyOut) * 100)}%</span> },
            ]}
          />
        </section>
      </div>
    </>
  )
}
