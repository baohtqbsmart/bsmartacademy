import { beforeAll, describe, expect, it } from "vitest"

import { as, createTestDb, switchUser, userId, type Session, type TestDb } from "./harness"

const EMAILS = { admin: "admin@bsmart.test", hung: "gv.hung@bsmart.test", duc: "ph.duc@bsmart.test", chau: "hs.chau@bsmart.test" } as const
type Who = keyof typeof EMAILS
let db: TestDb
const ids = {} as Record<Who, string>

beforeAll(async () => {
  db = await createTestDb()
  for (const [who, email] of Object.entries(EMAILS)) ids[who as Who] = await userId(db, email)
})

const count = async (tx: Session, sql: string) => (await tx.query(sql)).rows.length
const addExpense = (tx: Session, spentOn = "private.academy_today()") =>
  tx.query<{ id: string; voucher_number: string }>(
    `insert into public.expenses (voucher_number, spent_on, category, description, amount, method)
     values ('FAKE', ${spentOn}, 'salary', 'Lương tháng', 5000000, 'bank_transfer') returning id, voucher_number`
  )

describe("expenses", () => {
  it("get a voucher number, cannot be edited or deleted, and are voided once with a reason", async () => {
    const expense = await as(db, ids.admin, async (tx) => {
      const row = (await addExpense(tx)).rows[0]
      await tx.query("savepoint s")
      await expect(tx.query("select public.void_expense($1, ' ')", [row.id])).rejects.toThrow("Give a reason.")
      await tx.query("rollback to savepoint s")
      await tx.query("select public.void_expense($1, 'Nhập nhầm')", [row.id])
      expect(await count(tx, "select 1 from public.expenses where status = 'voided' and void_reason = 'Nhập nhầm'")).toBe(1)
      expect(await count(tx, "select 1 from public.audit_log where action = 'expense.voided'")).toBe(1)
      await expect(tx.query("select public.void_expense($1, 'Lần nữa')", [row.id])).rejects.toThrow("already voided")
      return row
    })
    expect(expense.voucher_number).toMatch(/^PC\d{4}-\d{5}$/)
    await expect(as(db, ids.admin, async (tx) => (await addExpense(tx), tx.query("update public.expenses set amount = 1")))).rejects.toThrow(/permission denied/)
    await expect(as(db, ids.admin, async (tx) => (await addExpense(tx), tx.query("delete from public.expenses")))).rejects.toThrow(/permission denied/)
    await expect(as(db, ids.admin, (tx) => addExpense(tx, "private.academy_today() + 1"))).rejects.toThrow("cannot be in the future")
  })
})

describe("who can see and change finance data", () => {
  it("only administrators", async () => {
    await as(db, ids.admin, async (tx) => {
      await addExpense(tx)
      expect(await count(tx, "select 1 from public.tax_settings")).toBeGreaterThanOrEqual(2)
      expect((await tx.query("update public.business_profile set tax_code = '0312345678'")).affectedRows).toBe(1)
      expect((await tx.query("update public.tax_settings set pit_teaching = 1 where year = 2026")).affectedRows).toBe(1)
      for (const who of ["hung", "duc", "chau"] as const) {
        await switchUser(tx, ids[who])
        for (const table of ["expenses", "tax_settings", "business_profile"]) expect([who, table, await count(tx, `select 1 from public.${table}`)]).toEqual([who, table, 0])
        expect((await tx.query("update public.tax_settings set pit_teaching = 0")).affectedRows).toBe(0)
      }
    })
    for (const who of ["hung", "duc", "chau"] as const) {
      await expect(as(db, ids[who], (tx) => addExpense(tx))).rejects.toThrow(/row-level security/)
      await expect(as(db, ids[who], (tx) => tx.query("select public.void_expense(gen_random_uuid(), 'x')"))).rejects.toThrow("do not have permission")
    }
    for (const table of ["expenses", "tax_settings", "business_profile", "revenue_entries"])
      await expect(as(db, null, (tx) => tx.query(`select 1 from public.${table}`))).rejects.toThrow(/permission denied/)
  })
})

describe("revenue entries", () => {
  it("add up to open invoices (billed) and completed payments (collected)", async () => {
    await as(db, ids.admin, async (tx) => {
      const sum = async (sql: string) => Number((await tx.query<{ total: string }>(sql)).rows[0].total)
      expect(await sum("select sum(amount) as total from public.revenue_entries where basis = 'billed'")).toBe(await sum("select sum(amount) as total from public.invoices where status = 'open'"))
      expect(await sum("select sum(amount) as total from public.revenue_entries where basis = 'collected'")).toBe(await sum("select sum(amount) as total from public.payments where status = 'completed'"))
    })
  })

  it("follow the caller's own invoice access", async () => {
    const names = await as(db, ids.duc, async (tx) => (await tx.query<{ student_name: string }>("select distinct student_name from public.revenue_entries")).rows.map((r) => r.student_name))
    expect(names).toEqual(["Hoàng Minh Châu"])
    expect(await as(db, ids.hung, (tx) => count(tx, "select 1 from public.revenue_entries"))).toBe(0)
  })
})
