import { CheckIcon, FileTextIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { PageHeader } from "@/components/layout/page-header"
import { ListFilters } from "@/components/shared/list-filters"
import { SimpleTable } from "@/components/shared/simple-table"
import { StatTiles } from "@/components/shared/stat-tiles"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { REVENUE_CATEGORY_LABELS } from "@/config/labels"
import { routes } from "@/config/routes"
import { BusinessProfileDialog, TaxSettingsDialog } from "@/features/finance/components/finance-dialogs"
import { getBusinessProfile, loadTaxYear } from "@/features/finance/server/finance-service"
import { LEDGERS, ledgersFor, taxDeadlines } from "@/features/finance/tax"
import { parseFinanceYear, yearOptions } from "@/features/finance/year"
import { getT } from "@/i18n/server"
import { can } from "@/lib/auth/permissions"
import { requireRouteAccess } from "@/lib/auth/session"
import { todayInAcademy } from "@/lib/dates"
import { formatDate } from "@/lib/format"
import { formatVnd } from "@/lib/money"
import { withParams } from "@/lib/search-params"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Household tax") }
}

export default async function TaxPage({ searchParams }: PageProps<"/finance/tax">) {
  const t = await getT()
  const user = await requireRouteAccess(routes.tax)
  const canWrite = can(user.permissions, "finance.write")
  const year = parseFinanceYear(await searchParams)
  const db = await createClient()
  const [data, profile] = await Promise.all([loadTaxYear(db, year), getBusinessProfile(db)])
  const { settings, tax, totalCosts } = data
  const { rules } = settings
  // The revenue method stops being available above its limit, whatever was registered.
  const method = settings.method === "revenue" && !tax.methods.revenue.allowed ? "income" : settings.method
  const chosen = tax.methods[method]
  const share = rules.exemptThreshold > 0 ? tax.total / rules.exemptThreshold : 1
  const today = todayInAcademy()
  const quarters = [1, 2, 3, 4].map((quarter) => {
    const inQuarter = (date: string) => Math.ceil(Number(date.slice(5, 7)) / 3) === quarter
    const sum = (rows: { amount: number }[]) => rows.reduce((total, row) => total + row.amount, 0)
    return { quarter, revenue: sum(data.entries.filter((e) => inQuarter(e.entry_date))), costs: sum(data.deductible.filter((e) => inQuarter(e.spent_on))) }
  })
  const methodCards = [
    { key: "revenue" as const, title: "On revenue", text: t("Rate × the part of revenue above {amount}", { amount: formatVnd(rules.exemptThreshold) }) },
    { key: "income" as const, title: "On income (revenue less costs)", text: t("(Revenue − valid costs) × {rate}%", { rate: tax.incomeRate }) },
  ]

  return (
    <>
      <PageHeader
        title={t("Household tax")}
        description={t("Figures prepared from invoices, payments and expenses. Check them with your tax office before filing.")}
        actions={
          canWrite && (
            <>
              <BusinessProfileDialog profile={profile} />
              <TaxSettingsDialog settings={settings} />
            </>
          )
        }
      />
      <ListFilters basePath={routes.tax} values={{ year: String(year) }} filters={[{ param: "year", allLabel: "Year", defaultValue: String(year), options: yearOptions() }]} />

      <Card>
        <CardHeader>
          <CardTitle>
            {tax.exempt ? t("No VAT or income tax due so far in {year}", { year }) : t("Estimated tax for {year}: {amount}", { year, amount: formatVnd(chosen.total) })}
          </CardTitle>
          <CardDescription>
            {tax.exempt
              ? t("Revenue is within the tax-free limit of {amount} a year. The yearly revenue notice must still be sent.", { amount: formatVnd(rules.exemptThreshold) })
              : t("Revenue is above {amount}: register for e-invoices and file every quarter.", { amount: formatVnd(rules.exemptThreshold) })}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2">
          <div
            role="meter"
            aria-label={t("Revenue against the tax-free limit")}
            aria-valuemin={0}
            aria-valuemax={rules.exemptThreshold}
            aria-valuenow={Math.min(tax.total, rules.exemptThreshold)}
            aria-valuetext={`${Math.round(share * 100)}%`}
            className="bg-muted h-3 overflow-hidden rounded-full"
          >
            <div className={share > 0.8 ? "h-full rounded-full bg-[#fab219]" : "bg-primary h-full rounded-full"} style={{ width: `${Math.min(100, share * 100)}%` }} />
          </div>
          <p className="text-sm tabular-nums">
            {t("{revenue} of {limit} ({percent}%)", { revenue: formatVnd(tax.total), limit: formatVnd(rules.exemptThreshold), percent: Math.round(share * 100) })}
          </p>
          {tax.exempt && share > 0.8 && <p className="text-sm font-medium">{t("You are close to the limit. Prepare to register for e-invoices.")}</p>}
        </CardContent>
      </Card>

      <StatTiles
        tiles={[
          { label: "Revenue", value: tax.total, hint: settings.basis === "billed" ? "Counted when tuition falls due" : "Counted when the money arrives" },
          { label: "All costs", value: totalCosts },
          { label: "Valid costs", value: tax.deductibleCosts, hint: "With an invoice and paid as required" },
          { label: "VAT", value: tax.vat },
          { label: "Personal income tax", value: chosen.pit, hint: tax.reduced && rules.pitReduction > 0 ? t("After the {percent}% reduction", { percent: rules.pitReduction }) : undefined },
        ]}
      />

      {!tax.exempt && (
        <section className="grid gap-2">
          <h2 className="font-semibold">{t("Compare the two methods")}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {methodCards.map((card) => {
              const result = tax.methods[card.key]
              return (
                <Card key={card.key} className={method === card.key ? "border-primary" : undefined}>
                  <CardHeader>
                    <CardTitle className="flex flex-wrap items-center gap-2">
                      {t(card.title)}
                      {method === card.key && <Badge>{t("In use")}</Badge>}
                      {tax.cheapest === card.key && (
                        <Badge variant="secondary">
                          <CheckIcon aria-hidden /> {t("Lower tax")}
                        </Badge>
                      )}
                    </CardTitle>
                    <CardDescription>{card.text}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    {result.allowed ? (
                      <p className="text-2xl font-semibold tabular-nums">{formatVnd(result.total)}</p>
                    ) : (
                      <p className="text-sm">{t("Not allowed above {amount} a year.", { amount: formatVnd(rules.revenueMethodMax) })}</p>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </section>
      )}

      <section className="grid gap-2">
        <h2 className="font-semibold">{t("Revenue by line")}</h2>
        <SimpleTable
          rows={tax.lines}
          rowKey={(l) => l.line}
          empty={null}
          columns={[
            { header: t("Line"), key: "line", cell: (l) => t(REVENUE_CATEGORY_LABELS[l.line]) },
            { header: t("Revenue"), key: "revenue", cell: (l) => <span className="tabular-nums">{formatVnd(l.revenue)}</span> },
            {
              header: t("VAT"),
              key: "vat",
              cell: (l) => <span className="tabular-nums">{l.vatRate === 0 ? t("Not subject") : t("{amount} ({rate}%)", { amount: formatVnd(l.vat), rate: l.vatRate })}</span>,
            },
            {
              header: t("Income tax on revenue, before reduction"),
              key: "pit",
              cell: (l) => <span className="tabular-nums">{t("{amount} ({rate}%)", { amount: formatVnd(l.pit), rate: l.pitRate })}</span>,
            },
          ]}
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="grid content-start gap-2">
          <h2 className="font-semibold">{t("By quarter")}</h2>
          <SimpleTable
            rows={quarters}
            rowKey={(q) => String(q.quarter)}
            empty={null}
            columns={[
              { header: t("Quarter"), key: "quarter", cell: (q) => t("Quarter {n}", { n: q.quarter }) },
              { header: t("Revenue"), key: "revenue", cell: (q) => <span className="tabular-nums">{formatVnd(q.revenue)}</span> },
              { header: t("Valid costs"), key: "costs", cell: (q) => <span className="tabular-nums">{formatVnd(q.costs)}</span> },
            ]}
          />
        </section>
        <section className="grid content-start gap-2">
          <h2 className="font-semibold">{t("Dates to remember")}</h2>
          <SimpleTable
            rows={taxDeadlines(year, tax.exempt, method)}
            rowKey={(d) => d.date + d.label}
            empty={null}
            columns={[
              { header: t("Deadline"), key: "date", cell: (d) => <span className={d.date < today ? "text-muted-foreground" : "font-medium"}>{formatDate(d.date)}</span> },
              { header: t("What to do"), key: "what", cell: (d) => <span className="whitespace-normal">{t(d.label)}</span> },
            ]}
          />
        </section>
      </div>

      <section className="grid gap-2">
        <h2 className="font-semibold">{t("Ledgers to keep")}</h2>
        <div className="flex flex-wrap gap-2">
          {ledgersFor(tax.exempt, method).map((key) => (
            <Button key={key} variant="outline" asChild>
              <Link href={withParams(routes.taxLedger, { type: key, year: String(year) })}>
                <FileTextIcon aria-hidden /> {LEDGERS[key].code} · {t(LEDGERS[key].title)}
              </Link>
            </Button>
          ))}
        </div>
        <p className="text-muted-foreground text-xs whitespace-pre-line">
          {t("Legal basis")}: {settings.legalBasis}
        </p>
      </section>
    </>
  )
}
