/** Teacher pay figures of one month: a share of the tuition collected, less what was already paid. */
export type TuitionLine = { teacherId: string; month: string; amount: number }
export type PaidLine = { teacherId: string; month: string; kind: "advance" | "salary"; amount: number }

export function teacherMonth(teacherId: string, percent: number | null, month: string, lines: TuitionLine[], paid: PaidLine[]) {
  const sum = (rows: { amount: number }[]) => rows.reduce((total, row) => total + row.amount, 0)
  const own = paid.filter((p) => p.teacherId === teacherId && p.month === month)
  const collected = sum(lines.filter((l) => l.teacherId === teacherId && l.month === month))
  const gross = percent === null ? 0 : Math.round((collected * percent) / 100)
  const advances = sum(own.filter((p) => p.kind === "advance"))
  const salary = sum(own.filter((p) => p.kind === "salary"))
  // Below zero: advances were higher than the month's pay.
  return { collected, gross, advances, salary, remaining: gross - advances - salary }
}

export type PreviewPayment = { studentId: string; student: string; classCode: string; receipt: string; date: string; description: string; amount: number }
/** A student's month in one class, as the tuition page shows it. */
export type PreviewStudent = { studentId: string; student: string; classCode: string; fee: number | null; invoiced: number | null; paid: number | null }
export type PreviewStatus = "paid" | "part" | "unpaid" | "earlier" | "free" | "no_invoice"
export type PreviewRow = { studentId: string; student: string; payments: PreviewPayment[]; collected: number; owed: number; status: PreviewStatus }

/**
 * Who paid tuition in the month, class by class, and who did not: what a
 * teacher's pay rests on. `owed` holds unpaid invoices by student and class.
 */
export function payPreview(classes: { code: string; name: string }[], students: PreviewStudent[], payments: PreviewPayment[], owed: { studentId: string; classCode: string; amount: number }[]) {
  const sum = (rows: { amount: number }[]) => rows.reduce((total, row) => total + row.amount, 0)
  // A payment counts for the class it was made for, even when that class has another lead teacher or is over.
  const codes = [...new Set([...classes.map((c) => c.code), ...payments.map((p) => p.classCode)])].sort()
  return codes
    .map((code) => {
      const inClass = <T extends { classCode: string }>(rows: T[]) => rows.filter((r) => r.classCode === code)
      const people = new Map([...inClass(payments), ...inClass(students)].map((r) => [r.studentId, r.student]))
      const rows = [...people].map(([studentId, student]): PreviewRow => {
        const own = <T extends { studentId: string }>(list: T[]) => list.filter((r) => r.studentId === studentId)
        const received = own(inClass(payments))
        const collected = sum(received)
        const debt = sum(own(inClass(owed)))
        const month = own(inClass(students))[0]
        const status: PreviewStatus =
          collected > 0 ? (debt > 0 ? "part" : "paid") : debt > 0 ? "unpaid" : month?.invoiced ? "earlier" : month?.fee === 0 ? "free" : "no_invoice"
        return { studentId, student, payments: received, collected, owed: debt, status }
      })
      const order = ["paid", "part", "unpaid", "no_invoice", "earlier", "free"]
      rows.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.student.localeCompare(b.student, "vi"))
      return {
        code,
        name: classes.find((c) => c.code === code)?.name ?? "",
        rows,
        payers: rows.filter((r) => r.collected > 0).length,
        collected: rows.reduce((total, r) => total + r.collected, 0),
        owed: rows.reduce((total, r) => total + r.owed, 0),
      }
    })
    .filter((c) => c.rows.length > 0)
}
export type PreviewClass = ReturnType<typeof payPreview>[number]

/** The month asked for ("YYYY-MM"; else the current one) and all months to choose from, newest first. */
export function payMonths(requested: string | undefined, today: string, firstYear: number) {
  const current = today.slice(0, 7)
  const months: string[] = []
  for (let y = Number(current.slice(0, 4)); y >= firstYear; y--)
    for (let m = y === Number(current.slice(0, 4)) ? Number(current.slice(5)) : 12; m >= 1; m--) months.push(`${y}-${String(m).padStart(2, "0")}`)
  return { current, months, month: requested && months.includes(requested) ? requested : current }
}
