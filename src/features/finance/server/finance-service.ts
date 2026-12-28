import "server-only"

import type { z } from "zod"

import type { businessProfileSchema, expenseSchema, taxSettingsSchema } from "@/features/finance/schemas"
import { computeTax, isDeductible, REVENUE_LINES, type RevenueLine, type TaxMethod, type TaxRules } from "@/features/finance/tax"
import { AppError, fromPostgrestError } from "@/lib/errors"
import type { DbClient } from "@/lib/supabase/types"

type Range = { from: string; to: string }
const PAGE = 1000

/** The API returns at most 1,000 rows per request; totals need every row. */
export async function allRows<T>(load: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: Parameters<typeof fromPostgrestError>[0] | null }>) {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await load(from, from + PAGE - 1)
    if (error) throw fromPostgrestError(error)
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return rows
  }
}

export async function listExpenses(db: DbClient, { from, to }: Range) {
  const rows = await allRows((start, end) =>
    db
      .from("expenses")
      .select("id, voucher_number, spent_on, category, description, payee, amount, method, document_number, status, recorded_by_name, void_reason, payout:teacher_payouts(id)")
      .gte("spent_on", from)
      .lte("spent_on", to)
      .order("spent_on", { ascending: false })
      .order("voucher_number", { ascending: false })
      .range(start, end)
  )
  return rows.map((row) => ({ ...row, amount: Number(row.amount) }))
}
export type ExpenseRow = Awaited<ReturnType<typeof listExpenses>>[number]

export async function createExpense(db: DbClient, input: z.output<typeof expenseSchema>) {
  const { error } = await db.from("expenses").insert({
    // Assigned by the database (trigger).
    voucher_number: "",
    spent_on: input.spentOn,
    category: input.category,
    description: input.description,
    payee: input.payee,
    amount: input.amount,
    method: input.method,
    document_number: input.documentNumber,
  })
  if (error) throw fromPostgrestError(error)
}

export async function voidExpense(db: DbClient, expenseId: string, reason: string) {
  const { error } = await db.rpc("void_expense", { target_expense: expenseId, reason })
  if (error) throw fromPostgrestError(error)
}

export type RevenueEntry = { entry_date: string; document: string; description: string; revenue_category: RevenueLine; amount: number; student_name: string | null }

/** Revenue lines of a period: when tuition falls due ("billed") or when money arrives ("collected"). */
export async function listRevenue(db: DbClient, basis: "billed" | "collected", { from, to }: Range): Promise<RevenueEntry[]> {
  const rows = await allRows((start, end) =>
    db
      .from("revenue_entries")
      .select("entry_date, document, description, revenue_category, amount, student_name")
      .eq("basis", basis)
      .gte("entry_date", from)
      .lte("entry_date", to)
      .order("entry_date")
      .order("document")
      .range(start, end)
  )
  return rows.map((row) => ({
    entry_date: row.entry_date!,
    document: row.document!,
    description: row.description!,
    revenue_category: row.revenue_category!,
    amount: Number(row.amount),
    student_name: row.student_name,
  }))
}

const SETTINGS = `year, exempt_threshold, revenue_method_max, vat_teaching, vat_goods, vat_other_service, pit_teaching, pit_goods, pit_other_service,
  income_low_max, income_mid_max, income_rate_low, income_rate_mid, income_rate_high, pit_reduction, pit_reduction_max, cashless_from,
  method, basis, legal_basis, updated_at` as const

/** The year's rules, or the latest earlier year's when it has none yet. */
export async function getTaxSettings(db: DbClient, year: number) {
  const { data, error } = await db.from("tax_settings").select(SETTINGS).lte("year", year).order("year", { ascending: false }).limit(1).maybeSingle()
  if (error) throw fromPostgrestError(error)
  if (!data) throw new AppError("NOT_FOUND", "There are no tax rules for this year.")
  const rules: TaxRules = {
    exemptThreshold: Number(data.exempt_threshold),
    revenueMethodMax: Number(data.revenue_method_max),
    vat: { teaching: Number(data.vat_teaching), goods: Number(data.vat_goods), other_service: Number(data.vat_other_service) },
    pit: { teaching: Number(data.pit_teaching), goods: Number(data.pit_goods), other_service: Number(data.pit_other_service) },
    incomeLowMax: Number(data.income_low_max),
    incomeMidMax: Number(data.income_mid_max),
    incomeRateLow: Number(data.income_rate_low),
    incomeRateMid: Number(data.income_rate_mid),
    incomeRateHigh: Number(data.income_rate_high),
    pitReduction: Number(data.pit_reduction),
    pitReductionMax: Number(data.pit_reduction_max),
    cashlessFrom: Number(data.cashless_from),
  }
  return {
    year,
    rulesYear: data.year,
    rules,
    method: data.method as TaxMethod,
    basis: data.basis as "billed" | "collected",
    legalBasis: data.legal_basis,
    updatedAt: data.updated_at,
  }
}
export type TaxSettings = Awaited<ReturnType<typeof getTaxSettings>>

export async function saveTaxSettings(db: DbClient, input: z.output<typeof taxSettingsSchema>) {
  const current = await getTaxSettings(db, input.year)
  const { error } = await db.from("tax_settings").upsert({
    year: input.year,
    method: input.method,
    basis: input.basis,
    exempt_threshold: input.exemptThreshold,
    revenue_method_max: input.revenueMethodMax,
    vat_teaching: input.vatTeaching,
    vat_goods: input.vatGoods,
    vat_other_service: input.vatOtherService,
    pit_teaching: input.pitTeaching,
    pit_goods: input.pitGoods,
    pit_other_service: input.pitOtherService,
    income_low_max: current.rules.incomeLowMax,
    income_mid_max: current.rules.incomeMidMax,
    income_rate_low: input.incomeRateLow,
    income_rate_mid: input.incomeRateMid,
    income_rate_high: input.incomeRateHigh,
    pit_reduction: input.pitReduction,
    pit_reduction_max: input.pitReductionMax,
    cashless_from: current.rules.cashlessFrom,
    legal_basis: input.legalBasis,
  })
  if (error) throw fromPostgrestError(error)
}

export async function getBusinessProfile(db: DbClient) {
  const { data, error } = await db.from("business_profile").select("business_name, owner_name, tax_code, address").maybeSingle()
  if (error) throw fromPostgrestError(error)
  return data ?? { business_name: null, owner_name: null, tax_code: null, address: null }
}
export type BusinessProfile = Awaited<ReturnType<typeof getBusinessProfile>>

export async function saveBusinessProfile(db: DbClient, input: z.output<typeof businessProfileSchema>) {
  const { error } = await db
    .from("business_profile")
    .update({ business_name: input.businessName, owner_name: input.ownerName, tax_code: input.taxCode, address: input.address })
    .eq("id", true)
  if (error) throw fromPostgrestError(error)
}

/** Revenue, costs and tax of one year. */
export async function loadTaxYear(db: DbClient, year: number) {
  const settings = await getTaxSettings(db, year)
  const range = { from: `${year}-01-01`, to: `${year}-12-31` }
  const [entries, expenses] = await Promise.all([listRevenue(db, settings.basis, range), listExpenses(db, range)])
  const costs = expenses.filter((e) => e.status === "completed")
  const deductible = costs.filter((e) => isDeductible(e, settings.rules))
  const sum = (rows: { amount: number }[]) => rows.reduce((total, row) => total + row.amount, 0)
  const revenue = Object.fromEntries(REVENUE_LINES.map((line) => [line, sum(entries.filter((e) => e.revenue_category === line))])) as Record<RevenueLine, number>
  return { settings, entries, costs, totalCosts: sum(costs), deductible, tax: computeTax(settings.rules, revenue, sum(deductible)) }
}
