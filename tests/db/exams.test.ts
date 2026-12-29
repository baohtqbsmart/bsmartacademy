import { beforeAll, describe, expect, it } from "vitest"

import { as, createTestDb, switchUser, userId, type Session, type TestDb } from "./harness"

const EMAILS = {
  admin: "admin@bsmart.test",
  hung: "gv.hung@bsmart.test", // teaches TOAN6-2026A
  ha: "gv.ha@bsmart.test", // another class
  lan: "ph.lan@bsmart.test", // Huy's parent
  huy: "hs.huy@bsmart.test", // in TOAN6-2026A
  chau: "hs.chau@bsmart.test", // in TOAN6-2026A
} as const
type Who = keyof typeof EMAILS

const TOKEN = "a".repeat(64)
let db: TestDb
let classId: string
const ids = {} as Record<Who, string>

beforeAll(async () => {
  db = await createTestDb()
  for (const [who, email] of Object.entries(EMAILS)) ids[who as Who] = await userId(db, email)
  classId = (await db.query<{ id: string }>("select id from public.classes where code = 'TOAN6-2026A'")).rows[0].id
  await db.query("insert into public.ai_grader (token_hash) values (encode(extensions.digest($1, 'sha256'), 'hex'))", [TOKEN])
})

const SECTIONS = [
  {
    title: "Phần I",
    questions: [
      { question_type: "multiple_choice", prompt: "2 + 2 = ?", content: { options: ["3", "4"] }, answer: { correct: 1 }, points: 0.25, area: "grammar" },
      { question_type: "multiple_choice", prompt: "3 + 3 = ?", content: { options: ["6", "7"] }, answer: { correct: 0 }, points: 0.25, area: "reading" },
    ],
  },
  {
    title: "Phần II",
    passage: "Đoạn văn",
    questions: [
      {
        question_type: "true_false",
        prompt: "Cho hàm số",
        content: { statements: ["a", "b", "c", "d"], scale: "moet" },
        answer: { values: [true, false, true, true] },
        points: 1,
        area: "true_false",
      },
      { question_type: "short_answer", prompt: "Tính", content: {}, answer: { accepted: ["1,5"], strict: true }, points: 0.5, area: "short" },
    ],
  },
  { title: "Viết", questions: [{ question_type: "essay", prompt: "Write about your family.", content: { min_words: 20 }, answer: {}, points: 2, area: "writing" }] },
]

type Created = { test_id: string; section_ids: string[]; question_ids: string[] }
const create = async (tx: Session, sections: unknown = SECTIONS, fields: object = {}) =>
  (
    await tx.query<{ r: Created }>("select public.create_exam($1, $2) as r", [
      JSON.stringify({ class_id: classId, title: "Đề thử", scheme: "moet", scheme_level: "b1", total_score: 10, ...fields }),
      JSON.stringify(sections),
    ])
  ).rows[0].r
const publish = (tx: Session, id: string) => tx.query("update public.tests set status = 'published' where id = $1", [id])
const answer = (tx: Session, attempt: string, question: string, response: object) =>
  // The statement the API sends for an upsert: it also sets the key columns.
  tx.query(`insert into public.test_answers (attempt_id, test_question_id, response) values ($1, $2, $3)
    on conflict (attempt_id, test_question_id) do update
    set attempt_id = excluded.attempt_id, response = excluded.response, test_question_id = excluded.test_question_id`, [attempt, question, JSON.stringify(response)])

/** Hùng builds and publishes; Huy answers and hands in. */
async function takenExam(tx: Session, responses: (object | null)[]) {
  const exam = await create(tx)
  await publish(tx, exam.test_id)
  await switchUser(tx, ids.huy)
  const attempt = (await tx.query<{ id: string }>("select public.start_test($1) as id", [exam.test_id])).rows[0].id
  for (const [i, r] of responses.entries()) if (r) await answer(tx, attempt, exam.question_ids[i], r)
  await tx.query("select public.submit_test_attempt($1)", [attempt])
  return { ...exam, attempt }
}
const attemptRow = async (tx: Session, id: string) =>
  (await tx.query<{ status: string; score: string; raw_score: string }>("select status, score, raw_score from public.test_attempts where id = $1", [id])).rows[0]

describe("exams from a file", () => {
  it("the class teacher creates a draft with sections, questions and keys; others cannot", async () => {
    await as(db, ids.hung, async (tx) => {
      const exam = await create(tx)
      expect(exam.section_ids).toHaveLength(3)
      expect(exam.question_ids).toHaveLength(5)
      const { rows } = await tx.query("select status, scheme from public.tests where id = $1", [exam.test_id])
      expect(rows).toEqual([{ status: "draft", scheme: "moet" }])
      expect((await tx.query("select 1 from public.test_question_keys where test_question_id = any($1::uuid[])", [exam.question_ids])).rows).toHaveLength(5)
    })
    for (const who of ["ha", "huy", "lan"] as const) await expect(as(db, ids[who], (tx) => create(tx))).rejects.toThrow(/classes you teach/)
  })

  it("names the question that is incomplete", async () => {
    const broken = [{ title: "", questions: [SECTIONS[0].questions[0], { ...SECTIONS[0].questions[1], answer: {} }] }]
    await expect(as(db, ids.hung, (tx) => create(tx, broken))).rejects.toThrow(/Question 2: Mark the correct option/)
    const noList = [{ questions: [{ question_type: "short_answer", prompt: "x", answer: { strict: true } }] }]
    await expect(as(db, ids.hung, (tx) => create(tx, noList))).rejects.toThrow(/at least one accepted answer/)
  })

  it("students see sections only after starting; the text freezes on publishing", async () => {
    await as(db, ids.hung, async (tx) => {
      const exam = await create(tx)
      await publish(tx, exam.test_id)
      await switchUser(tx, ids.huy)
      const sections = "select 1 from public.test_sections where test_id = $1"
      expect((await tx.query(sections, [exam.test_id])).rows).toHaveLength(0)
      await tx.query("select public.start_test($1)", [exam.test_id])
      expect((await tx.query(sections, [exam.test_id])).rows).toHaveLength(3)
      await switchUser(tx, ids.chau)
      expect((await tx.query(sections, [exam.test_id])).rows).toHaveLength(0)
      expect((await tx.query("update public.test_sections set passage = 'x' where test_id = $1", [exam.test_id])).affectedRows).toBe(0)
      await switchUser(tx, ids.hung)
      await expect(tx.query("update public.test_sections set passage = 'x' where test_id = $1", [exam.test_id])).rejects.toThrow(/draft/)
    })
  })

  it("keeps sections together when questions are shuffled", async () => {
    await as(db, ids.hung, async (tx) => {
      const exam = await create(tx)
      await tx.query("update public.tests set shuffle_questions = true, status = 'published' where id = $1", [exam.test_id])
      await switchUser(tx, ids.huy)
      await tx.query("select public.start_test($1)", [exam.test_id])
      const order = (await tx.query<{ question_order: string[] }>("select question_order from public.test_attempts where test_id = $1", [exam.test_id])).rows[0].question_order
      expect(new Set(order.slice(0, 2))).toEqual(new Set(exam.question_ids.slice(0, 2)))
      // The passage's questions keep their order.
      expect(order.slice(2)).toEqual(exam.question_ids.slice(2))
    })
  })

  it.each([
    [[true, false, true, true], 1],
    [[true, false, true, false], 0.5],
    [[true, false, false, null], 0.25],
    [[true, true, false, null], 0.1],
    [[false, true, false, false], 0],
  ])("MOET true/false groups: %j earns %d", async (values, expected) => {
    await as(db, ids.hung, async (tx) => {
      const { attempt } = await takenExam(tx, [null, null, { values }])
      expect(Number((await attemptRow(tx, attempt)).raw_score)).toBe(expected)
    })
  })

  it("marks everything at once: strict short answers, numbers by value, decimals either way", async () => {
    for (const [text, points] of [["1.50", 0.5], [" 1,5 ", 0.5], ["1.6", 0], ["một rưỡi", 0]] as const) {
      await as(db, ids.hung, async (tx) => {
        const { attempt } = await takenExam(tx, [{ choice: 1 }, null, null, { text }])
        const row = await attemptRow(tx, attempt)
        expect(row.status).toBe("graded")
        expect(Number(row.raw_score)).toBe(0.25 + points)
      })
    }
  })

  it("curly quotes do not make an answer wrong", async () => {
    const { rows } = await db.query<{ a: boolean; b: boolean; c: boolean }>(
      "select private.same_answer('don''t', 'Don’t.') a, private.same_answer('1/2', '2/4') b, private.same_answer('cat', 'dog') c"
    )
    expect(rows[0]).toEqual({ a: true, b: false, c: false })
  })
})

describe("strengths and weaknesses", () => {
  it("gives totals per area to the student, the parent and the teacher only", async () => {
    await as(db, ids.hung, async (tx) => {
      const { attempt } = await takenExam(tx, [{ choice: 1 }, { choice: 1 }])
      const areas = async () => (await tx.query<{ area: string; earned: string; possible: string }>("select area, earned, possible from public.attempt_areas($1)", [attempt])).rows
      const mine = await areas()
      expect(mine.map((r) => [r.area, Number(r.earned), Number(r.possible)])).toEqual([
        ["grammar", 0.25, 0.25],
        ["reading", 0, 0.25],
        ["true_false", 0, 1],
        ["short", 0, 0.5],
        ["writing", 0, 2],
      ])
      await switchUser(tx, ids.lan)
      expect(await areas()).toHaveLength(5)
      await switchUser(tx, ids.hung)
      expect(await areas()).toHaveLength(5)
      await switchUser(tx, ids.chau)
      await expect(areas()).rejects.toThrow(/not found/)
    })
  })

  it("the results file is for the class's teachers", async () => {
    await as(db, ids.hung, async (tx) => {
      const { test_id } = await takenExam(tx, [{ choice: 1 }])
      await switchUser(tx, ids.hung)
      expect((await tx.query("select * from public.test_results($1)", [test_id])).rows).toHaveLength(5)
      await switchUser(tx, ids.huy)
      await expect(tx.query("select * from public.test_results($1)", [test_id])).rejects.toThrow(/classes you teach/)
    })
  })
})

describe("deleting a test", () => {
  it("removes the test with its results, when the caller knows how many there are", async () => {
    await as(db, ids.hung, async (tx) => {
      const { test_id, attempt } = await takenExam(tx, [{ choice: 1 }])
      await switchUser(tx, ids.hung)
      await tx.query("select public.delete_test($1, 1)", [test_id])
      for (const [table, column, id] of [["tests", "id", test_id], ["test_questions", "test_id", test_id], ["test_sections", "test_id", test_id], ["test_attempts", "id", attempt]]) {
        expect((await tx.query(`select 1 from public.${table} where ${column} = $1`, [id])).rows).toHaveLength(0)
      }
      await tx.exec("reset role")
      expect((await tx.query("select 1 from public.audit_log where action = 'test.deleted' and entity_id = $1", [test_id])).rows).toHaveLength(1)
    })
  })

  it("refuses when results arrived meanwhile", async () => {
    await expect(
      as(db, ids.hung, async (tx) => {
        const { test_id } = await takenExam(tx, [])
        await switchUser(tx, ids.hung)
        await tx.query("select public.delete_test($1, 0)", [test_id])
      })
    ).rejects.toThrow(/number of attempts has changed/)
  })

  it.each(["ha", "huy", "lan"] as const)("%s cannot delete it", async (who) => {
    await expect(
      as(db, ids.hung, async (tx) => {
        const { test_id } = await takenExam(tx, [])
        await switchUser(tx, ids[who])
        await tx.query("select public.delete_test($1, 1)", [test_id])
      })
    ).rejects.toThrow(/not found/)
  })
})

describe("AI marking of essays", () => {
  const essay = [null, null, null, null, { text: "My family has four people. We live in Ha Noi." }]
  const result = {
    scheme: "moet",
    scheme_level: "b1",
    criteria: [
      { code: "task", band: 6, max: 10, comment: "ok" },
      { code: "organisation", band: 8, max: 10, comment: "ok" },
    ],
    summary: "Good",
    details: {},
    model: "m",
    input_tokens: 1,
    output_tokens: 1,
  }
  const begin = (tx: Session, attempt: string, question: string, token = TOKEN) => tx.query("select public.begin_writing_grade($1, $2, $3) as r", [token, attempt, question])
  const finish = (tx: Session, attempt: string, question: string, value: object = result, token = TOKEN) =>
    tx.query("select public.finish_writing_grade($1, $2, $3, $4) as r", [token, attempt, question, JSON.stringify(value)])

  it("marks from the criteria and completes the attempt", async () => {
    await as(db, ids.hung, async (tx) => {
      const { attempt, question_ids } = await takenExam(tx, essay)
      expect((await attemptRow(tx, attempt)).status).toBe("submitted")
      const started = (await begin(tx, attempt, question_ids[4])).rows[0] as { r: { essay: string; scheme: string } }
      expect(started.r).toMatchObject({ scheme: "moet", essay: expect.stringContaining("four people") })
      await finish(tx, attempt, question_ids[4])
      const row = await attemptRow(tx, attempt)
      expect(row.status).toBe("graded")
      expect(Number(row.raw_score)).toBe(1.4) // 2 points x 14/20
      const grades = "select criteria from public.writing_grades where attempt_id = $1"
      expect((await tx.query(grades, [attempt])).rows).toHaveLength(1)
      await switchUser(tx, ids.lan)
      expect((await tx.query(grades, [attempt])).rows).toHaveLength(1)
      await switchUser(tx, ids.chau)
      expect((await tx.query(grades, [attempt])).rows).toHaveLength(0)
    })
  })

  it("a student cannot write a mark without the server's token, nor directly", async () => {
    const attempts: ((tx: Session, a: string, q: string) => Promise<unknown>)[] = [
      (tx, a, q) => finish(tx, a, q, result, "b".repeat(64)),
      (tx, a, q) => begin(tx, a, q, ""),
      (tx, a, q) => tx.query("insert into public.writing_grades (attempt_id, test_question_id) values ($1, $2)", [a, q]),
      (tx) => tx.query("select * from public.ai_grader"),
      (tx) => tx.query("select public.register_ai_grader($1)", ["c".repeat(64)]),
    ]
    for (const attack of attempts) {
      await expect(
        as(db, ids.hung, async (tx) => {
          const { attempt, question_ids } = await takenExam(tx, essay)
          await attack(tx, attempt, question_ids[4])
        })
      ).rejects.toThrow(/not switched on|permission denied|super administrator/)
    }
  })

  it("marks once per student request, one at a time, and never over a teacher's mark", async () => {
    await expect(
      as(db, ids.hung, async (tx) => {
        const { attempt, question_ids } = await takenExam(tx, essay)
        await begin(tx, attempt, question_ids[4])
        await begin(tx, attempt, question_ids[4])
      })
    ).rejects.toThrow(/being marked/)
    await expect(
      as(db, ids.hung, async (tx) => {
        const { attempt, question_ids } = await takenExam(tx, essay)
        await begin(tx, attempt, question_ids[4])
        await finish(tx, attempt, question_ids[4])
        await begin(tx, attempt, question_ids[4])
      })
    ).rejects.toThrow(/already been marked/)
    await expect(
      as(db, ids.hung, async (tx) => {
        const { attempt, question_ids } = await takenExam(tx, essay)
        for (let i = 0; i < 4; i++) {
          await begin(tx, attempt, question_ids[4])
          await tx.query("select public.fail_writing_grade($1, $2, $3)", [TOKEN, attempt, question_ids[4]])
        }
      })
    ).rejects.toThrow(/could not mark/)
    await expect(
      as(db, ids.hung, async (tx) => {
        const { attempt, question_ids } = await takenExam(tx, essay)
        await switchUser(tx, ids.hung)
        await tx.query("select public.grade_test_answer($1, $2, 1.5)", [attempt, question_ids[4]])
        await begin(tx, attempt, question_ids[4])
      })
    ).rejects.toThrow(/teacher has already marked/)
  })

  it("refuses impossible bands and other people's attempts", async () => {
    await expect(
      as(db, ids.hung, async (tx) => {
        const { attempt, question_ids } = await takenExam(tx, essay)
        await begin(tx, attempt, question_ids[4])
        await finish(tx, attempt, question_ids[4], { ...result, criteria: [{ code: "task", band: 11, max: 10 }] })
      })
    ).rejects.toThrow(/expected format/)
    await expect(
      as(db, ids.hung, async (tx) => {
        const { attempt, question_ids } = await takenExam(tx, essay)
        await switchUser(tx, ids.chau)
        await begin(tx, attempt, question_ids[4])
      })
    ).rejects.toThrow(/not found/)
  })
})

describe("exam files", () => {
  const upload = (tx: Session, name: string) => tx.query("insert into storage.objects (bucket_id, name) values ('assignment-files', $1)", [name])
  const FILE = "11111111-1111-4111-8111-111111111111"

  it("the teacher adds a recording, also after publishing; students hear it once started", async () => {
    await as(db, ids.hung, async (tx) => {
      const exam = await create(tx)
      const path = `tests/${exam.test_id}/${FILE}.mp3`
      await upload(tx, path)
      await publish(tx, exam.test_id)
      await tx.query("update public.test_sections set audio_path = $1 where id = $2", [path, exam.section_ids[0]])
      const visible = async () => (await tx.query("select 1 from storage.objects where name = $1", [path])).rows.length
      await switchUser(tx, ids.huy)
      expect(await visible()).toBe(0)
      await tx.query("select public.start_test($1)", [exam.test_id])
      expect(await visible()).toBe(1)
    })
  })

  it("nobody else uploads there, and a foreign file cannot be attached", async () => {
    for (const who of ["ha", "huy"] as const) {
      await expect(
        as(db, ids.hung, async (tx) => {
          const exam = await create(tx)
          await switchUser(tx, ids[who])
          await upload(tx, `tests/${exam.test_id}/${FILE}.mp3`)
        })
      ).rejects.toThrow(/row-level security/)
    }
    await expect(
      as(db, ids.hung, async (tx) => {
        const exam = await create(tx)
        await tx.query("update public.test_sections set audio_path = $1 where id = $2", [`tests/${FILE}/${FILE}.mp3`, exam.section_ids[0]])
      })
    ).rejects.toThrow(/must be an uploaded/)
  })
})
