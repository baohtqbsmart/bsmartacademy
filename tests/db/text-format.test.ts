import { beforeAll, describe, expect, it } from "vitest"

import { as, createTestDb, switchUser, userId, type Session, type TestDb } from "./harness"

let db: TestDb
let hung: string
let huy: string
let classId: string

beforeAll(async () => {
  db = await createTestDb()
  hung = await userId(db, "gv.hung@bsmart.test")
  huy = await userId(db, "hs.huy@bsmart.test")
  classId = (await db.query<{ id: string }>("select id from public.classes where code = 'TOAN6-2026A'")).rows[0].id
})

/** A published test with one reading text and one question. */
async function published(tx: Session) {
  const { rows } = await tx.query<{ v: { test_id: string; section_ids: string[]; question_ids: string[] } }>("select public.create_exam($1, $2) as v", [
    { class_id: classId, title: "Đọc", scheme: "moet", scheme_level: "b1", time_limit_minutes: 30, total_score: 10 },
    JSON.stringify([
      {
        title: "Reading",
        instructions: "",
        passage: "The town is small. People walk.",
        questions: [{ question_type: "multiple_choice", prompt: "The word small means", content: { number: 1, options: ["little", "large"] }, answer: { correct: 0 }, points: 1, area: null }],
      },
    ]),
  ])
  const { test_id: test, section_ids: [section], question_ids: [question] } = rows[0].v
  await tx.query("update public.tests set status = 'published' where id = $1", [test])
  return { test, section, question }
}
const restore = async (tx: Session, test: string, sections: unknown, questions: unknown) =>
  (await tx.query<{ v: number }>("select public.restore_test_format($1, $2, $3) as v", [test, JSON.stringify(sections), JSON.stringify(questions)])).rows[0].v

describe("formatting of a published test", () => {
  const passage = "The town is small.\n<b>People walk.</b>"
  const content = { number: 1, options: ["<u>little</u>", "large"] }

  it("can be put right by an editor", async () => {
    await as(db, hung, async (tx) => {
      const { test, section, question } = await published(tx)
      expect(await restore(tx, test, [{ id: section, passage }], [{ id: question, prompt: "The word <u>small</u> means", content }])).toBe(2)
      expect((await tx.query("select passage from public.test_sections where id = $1", [section])).rows).toEqual([{ passage }])
      expect((await tx.query("select prompt, content from public.test_questions where id = $1", [question])).rows).toEqual([{ prompt: "The word <u>small</u> means", content }])
    })
  })

  it.each([
    ["other words in the text", { passage: "The town is big. People walk." }, {}],
    ["words run together", { passage: "The town issmall. People walk." }, {}],
    ["another question", {}, { prompt: "The word large means" }],
    ["another option", {}, { content: { number: 1, options: ["little", "huge"] } }],
    ["options in another order", {}, { content: { number: 1, options: ["large", "little"] } }],
    ["one option more", {}, { content: { number: 1, options: ["little", "large", "red"] } }],
    ["another number", {}, { content: { number: 2, options: ["little", "large"] } }],
  ])("refuses %s", async (_, section, question) => {
    await as(db, hung, async (tx) => {
      const made = await published(tx)
      const call = restore(
        tx,
        made.test,
        [{ id: made.section, passage: "The town is small. People walk.", ...section }],
        [{ id: made.question, prompt: "The word small means", content: { number: 1, options: ["little", "large"] }, ...question }]
      )
      await expect(call).rejects.toThrow(/while the test is a draft/)
    })
  })

  it("refuses new points", async () => {
    await as(db, hung, async (tx) => {
      const { question } = await published(tx)
      await expect(tx.query("update public.test_questions set points = 5 where id = $1", [question])).rejects.toThrow(/while the test is a draft/)
    })
  })

  it("is not for students", async () => {
    await as(db, hung, async (tx) => {
      const { test, section, question } = await published(tx)
      await switchUser(tx, huy)
      expect(await restore(tx, test, [{ id: section, passage }], [{ id: question, prompt: "<b>The word small means</b>", content }])).toBe(0)
    })
  })
})
