import type { ExpenseRow, loadTaxYear } from "@/features/finance/server/finance-service"
import { LEDGERS, REVENUE_LINES, type LedgerKey, type RevenueLine } from "@/features/finance/tax"

/**
 * Ledgers in the layout of Circular 152/2025/TT-BTC. The printed page and the
 * CSV file are built from the same rows. These are Vietnamese accounting
 * documents, so their wording is not translated.
 */
export type LedgerLine = { document: string; date: string | null; text: string; amount: number | null; kind: "entry" | "group" | "total" }

export const LEDGER_TITLES: Record<LedgerKey, string> = {
  s1a: "Sổ doanh thu bán hàng hóa, dịch vụ",
  s2a: "Sổ doanh thu bán hàng hóa, dịch vụ",
  s2b: "Sổ doanh thu bán hàng hóa, dịch vụ",
  s2c: "Sổ chi tiết doanh thu, chi phí",
}

const LINE_NAMES: Record<RevenueLine, string> = { teaching: "Dịch vụ dạy học", goods: "Bán hàng hóa (sách, tài liệu)", other_service: "Dịch vụ khác" }

const COSTS: { key: ExpenseRow["category"]; name: string }[] = [
  { key: "materials", name: "a) Chi phí nguyên liệu, vật liệu, hàng hóa" },
  { key: "salary", name: "b) Chi phí tiền lương, tiền công" },
  { key: "depreciation", name: "c) Chi phí khấu hao tài sản cố định" },
  { key: "services", name: "d) Chi phí dịch vụ mua ngoài" },
  { key: "interest", name: "đ) Chi phí trả lãi tiền vay" },
  { key: "other", name: "e) Chi phí khác" },
]

type YearData = Awaited<ReturnType<typeof loadTaxYear>>

/** Quarter 1-4, or null for the whole year. Tax rows appear on the yearly ledger only: the threshold is a yearly one. */
export function buildLedger(key: LedgerKey, data: YearData, quarter: number | null): LedgerLine[] {
  const inPeriod = (date: string) => quarter === null || Math.ceil(Number(date.slice(5, 7)) / 3) === quarter
  const entries = data.entries.filter((e) => inPeriod(e.entry_date))
  const sum = (rows: { amount: number }[]) => rows.reduce((total, row) => total + row.amount, 0)
  const { tax } = data
  const toLine = (e: YearData["entries"][number]): LedgerLine => ({
    document: e.document,
    date: e.entry_date,
    text: e.student_name ? `${e.description} – ${e.student_name}` : e.description,
    amount: e.amount,
    kind: "entry",
  })
  const row = (kind: LedgerLine["kind"], text: string, amount: number | null): LedgerLine => ({ document: "", date: null, text, amount, kind })

  if (key === "s1a") return [...entries.map(toLine), row("total", "Tổng cộng", sum(entries))]

  if (key === "s2a" || key === "s2b") {
    const used = REVENUE_LINES.filter((line) => entries.some((e) => e.revenue_category === line))
    const lines = used.flatMap((line, index) => {
      const own = entries.filter((e) => e.revenue_category === line)
      const result = tax.lines.find((l) => l.line === line)!
      return [
        row("group", `${index + 1}. ${LINE_NAMES[line]}`, null),
        ...own.map(toLine),
        row("total", `Cộng ${LINE_NAMES[line].toLowerCase()}`, sum(own)),
        ...(quarter === null
          ? [
              row("entry", `Thuế GTGT (${String(result.vatRate).replace(".", ",")}%)`, result.vat),
              ...(key === "s2a" ? [row("entry", `Thuế TNCN trước khi giảm (${String(result.pitRate).replace(".", ",")}%)`, result.pit)] : []),
            ]
          : []),
      ]
    })
    const totals = [row("total", "Tổng doanh thu", sum(entries))]
    if (quarter === null) {
      totals.push(row("total", "Tổng số thuế GTGT phải nộp", tax.vat))
      if (key === "s2a") totals.push(row("total", "Tổng số thuế TNCN phải nộp", tax.methods.revenue.pit))
    }
    return [...lines, ...totals]
  }

  const costs = [...data.deductible].filter((e) => inPeriod(e.spent_on)).sort((a, b) => a.spent_on.localeCompare(b.spent_on))
  const groups = COSTS.flatMap(({ key: category, name }) => {
    const own = costs.filter((e) => e.category === category)
    return [
      row("group", name, sum(own)),
      ...own.map((e): LedgerLine => ({
        document: e.document_number ?? e.voucher_number,
        date: e.spent_on,
        text: e.payee ? `${e.description} – ${e.payee}` : e.description,
        amount: e.amount,
        kind: "entry",
      })),
    ]
  })
  return [
    row("total", "1. Doanh thu bán hàng hóa, dịch vụ", sum(entries)),
    row("total", "2. Các khoản chi phí hợp lý", sum(costs)),
    ...groups,
    row("total", "3. Chênh lệch (1 − 2)", sum(entries) - sum(costs)),
    ...(quarter === null ? [row("total", "4. Tổng số thuế TNCN phải nộp", tax.methods.income.pit)] : []),
  ]
}

export function ledgerFileName(key: LedgerKey, year: number, quarter: number | null) {
  return `${LEDGERS[key].code}-${year}${quarter ? `-Q${quarter}` : ""}.csv`
}
