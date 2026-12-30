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

const one = async <T>(tx: Session, sql: string, params: unknown[] = []) => (await tx.query<{ v: T }>(sql, params)).rows[0]?.v
const start = (tx: Session, test: string) => one<string>(tx, "select public.start_test($1) as v", [test])
const retake = (tx: Session, attempt: string, allowed = true) => tx.query("select public.set_test_retake($1, $2)", [attempt, allowed])

/** Hùng publishes a one-attempt test; Huy leaves the screen twice and is locked out. Ends as Hùng. */
async function lockedOut(tx: Session) {
  const test = (await one<string>(tx, "insert into public.tests (class_id, title, time_limit_minutes) values ($1, 'Làm lại', 30) returning id as v", [classId]))!
  await tx.query("select public.add_test_questions($1, array(select id from public.bank_questions where question_type = 'true_false' order by prompt limit 1))", [test])
  await tx.query("update public.tests set status = 'published' where id = $1", [test])
  await switchUser(tx, ids.huy)
  const attempt = (await start(tx, test))!
  for (const event of ["opened", "left", "returned", "left"]) await tx.query("select public.report_test_screen($1, $2)", [attempt, event])
  await switchUser(tx, ids.hung)
  return { test, attempt }
}

describe("reopening a test", () => {
  it("gives a locked-out student one more attempt and keeps the first", async () => {
    await as(db, ids.hung, async (tx) => {
      const { test, attempt } = await lockedOut(tx)
      const open = () => one<boolean>(tx, "select review_open as v from public.attempt_details($1) limit 1", [attempt])
      await switchUser(tx, ids.huy)
      expect(await open()).toBe(true)
      await switchUser(tx, ids.hung)
      await retake(tx, attempt)
      await switchUser(tx, ids.huy)
      expect(await open()).toBe(false)
      expect(await one(tx, "select title as v from public.notifications where link = '/tests/' || $1 and title like 'Reopened%'", [test])).toBe("Reopened: Làm lại")
      const second = (await start(tx, test))!
      expect(second).not.toBe(attempt)
      expect(await open()).toBe(false)
      expect((await tx.query("select attempt_number, leave_count, status::text from public.test_attempts where test_id = $1 order by 1", [test])).rows)
        .toEqual([{ attempt_number: 1, leave_count: 2, status: "graded" }, { attempt_number: 2, leave_count: 0, status: "in_progress" }])
      await tx.query("select public.submit_test_attempt($1)", [second])
      expect(await open()).toBe(true)
      // Once only.
      await expect(start(tx, test)).rejects.toThrow(/used all/)
    })
  })

  it("also works after the test has closed, with the full time", async () => {
    await as(db, ids.hung, async (tx) => {
      const { test, attempt } = await lockedOut(tx)
      await tx.query("update public.tests set available_until = now() - interval '1 hour' where id = $1", [test])
      await tx.query("update public.tests set status = 'closed' where id = $1", [test])
      await retake(tx, attempt)
      await switchUser(tx, ids.huy)
      const second = await start(tx, test)
      expect(await one(tx, "select deadline_at > now() + interval '29 minutes' as v from public.test_attempts where id = $1", [second])).toBe(true)
      const question = await one(tx, "select question_order[1] as v from public.test_attempts where id = $1", [second])
      await tx.query("insert into public.test_answers (attempt_id, test_question_id, response) values ($1, $2, '{}')", [second, question])
    })
  })

  it("can be taken back, and only for the latest finished attempt", async () => {
    await expect(as(db, ids.hung, async (tx) => {
      const { test, attempt } = await lockedOut(tx)
      await retake(tx, attempt)
      await retake(tx, attempt, false)
      await switchUser(tx, ids.huy)
      await start(tx, test)
    })).rejects.toThrow(/used all/)
    for (const [which, message] of [["first", /Only the latest/], ["second", /still working/]] as const) {
      await expect(as(db, ids.hung, async (tx) => {
        const { test, attempt } = await lockedOut(tx)
        await retake(tx, attempt)
        await switchUser(tx, ids.huy)
        const second = (await start(tx, test))!
        await switchUser(tx, ids.hung)
        await retake(tx, which === "first" ? attempt : second)
      })).rejects.toThrow(message)
    }
  })

  it("is for the class's teachers only", async () => {
    for (const who of ["huy", "chau", "lan"]) {
      await expect(as(db, ids.hung, async (tx) => {
        const { attempt } = await lockedOut(tx)
        await switchUser(tx, ids[who])
        await retake(tx, attempt)
      })).rejects.toThrow(/classes you teach/)
    }
    await expect(as(db, ids.hung, async (tx) => {
      const { attempt } = await lockedOut(tx)
      await switchUser(tx, ids.huy)
      await tx.query("update public.test_attempts set retake_allowed = true where id = $1", [attempt])
    })).rejects.toThrow(/permission denied/)
  })
})

describe("reopening homework", () => {
  /** Handed in on time; then the due date passes and the assignment closes. Ends as Hùng. */
  async function closedHomework(tx: Session) {
    const work = (await one<string>(tx,
      "insert into public.assignments (class_id, title, instructions, assignment_type, due_at, allow_late) values ($1, 'Bài về nhà', 'Viết một đoạn văn', 'homework', now() + interval '1 day', false) returning id as v", [classId]))!
    await tx.query("update public.assignments set status = 'published' where id = $1", [work])
    await switchUser(tx, ids.huy)
    const first = (await one<string>(tx, "select public.start_submission($1) as v", [work]))!
    await tx.query("update public.submissions set response_text = 'Lần một' where id = $1", [first])
    await tx.query("select public.submit_submission($1)", [first])
    await switchUser(tx, ids.hung)
    await tx.query("update public.assignments set due_at = now() - interval '1 hour' where id = $1", [work])
    await tx.query("update public.assignments set status = 'closed' where id = $1", [work])
    return { work, first }
  }

  it("lets the student start and hand in after the due date and closing, not late", async () => {
    await as(db, ids.hung, async (tx) => {
      const { work, first } = await closedHomework(tx)
      await tx.query("select public.set_resubmission($1, true)", [first])
      await switchUser(tx, ids.huy)
      expect(await one(tx, "select title as v from public.notifications where title like 'Reopened%'")).toBe("Reopened: Bài về nhà")
      const second = await one<string>(tx, "select public.start_submission($1) as v", [work])
      await tx.query("update public.submissions set response_text = 'Lần hai' where id = $1", [second])
      await tx.query("select public.submit_submission($1)", [second])
      expect((await tx.query("select attempt, response_text, status::text, is_late from public.submissions where assignment_id = $1 order by 1", [work])).rows).toEqual([
        { attempt: 1, response_text: "Lần một", status: "submitted", is_late: false },
        { attempt: 2, response_text: "Lần hai", status: "submitted", is_late: false },
      ])
    })
  })

  it("stays closed for work that was not reopened", async () => {
    await expect(as(db, ids.hung, async (tx) => {
      const { work } = await closedHomework(tx)
      await switchUser(tx, ids.huy)
      await tx.query("select public.start_submission($1)", [work])
    })).rejects.toThrow(/closed/)
  })
})
