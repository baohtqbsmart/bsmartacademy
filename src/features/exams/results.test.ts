import { strFromU8, unzipSync } from "fflate"
import { describe, expect, it } from "vitest"

import { resultSheets, strengthOf } from "@/features/exams/results"
import { readMarks } from "@/features/exams/writing"
import { translate } from "@/i18n/translate"
import { responseSchema } from "@/features/tests/schemas"
import { toXlsx } from "@/lib/xlsx"

const vi = (text: string, values?: Record<string, string | number>) => translate("vi", text, values)

describe("strengthOf", () => {
  it("has three bands", () => {
    expect([strengthOf(3, 4), strengthOf(2, 4), strengthOf(1.9, 4), strengthOf(0, 0)]).toEqual(["strong", "practise", "weak", "weak"])
  })
})

describe("the answer to a true/false group", () => {
  it("is accepted, also while incomplete", () => {
    expect(responseSchema.safeParse({ values: [true, null, false, null] }).success).toBe(true)
    expect(responseSchema.safeParse({ values: ["yes"] }).success).toBe(false)
  })
})

describe("the results file", () => {
  const question = { content: { options: ["cat", "dog"] }, points: 0.25 }
  const sheets = resultSheets(
    {
      total: 10,
      questions: [
        { id: "q1", position: 1, question_type: "multiple_choice", prompt: "Pick <u>one</u>", area: "stress", ...question },
        { id: "q2", position: 2, question_type: "essay", prompt: "Write", content: {}, points: 2, area: "writing" },
      ],
      attempts: [
        { id: "a1", attempt_number: 1, status: "graded", submitted_at: null, score: 2.5, raw_score: 1, raw_max: 2.25, student: { full_name: "Bình", student_code: "S1" } },
        { id: "a2", attempt_number: 1, status: "submitted", submitted_at: null, score: null, raw_score: null, raw_max: null, student: { full_name: "An", student_code: "S2" } },
        { id: "a3", attempt_number: 1, status: "in_progress", submitted_at: null, score: null, raw_score: null, raw_max: null, student: { full_name: "Chi", student_code: "S3" } },
      ],
      answers: [
        { attempt_id: "a1", test_question_id: "q1", response: { choice: 1 }, score: 0, needs_review: false, feedback: null },
        { attempt_id: "a1", test_question_id: "q2", response: { text: "=1+1 & <b>" }, score: 1, needs_review: false, feedback: null },
        { attempt_id: "a2", test_question_id: "q1", response: { choice: 0 }, score: 0.25, needs_review: false, feedback: null },
        { attempt_id: "a2", test_question_id: "q2", response: { text: "hi" }, score: null, needs_review: true, feedback: null },
      ],
      grades: [{ attemptId: "a1", questionId: "q2", criteria: [{ code: "language", band: 2, max: 5, comment: "Ổn" }], summary: "Khá", improvements: ["Thì"] }],
      missing: [{ full_name: "Dung", student_code: null }],
      formatDate: () => "",
    },
    vi
  )

  it("lists students, weak areas and who is missing", () => {
    const [header, an, binh, dung] = sheets[0].rows
    expect(header).toContain("Trọng âm (%)")
    expect(an[0]).toBe("An")
    expect(an[5]).toBeNull()
    expect(an[7]).toBeNull()
    expect(binh.slice(5)).toEqual([2.5, 0, 50, "Trọng âm"])
    expect(dung[0]).toBe("Dung")
    expect(sheets[0].rows).toHaveLength(4)
  })

  it("averages only marked answers and shows the AI's criteria", () => {
    expect(sheets[1].rows[1][4]).toBe(0.13)
    expect(sheets[1].rows[2][4]).toBe(1)
    expect(sheets[3].rows[1]).toContain("Ổn")
  })

  it("is a workbook in which a student's text is never a formula", () => {
    const files = unzipSync(toXlsx(sheets))
    const answers = strFromU8(files["xl/worksheets/sheet3.xml"])
    expect(answers).toContain("=1+1 &amp; &lt;b&gt;")
    expect(answers).not.toContain("<f>")
    expect(strFromU8(files["xl/workbook.xml"])).toContain("Kết quả")
  })
})

describe("readMarks", () => {
  const criterion = (band: number) => ({ band, comment: "Được" })
  const answer = {
    criteria: { content: criterion(4), communicative: criterion(3), organisation: criterion(3), language: criterion(2) },
    summary: "Khá",
    strengths: ["a"],
    improvements: ["b"],
    corrections: [
      { original: "He go", corrected: "He goes", reason: "x" },
      { original: "not there", corrected: "y", reason: "x" },
    ],
  }
  const task = { scheme: "cambridge" as const, level: "b1" as const, essay: "Yesterday he  go home." }
  it("keeps only corrections found in the essay", () => {
    const marks = readMarks(answer, task)!
    expect(marks.criteria.map((c) => c.band)).toEqual([4, 3, 3, 2])
    expect(marks.details.corrections.map((c) => c.original)).toEqual(["He go"])
  })
  it("refuses marks outside the scale", () => {
    expect(readMarks({ ...answer, criteria: { ...answer.criteria, language: criterion(6) } }, task)).toBeNull()
    expect(readMarks({ ...answer, criteria: { content: criterion(4) } }, task)).toBeNull()
  })
})
