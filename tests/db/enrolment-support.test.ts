import { beforeAll, describe, expect, it } from "vitest"

import { as, column, createTestDb, switchUser, userId, type Session, type TestDb } from "./harness"

const EMAILS = {
  admin: "admin@bsmart.test",
  hung: "gv.hung@bsmart.test",
  lan: "ph.lan@bsmart.test",
  duc: "ph.duc@bsmart.test",
  huy: "hs.huy@bsmart.test", // TOAN6-2026A
  chau: "hs.chau@bsmart.test",
} as const
type Who = keyof typeof EMAILS
let db: TestDb
const ids = {} as Record<Who, string>
let toan: string
let fly: string
let member: string

beforeAll(async () => {
  db = await createTestDb()
  for (const [who, email] of Object.entries(EMAILS)) ids[who as Who] = await userId(db, email)
  const classId = async (code: string) => (await db.query<{ id: string }>("select id from public.classes where code = $1", [code])).rows[0].id
  toan = await classId("TOAN6-2026A")
  fly = await classId("FLY-2026A")
  // Someone who signed up on the website.
  member = (await db.query<{ id: string }>("insert into auth.users (id, email) values (gen_random_uuid(), 'me.moi@example.test') returning id")).rows[0].id
})

const count = async (tx: Session, sql: string, params: unknown[] = []) => (await tx.query(sql, params)).rows.length
type Registration = { name?: string; birth?: string | null; parent?: string | null; phone?: string; email?: string | null; consent?: boolean }
const register = (tx: Session, { name = "Bé Na", birth = "2015-05-05", parent = "Mẹ Na", phone = "0901 234 567", email = "me.moi@example.test", consent = true }: Registration = {}) =>
  tx.query("select public.submit_registration($1, $2, null, $3, $4, $5, null, 'Muốn học buổi tối', $6)", [name, birth, parent, phone, email, consent])
const become = async (tx: Session, user: string) => {
  await tx.exec("set local role authenticated")
  await switchUser(tx, user)
}
const newest = async (tx: Session) => (await tx.query<{ id: string }>("select id from public.registrations order by created_at desc limit 1")).rows[0].id

describe("registrations", () => {
  it("visitors can send one but read nothing", async () => {
    await as(db, null, async (tx) => {
      await register(tx)
      await become(tx, ids.admin)
      expect(await column(tx, "select student_name from public.registrations")).toEqual(["Bé Na"])
      expect(await count(tx, "select 1 from public.notifications where title = 'New registration: Bé Na'")).toBe(1)
    })
    await expect(as(db, null, (tx) => tx.query("select 1 from public.registrations"))).rejects.toThrow(/permission denied/)
    await expect(as(db, null, (tx) => tx.query("insert into public.registrations (student_name, phone) values ('x', '0900000000')"))).rejects.toThrow(/permission denied/)
  })

  it("only administrators see them", async () => {
    await as(db, null, async (tx) => {
      await register(tx)
      for (const who of ["hung", "lan", "huy"] as const) {
        await become(tx, ids[who])
        expect(await count(tx, "select 1 from public.registrations")).toBe(0)
      }
    })
    for (const who of ["hung", "lan", "huy"] as const) {
      await expect(as(db, ids[who], (tx) => tx.query("select public.approve_registration(gen_random_uuid())"))).rejects.toThrow("do not have permission")
      await expect(as(db, ids[who], (tx) => tx.query("select public.set_registration_status(gen_random_uuid(), 'rejected')"))).rejects.toThrow("do not have permission")
    }
  })

  it("need consent, a guardian under 16, and stop after three a day per phone", async () => {
    await expect(as(db, null, (tx) => register(tx, { consent: false }))).rejects.toThrow("Please agree")
    await expect(as(db, null, (tx) => register(tx, { parent: null }))).rejects.toThrow("parent or guardian")
    await expect(as(db, null, (tx) => register(tx, { phone: "abc" }))).rejects.toThrow()
    await as(db, null, (tx) => register(tx, { parent: null, birth: "1990-01-01" }))
    await expect(
      as(db, null, async (tx) => {
        for (let i = 0; i < 4; i++) await register(tx)
      })
    ).rejects.toThrow("already have your registration")
  })

  it("approval creates student and parent, enrols, and opens the parent's account", async () => {
    await as(db, null, async (tx) => {
      await register(tx)
      await become(tx, ids.admin)
      const id = await newest(tx)
      const student = (await tx.query<{ s: string }>("select public.approve_registration($1, $2, 'parent') as s", [id, toan])).rows[0].s
      expect(await count(tx, "select 1 from public.enrollments where student_id = $1 and class_id = $2 and status = 'active'", [student, toan])).toBe(1)
      await tx.query("savepoint s")
      await expect(tx.query("select public.approve_registration($1)", [id])).rejects.toThrow("already approved")
      await tx.query("rollback to savepoint s")
      // The mother now sees her child, and only her child.
      await switchUser(tx, member)
      expect(await column(tx, "select full_name from public.students")).toEqual(["Bé Na"])
      expect(await column(tx, "select role_code from public.profiles")).toEqual(["parent"])
      expect(await column(tx, "select id from public.classes")).toEqual([toan])
    })
  })

  it("a second child reuses the parent record", async () => {
    await as(db, null, async (tx) => {
      await register(tx)
      await register(tx, { name: "Bé Nô" })
      await become(tx, ids.admin)
      for (const { id } of (await tx.query<{ id: string }>("select id from public.registrations")).rows) await tx.query("select public.approve_registration($1)", [id])
      expect(await count(tx, "select 1 from public.parents where full_name = 'Mẹ Na'")).toBe(1)
      expect(await count(tx, "select 1 from public.student_parents sp join public.parents p on p.id = sp.parent_id where p.full_name = 'Mẹ Na'")).toBe(2)
    })
  })
})

describe("linking accounts", () => {
  const khang = "(select id from public.students where student_code = 'HS005')"

  it("refuses staff accounts, accounts in use and people who have one", async () => {
    const link = (email: string, student: string) => as(db, ids.admin, (tx) => tx.query(`select public.link_person_account($1, ${student})`, [email]))
    await expect(link("gv.hung@bsmart.test", khang)).rejects.toThrow("another role")
    await expect(link("nobody@example.test", khang)).rejects.toThrow("No account uses this e-mail")
    await expect(link("hs.huy@bsmart.test", khang)).rejects.toThrow("already linked")
    await expect(link("me.moi@example.test", "(select id from public.students where student_code = 'HS001')")).rejects.toThrow("already has a sign-in account")
  })

  it("is for user administrators only", async () => {
    for (const who of ["hung", "lan", "huy"] as const)
      await expect(as(db, ids[who], (tx) => tx.query("select public.link_person_account('me.moi@example.test', gen_random_uuid())"))).rejects.toThrow("do not have permission")
    await expect(as(db, ids.admin, (tx) => tx.query("select private.link_account('me.moi@example.test', gen_random_uuid(), null)"))).rejects.toThrow(/permission denied/)
  })
})

describe("help requests", () => {
  const open = async (tx: Session) => (await tx.query<{ id: string }>("select public.open_support('tuition', 'Hỏi học phí', 'Cho em hỏi') as id")).rows[0].id

  it("are seen by the person who asked and by staff, nobody else", async () => {
    await as(db, ids.duc, async (tx) => {
      const id = await open(tx)
      expect(await count(tx, "select 1 from public.support_messages")).toBe(1)
      for (const who of ["lan", "chau", "hung"] as const) {
        await switchUser(tx, ids[who])
        expect(await count(tx, "select 1 from public.support_requests")).toBe(0)
        expect(await count(tx, "select 1 from public.support_messages")).toBe(0)
        await tx.query("savepoint s")
        await expect(tx.query("select public.reply_support($1, 'chen vào')", [id])).rejects.toThrow("Help request not found.")
        await tx.query("rollback to savepoint s")
        await expect(tx.query("select public.close_support($1)", [id])).rejects.toThrow("Help request not found.")
        await tx.query("rollback to savepoint s")
      }
      await switchUser(tx, ids.admin)
      await tx.query("select public.reply_support($1, 'Chào anh')", [id])
      await switchUser(tx, ids.duc)
      expect(await column(tx, "select status from public.support_requests")).toEqual(["answered"])
      expect(await column(tx, "select from_staff from public.support_messages")).toEqual(["false", "true"])
      expect(await count(tx, "select 1 from public.notifications where title like 'Help answered:%'")).toBe(1)
      await tx.query("select public.close_support($1)", [id])
      await tx.query("select public.reply_support($1, 'Còn một ý')", [id])
      expect(await column(tx, "select status from public.support_requests")).toEqual(["open"])
    })
  })

  it("website members can ask; visitors cannot; nobody writes the tables", async () => {
    expect(await as(db, member, open)).toBeTruthy()
    await expect(as(db, null, open)).rejects.toThrow(/permission denied/)
    await expect(as(db, ids.duc, (tx) => tx.query("insert into public.support_messages (request_id, body, from_staff) values (gen_random_uuid(), 'x', true)"))).rejects.toThrow(/permission denied/)
  })

  it("instant answers stop at ten an hour", async () => {
    await expect(
      as(db, ids.duc, async (tx) => {
        for (let i = 0; i < 10; i++) await tx.query("select public.begin_support_answer()")
        expect(await count(tx, "select 1 from public.support_ai_usage")).toBe(10)
        await tx.query("select public.begin_support_answer()")
      })
    ).rejects.toThrow("asked many questions")
  })
})

describe("questions and achievements on the website", () => {
  it("visitors see published ones; only the right staff edit them", async () => {
    await as(db, ids.admin, async (tx) => {
      await tx.query("insert into public.faqs (question, answer, is_published) values ('Nháp?', 'Chưa xong', false)")
      await tx.query("insert into public.achievements (value, label, is_published) values ('98%', 'Đỗ', true), ('0', 'Nháp', false)")
      expect(await count(tx, "select 1 from public.achievements")).toBe(2)
      await switchUser(tx, ids.lan)
      expect(await column(tx, "select value from public.achievements")).toEqual(["98%"])
      expect(await count(tx, "select 1 from public.faqs where not is_published")).toBe(0)
      expect((await tx.query("update public.faqs set answer = 'x'")).affectedRows).toBe(0)
      expect((await tx.query("delete from public.achievements")).affectedRows).toBe(0)
      await tx.exec("set local role anon")
      expect(await column(tx, "select value from public.achievements")).toEqual(["98%"])
      expect(await count(tx, "select 1 from public.faqs where not is_published")).toBe(0)
    })
    for (const who of ["hung", "lan", "huy"] as const) {
      await expect(as(db, ids[who], (tx) => tx.query("insert into public.faqs (question, answer) values ('a', 'b')"))).rejects.toThrow(/row-level security/)
      await expect(as(db, ids[who], (tx) => tx.query("insert into public.achievements (value, label) values ('a', 'b')"))).rejects.toThrow(/row-level security/)
    }
  })
})

describe("class ratings", () => {
  const rate = (tx: Session, classId: string, stars = 5) => tx.query("select public.rate_class($1, $2, 'Vui')", [classId, stars])

  it("students rate their own classes; one rating each, which can change", async () => {
    await as(db, ids.huy, async (tx) => {
      await rate(tx, toan)
      await rate(tx, toan, 4)
      expect(await column(tx, "select rating from public.class_reviews")).toEqual(["4"])
      for (const who of ["chau", "hung", "lan"] as const) {
        await switchUser(tx, ids[who])
        expect(await count(tx, "select 1 from public.class_reviews")).toBe(0)
      }
      await switchUser(tx, ids.admin)
      expect(await count(tx, "select 1 from public.class_reviews")).toBe(1)
    })
  })

  it("not other classes, other roles or odd values", async () => {
    await expect(as(db, ids.huy, (tx) => rate(tx, fly))).rejects.toThrow("classes you attend")
    await expect(as(db, ids.hung, (tx) => rate(tx, toan))).rejects.toThrow("classes you attend")
    await expect(as(db, ids.huy, (tx) => rate(tx, toan, 6))).rejects.toThrow("1 to 5 stars")
    await expect(as(db, ids.huy, (tx) => tx.query("update public.class_reviews set rating = 5"))).rejects.toThrow(/permission denied/)
  })
})

describe("teachers on the website", () => {
  const listed = "select id, public_bio, public_photo_path, show_on_website from public.teachers"

  it("administrators can load the website list; private notes stay closed", async () => {
    expect(await as(db, ids.admin, (tx) => count(tx, listed))).toBeGreaterThan(0)
    await expect(as(db, ids.admin, (tx) => tx.query("select notes from public.teachers"))).rejects.toThrow(/permission denied/)
  })
})
