import { describe, expect, it } from "vitest"

import { addMonths, billingMonth, monthLabel, toDiscountList } from "./rates"

describe("months", () => {
  it("crosses the year in both directions", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01")
    expect(addMonths("2027-01", -1)).toBe("2026-12")
    expect(addMonths("2027-01", -13)).toBe("2025-12")
    expect(monthLabel("2027-01")).toBe("1/2027")
  })
  it("prepares the next month in the last days", () => {
    expect(billingMonth("2026-12-24")).toBe("2026-12")
    expect(billingMonth("2026-12-30")).toBe("2027-01")
  })
})

it("discounts are listed by number of subjects without empty ends", () => {
  expect(toDiscountList({ 2: 0, 3: 10, 4: 15, 5: 15 })).toEqual([0, 0, 10, 15, 15])
  expect(toDiscountList({ 2: 0, 3: 10, 4: 0, 5: 0 })).toEqual([0, 0, 10])
  expect(toDiscountList({ 2: 0, 3: 0, 4: 0, 5: 0 })).toEqual([])
})
