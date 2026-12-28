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
