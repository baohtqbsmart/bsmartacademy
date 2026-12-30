import { formatVnd } from "@/lib/money"

export const RATE_KINDS = ["scholarship", "fee", "standard"] as const
export type RateKind = (typeof RATE_KINDS)[number]

/** Subject counts that can have a discount of their own; the last one also covers more subjects. */
export const DISCOUNT_SUBJECTS = [2, 3, 4, 5] as const

export const monthKey = (iso: string) => iso.slice(0, 7)
/** "2027-01" -> "1/2027" */
export const monthLabel = (month: string) => `${Number(month.slice(5, 7))}/${month.slice(0, 4)}`

export function addMonths(month: string, count: number) {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + count
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`
}

/** Fees are prepared for the coming month in the last days of a month. */
export function billingMonth(today: string) {
  return Number(today.slice(8, 10)) >= 25 ? addMonths(monthKey(today), 1) : monthKey(today)
}

/** Stored per number of subjects (first value: one subject); trailing zeros say nothing. */
export function toDiscountList(percents: Record<number, number>) {
  const list = Array.from({ length: 5 }, (_, i) => percents[i + 1] ?? 0)
  while (list.length > 0 && list[list.length - 1] === 0) list.pop()
  return list
}

type T = (key: string, values?: Record<string, string | number>) => string

export function rateText(t: T, rate: { kind: string; amount: number | null; percent: number | null }) {
  if (rate.kind === "fee") return t("{amount} a month", { amount: formatVnd(rate.amount) })
  if (rate.kind === "scholarship") return Number(rate.percent) === 100 ? t("Full scholarship") : t("Scholarship {percent}%", { percent: Number(rate.percent) })
  return t("Class fee")
}
