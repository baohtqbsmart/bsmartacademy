import { describe, expect, it } from "vitest"

import { parseExam } from "@/features/exams/parse"
import { append, BOLD, rich, UNDERLINE, type Block } from "@/features/exams/rich"
import { restoreFormat } from "@/features/exams/restore"

const line = (...parts: [string, number?][]): Block => {
  const out = rich()
  for (const [text, mark] of parts) append(out, rich(text, mark ?? 0))
  return { kind: "line", line: out }
}
const file = parseExam([
  line(["Read the following passage and choose the best answer to each question."]),
  line(["The town is small. "], ["People walk.", BOLD]),
  line(["Cats sleep all day. They nap on warm roofs, under parked bikes and beside the old bakery until the bell rings at six and the shops close."]),
  line(["Question 1. The word ", 0], ["small", UNDERLINE], [" means ____."]),
  line(["A. little"]),
  line(["B. large"]),
  line(["Question 2. Who sleeps?"]),
  line(["A. cats"]),
  line(["B. dogs"]),
])

describe("taking the formatting from the file again", () => {
  const passage = { id: "s", passage: "The town is small. People walk. Cats sleep all day. They nap on warm roofs, under parked bikes and beside the old bakery until the bell rings at six and the shops close." }
  const q1 = { id: "q1", prompt: "The word small means ___.", content: { number: 1, options: ["little", "large"] } }
  const q2 = { id: "q2", prompt: "Who sleeps?", content: { number: 2, options: ["cats", "dogs"] } }

  it("changes only the texts whose formatting differs", () => {
    const result = restoreFormat(file, [passage], [q1, q2])
    expect(result.sections).toEqual([{ id: "s", passage: "The town is small. <b>People walk.</b>\nCats sleep all day. They nap on warm roofs, under parked bikes and beside the old bakery until the bell rings at six and the shops close." }])
    expect(result.questions).toEqual([{ ...q1, prompt: "The word <u>small</u> means ___." }])
    expect(result.matched).toBe(3)
  })

  it("leaves texts with other words alone", () => {
    const result = restoreFormat(file, [{ id: "s", passage: "Another text." }], [{ ...q1, prompt: "The word big means ___." }])
    expect(result).toEqual({ sections: [], questions: [], matched: 0 })
  })
})
