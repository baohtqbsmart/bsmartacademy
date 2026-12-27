import "server-only"

import { cache } from "react"
import QRCode from "qrcode"
import type { z } from "zod"

import { todayInAcademy } from "@/lib/dates"
import { BANKS } from "@/config/banks"
import type { extensionSchema, reportTransferSchema, tuitionSettingsSchema } from "@/features/tuition/schemas"
import type { InvoiceListRow } from "@/features/tuition/server/invoice-service"
import { transferContent, vietQrPayload } from "@/features/tuition/vietqr"
import { fromPostgrestError } from "@/lib/errors"
import { createClient } from "@/lib/supabase/server"
import type { DbClient } from "@/lib/supabase/types"

/** Overdue tuition of the signed-in student or parent's children (once per request). */
export const loadMyTuitionAlerts = cache(async () => {
  const { data, error } = await (await createClient()).rpc("my_tuition_alerts")
  if (error) throw fromPostgrestError(error)
  return data.map((row) => ({ ...row, overdue_amount: Number(row.overdue_amount) }))
})

export async function getTuitionSettings(db: DbClient) {
  const { data, error } = await db
    .from("tuition_settings")
    .select("pause_enabled, pause_after_months, pause_from, bank_bin, bank_name, bank_account, bank_holder")
    .maybeSingle()
  if (error) throw fromPostgrestError(error)
  return data
}

export type TuitionSettings = NonNullable<Awaited<ReturnType<typeof getTuitionSettings>>>

export async function saveTuitionSettings(db: DbClient, input: z.output<typeof tuitionSettingsSchema>) {
  const { error } = await db
    .from("tuition_settings")
    .update({
      pause_enabled: input.pauseEnabled,
      pause_after_months: input.pauseAfterMonths,
      pause_from: input.pauseFrom,
      bank_bin: input.bankBin || null,
      bank_name: BANKS.find((bank) => bank.bin === input.bankBin)?.name ?? null,
      bank_account: input.bankAccount || null,
      bank_holder: input.bankHolder,
    })
    .eq("id", true)
  if (error) throw fromPostgrestError(error)
}

export type PaymentRequest = {
  invoiceId: string
  invoiceNumber: string
  studentName: string
  description: string
  amount: number
  dueDate: string
  overdue: boolean
  /** Null until the academy enters its bank account. */
  transfer: { bankName: string; account: string; holder: string | null; content: string; qr: string } | null
}

/** What the "Pay" dialog shows for each unpaid invoice: account, content and QR code. */
export async function buildPaymentRequests(settings: TuitionSettings | null, invoices: InvoiceListRow[]) {
  return Promise.all(
    invoices
      .filter((invoice) => invoice.remaining > 0)
      .sort((a, b) => a.due_date.localeCompare(b.due_date))
      .map(async (invoice): Promise<PaymentRequest> => {
        let transfer: PaymentRequest["transfer"] = null
        if (settings?.bank_bin && settings.bank_account) {
          const content = transferContent(`${invoice.invoice_number} ${invoice.student_code ?? ""}`)
          const payload = vietQrPayload({ bin: settings.bank_bin, account: settings.bank_account, amount: invoice.remaining, content })
          transfer = {
            bankName: settings.bank_name ?? settings.bank_bin,
            account: settings.bank_account,
            holder: settings.bank_holder,
            content,
            qr: await QRCode.toDataURL(payload, { margin: 1, width: 480 }),
          }
        }
        return {
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoice_number,
          dueDate: invoice.due_date,
          overdue: invoice.due_date < todayInAcademy(),
          studentName: invoice.student_name ?? "",
          description: invoice.description,
          amount: invoice.remaining,
          transfer,
        }
      })
  )
}

export async function listClaims(db: DbClient, filters: { status?: "pending" } = {}) {
  let query = db
    .from("payment_claims")
    .select(
      "id, invoice_id, amount, transferred_on, reference, status, reject_reason, created_at, invoice:invoices(invoice_number, description), student:students(id, full_name, student_code)"
    )
    .order("created_at", { ascending: false })
    .limit(200)
  if (filters.status) query = query.eq("status", filters.status)
  const { data, error } = await query
  if (error) throw fromPostgrestError(error)
  return data.map((claim) => ({ ...claim, amount: Number(claim.amount) }))
}

export async function listDebtors(db: DbClient) {
  const { data, error } = await db.rpc("tuition_debtors")
  if (error) throw fromPostgrestError(error)
  return data.map((row) => ({ ...row, overdue_amount: Number(row.overdue_amount), overdue_invoices: Number(row.overdue_invoices) }))
}

export type Debtor = Awaited<ReturnType<typeof listDebtors>>[number]

export async function remindDebtors(db: DbClient, studentIds: string[]) {
  const { data, error } = await db.rpc("remind_tuition", { target_students: studentIds })
  if (error) throw fromPostgrestError(error)
  return data
}

export async function extendAccess(db: DbClient, input: z.output<typeof extensionSchema>) {
  const { error } = await db
    .from("tuition_extensions")
    .insert({ student_id: input.studentId, extended_until: input.extendedUntil, reason: input.reason })
  if (error) throw fromPostgrestError(error)
}

export async function reportTransfer(db: DbClient, input: z.output<typeof reportTransferSchema>) {
  const { error } = await db.rpc("report_transfer", {
    target_invoice: input.invoiceId,
    transfer_amount: input.amount,
    transfer_date: input.transferredOn,
    transfer_reference: input.reference ?? undefined,
  })
  if (error) throw fromPostgrestError(error)
}

export async function reviewTransfer(db: DbClient, claimId: string, decision: { accept: boolean; reason?: string }) {
  const { error } = await db.rpc("review_transfer", { target_claim: claimId, accept: decision.accept, reason: decision.reason })
  if (error) throw fromPostgrestError(error)
}
