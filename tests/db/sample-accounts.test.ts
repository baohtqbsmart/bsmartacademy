import { beforeAll, describe, expect, it } from "vitest"

import { as, createTestDb, switchUser, userId, type Session, type TestDb } from "./harness"

let db: TestDb
let admin: string
let tables: string[]
const sample = {} as Record<"student" | "teacher" | "student_account" | "teacher_account" | "class" | "course", string>

/** Rows the signed-in user can read, table by table. */
async function visible(tx: Session) {
  const counts: Record<string, number> = {}
  for (const table of tables) {
    await tx.exec("savepoint s")
    try {
      counts[table] = (await tx.query<{ n: number }>(`select count(*)::int n from public.${table}`)).rows[0].n
    } catch {
      await tx.exec("rollback to savepoint s")
    }
  }
  return counts
}
let before: Record<string, number>

beforeAll(async () => {
  db = await createTestDb()
  admin = await userId(db, "admin@bsmart.test")
  tables = (await db.query<{ t: string }>("select relname t from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v') order by 1")).rows.map((r) => r.t)
  before = await as(db, admin, visible)
  // For real (not rolled back), so that every test sees them.
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: admin, role: "authenticated" })])
  const { rows } = await db.query<{ account_kind: string; login_name: string; initial_password: string }>("select * from public.issue_sample_accounts()")
  expect(rows.map((r) => r.login_name)).toEqual(["hocsinhmau@bsmart", "giaovienmau@bsmart"])
  expect(rows[0].initial_password).toMatch(/^[a-z]{5}\d{4}$/)
  await db.exec("select set_config('request.jwt.claims', '', false)")
  for (const { id, kind } of (await db.query<{ id: string; kind: keyof typeof sample }>("select * from public.sample_records")).rows) sample[kind] = id
})

describe("sample accounts", () => {
  it("every table that points to a person, class or course hides sample rows", async () => {
    const { rows } = await db.query<{ t: string }>(`
      select distinct c.conrelid::regclass::text t from pg_constraint c
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace
        and c.confrelid in ('students'::regclass, 'teachers'::regclass, 'classes'::regclass, 'courses'::regclass, 'profiles'::regclass)
        and not exists (select 1 from pg_policy p where p.polrelid = c.conrelid and p.polname = 'hide_sample_rows' and not p.polpermissive)`)
    expect(rows).toEqual([])
  })

  it("the student and the teacher see each other's class and nobody else's", async () => {
    for (const account of [sample.student_account, sample.teacher_account]) {
      await as(db, account, async (tx) => {
        expect((await tx.query("select code from public.classes")).rows).toEqual([{ code: "LOPMAU" }])
        expect((await tx.query("select student_code from public.students")).rows).toEqual([{ student_code: "HSMAU" }])
      })
    }
  })

  it("the teacher gives homework and takes attendance, the student sees it, and no figure of the academy moves", async () => {
    const hung = await userId(db, "gv.hung@bsmart.test")
    await as(db, sample.teacher_account, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        "insert into public.assignments (class_id, title, instructions, assignment_type, status, due_at) values ($1, 'Bài mẫu', 'Làm bài', 'homework', 'published', now() + interval '1 day') returning id",
        [sample.class]
      )
      await tx.query("insert into public.attendance_sessions (class_id, session_date) values ($1, private.academy_today())", [sample.class])
      await switchUser(tx, sample.student_account)
      expect((await tx.query("select id from public.assignments")).rows).toEqual(rows)
      await switchUser(tx, admin)
      const after = await visible(tx)
      // The accounts themselves stay visible in Users & roles, and their creation in the audit log.
      const { profiles, audit_log, ...rest } = after
      const { profiles: profilesBefore, audit_log: auditBefore, ...restBefore } = before
      expect(profiles).toBe(profilesBefore + 2)
      // Hidden: its actor is the admin but it concerns the sample; the entry is kept on purpose.
      expect(audit_log).toBe(auditBefore + 2)
      expect(rest).toEqual(restBefore)
      await switchUser(tx, hung)
      expect((await tx.query("select id from public.classes where id = $1", [sample.class])).rows).toEqual([])
    })
  })

  it("tuition and pay are refused, even from inside the database", async () => {
    await expect(db.query("insert into public.invoices (student_id, description, amount, issue_date, due_date) values ($1, 'x', 1000, current_date, current_date)", [sample.student])).rejects.toThrow(/Sample accounts/)
    await expect(db.query("insert into public.teacher_pay_rates (teacher_id, percent) values ($1, 50)", [sample.teacher])).rejects.toThrow(/Sample accounts/)
  })

  it("they cannot be mixed with real classes", async () => {
    const real = (await db.query<{ id: string }>("select id from public.classes where code = 'TOAN6-2026A'")).rows[0].id
    await expect(as(db, admin, (tx) => tx.query("insert into public.enrollments (student_id, class_id, enrolled_on) values ($1, $2, current_date)", [sample.student, real]))).rejects.toThrow(/row-level security/)
  })

  it("pressing the button again gives new passwords to the same two accounts", async () => {
    await as(db, admin, async (tx) => {
      expect((await tx.query("select * from public.issue_sample_accounts()")).rows).toHaveLength(2)
      expect((await tx.query("select * from public.sample_accounts()")).rows).toEqual([
        { account_kind: "student", login_name: "hocsinhmau@bsmart" },
        { account_kind: "teacher", login_name: "giaovienmau@bsmart" },
      ])
    })
    expect((await db.query("select 1 from public.sample_records")).rows).toHaveLength(6)
  })

  it("only account managers may use it, and nobody reads the list directly", async () => {
    for (const user of [sample.teacher_account, await userId(db, "gv.hung@bsmart.test"), await userId(db, "hs.huy@bsmart.test")]) {
      await expect(as(db, user, (tx) => tx.query("select * from public.issue_sample_accounts()"))).rejects.toThrow(/permission/)
      await expect(as(db, user, (tx) => tx.query("select * from public.sample_accounts()"))).rejects.toThrow(/permission/)
      await expect(as(db, user, (tx) => tx.query("select * from public.sample_records"))).rejects.toThrow(/permission denied/)
    }
  })
})
