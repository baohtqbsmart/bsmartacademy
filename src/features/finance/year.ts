import { todayInAcademy } from "@/lib/dates"
import { firstParam, type RawSearchParams } from "@/lib/search-params"

/** Tax rules start in 2026, the first year without the lump-sum regime. */
export const FIRST_TAX_YEAR = 2026

export function parseFinanceYear(params: RawSearchParams) {
  const current = Math.max(FIRST_TAX_YEAR, Number(todayInAcademy().slice(0, 4)))
  const requested = Number(firstParam(params, "year"))
  return Number.isInteger(requested) && requested >= FIRST_TAX_YEAR && requested <= current + 1 ? requested : current
}

export function yearOptions() {
  const current = Math.max(FIRST_TAX_YEAR, Number(todayInAcademy().slice(0, 4)))
  return Array.from({ length: current + 1 - FIRST_TAX_YEAR + 1 }, (_, i) => String(current + 1 - i)).map((y) => ({ value: y, label: y }))
}

export function parseQuarter(params: RawSearchParams) {
  const quarter = Number(firstParam(params, "quarter"))
  return quarter >= 1 && quarter <= 4 && Number.isInteger(quarter) ? quarter : null
}
