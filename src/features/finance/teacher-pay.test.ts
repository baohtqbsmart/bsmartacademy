import { describe, expect, it } from "vitest"

import { teacherMonth } from "@/features/finance/teacher-pay"

const lines = [
  { teacherId: "a", month: "2026-11", amount: 3_000_000 },
  { teacherId: "a", month: "2026-11", amount: 555_000 },
  { teacherId: "a", month: "2026-12", amount: 900_000 },
  { teacherId: "b", month: "2026-11", amount: 450_000 },
]

describe("teacherMonth", () => {
  it("takes the share of that teacher's month and subtracts what was paid", () => {
    const paid = [{ teacherId: "a", month: "2026-11", kind: "advance" as const, amount: 2_400_000 }]
    expect(teacherMonth("a", 75, "2026-11", lines, paid)).toEqual({ collected: 3_555_000, gross: 2_666_250, advances: 2_400_000, salary: 0, remaining: 266_250 })
  })

  it("goes below zero when advances exceed the pay", () => {
    expect(teacherMonth("a", 75, "2026-12", lines, [{ teacherId: "a", month: "2026-12", kind: "advance", amount: 1_500_000 }]).remaining).toBe(-825_000)
  })

  it("owes nothing until a share is set", () => {
    expect(teacherMonth("b", null, "2026-11", lines, [])).toMatchObject({ collected: 450_000, gross: 0, remaining: 0 })
  })
})
