import { beforeAll, describe, expect, it } from "vitest"

import { as, createTestDb, userId, type Session, type TestDb } from "./harness"

let db: TestDb
const ids: Record<string, string> = {}
let toan: string
let huy: string
let chau: string

const MONTH = "2027-03-01"

beforeAll(async () => {
  db = await createTestDb()
  for (const [who, email] of [["admin", "admin@bsmart.test"], ["hung", "gv.hung@bsmart.test"], ["huy", "hs.huy@bsmart.test"], ["lan", "ph.lan@bsmart.test"]]) ids[who] = await userId(db, email)
  const one = async (sql: string) => (await db.query<{ id: string }>(sql)).rows[0].id
  toan = await one("select id from public.classes where code = 'TOAN6-2026A'")
  huy = await one("select id from public.students where student_code = 'HS001'")
  chau = await one("select id from public.students where student_code = 'HS003'")
})

type Line = { student_id: string; class_id: string; fee: string | null; percent: string; kind: string; invoiced: string | null; has_plan: boolean }
const lines = async (tx: Session, month = MONTH) => (await tx.query<Line>("select * from public.monthly_tuition($1)", [month])).rows
const line = async (tx: Session, student: string, month = MONTH) => (await lines(tx, month)).find((l) => l.student_id === student && l.class_id === toan)!
const rate = async (tx: Session, r: { cls?: string | null; student?: string | null; kind?: string; amount?: number; percent?: number; from?: string; unpaid?: boolean }) =>
  (await tx.query("select * from public.set_tuition_rate($1, $2, $3, $4, $5, $6, 'lý do', $7)", [
    r.cls ?? null, r.student ?? null, r.kind ?? "fee", r.amount ?? null, r.percent ?? null, r.from ?? MONTH, r.unpaid ?? false,
  ])).rows[0]
const issue = (tx: Session, items: object[], due = "2027-03-10", month = MONTH) =>
  tx.query<{ n: number }>("select public.issue_monthly_tuition($1, $2, $3) as n", [month, due, JSON.stringify(items)])
const asOwner = async (tx: Session, sql: string, params: unknown[] = []) => {
  await tx.exec("reset role")
  const result = await tx.query(sql, params)
  await tx.exec("set local role authenticated")
  return result
}
/** Installments of the seed must not stand in the way. */
const clear = (tx: Session) => asOwner(tx, "update public.invoices set status = 'void', voided_at = now(), void_reason = 'test' where due_date >= '2027-03-01'")

describe("the monthly fee", () => {
  it("comes from the plan, then the class, then the student", async () => {
    await as(db, ids.admin, async (tx) => {
      expect(Number((await line(tx, huy)).fee)).toBe(1_400_000)
      await rate(tx, { cls: toan, amount: 1_500_000 })
      await rate(tx, { cls: toan, student: huy, amount: 900_000 })
      expect(Number((await line(tx, huy)).fee)).toBe(900_000)
      expect(Number((await line(tx, chau)).fee)).toBe(1_500_000)
      // Not before the month it starts in, and back to the class fee later.
      expect(Number((await line(tx, huy, "2027-02-01")).fee)).toBe(1_400_000)
      await rate(tx, { student: huy, kind: "standard", from: "2027-05-01" })
      expect(Number((await line(tx, huy, "2027-04-01")).fee)).toBe(900_000)
      expect(Number((await line(tx, huy, "2027-05-01")).fee)).toBe(1_500_000)
    })
  })

  it("takes off the discount for several subjects once, never on top of a scholarship", async () => {
    await as(db, ids.admin, async (tx) => {
      const subjects = async (n: number) => asOwner(tx, `update public.tuition_settings set subject_discounts = array_append(array_fill(0::numeric, array[$1::int - 1]), 10)`, [n])
      const count = (await tx.query<{ subjects: number }>("select subjects from public.monthly_tuition($1) where student_id = $2 limit 1", [MONTH, huy])).rows[0].subjects
      await subjects(count + 1)
      expect(Number((await line(tx, huy)).fee)).toBe(1_400_000)
      await subjects(count)
      expect(Number((await line(tx, huy)).fee)).toBe(1_260_000)
      await rate(tx, { student: huy, kind: "scholarship", percent: 50 })
      expect(Number((await line(tx, huy)).fee)).toBe(700_000)
      await rate(tx, { student: huy, kind: "scholarship", percent: 100 })
      expect(await line(tx, huy)).toMatchObject({ fee: "0", kind: "scholarship" })
    })
    await expect(as(db, ids.admin, (tx) => tx.query("update public.tuition_settings set subject_discounts = '{0,120}'"))).rejects.toThrow(/check/)
  })
})

describe("making the month's invoices", () => {
  it("bills each student once and links the invoice to the class's teacher", async () => {
    await as(db, ids.admin, async (tx) => {
      await clear(tx)
      const items = [huy, chau].map((student_id) => ({ student_id, class_id: toan, fee: 1_400_000 }))
      expect((await issue(tx, items)).rows[0].n).toBe(2)
      expect(Number((await line(tx, huy)).invoiced)).toBe(1_400_000)
      const made = (await tx.query("select description, student_tuition_id is not null as linked, revenue_category from public.invoices where due_date = '2027-03-10' and status = 'open'")).rows
      expect(made).toEqual(Array(2).fill({ description: "Học phí lớp TOAN6-2026A – tháng 3/2027", linked: true, revenue_category: "teaching" }))
      await expect(issue(tx, items)).rejects.toThrow(/list has changed/)
    })
  })

  it("refuses a fee that has changed, a full scholarship and a due date in another month", async () => {
    const attempt = (fee: number, due?: string, prepare?: (tx: Session) => Promise<unknown>) =>
      as(db, ids.admin, async (tx) => {
        await clear(tx)
        await prepare?.(tx)
        await issue(tx, [{ student_id: huy, class_id: toan, fee }], due)
      })
    await expect(attempt(1_000_000)).rejects.toThrow(/list has changed/)
    await expect(attempt(0, undefined, (tx) => rate(tx, { student: huy, kind: "scholarship", percent: 100 }))).rejects.toThrow(/list has changed/)
    await expect(attempt(1_400_000, "2027-04-10")).rejects.toThrow(/due date/)
  })
})

describe("changing invoices already made", () => {
  it("replaces unpaid ones from that month on, keeps paid ones, and a full scholarship leaves no debt", async () => {
    await as(db, ids.admin, async (tx) => {
      const before = (await tx.query<{ paid: string; remaining: string }>("select sum(paid) as paid, sum(remaining) as remaining from public.invoice_balances where student_id = $1", [huy])).rows[0]
      const open = (await tx.query<{ n: number }>("select count(*)::int as n from public.invoice_balances where student_id = $1 and remaining = amount and invoice_status = 'open'", [huy])).rows[0].n
      expect(open).toBeGreaterThan(0)
      const half = await rate(tx, { student: huy, kind: "scholarship", percent: 50, from: "2026-01-01", unpaid: true })
      expect(half).toMatchObject({ changed: open, removed: 0 })
      const after = (await tx.query<{ paid: string; remaining: string }>("select sum(paid) as paid, sum(remaining) as remaining from public.invoice_balances where student_id = $1", [huy])).rows[0]
      expect(after.paid).toBe(before.paid)
      expect(Number(after.remaining)).toBe(open * 700_000)
      expect(await rate(tx, { student: huy, kind: "scholarship", percent: 100, from: "2026-01-01", unpaid: true })).toMatchObject({ changed: 0, removed: open })
      expect((await tx.query("select 1 from public.tuition_debtors() where student_id = $1", [huy])).rows).toEqual([])
      expect((await tx.query("select 1 from public.invoice_balances where student_id = $1 and remaining > 0", [huy])).rows).toEqual([])
    })
  })

  it("a class fee changes that class only", async () => {
    await as(db, ids.admin, async (tx) => {
      const others = async () => (await tx.query("select id, amount from public.invoices where student_id not in ($1, $2) and status = 'open' order by id", [huy, chau])).rows
      const before = await others()
      const result = (await rate(tx, { cls: toan, amount: 1_000_000, from: "2026-01-01", unpaid: true })) as { changed: number }
      expect(result.changed).toBeGreaterThan(1)
      expect(await others()).toEqual(before)
    })
  })
})

describe("access", () => {
  it("staff with tuition rights only; nobody writes the table directly", async () => {
    for (const who of ["hung", "huy", "lan"]) {
      await expect(as(db, ids[who], (tx) => lines(tx))).rejects.toThrow(/permission/)
      await expect(as(db, ids[who], (tx) => rate(tx, { student: huy, kind: "scholarship", percent: 100 }))).rejects.toThrow(/permission/)
      await expect(as(db, ids[who], (tx) => issue(tx, []))).rejects.toThrow(/permission/)
    }
    await as(db, ids.admin, async (tx) => {
      await rate(tx, { student: huy, kind: "scholarship", percent: 100 })
      expect((await tx.query("select kind from public.tuition_rates")).rows).toEqual([{ kind: "scholarship" }])
      await tx.exec(`select set_config('request.jwt.claims', '{"sub":"${ids.lan}","role":"authenticated"}', true)`)
      expect((await tx.query("select 1 from public.tuition_rates")).rows).toEqual([])
    })
    await expect(as(db, ids.admin, (tx) => tx.query("insert into public.tuition_rates (student_id, kind, from_month) values ($1, 'standard', $2)", [huy, MONTH]))).rejects.toThrow(/permission denied/)
  })

  it("the sample accounts stay out of it", async () => {
    await as(db, ids.admin, async (tx) => {
      await asOwner(tx, "update public.profiles set role_code = 'super_admin' where id = $1", [ids.admin])
      const before = await lines(tx)
      await tx.query("select * from public.issue_sample_accounts()")
      expect(await lines(tx)).toEqual(before)
    })
  })
})
