"use server"

import { refresh } from "next/cache"

import { businessProfileSchema, expenseSchema, taxSettingsSchema, teacherPayoutSchema, teacherRateSchema, voidExpenseSchema } from "@/features/finance/schemas"
import { createExpense, saveBusinessProfile, saveTaxSettings, voidExpense } from "@/features/finance/server/finance-service"
import { recordTeacherPayout, saveTeacherRate } from "@/features/finance/server/teacher-pay-service"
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

export async function saveTeacherRateAction(input: unknown) {
  return runAction(teacherRateSchema, input, async (data) => {
    await requirePermission("finance.write")
    await saveTeacherRate(await createClient(), data)
    refresh()
  })
}

export async function recordTeacherPayoutAction(input: unknown) {
  return runAction(teacherPayoutSchema, input, async (data) => {
    await requirePermission("finance.write")
    await recordTeacherPayout(await createClient(), data)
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
