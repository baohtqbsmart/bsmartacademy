"use server"

import { refresh } from "next/cache"

import { businessProfileSchema, expenseSchema, taxSettingsSchema, voidExpenseSchema } from "@/features/finance/schemas"
import { createExpense, saveBusinessProfile, saveTaxSettings, voidExpense } from "@/features/finance/server/finance-service"
import { runAction } from "@/lib/action"
import { requirePermission } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"

export async function createExpenseAction(input: unknown) {
  return runAction(expenseSchema, input, async (data) => {
    await requirePermission("finance.write")
    await createExpense(await createClient(), data)
    refresh()
  })
}

export async function voidExpenseAction(input: unknown) {
  return runAction(voidExpenseSchema, input, async ({ expenseId, reason }) => {
    await requirePermission("finance.write")
    await voidExpense(await createClient(), expenseId, reason)
    refresh()
  })
}

export async function saveBusinessProfileAction(input: unknown) {
  return runAction(businessProfileSchema, input, async (data) => {
    await requirePermission("finance.write")
    await saveBusinessProfile(await createClient(), data)
    refresh()
  })
}

export async function saveTaxSettingsAction(input: unknown) {
  return runAction(taxSettingsSchema, input, async (data) => {
    await requirePermission("finance.write")
    await saveTaxSettings(await createClient(), data)
    refresh()
  })
}
