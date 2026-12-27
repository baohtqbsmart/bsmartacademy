import { describe, expect, it } from "vitest"

import { byMonth, computeTax, isDeductible, ledgersFor, taxDeadlines, type TaxRules } from "@/features/finance/tax"

const M = 1_000_000
const rules: TaxRules = {
  exemptThreshold: 1000 * M,
  revenueMethodMax: 3000 * M,
  vat: { teaching: 0, goods: 1, other_service: 5 },
  pit: { teaching: 2, goods: 0.5, other_service: 2 },
  incomeLowMax: 3000 * M,
  incomeMidMax: 50_000 * M,
  incomeRateLow: 15,
  incomeRateMid: 17,
  incomeRateHigh: 20,
  pitReduction: 30,
  pitReductionMax: 10_000 * M,
  cashlessFrom: 5 * M,
}
const revenue = (teaching: number, goods = 0, other_service = 0) => ({ teaching: teaching * M, goods: goods * M, other_service: other_service * M })

describe("computeTax", () => {
  it("is zero up to and including the threshold", () => {
    const tax = computeTax(rules, revenue(900, 100), 0)
    expect(tax).toMatchObject({ exempt: true, vat: 0 })
    expect(tax.methods.revenue.total).toBe(0)
    expect(tax.methods.income.total).toBe(0)
  })

  it("revenue method: the rate applies to the part above the threshold, less 30%", () => {
    const tax = computeTax(rules, revenue(2000), 0)
    expect(tax.methods.revenue).toEqual({ allowed: true, pitBefore: 20 * M, pit: 14 * M, total: 14 * M })
  })

  it("sets the threshold against the highest rate first", () => {
    const tax = computeTax(rules, revenue(800, 600), 0)
    expect(tax.lines.map((l) => [l.line, l.deduction, l.pit])).toEqual([
      ["teaching", 800 * M, 0],
      ["goods", 200 * M, 2 * M],
      ["other_service", 0, 0],
    ])
    expect(tax.vat).toBe(6 * M)
  })

  it("income method: revenue less deductible costs, never below zero", () => {
    expect(computeTax(rules, revenue(2000), 1800 * M).methods.income).toMatchObject({ pitBefore: 30 * M, pit: 21 * M })
    expect(computeTax(rules, revenue(2000), 2500 * M).methods.income.pit).toBe(0)
  })

  it("recommends the cheaper method that is allowed", () => {
    expect(computeTax(rules, revenue(2000), 1800 * M).cheapest).toBe("revenue")
    expect(computeTax(rules, revenue(2000), 1950 * M).cheapest).toBe("income")
    const large = computeTax(rules, revenue(4000), 0)
    expect(large.methods.revenue.allowed).toBe(false)
    expect(large).toMatchObject({ cheapest: "income", incomeRate: 17 })
  })

  it("gives no reduction above its limit", () => {
    const tax = computeTax(rules, revenue(12_000), 2000 * M)
    expect(tax.reduced).toBe(false)
    expect(tax.methods.income.pit).toBe(1700 * M)
  })
})

it("costs need a document, and a transfer from 5 million up", () => {
  const cost = (amount: number, method: string, document_number: string | null) => isDeductible({ amount, method, document_number }, rules)
  expect(cost(4 * M, "cash", "HD1")).toBe(true)
  expect(cost(5 * M, "cash", "HD1")).toBe(false)
  expect(cost(5 * M, "bank_transfer", "HD1")).toBe(true)
  expect(cost(1 * M, "cash", " ")).toBe(false)
})

it("deadlines and ledgers follow the situation", () => {
  expect(taxDeadlines(2026, true, "revenue").map((d) => d.date)).toEqual(["2027-01-31"])
  expect(taxDeadlines(2026, false, "revenue")).toHaveLength(4)
  expect(taxDeadlines(2026, false, "income").at(-1)!.date).toBe("2027-03-31")
  expect(ledgersFor(true, "income")).toEqual(["s1a"])
  expect(ledgersFor(false, "income")).toEqual(["s2b", "s2c"])
})

it("sums by month", () => {
  const months = byMonth([{ date: "2026-03-05", amount: 5 }, { date: "2026-03-09", amount: 2 }], [{ date: "2026-12-31", amount: 4 }])
  expect(months[2]).toMatchObject({ label: "T3", income: 7, costs: 0 })
  expect(months[11].costs).toBe(4)
})
