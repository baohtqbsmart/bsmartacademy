import { describe, expect, it } from "vitest"

import { backupSheets } from "./sheets"

describe("backupSheets", () => {
  const sheets = backupSheets(
    {
      students: [
        { id: "s1", student_code: "HS002", full_name: "Bình", status: "active", deleted_at: null },
        { id: "s2", student_code: "HS001", full_name: "An", status: "withdrawn", deleted_at: null },
        { id: "s3", student_code: "HS003", full_name: "Archived", status: "active", deleted_at: "2026-12-01" },
      ],
      invoices: [{ id: "i1", invoice_number: "HD1", student_id: "s1", description: "Toán 11/2026", amount: 450000, voided_at: null }],
      payments: [{ id: "p1", receipt_number: "PT1", invoice_id: "i1", student_id: "s1", amount: 450000, paid_on: "2026-11-05", method: "cash", voided_at: "2026-11-06" }],
    },
    (key) => key,
    (value) => value ?? ""
  )
  const rows = (name: string) => sheets.find((s) => s.name === name)!.rows

  it("lists students by code, without archived ones", () => {
    expect(rows("Students").slice(1).map((r) => r[1])).toEqual(["An", "Bình"])
    expect(rows("Students")[1].at(-1)).toBe("Withdrawn")
  })
  it("names the student and what was paid for, and marks voided receipts", () => {
    expect(rows("Payments")[1]).toEqual(["PT1", "HS002", "Bình", "Toán 11/2026", 450000, "2026-11-05", "Cash", "Voided"])
  })
  it("tables missing from an older backup give empty sheets", () => {
    expect(rows("Expenses")).toHaveLength(1)
  })
})
