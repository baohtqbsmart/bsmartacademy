import "server-only"

import { z } from "zod"

import type { teacherPayoutSchema, teacherRateSchema } from "@/features/finance/schemas"
import { payPreview } from "@/features/finance/teacher-pay"
import { fromPostgrestError } from "@/lib/errors"
import { allRows } from "@/lib/supabase/all-rows"
import type { DbClient } from "@/lib/supabase/types"

const PAYOUT = `id, teacher_id, month, kind, collected, percent, gross, paid_before, lines, note,
  teacher:teachers(full_name, teacher_code),
  expense:expenses!inner(id, voucher_number, spent_on, amount, method, status, recorded_by_name, void_reason, voided_at)` as const

const linesSchema = z.array(
  z.object({ receipt: z.string(), date: z.string(), student: z.string(), class: z.string(), description: z.string(), amount: z.coerce.number() })
)

type RawPayout = { collected: number; percent: number; gross: number; paid_before: number; month: string; expense: { amount: number } }
const toNumbers = <T extends RawPayout>(row: T) => ({
  ...row,
  month: row.month.slice(0, 7),
  collected: Number(row.collected),
  percent: Number(row.percent),
  gross: Number(row.gross),
  paid_before: Number(row.paid_before),
  expense: { ...row.expense, amount: Number(row.expense.amount) },
})

/** Teachers with their share, the year's tuition per class and the year's vouchers. Months are "YYYY-MM". */
export async function loadTeacherPay(db: DbClient, year: number) {
  const from = `${year}-01-01`
  const to = `${year}-12-01`
  const [teachers, classes, lines, payouts] = await Promise.all([
    db.from("teachers").select("id, full_name, status, deleted_at, rate:teacher_pay_rates(percent)").order("full_name"),
    db.from("class_members").select("teacher_id, class:classes(code, status, deleted_at)").eq("member_role", "lead_teacher"),
    allRows((start, end) => db.from("teacher_tuition_lines").select("teacher_id, month, amount").gte("month", from).lte("month", to).order("payment_id").range(start, end)),
    allRows((start, end) => db.from("teacher_payouts").select(PAYOUT).gte("month", from).lte("month", to).order("created_at", { ascending: false }).order("id").range(start, end)),
  ])
  if (teachers.error) throw fromPostgrestError(teachers.error)
  if (classes.error) throw fromPostgrestError(classes.error)
  const tuition = lines.map((l) => ({ teacherId: l.teacher_id, month: l.month.slice(0, 7), amount: Number(l.amount) }))
  const vouchers = payouts.map(toNumbers)
  // Former teachers stay listed while the year holds money for them.
  const involved = new Set([...tuition.map((l) => l.teacherId), ...vouchers.map((v) => v.teacher_id)])
  return {
    teachers: teachers.data
      .filter((t) => (!t.deleted_at && t.status === "active") || involved.has(t.id))
      .map((t) => ({
        id: t.id,
        name: t.full_name,
        percent: t.rate ? Number(t.rate.percent) : null,
        classes: classes.data
          .filter((c) => c.teacher_id === t.id && c.class && !c.class.deleted_at && c.class.status === "active")
          .map((c) => c.class!.code)
          .sort(),
      })),
    tuition,
    vouchers,
    paid: vouchers
      .filter((v) => v.expense.status === "completed")
      .map((v) => ({ teacherId: v.teacher_id, month: v.month, kind: v.kind, amount: v.expense.amount })),
  }
}

export async function getTeacherVoucher(db: DbClient, id: string) {
  const { data, error } = await db.from("teacher_payouts").select(PAYOUT).eq("id", id).maybeSingle()
  if (error) throw fromPostgrestError(error)
  return data ? { ...toNumbers(data), lines: linesSchema.parse(data.lines) } : null
}
export type TeacherVoucher = NonNullable<Awaited<ReturnType<typeof getTeacherVoucher>>>

export async function saveTeacherRate(db: DbClient, input: z.output<typeof teacherRateSchema>) {
  const { error } = await db.from("teacher_pay_rates").upsert({ teacher_id: input.teacherId, percent: input.percent })
  if (error) throw fromPostgrestError(error)
}

export async function recordTeacherPayout(db: DbClient, input: z.output<typeof teacherPayoutSchema>) {
  const { error } = await db.rpc("record_teacher_payout", {
    target_teacher: input.teacherId,
    target_month: `${input.month}-01`,
    payout_kind: input.kind,
    payout_amount: input.amount,
    payout_date: input.paidOn,
    payout_method: input.method,
    payout_note: input.note,
  })
  if (error) throw fromPostgrestError(error)
}

/** The classes and tuition behind one teacher's month ("YYYY-MM"), before it is paid. Needs tuition.read for everyone. */
export async function loadPayPreview(db: DbClient, teacherId: string, month: string) {
  const first = `${month}-01`
  const next = Number(month.slice(5)) === 12 ? `${Number(month.slice(0, 4)) + 1}-01-01` : `${month.slice(0, 5)}${String(Number(month.slice(5)) + 1).padStart(2, "0")}-01`
  const [led, tuition, lines, payments, debts] = await Promise.all([
    db.from("class_members").select("class:classes(id, code, name, course_id, status, deleted_at)").eq("member_role", "lead_teacher").eq("teacher_id", teacherId),
    db.rpc("monthly_tuition", { target_month: first }),
    allRows((start, end) => db.from("teacher_tuition_lines").select("*").eq("teacher_id", teacherId).eq("month", first).order("paid_on").order("payment_id").range(start, end)),
    // The view names the student; the id tells two students with one name apart.
    allRows((start, end) => db.from("payments").select("id, student_id").gte("paid_on", first).lt("paid_on", next).order("id").range(start, end)),
    allRows((start, end) =>
      db
        .from("invoice_balances")
        .select("id, student_id, student_tuition_id, remaining")
        .eq("invoice_status", "open")
        .gt("remaining", 0)
        .lt("due_date", next)
        .not("student_tuition_id", "is", null)
        .order("id")
        .range(start, end)
    ),
  ])
  if (led.error) throw fromPostgrestError(led.error)
  if (tuition.error) throw fromPostgrestError(tuition.error)
  const classes = led.data.flatMap((m) => (m.class && !m.class.deleted_at && m.class.status === "active" ? [m.class] : []))
  const codes = new Set(classes.map((c) => c.code))
  const students = tuition.data
    .filter((r) => codes.has(r.class_code))
    .map((r) => ({
      studentId: r.student_id,
      student: r.student_name,
      classCode: r.class_code,
      fee: r.fee === null ? null : Number(r.fee),
      invoiced: r.invoiced === null ? null : Number(r.invoiced),
      paid: r.paid === null ? null : Number(r.paid),
    }))

  // An invoice belongs to a course; the student's class of that course is the one it is owed for.
  const involved = new Set(students.map((s) => s.studentId))
  const open = debts.filter((d) => involved.has(d.student_id))
  const courseOf = new Map<string, string | null>()
  const tuitionIds = [...new Set(open.map((d) => d.student_tuition_id!))]
  for (let i = 0; i < tuitionIds.length; i += 100) {
    const { data, error } = await db.from("student_tuitions").select("id, plan:tuition_plans(course_id)").in("id", tuitionIds.slice(i, i + 100))
    if (error) throw fromPostgrestError(error)
    for (const row of data) courseOf.set(row.id, row.plan?.course_id ?? null)
  }
  const owed = open.flatMap((d) => {
    const course = courseOf.get(d.student_tuition_id!)
    const taken = students.find((s) => s.studentId === d.student_id && classes.some((c) => c.code === s.classCode && c.course_id === course))
    return taken ? [{ studentId: d.student_id, classCode: taken.classCode, amount: Number(d.remaining) }] : []
  })
  const payer = new Map(payments.map((p) => [p.id, p.student_id]))
  return payPreview(
    classes,
    students,
    lines.map((l) => ({
      studentId: payer.get(l.payment_id) ?? l.student_name,
      student: l.student_name,
      classCode: l.class_code,
      receipt: l.receipt_number,
      date: l.paid_on,
      description: l.description,
      amount: Number(l.amount),
    })),
    owed
  )
}
