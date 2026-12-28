import { z } from "zod"

import { moneyField, optionalText, requiredText } from "@/lib/validation"

export const EXPENSE_CATEGORIES = ["salary", "services", "materials", "depreciation", "interest", "other"] as const
export const EXPENSE_METHODS = ["bank_transfer", "cash", "other"] as const

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date.")
const percent = z.coerce.number("Enter a percentage.").min(0, "Enter a percentage.").max(100, "A percentage cannot exceed 100.")
const limit = (label: string) => moneyField(label, { min: 0, max: 1_000_000_000_000 })

export const expenseSchema = z.object({
  spentOn: isoDate,
  category: z.enum(EXPENSE_CATEGORIES, "Choose a category."),
  description: requiredText(300, "Describe the expense."),
  payee: optionalText(150),
  amount: moneyField("Amount"),
  method: z.enum(EXPENSE_METHODS),
  documentNumber: optionalText(100),
})

export const teacherRateSchema = z.object({ teacherId: z.uuid(), percent })

export const teacherPayoutSchema = z.object({
  teacherId: z.uuid(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a month."),
  kind: z.enum(["advance", "salary"]),
  amount: moneyField("Amount"),
  paidOn: isoDate,
  method: z.enum(EXPENSE_METHODS),
  note: optionalText(300),
})

export const voidExpenseSchema = z.object({ expenseId: z.uuid(), reason: requiredText(300, "Give a reason.") })

export const businessProfileSchema = z.object({
  businessName: optionalText(200),
  ownerName: optionalText(120),
  taxCode: optionalText(14).refine((v) => v === null || /^[0-9-]{10,14}$/.test(v), "Enter a tax code of 10 to 14 digits."),
  address: optionalText(300),
})

export const taxSettingsSchema = z.object({
  year: z.coerce.number().int().min(2026).max(2100),
  method: z.enum(["revenue", "income"]),
  basis: z.enum(["billed", "collected"]),
  exemptThreshold: limit("Threshold"),
  revenueMethodMax: limit("Limit"),
  vatTeaching: percent,
  vatGoods: percent,
  vatOtherService: percent,
  pitTeaching: percent,
  pitGoods: percent,
  pitOtherService: percent,
  incomeRateLow: percent,
  incomeRateMid: percent,
  incomeRateHigh: percent,
  pitReduction: percent,
  pitReductionMax: limit("Limit"),
  legalBasis: z.string().trim().max(1000, "Use at most 1000 characters."),
})
export type TaxSettingsInput = z.input<typeof taxSettingsSchema>
