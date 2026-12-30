import { beforeAll, describe, expect, it } from "vitest"

import { as, createTestDb, switchUser, userId, type Session, type TestDb } from "./harness"

let db: TestDb
const ids: Record<string, string> = {}
let classId: string

beforeAll(async () => {
  db = await createTestDb()
  for (const [who, email] of [["hung", "gv.hung@bsmart.test"], ["huy", "hs.huy@bsmart.test"], ["chau", "hs.chau@bsmart.test"], ["lan", "ph.lan@bsmart.test"]]) {
    ids[who] = await userId(db, email)
  }
  classId = (await db.query<{ id: string }>("select id from public.classes where code = 'TOAN6-2026A'")).rows[0].id
})

/** Hùng publishes a test, Huy starts it. */
async function started(tx: Session, { guard = true, speaking = false } = {}) {
  const testId = (await tx.query<{ id: string }>(
    "insert into public.tests (class_id, title, leave_guard) values ($1, 'Theo dõi màn hình', $2) returning id", [classId, guard]
  )).rows[0].id
  await tx.query(
    `select public.add_test_questions($1, array(select id from public.bank_questions
      where question_type = any ($2::public.question_type[]) order by prompt limit 2))`,
    [testId, speaking ? "{speaking}" : "{true_false,multiple_choice}"]
  )
  await tx.query("update public.tests set status = 'published' where id = $1", [testId])
  await switchUser(tx, ids.huy)
  return (await tx.query<{ id: string }>("select public.start_test($1) as id", [testId])).rows[0].id
}
const report = async (tx: Session, attempt: string, ...events: string[]) => {
  let last
  for (const event of events) last = (await tx.query("select * from public.report_test_screen($1, $2)", [attempt, event])).rows[0]
  return last
}

describe("leaving the test screen", () => {
  it("warns the first time, hands in the second time with the saved answers", async () => {
    await as(db, ids.hung, async (tx) => {
      const attempt = await started(tx)
      expect(await report(tx, attempt, "opened")).toEqual({ leaves: 0, closed: false })
      const question = (await tx.query<{ q: string }>("select question_order[1] as q from public.test_attempts where id = $1", [attempt])).rows[0].q
      await tx.query("insert into public.test_answers (attempt_id, test_question_id, response) values ($1, $2, '{}')", [attempt, question])
      expect(await report(tx, attempt, "left")).toEqual({ leaves: 1, closed: false })
      expect(await report(tx, attempt, "returned", "left")).toEqual({ leaves: 2, closed: true })
      const row = (await tx.query("select status, auto_submitted, leave_count, submitted_at is not null as handed_in from public.test_attempts where id = $1", [attempt])).rows[0]
      expect(row).toEqual({ status: "graded", auto_submitted: true, leave_count: 2, handed_in: true })
      // Locked: nothing can be changed, and later reports change nothing.
      expect((await tx.query("update public.test_answers set response = '{}' where attempt_id = $1 returning attempt_id", [attempt])).rows).toEqual([])
      expect(await report(tx, attempt, "returned", "left")).toEqual({ leaves: 2, closed: true })
      // The teacher sees it.
      await switchUser(tx, ids.hung)
      expect((await tx.query("select leave_count from public.test_attempts where id = $1", [attempt])).rows).toEqual([{ leave_count: 2 }])
    })
  })

  it("counts one absence once, a reopened page as leaving, a reload not at all", async () => {
    await as(db, ids.hung, async (tx) => {
      const attempt = await started(tx)
      expect(await report(tx, attempt, "opened", "reloaded", "reloaded")).toEqual({ leaves: 0, closed: false })
      // The phone closed the page while it was hidden.
      expect(await report(tx, attempt, "left", "left", "opened")).toEqual({ leaves: 1, closed: false })
      expect(await report(tx, attempt, "opened")).toEqual({ leaves: 2, closed: true })
    })
  })

  it("does nothing when switched off or when an answer is spoken", async () => {
    for (const options of [{ guard: false }, { speaking: true }]) {
      await as(db, ids.hung, async (tx) => {
        const attempt = await started(tx, options)
        expect(await report(tx, attempt, "opened", "left", "returned", "left", "opened")).toEqual({ leaves: 0, closed: false })
      })
    }
  })

  it("works for the student's own attempt only, and students cannot reset the count", async () => {
    for (const who of ["chau", "lan", "hung"]) {
      await expect(as(db, ids.hung, async (tx) => {
        const attempt = await started(tx)
        await switchUser(tx, ids[who])
        await report(tx, attempt, "left")
      })).rejects.toThrow(/Attempt not found/)
    }
    await expect(as(db, ids.hung, async (tx) => {
      const attempt = await started(tx)
      await tx.query("update public.test_attempts set leave_count = 0 where id = $1", [attempt])
    })).rejects.toThrow(/permission denied/)
    await expect(as(db, ids.hung, async (tx) => report(tx, await started(tx), "slept"))).rejects.toThrow(/Unknown event/)
  })
})
