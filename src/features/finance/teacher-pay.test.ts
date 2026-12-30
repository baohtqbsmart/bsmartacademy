import { describe, expect, it } from "vitest"

import { payMonths, payPreview, teacherMonth } from "@/features/finance/teacher-pay"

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

describe("payPreview", () => {
  const student = (studentId: string, classCode: string, fee: number | null, invoiced: number | null, paid: number | null) => ({ studentId, student: `Em ${studentId}`, classCode, fee, invoiced, paid })
  const payment = (studentId: string, classCode: string, amount: number, receipt: string) => ({ studentId, student: `Em ${studentId}`, classCode, receipt, date: "2026-12-05", description: "Học phí", amount })
  const classes = payPreview(
    [{ code: "A12", name: "Anh 12" }, { code: "T9", name: "Toán 9" }],
    [student("1", "A12", 450, 450, 450), student("2", "A12", 450, 450, 200), student("3", "A12", 450, 450, 0), student("4", "A12", 0, null, null), student("5", "A12", 450, 450, 450), student("6", "A12", 450, null, null), student("1", "T9", 300, 300, 0)],
    [payment("1", "A12", 250, "R1"), payment("1", "A12", 200, "R2"), payment("2", "A12", 200, "R3"), payment("9", "L8", 100, "R4")],
    [{ studentId: "2", classCode: "A12", amount: 250 }, { studentId: "3", classCode: "A12", amount: 450 }, { studentId: "3", classCode: "A12", amount: 450 }, { studentId: "1", classCode: "T9", amount: 300 }]
  )

  it("says for every student whether and how much they paid", () => {
    expect(classes[0].rows.map((r) => [r.studentId, r.collected, r.owed, r.status])).toEqual([
      ["1", 450, 0, "paid"],
      ["2", 200, 250, "part"],
      ["3", 0, 900, "unpaid"],
      ["6", 0, 0, "no_invoice"],
      ["5", 0, 0, "earlier"],
      ["4", 0, 0, "free"],
    ])
    expect(classes[0]).toMatchObject({ code: "A12", payers: 2, collected: 650, owed: 1150 })
  })

  it("keeps classes apart and never leaves out a payment", () => {
    expect(classes.map((c) => [c.code, c.collected])).toEqual([["A12", 650], ["L8", 100], ["T9", 0]])
    expect(classes[2].rows[0].status).toBe("unpaid")
  })
})

describe("payMonths", () => {
  it("offers the months so far and falls back to the current one", () => {
    expect(payMonths("2026-11", "2027-02-10", 2026)).toMatchObject({ month: "2026-11", current: "2027-02" })
    expect(payMonths("2027-03", "2027-02-10", 2026).month).toBe("2027-02")
    expect(payMonths(undefined, "2027-02-10", 2026).months).toHaveLength(14)
  })
})
