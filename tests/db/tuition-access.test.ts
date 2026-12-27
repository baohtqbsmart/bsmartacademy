import { beforeAll, describe, expect, it } from "vitest"

import { LEARNING_PERMISSIONS } from "@/lib/auth/permissions"

import { as, createTestDb, switchUser, userId, type Session, type TestDb } from "./harness"

const EMAILS = {
  admin: "admin@bsmart.test",
  hung: "gv.hung@bsmart.test",
  lan: "ph.lan@bsmart.test", // HS001 + HS002
  duc: "ph.duc@bsmart.test", // HS003
  huy: "hs.huy@bsmart.test", // HS001
  chau: "hs.chau@bsmart.test", // HS003: nothing paid, oldest invoice 50 days overdue
} as const
type Who = keyof typeof EMAILS

let db: TestDb
const ids = {} as Record<Who, string>
let chau: string
let invoice: string

beforeAll(async () => {
  db = await createTestDb()
  for (const [who, email] of Object.entries(EMAILS)) ids[who as Who] = await userId(db, email)
  chau = (await db.query<{ id: string }>("select id from public.students where student_code = 'HS003'")).rows[0].id
  invoice = (await db.query<{ id: string }>("select id from public.invoices where student_id = $1 order by due_date limit 1", [chau])).rows[0].id
})

const count = async (tx: Session, sql: string, params: unknown[] = []) => (await tx.query(sql, params)).rows.length
const asOwner = async <T>(tx: Session, fn: () => Promise<T>) => {
  await tx.exec("set local role postgres")
  const result = await fn()
  await tx.exec("set local role authenticated")
  return result
}
/** Makes Châu's oldest unpaid invoice `days` old and lifts the introduction period. */
const age = (tx: Session, days: number) =>
  asOwner(tx, async () => {
    await tx.query("update public.tuition_settings set pause_from = private.academy_today() - 365")
    await tx.exec("alter table public.invoices disable trigger user")
    await tx.query("update public.invoices set issue_date = least(issue_date, private.academy_today() - $1::int), due_date = private.academy_today() - $1::int where id = $2", [days, invoice])
    await tx.exec("alter table public.invoices enable trigger user")
  })
const paused = async (tx: Session) => (await tx.query<{ paused: boolean }>("select paused from public.my_tuition_alerts()")).rows[0]?.paused
// Every table in which Châu has learning content, timetables or results.
const LEARNING_TABLES = [
  "classes",
  "class_schedule_slots",
  "timetable_entries",
  "online_sessions",
  "assignments",
  "assignment_questions",
  "submissions",
  "tests",
  "test_questions",
  "test_attempts",
  "lessons",
  "lesson_questions",
  "lesson_attempts",
  "vocabulary_words",
  "vocabulary_sets",
]

it("the app's list of learning permissions matches the database", async () => {
  const { rows } = await db.query<{ code: string }>("select code from public.permissions where private.is_learning_permission(code) order by code")
  expect(rows.map((r) => r.code)).toEqual([...LEARNING_PERMISSIONS].sort())
})

describe("learning pause", () => {
  it("is off while the debt is younger than two months, or during the introduction period", async () => {
    await as(db, ids.chau, async (tx) => {
      expect(await paused(tx)).toBe(false)
      expect(await count(tx, "select 1 from public.classes")).toBeGreaterThan(0)
      await age(tx, 58)
      expect(await paused(tx)).toBe(false)
      await age(tx, 70)
      expect(await paused(tx)).toBe(true)
      await asOwner(tx, () => tx.query("update public.tuition_settings set pause_from = private.academy_today() + 1"))
      expect(await paused(tx)).toBe(false)
    })
  })

  it("closes learning but not tuition, help and announcements", async () => {
    await as(db, ids.chau, async (tx) => {
      const visible = async () => {
        const tables: string[] = []
        for (const table of LEARNING_TABLES) if (await count(tx, `select 1 from public.${table}`)) tables.push(table)
        return tables
      }
      expect(await visible()).toEqual(LEARNING_TABLES)
      await age(tx, 70)
      expect(await visible()).toEqual([])
      const permissions = (await tx.query<{ permission_code: string }>("select permission_code from public.my_permissions()")).rows.map((r) => r.permission_code)
      expect(permissions.filter((p) => LEARNING_PERMISSIONS.has(p as never))).toEqual([])
      expect(permissions).toEqual(expect.arrayContaining(["tuition.read", "support.ask", "announcements.read"]))
      expect(await count(tx, "select 1 from public.invoice_balances")).toBeGreaterThan(0)
    })
  })

  it("refuses to hand in or start work while paused", async () => {
    await as(db, ids.chau, async (tx) => {
      const assignment = (await tx.query<{ id: string }>("select id from public.assignments limit 1")).rows[0].id
      await age(tx, 70)
      await expect(tx.query("select public.start_submission($1)", [assignment])).rejects.toThrow()
    })
  })

  it("does not touch other students, parents' access to other pages or staff", async () => {
    await as(db, ids.huy, async (tx) => {
      await age(tx, 70)
      expect(await count(tx, "select 1 from public.classes")).toBeGreaterThan(0)
      await switchUser(tx, ids.hung)
      expect(await count(tx, "select 1 from public.classes")).toBeGreaterThan(0)
      await switchUser(tx, ids.lan)
      expect(await count(tx, "select 1 from public.my_tuition_alerts() where student_id = $1", [chau])).toBe(0)
      await switchUser(tx, ids.duc)
      expect(await paused(tx)).toBe(true)
      expect(await count(tx, "select 1 from public.students")).toBe(1)
    })
  })

  it("ends as soon as the overdue invoice is paid", async () => {
    await as(db, ids.chau, async (tx) => {
      await age(tx, 70)
      expect(await paused(tx)).toBe(true)
      await switchUser(tx, ids.admin)
      const { remaining } = (await tx.query<{ remaining: string }>("select remaining from public.invoice_balances where id = $1", [invoice])).rows[0]
      await tx.query("select public.record_payment($1, $2, private.academy_today(), 'cash')", [invoice, remaining])
      await switchUser(tx, ids.chau)
      expect(await paused(tx)).not.toBe(true)
      expect(await count(tx, "select 1 from public.classes")).toBeGreaterThan(0)
    })
  })

  it("an extension keeps lessons open, given by finance staff only", async () => {
    await as(db, ids.admin, async (tx) => {
      await age(tx, 70)
      await tx.query("insert into public.tuition_extensions (student_id, extended_until, reason) values ($1, private.academy_today() + 10, 'Hẹn cuối tháng')", [chau])
      await switchUser(tx, ids.chau)
      expect(await paused(tx)).toBe(false)
      expect(await count(tx, "select 1 from public.tuition_extensions")).toBe(0)
      await expect(
        tx.query("insert into public.tuition_extensions (student_id, extended_until, reason) values ($1, private.academy_today() + 99, 'x')", [chau])
      ).rejects.toThrow(/row-level security/)
    })
  })

  it("can be switched off, by finance staff only", async () => {
    await as(db, ids.chau, async (tx) => {
      await age(tx, 70)
      expect((await tx.query("update public.tuition_settings set pause_enabled = false")).affectedRows).toBe(0)
      await switchUser(tx, ids.admin)
      await tx.query("update public.tuition_settings set pause_enabled = false")
      await switchUser(tx, ids.chau)
      expect(await paused(tx)).toBe(false)
    })
  })
})

describe("reported transfers", () => {
  const report = (tx: Session, amount = 100000) => tx.query<{ id: string }>("select public.report_transfer($1, $2, private.academy_today()) as id", [invoice, amount])

  it("hold the pause, reach finance staff, and become a payment when confirmed", async () => {
    await as(db, ids.duc, async (tx) => {
      await age(tx, 70)
      const claim = (await report(tx)).rows[0].id
      expect((await tx.query<{ paused: boolean }>("select paused from public.my_tuition_alerts()")).rows[0]?.paused).not.toBe(true)
      await switchUser(tx, ids.admin)
      expect(await count(tx, "select 1 from public.notifications where title like 'Transfer reported:%'")).toBe(1)
      await tx.query("select public.review_transfer($1, true)", [claim])
      const { paid } = (await tx.query<{ paid: string }>("select paid from public.invoice_balances where id = $1", [invoice])).rows[0]
      expect(Number(paid)).toBe(100000)
      await expect(tx.query("select public.review_transfer($1, true)", [claim])).rejects.toThrow("already been handled")
    })
  })

  it("only for one's own invoices, within the balance, once at a time", async () => {
    await expect(as(db, ids.lan, (tx) => report(tx))).rejects.toThrow("Invoice not found.")
    await expect(as(db, ids.hung, (tx) => report(tx))).rejects.toThrow("Invoice not found.")
    await expect(as(db, ids.duc, (tx) => report(tx, 999999999))).rejects.toThrow("must not exceed")
    await expect(as(db, ids.duc, async (tx) => (await report(tx), report(tx)))).rejects.toThrow("already been reported")
    expect(await as(db, ids.lan, (tx) => count(tx, "select 1 from public.payment_claims"))).toBe(0)
  })

  it("families cannot confirm them or write the table", async () => {
    await expect(
      as(db, ids.duc, async (tx) => {
        const claim = (await report(tx)).rows[0].id
        await tx.query("select public.review_transfer($1, true)", [claim])
      })
    ).rejects.toThrow("do not have permission")
    await expect(as(db, ids.duc, (tx) => tx.query("update public.payment_claims set status = 'confirmed'"))).rejects.toThrow(/permission denied/)
  })
})

describe("follow-up", () => {
  it("lists debtors and sends one reminder a day, for finance staff only", async () => {
    await as(db, ids.admin, async (tx) => {
      expect(await count(tx, "select 1 from public.tuition_debtors() where student_id = $1", [chau])).toBe(1)
      const send = async () => Number((await tx.query<{ n: number }>("select public.remind_tuition(array[$1]::uuid[]) as n", [chau])).rows[0].n)
      expect(await send()).toBe(2)
      expect(await send()).toBe(0)
      await switchUser(tx, ids.duc)
      expect(await count(tx, "select 1 from public.notifications where title like 'Tuition reminder:%'")).toBe(1)
    })
    for (const who of ["hung", "duc", "chau"] as const) {
      await expect(as(db, ids[who], (tx) => tx.query("select * from public.tuition_debtors()"))).rejects.toThrow("do not have permission")
      await expect(as(db, ids[who], (tx) => tx.query("select public.remind_tuition(array[$1]::uuid[])", [chau]))).rejects.toThrow("do not have permission")
    }
  })

  it("families read the bank details; teachers and visitors do not", async () => {
    const seen = (who: Who | null) => as(db, who && ids[who], (tx) => count(tx, "select 1 from public.tuition_settings"))
    expect(await seen("duc")).toBe(1)
    expect(await seen("hung")).toBe(0)
    await expect(seen(null)).rejects.toThrow(/permission denied/)
  })

  it("opening the app warns student and parent before and when learning pauses", async () => {
    await as(db, ids.chau, async (tx) => {
      await age(tx, 55)
      await tx.query("select public.sync_my_notifications()")
      expect(await count(tx, "select 1 from public.notifications where title like 'Learning will pause soon:%'")).toBe(1)
      await age(tx, 70)
      await tx.query("select public.sync_my_notifications()")
      expect(await count(tx, "select 1 from public.notifications where title like 'Learning paused:%'")).toBe(1)
    })
  })
})
