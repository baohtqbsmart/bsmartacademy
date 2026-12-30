import "server-only"

import type { z } from "zod"

import { toDiscountList } from "@/features/tuition/rates"
import type { issueMonthSchema, subjectDiscountSchema, tuitionRateSchema } from "@/features/tuition/schemas"
import { fromPostgrestError } from "@/lib/errors"
import type { DbClient } from "@/lib/supabase/types"

const number = (value: number | null) => (value === null ? null : Number(value))

/** Every active student and class of one month ("2027-01") with the fee and its invoice. */
export async function listMonthlyTuition(db: DbClient, month: string) {
  const { data, error } = await db.rpc("monthly_tuition", { target_month: `${month}-01` })
  if (error) throw fromPostgrestError(error)
  return data.map((row) => ({
    ...row,
    base: number(row.base),
    fee: number(row.fee),
    percent: Number(row.percent),
    invoiced: number(row.invoiced),
    paid: Number(row.paid ?? 0),
    previous_amount: number(row.previous_amount),
  }))
}

export type MonthlyLine = Awaited<ReturnType<typeof listMonthlyTuition>>[number]

/** Class fees, own fees and scholarships, newest first (finance staff only). */
export async function listTuitionRates(db: DbClient, filters: { studentId?: string } = {}) {
  let query = db
    .from("tuition_rates")
    .select("id, class_id, student_id, kind, amount, percent, from_month, reason, created_by_name, created_at, class:classes(code, name), student:students(full_name, student_code)")
    .order("from_month", { ascending: false })
    .order("created_at", { ascending: false })
  if (filters.studentId) query = query.eq("student_id", filters.studentId)
  const { data, error } = await query
  if (error) throw fromPostgrestError(error)
  return data.map((row) => ({ ...row, amount: number(row.amount), percent: number(row.percent) }))
}

export type TuitionRate = Awaited<ReturnType<typeof listTuitionRates>>[number]

export async function listRateClasses(db: DbClient) {
  const { data, error } = await db.from("classes").select("id, code, name").is("deleted_at", null).eq("status", "active").order("code")
  if (error) throw fromPostgrestError(error)
  return data
}

export async function setTuitionRate(db: DbClient, input: z.output<typeof tuitionRateSchema>) {
  const { data, error } = await db
    .rpc("set_tuition_rate", {
      target_class: input.classId,
      target_student: input.studentId,
      rate_kind: input.kind,
      new_amount: input.kind === "fee" ? input.amount : null,
      new_percent: input.kind === "scholarship" ? input.percent : null,
      start_month: `${input.fromMonth}-01`,
      rate_reason: input.reason,
      change_unpaid: input.changeUnpaid,
    })
    .single()
  if (error) throw fromPostgrestError(error)
  return data
}

export async function issueMonth(db: DbClient, input: z.output<typeof issueMonthSchema>) {
  const { data, error } = await db.rpc("issue_monthly_tuition", {
    target_month: `${input.month}-01`,
    due_on: input.dueOn,
    items: input.items.map((i) => ({ student_id: i.studentId, class_id: i.classId, fee: i.fee })),
  })
  if (error) throw fromPostgrestError(error)
  return data
}

export async function getSubjectDiscounts(db: DbClient) {
  const { data, error } = await db.from("tuition_settings").select("subject_discounts").maybeSingle()
  if (error) throw fromPostgrestError(error)
  return (data?.subject_discounts ?? []).map(Number)
}

export async function saveSubjectDiscounts(db: DbClient, input: z.output<typeof subjectDiscountSchema>) {
  const { error } = await db
    .from("tuition_settings")
    .update({ subject_discounts: toDiscountList({ 2: input.two, 3: input.three, 4: input.four, 5: input.five }) })
    .eq("id", true)
  if (error) throw fromPostgrestError(error)
}
