import { beforeAll, describe, expect, it } from "vitest"

import { as, createTestDb, switchUser, userId, type Session, type TestDb } from "./harness"

const EMAILS = { admin: "admin@bsmart.test", hung: "gv.hung@bsmart.test", duc: "ph.duc@bsmart.test", chau: "hs.chau@bsmart.test" } as const
type Who = keyof typeof EMAILS
let db: TestDb
const ids = {} as Record<Who, string>
/** A teacher and month that received tuition in the seed. */
let teacher: string
let month: string
let collected: number

beforeAll(async () => {
  db = await createTestDb()
  for (const [who, email] of Object.entries(EMAILS)) ids[who as Who] = await userId(db, email)
  const row = (
    await db.query<{ teacher_id: string; month: string; total: string }>(
      "select teacher_id, month::text, sum(amount) as total from public.teacher_tuition_lines group by 1, 2 order by 3 desc limit 1"
    )
  ).rows[0]
  teacher = row.teacher_id
  month = row.month
  collected = Number(row.total)
})

const setRate = (tx: Session, percent = 75) => tx.query("insert into public.teacher_pay_rates (teacher_id, percent) values ($1, $2)", [teacher, percent])
const pay = async (tx: Session, kind: "advance" | "salary", amount: number) =>
  (await tx.query<{ id: string }>("select public.record_teacher_payout($1, $2, $3, $4, private.academy_today(), 'cash') as id", [teacher, month, kind, amount])).rows[0].id

describe("teacher pay", () => {
  it("counts every teaching payment once", async () => {
    const { rows } = await db.query<{ n: number; d: number }>("select count(*)::int as n, count(distinct payment_id)::int as d from public.teacher_tuition_lines")
    expect(rows[0].n).toBeGreaterThan(0)
    expect(rows[0].n).toBe(rows[0].d)
  })

  it("records an expense, keeps a snapshot and never pays more than what is left", async () => {
    await as(db, ids.admin, async (tx) => {
      await setRate(tx)
      const gross = Math.round(collected * 0.75)
      await pay(tx, "advance", 100_000)
      await tx.query("savepoint s")
      await expect(pay(tx, "salary", gross)).rejects.toThrow("more than what is left")
      await tx.query("rollback to savepoint s")
      const id = await pay(tx, "salary", gross - 100_000)
      const { rows } = await tx.query<{ gross: string; paid_before: string; n: number; amount: string; category: string; expense_id: string }>(
        `select o.gross, o.paid_before, jsonb_array_length(o.lines) as n, e.amount, e.category, e.id as expense_id
         from public.teacher_payouts o join public.expenses e on e.id = o.expense_id where o.id = $1`,
        [id]
      )
      expect(rows[0]).toMatchObject({ category: "salary" })
      expect([Number(rows[0].gross), Number(rows[0].paid_before), Number(rows[0].amount)]).toEqual([gross, 100_000, gross - 100_000])
      expect(rows[0].n).toBeGreaterThan(0)
      // Voiding the expense makes the money payable again.
      await tx.query("select public.void_expense($1, 'Nhập nhầm')", [rows[0].expense_id])
      await pay(tx, "salary", gross - 100_000)
    })
  })

  it("needs the teacher's share first", async () => {
    await expect(as(db, ids.admin, (tx) => pay(tx, "advance", 1000))).rejects.toThrow("Set the teacher's share first.")
  })

  it("is closed to everyone but finance staff, and vouchers cannot be edited", async () => {
    await as(db, ids.admin, async (tx) => {
      await setRate(tx)
      await pay(tx, "advance", 1000)
      for (const who of ["hung", "duc", "chau"] as const) {
        await switchUser(tx, ids[who])
        for (const table of ["teacher_pay_rates", "teacher_payouts"])
          expect([who, table, (await tx.query(`select 1 from public.${table}`)).rows.length]).toEqual([who, table, 0])
        expect((await tx.query("update public.teacher_pay_rates set percent = 100")).affectedRows).toBe(0)
      }
    })
    for (const who of ["hung", "duc", "chau"] as const) {
      await expect(as(db, ids[who], (tx) => setRate(tx))).rejects.toThrow(/row-level security/)
      await expect(as(db, ids[who], (tx) => pay(tx, "advance", 1000))).rejects.toThrow("do not have permission")
    }
    await expect(as(db, ids.admin, (tx) => tx.query("update public.teacher_payouts set gross = 1"))).rejects.toThrow(/permission denied/)
    await expect(as(db, ids.admin, (tx) => tx.query("select private.save_teacher_payout($1, $2, 'advance', 1, current_date, 'cash', null)", [teacher, month]))).rejects.toThrow(
      /permission denied/
    )
    for (const table of ["teacher_pay_rates", "teacher_payouts", "teacher_tuition_lines"])
      await expect(as(db, null, (tx) => tx.query(`select 1 from public.${table}`))).rejects.toThrow(/permission denied/)
  })

  it("shows families only their own payments", async () => {
    const names = await as(db, ids.duc, async (tx) => (await tx.query<{ student_name: string }>("select distinct student_name from public.teacher_tuition_lines")).rows.map((r) => r.student_name))
    expect(names.every((n) => n === "Hoàng Minh Châu")).toBe(true)
    expect(await as(db, ids.hung, async (tx) => (await tx.query("select 1 from public.teacher_tuition_lines")).rows.length)).toBe(0)
  })
})
