"use server"

import { refresh } from "next/cache"
import { redirect } from "next/navigation"

import { invoicePath } from "@/config/routes"
import {
  acceptTransferSchema,
  assignTuitionSchema,
  cancelTuitionSchema,
  discountRuleSchema,
  extensionSchema,
  invoiceSchema,
  issueMonthSchema,
  outsidePaymentSchema,
  planIdSchema,
  planSchema,
  recordPaymentSchema,
  rejectTransferSchema,
  remindSchema,
  reportTransferSchema,
  subjectDiscountSchema,
  tuitionRateSchema,
  tuitionSettingsSchema,
  voidInvoiceSchema,
  voidPaymentSchema,
} from "@/features/tuition/schemas"
import {
  extendAccess,
  remindDebtors,
  reportTransfer,
  reviewTransfer,
  saveTuitionSettings,
} from "@/features/tuition/server/followup-service"
import { createInvoice, voidInvoice } from "@/features/tuition/server/invoice-service"
import { recordOutsidePayment, voidPayment } from "@/features/tuition/server/payment-service"
import { issueMonth, saveSubjectDiscounts, setTuitionRate } from "@/features/tuition/server/rate-service"
import {
  assignTuition,
  cancelTuition,
  saveDiscountRule,
  savePlan,
  setPlanArchived,
} from "@/features/tuition/server/tuition-service"
import { runAction } from "@/lib/action"
import { requirePermission } from "@/lib/auth/session"
import { getPaymentProvider } from "@/lib/payments"
import { createClient } from "@/lib/supabase/server"

// Every action re-checks its permission; the database checks again and
// enforces balances, immutability and who recorded what.

export async function savePlanAction(input: unknown) {
  return runAction(planSchema, input, async (data) => {
    await requirePermission("tuition.write")
    await savePlan(await createClient(), data)
    refresh()
  })
}

export async function archivePlanAction(input: unknown) {
  return runAction(planIdSchema, input, async ({ planId }) => {
    await requirePermission("tuition.write")
    await setPlanArchived(await createClient(), planId, true)
    refresh()
  })
}

export async function restorePlanAction(input: unknown) {
  return runAction(planIdSchema, input, async ({ planId }) => {
    await requirePermission("tuition.write")
    await setPlanArchived(await createClient(), planId, false)
    refresh()
  })
}

export async function saveDiscountRuleAction(input: unknown) {
  return runAction(discountRuleSchema, input, async (data) => {
    await requirePermission("tuition.write")
    await saveDiscountRule(await createClient(), data)
    refresh()
  })
}

export async function assignTuitionAction(input: unknown) {
  return runAction(assignTuitionSchema, input, async (data) => {
    await requirePermission("tuition.write")
    await assignTuition(await createClient(), data)
    refresh()
  })
}

export async function cancelTuitionAction(input: unknown) {
  return runAction(cancelTuitionSchema, input, async ({ tuitionId, reason }) => {
    await requirePermission("tuition.write")
    await cancelTuition(await createClient(), tuitionId, reason)
    refresh()
  })
}

export async function createInvoiceAction(input: unknown) {
  return runAction(invoiceSchema, input, async (data) => {
    await requirePermission("tuition.write")
    const id = await createInvoice(await createClient(), data)
    redirect(invoicePath(id))
  })
}

export async function voidInvoiceAction(input: unknown) {
  return runAction(voidInvoiceSchema, input, async ({ invoiceId, reason }) => {
    await requirePermission("tuition.write")
    await voidInvoice(await createClient(), invoiceId, reason)
    refresh()
  })
}

export async function recordPaymentAction(input: unknown) {
  return runAction(recordPaymentSchema, input, async (data) => {
    await requirePermission("payments.write")
    // Staff-recorded payments go through the manual provider; a gateway would
    // confirm through its webhook instead (see lib/payments/types.ts).
    const paymentId = await getPaymentProvider("manual").record(await createClient(), data)
    refresh()
    return paymentId
  })
}

/** Tuition paid outside the website. The database checks tuition.write too when it has to make the invoice. */
export async function recordOutsidePaymentAction(input: unknown) {
  return runAction(outsidePaymentSchema, input, async (data) => {
    await requirePermission("payments.write")
    const receipts = await recordOutsidePayment(await createClient(), data)
    refresh()
    return receipts.length
  })
}

export async function voidPaymentAction(input: unknown) {
  return runAction(voidPaymentSchema, input, async ({ paymentId, reason }) => {
    await requirePermission("payments.write")
    await voidPayment(await createClient(), paymentId, reason)
    refresh()
  })
}

// ---- Monthly fees --------------------------------------------------------------

/** A class fee, a student's own fee or a scholarship. Returns what happened to unpaid invoices. */
export async function setTuitionRateAction(input: unknown) {
  return runAction(tuitionRateSchema, input, async (data) => {
    await requirePermission("tuition.write")
    const result = await setTuitionRate(await createClient(), data)
    refresh()
    return result
  })
}

export async function saveSubjectDiscountsAction(input: unknown) {
  return runAction(subjectDiscountSchema, input, async (data) => {
    await requirePermission("tuition.write")
    await saveSubjectDiscounts(await createClient(), data)
    refresh()
  })
}

export async function issueMonthAction(input: unknown) {
  return runAction(issueMonthSchema, input, async (data) => {
    await requirePermission("tuition.write")
    const made = await issueMonth(await createClient(), data)
    refresh()
    return made
  })
}

// ---- Follow-up -----------------------------------------------------------------

/** Families: "I have transferred the money". The database checks whose invoice it is. */
export async function reportTransferAction(input: unknown) {
  return runAction(reportTransferSchema, input, async (data) => {
    await requirePermission("tuition.read")
    await reportTransfer(await createClient(), data)
    refresh()
  })
}

export async function acceptTransferAction(input: unknown) {
  return runAction(acceptTransferSchema, input, async ({ claimId }) => {
    await requirePermission("payments.write")
    await reviewTransfer(await createClient(), claimId, { accept: true })
    refresh()
  })
}

export async function rejectTransferAction(input: unknown) {
  return runAction(rejectTransferSchema, input, async ({ claimId, reason }) => {
    await requirePermission("payments.write")
    await reviewTransfer(await createClient(), claimId, { accept: false, reason })
    refresh()
  })
}

export async function remindDebtorsAction(input: unknown) {
  return runAction(remindSchema, input, async ({ studentIds }) => {
    await requirePermission("tuition.write")
    const sent = await remindDebtors(await createClient(), studentIds)
    refresh()
    return sent
  })
}

export async function extendAccessAction(input: unknown) {
  return runAction(extensionSchema, input, async (data) => {
    await requirePermission("tuition.write")
    await extendAccess(await createClient(), data)
    refresh()
  })
}

export async function saveTuitionSettingsAction(input: unknown) {
  return runAction(tuitionSettingsSchema, input, async (data) => {
    await requirePermission("tuition.write")
    await saveTuitionSettings(await createClient(), data)
    refresh()
  })
}
