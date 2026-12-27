/**
 * Household-business tax figures (hộ kinh doanh), as pure functions of the
 * year's rules (table tax_settings) so that they can be tested and audited.
 *
 * - Up to the yearly threshold nothing is due (a revenue notice still is).
 * - Revenue method: PIT rate x the part of revenue above the threshold. With
 *   several lines the threshold is set against the highest rate first, the
 *   split that is best for the taxpayer.
 * - Income method: rate by yearly revenue x (revenue - deductible costs).
 * - VAT is a percentage of revenue per line (teaching is not subject to VAT).
 */
export const REVENUE_LINES = ["teaching", "goods", "other_service"] as const
export type RevenueLine = (typeof REVENUE_LINES)[number]
export type TaxMethod = "revenue" | "income"

export type TaxRules = {
  exemptThreshold: number
  revenueMethodMax: number
  /** Percent values: 2 means 2%. */
  vat: Record<RevenueLine, number>
  pit: Record<RevenueLine, number>
  incomeLowMax: number
  incomeMidMax: number
  incomeRateLow: number
  incomeRateMid: number
  incomeRateHigh: number
  pitReduction: number
  pitReductionMax: number
  cashlessFrom: number
}

export type CostRow = { amount: number; method: string; document_number: string | null }

/** Deductible: with an invoice or receipt, and not in cash from the cashless amount up. */
export function isDeductible(cost: CostRow, rules: Pick<TaxRules, "cashlessFrom">) {
  return Boolean(cost.document_number?.trim()) && (cost.method === "bank_transfer" || cost.amount < rules.cashlessFrom)
}

const percent = (amount: number, rate: number) => Math.round((amount * rate) / 100)

export type LineTax = { line: RevenueLine; revenue: number; vatRate: number; vat: number; pitRate: number; deduction: number; pit: number }

export function computeTax(rules: TaxRules, revenue: Record<RevenueLine, number>, deductibleCosts: number) {
  const total = REVENUE_LINES.reduce((sum, line) => sum + revenue[line], 0)
  const exempt = total <= rules.exemptThreshold
  const reduced = !exempt && total <= rules.pitReductionMax
  const afterReduction = (pit: number) => pit - (reduced ? percent(pit, rules.pitReduction) : 0)

  let deductionLeft = rules.exemptThreshold
  const deductions = {} as Record<RevenueLine, number>
  for (const line of [...REVENUE_LINES].sort((a, b) => rules.pit[b] - rules.pit[a])) {
    deductions[line] = Math.min(deductionLeft, revenue[line])
    deductionLeft -= deductions[line]
  }
  const lines: LineTax[] = REVENUE_LINES.map((line) => ({
    line,
    revenue: revenue[line],
    vatRate: rules.vat[line],
    vat: exempt ? 0 : percent(revenue[line], rules.vat[line]),
    pitRate: rules.pit[line],
    deduction: deductions[line],
    pit: exempt ? 0 : percent(revenue[line] - deductions[line], rules.pit[line]),
  }))
  const vat = lines.reduce((sum, line) => sum + line.vat, 0)

  const revenuePit = lines.reduce((sum, line) => sum + line.pit, 0)
  const income = Math.max(0, total - deductibleCosts)
  const incomeRate = total <= rules.incomeLowMax ? rules.incomeRateLow : total <= rules.incomeMidMax ? rules.incomeRateMid : rules.incomeRateHigh
  const incomePit = exempt ? 0 : percent(income, incomeRate)

  const methods = {
    revenue: { allowed: total <= rules.revenueMethodMax, pitBefore: revenuePit, pit: afterReduction(revenuePit), total: vat + afterReduction(revenuePit) },
    income: { allowed: true, pitBefore: incomePit, pit: afterReduction(incomePit), total: vat + afterReduction(incomePit) },
  }
  const cheapest: TaxMethod = methods.revenue.allowed && methods.revenue.total <= methods.income.total ? "revenue" : "income"
  return { total, exempt, reduced, lines, vat, income, incomeRate, deductibleCosts, methods, cheapest }
}

export type TaxResult = ReturnType<typeof computeTax>

export type Deadline = { date: string; label: string }

/** What to send and when for a tax year (up to 50 billion đồng of revenue: quarterly). */
export function taxDeadlines(year: number, exempt: boolean, method: TaxMethod): Deadline[] {
  if (exempt) return [{ date: `${year + 1}-01-31`, label: "Send the yearly revenue notice" }]
  return [
    { date: `${year}-04-30`, label: "Quarter 1 return and payment" },
    { date: `${year}-07-31`, label: "Quarter 2 return and payment" },
    { date: `${year}-10-31`, label: "Quarter 3 return and payment" },
    { date: `${year + 1}-01-31`, label: "Quarter 4 return and payment" },
    ...(method === "income" ? [{ date: `${year + 1}-03-31`, label: "Yearly income tax settlement" }] : []),
  ]
}

/** Ledgers of Circular 152/2025/TT-BTC that apply. */
export const LEDGERS = {
  s1a: { code: "S1a-HKD", title: "Sales ledger (no tax due)" },
  s2a: { code: "S2a-HKD", title: "Sales ledger (revenue method)" },
  s2b: { code: "S2b-HKD", title: "Sales ledger (income method)" },
  s2c: { code: "S2c-HKD", title: "Revenue and costs ledger" },
} as const
export type LedgerKey = keyof typeof LEDGERS
export const LEDGER_KEYS = Object.keys(LEDGERS) as LedgerKey[]

export function ledgersFor(exempt: boolean, method: TaxMethod): LedgerKey[] {
  if (exempt) return ["s1a"]
  return method === "revenue" ? ["s2a"] : ["s2b", "s2c"]
}

export type MonthPoint = { month: number; label: string; income: number; costs: number }

/** Money by month of `year`, from dated rows. */
export function byMonth(revenue: { date: string; amount: number }[], costs: { date: string; amount: number }[]): MonthPoint[] {
  const sumOf = (rows: { date: string; amount: number }[], month: number) =>
    rows.filter((row) => Number(row.date.slice(5, 7)) === month).reduce((sum, row) => sum + row.amount, 0)
  return Array.from({ length: 12 }, (_, i) => ({ month: i + 1, label: `T${i + 1}`, income: sumOf(revenue, i + 1), costs: sumOf(costs, i + 1) }))
}
