import { beforeAll, describe, expect, it } from "vitest"

import { as, createTestDb, userId, type Session, type TestDb } from "./harness"

const EMAILS = { admin: "admin@bsmart.test", hung: "gv.hung@bsmart.test", huy: "hs.huy@bsmart.test", duc: "ph.duc@bsmart.test" } as const
let db: TestDb
const ids = {} as Record<keyof typeof EMAILS, string>
const student: Record<string, string> = {}

beforeAll(async () => {
  db = await createTestDb()
  for (const [who, email] of Object.entries(EMAILS)) ids[who as keyof typeof EMAILS] = await userId(db, email)
  for (const row of (await db.query<{ id: string; student_code: string }>("select id, student_code from public.students")).rows) student[row.student_code] = row.id
})

type Row = { student_id: string; login_name: string; initial_password: string }
const issue = async (tx: Session, codes: string[]) =>
  (await tx.query<Row>("select * from public.issue_student_passwords($1)", [codes.map((code) => student[code])])).rows

/** Reads auth tables as the owner, inside the same transaction. */
async function account(tx: Session, login: string, password: string) {
  await tx.exec("reset role")
  const { rows } = await tx.query<{ id: string; ok: boolean; role_code: string; must: boolean; identities: number; sessions: number }>(
    `select u.id, u.encrypted_password = extensions.crypt($2, u.encrypted_password) as ok, p.role_code, p.must_change_password as must,
       (select count(*)::int from auth.identities i where i.user_id = u.id) as identities,
       (select count(*)::int from auth.sessions s where s.user_id = u.id) as sessions
     from auth.users u join public.profiles p on p.id = u.id where u.email = $1`,
    [login, password]
  )
  return rows[0]
}

describe("student accounts", () => {
  it("creates an account that must change its password", async () => {
    await as(db, ids.admin, async (tx) => {
      const [row] = await issue(tx, ["HS002"])
      expect(row).toMatchObject({ student_id: student.HS002, login_name: "anhnn@bsmart" })
      expect(row.initial_password).toMatch(/^[a-z]{5}[2-9]{4}$/)
      const created = await account(tx, row.login_name, row.initial_password)
      expect(created).toMatchObject({ ok: true, role_code: "student", must: true, identities: 1 })
      const linked = await tx.query<{ profile_id: string }>("select profile_id from public.students where id = $1", [student.HS002])
      expect(linked.rows[0].profile_id).toBe(created.id)
      const log = await tx.query<{ text: string }>("select a::text as text from public.audit_log a where action = 'user.account_created'")
      expect(log.rows).toHaveLength(1)
      expect(log.rows[0].text).not.toContain(row.initial_password)
    })
  })

  it("gives people with the same initials different login names", async () => {
    await db.query("update public.students set full_name = 'Nguyễn Nam Anh' where student_code = 'HS005'")
    await as(db, ids.admin, async (tx) => {
      expect((await issue(tx, ["HS002", "HS005"])).map((row) => row.login_name)).toEqual(["anhnn@bsmart", "anhnn2@bsmart"])
    })
  })

  it("resets an existing student account and ends its sessions", async () => {
    await db.query("insert into auth.sessions (user_id) values ($1)", [ids.huy])
    await as(db, ids.admin, async (tx) => {
      const [row] = await issue(tx, ["HS001"])
      expect(row.login_name).toBe(EMAILS.huy)
      expect(await account(tx, row.login_name, row.initial_password)).toMatchObject({ id: ids.huy, ok: true, must: true, sessions: 0 })
    })
  })

  it("skips students who left and never resets another role", async () => {
    await as(db, ids.admin, async (tx) => {
      await expect(issue(tx, ["HS006"])).rejects.toThrow("Only current students")
    })
    await db.query("update public.students set status = 'withdrawn' where id = $1", [student.HS005])
    await as(db, ids.admin, async (tx) => {
      await expect(issue(tx, ["HS005"])).rejects.toThrow("Only current students")
    })
    await db.query("update public.students set profile_id = $1 where id = $2", [ids.duc, student.HS002])
    await as(db, ids.admin, async (tx) => {
      await expect(issue(tx, ["HS002"])).rejects.toThrow("another role")
    })
  })

  it("is refused to teachers, students, parents and visitors", async () => {
    for (const who of [ids.hung, ids.huy, ids.duc, null]) {
      await as(db, who, async (tx) => {
        await expect(issue(tx, ["HS001"])).rejects.toThrow(/permission/i)
      })
    }
  })
})
