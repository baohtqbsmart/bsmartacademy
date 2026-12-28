import "server-only"

import { canAccessRoute } from "@/config/access"
import { routes } from "@/config/routes"
import { attendanceRate } from "@/features/attendance/summary"
import { listClasses } from "@/features/classes/server/class-service"
import { listExpenses, listRevenue, loadTaxYear } from "@/features/finance/server/finance-service"
import { byMonth } from "@/features/finance/tax"
import { listSessions } from "@/features/online/server/session-service"
import { listTimetableEntries } from "@/features/timetable/server/timetable-service"
import { listDebtors } from "@/features/tuition/server/followup-service"
import { can, type PermissionGrants } from "@/lib/auth/permissions"
import { addDays, isoWeekday, isWithin, todayInAcademy } from "@/lib/dates"
import { fromPostgrestError } from "@/lib/errors"
import type { DbClient } from "@/lib/supabase/types"

const ATTENDANCE_DAYS = 30

export type Lesson = {
  key: string
  classId: string
  sessionId: string | null
  title: string
  className: string
  startsAt: string
  endsAt: string
  studentCount: number
  meetingUrl: string | null
  phase: "live" | "later" | "done"
}

/**
 * The home screen of teachers and office staff. Every figure is a query run as
 * the caller, so a teacher counts their own classes and the office all of them;
 * money appears only for accounts that may open the finance pages.
 */
export async function loadStaffDashboard(db: DbClient, grants: PermissionGrants, now: Date = new Date()) {
  const today = todayInAcademy(now)
  const seesMoney = can(grants, "tuition.read", ["all"])
  const seesFinance = canAccessRoute(grants, routes.finance)
  const year = Number(today.slice(0, 4))
  const range = { from: `${year}-01-01`, to: `${year}-12-31` }

  const [classes, slots, sessions, awaiting, attendance, registrations, debtors, revenue, expenses, tax] = await Promise.all([
    canAccessRoute(grants, routes.classes) ? listClasses(db, { status: "current" }) : [],
    canAccessRoute(grants, routes.timetable) ? listTimetableEntries(db) : [],
    canAccessRoute(grants, routes.online) ? listSessions(db, { from: today, to: today }) : [],
    can(grants, "assignments.write") ? db.from("submissions").select("id, submission_grades(submission_id)").eq("status", "submitted") : null,
    can(grants, "attendance.read") ? db.rpc("attendance_summary", { date_from: addDays(today, 1 - ATTENDANCE_DAYS), date_to: today, group_by: "class" }) : null,
    canAccessRoute(grants, routes.registrations) ? db.from("registrations").select("id", { count: "exact", head: true }).eq("status", "new") : null,
    seesMoney ? listDebtors(db) : [],
    seesFinance ? listRevenue(db, "collected", range) : null,
    seesFinance ? listExpenses(db, range) : null,
    canAccessRoute(grants, routes.tax) ? loadTaxYear(db, year) : null,
  ])
  for (const result of [awaiting, attendance, registrations]) if (result?.error) throw fromPostgrestError(result.error)

  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" })
  const clock = time.format(now)
  const phase = (from: string, to: string): Lesson["phase"] => (clock < from ? "later" : clock <= to ? "live" : "done")
  const seats = new Map(classes.map((c) => [c.id, c.studentCount]))

  const online = sessions.filter((s) => s.status !== "cancelled")
  const covered = new Set(online.map((s) => s.class_id))
  const lessons: Lesson[] = [
    ...online.map((s) => {
      const [startsAt, endsAt] = [time.format(new Date(s.starts_at)), time.format(new Date(s.ends_at))]
      return {
        key: s.id,
        classId: s.class_id,
        sessionId: s.id,
        title: s.title,
        className: s.class?.name ?? "",
        startsAt,
        endsAt,
        studentCount: seats.get(s.class_id) ?? 0,
        meetingUrl: s.meeting_url,
        phase: s.status === "live" ? ("live" as const) : s.status === "ended" ? ("done" as const) : phase(startsAt, endsAt),
      }
    }),
    // A class with an online lesson today shows that lesson, not its weekly slot as well.
    ...slots
      .filter((s) => s.weekday === isoWeekday(today) && isWithin(today, s.start_date, s.end_date) && !covered.has(s.class_id))
      .map((s) => ({
        key: s.slot_id,
        classId: s.class_id,
        sessionId: null,
        title: s.course_name,
        className: s.class_name,
        startsAt: s.starts_at.slice(0, 5),
        endsAt: s.ends_at.slice(0, 5),
        studentCount: seats.get(s.class_id) ?? 0,
        meetingUrl: s.meeting_url,
        phase: phase(s.starts_at.slice(0, 5), s.ends_at.slice(0, 5)),
      })),
  ].sort((a, b) => a.startsAt.localeCompare(b.startsAt))

  const totals = (attendance?.data ?? []).reduce(
    (acc, r) => ({ present: acc.present + Number(r.present), late: acc.late + Number(r.late), absent: acc.absent + Number(r.absent), excused: acc.excused + Number(r.excused) }),
    { present: 0, late: 0, absent: 0, excused: 0 }
  )

  const month = today.slice(0, 7)
  const sum = (rows: { amount: number }[]) => rows.reduce((total, row) => total + row.amount, 0)
  const spent = expenses?.filter((e) => e.status === "completed") ?? []

  return {
    today,
    classes,
    links: new Map(slots.map((s) => [s.class_id, s.meeting_url])),
    lessons,
    students: classes.reduce((n, c) => n + c.studentCount, 0),
    awaitingMarking: awaiting ? (awaiting.data ?? []).filter((s) => !s.submission_grades).length : null,
    attendanceRate: attendance ? attendanceRate(totals) : null,
    attendanceDays: ATTENDANCE_DAYS,
    newRegistrations: registrations ? (registrations.count ?? 0) : null,
    debtors: seesMoney ? debtors : null,
    finance:
      revenue && expenses
        ? {
            year,
            collectedThisMonth: sum(revenue.filter((r) => r.entry_date.startsWith(month))),
            income: sum(revenue),
            costs: sum(spent),
            months: byMonth(
              revenue.map((r) => ({ date: r.entry_date, amount: r.amount })),
              spent.map((e) => ({ date: e.spent_on, amount: e.amount }))
            ).filter((m) => m.month <= Number(today.slice(5, 7))),
          }
        : null,
    tax: tax
      ? {
          exempt: tax.tax.exempt,
          amount: tax.tax.methods[tax.settings.method === "revenue" && !tax.tax.methods.revenue.allowed ? "income" : tax.settings.method].total,
          threshold: tax.settings.rules.exemptThreshold,
        }
      : null,
  }
}

export type StaffDashboard = Awaited<ReturnType<typeof loadStaffDashboard>>
