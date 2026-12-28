import {
  CalendarCheckIcon,
  CalendarClockIcon,
  ClipboardCheckIcon,
  ClockIcon,
  LockIcon,
  PresentationIcon,
  TriangleAlertIcon,
  UsersIcon,
  VideoIcon,
  WalletIcon,
  type LucideIcon,
} from "lucide-react"
import Link from "next/link"

import { MascotBanner } from "@/components/brand/mascot"
import { SubjectBadge } from "@/components/brand/subject-art"
import { Stagger, StaggerItem } from "@/components/motion/reveal"
import { SimpleTable } from "@/components/shared/simple-table"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { classAttendancePath, classPath, onlineSessionPath, routes } from "@/config/routes"
import { Empty, Heading, SeeAll } from "@/features/dashboard/components/student-home"
import type { Lesson, StaffDashboard } from "@/features/dashboard/server/staff-dashboard"
import { IncomeChart } from "@/features/finance/components/income-chart"
import { getT } from "@/i18n/server"
import { formatTime, WEEKDAYS } from "@/lib/dates"
import { formatDate } from "@/lib/format"
import { formatVnd } from "@/lib/money"
import { cn } from "@/lib/utils"

const PHASES: Record<Lesson["phase"], { label: string; className: string }> = {
  live: { label: "Happening now", className: "bg-leaf text-leaf-foreground" },
  later: { label: "Coming up", className: "bg-secondary text-secondary-foreground" },
  done: { label: "Finished", className: "bg-muted text-muted-foreground" },
}

/** Home of teachers and office staff: today first, then what needs attention. */
export async function StaffHome({ data, name, office, canTakeAttendance, children }: { data: StaffDashboard; name: string; office: boolean; canTakeAttendance: boolean; children?: React.ReactNode }) {
  const t = await getT()
  const percent = data.attendanceRate === null ? "—" : `${Math.round(data.attendanceRate * 100)}%`
  const chips = [
    { value: String(data.lessons.length), label: "Lessons today", href: routes.timetable },
    { value: String(data.students), label: "Class places taken", href: routes.classes },
    data.awaitingMarking !== null && { value: String(data.awaitingMarking), label: "To mark", href: routes.assignments },
    { value: percent, label: "Attendance", href: routes.attendance },
  ].filter((chip) => chip !== false)
  const tiles: { label: string; value: string; hint: string; icon: LucideIcon; href: string }[] = [
    { label: "Classes running", value: String(data.classes.filter((c) => c.status === "active").length), hint: t("{n} lessons today", { n: data.lessons.length }), icon: PresentationIcon, href: routes.classes },
    { label: "Class places taken", value: String(data.students), hint: data.newRegistrations ? t("{n} new registrations to call", { n: data.newRegistrations }) : t("Across all current classes"), icon: UsersIcon, href: data.newRegistrations ? routes.registrations : routes.students },
    { label: "Attendance", value: percent, hint: t("Last {days} days", { days: data.attendanceDays }), icon: CalendarCheckIcon, href: routes.attendance },
  ]
  if (data.finance) tiles.push({ label: "Collected this month", value: formatVnd(data.finance.collectedThisMonth), hint: t("From recorded payments"), icon: WalletIcon, href: routes.payments })
  const paused = data.debtors?.filter((d) => d.paused).length ?? 0

  return (
    <div className="grid gap-8">
      <MascotBanner title={name ? t("Welcome back, {name}!", { name }) : t("Welcome back!")}>
        <p>
          {data.lessons.length > 0 ? t("There are {n} lessons today.", { n: data.lessons.length }) : t("There are no lessons today.")} {t("Have a good day at work!")}
        </p>
        {!office && (
          <ul className="grid max-w-xl grid-cols-2 gap-2 sm:grid-cols-4">
            {chips.map((chip) => (
              <li key={chip.label}>
                <Link href={chip.href} className="bg-card border-gold/40 hover:border-gold grid h-full rounded-xl border p-3 transition-colors">
                  <span className="text-primary text-2xl font-bold tabular-nums">{chip.value}</span>
                  <span className="text-xs">{t(chip.label)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </MascotBanner>

      {office && (
        <Stagger className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {tiles.map((tile) => (
            <StaggerItem key={tile.label}>
              <Link href={tile.href} className="lift bg-card grid h-full content-start gap-1 rounded-2xl border p-4 shadow-sm sm:p-5">
                <span className="bg-secondary text-secondary-foreground mb-2 flex size-11 items-center justify-center rounded-xl">
                  <tile.icon className="size-5" aria-hidden />
                </span>
                <span className="text-sm">{t(tile.label)}</span>
                <span className="text-xl font-bold tabular-nums sm:text-2xl">{tile.value}</span>
                <span className="text-muted-foreground text-xs">{tile.hint}</span>
              </Link>
            </StaggerItem>
          ))}
        </Stagger>
      )}

      <section className="grid gap-3" aria-labelledby="today">
        <Heading id="today" title={t("Today's lessons")} link={{ href: routes.timetable, label: t("Timetable") }} />
        {data.lessons.length === 0 ? (
          <Card>
            <CardContent>
              <Empty icon={CalendarClockIcon} text={t("There are no lessons today.")} />
            </CardContent>
          </Card>
        ) : (
          <Stagger className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.lessons.map((lesson) => (
              <StaggerItem key={lesson.key} className="bg-card flex h-full flex-col gap-2 rounded-2xl border p-4 shadow-sm">
                <h3 className="font-heading leading-snug font-semibold">
                  {lesson.className}
                  {lesson.title && lesson.title !== lesson.className && <span className="text-muted-foreground font-sans font-normal"> · {lesson.title}</span>}
                </h3>
                <p className="flex items-center gap-2 text-sm tabular-nums">
                  <ClockIcon className="text-gold size-4" aria-hidden /> {lesson.startsAt}–{lesson.endsAt}
                  <Badge className={cn("ml-auto", PHASES[lesson.phase].className)}>{t(PHASES[lesson.phase].label)}</Badge>
                </p>
                <p className="flex items-center gap-2 text-sm">
                  <UsersIcon className="text-gold size-4" aria-hidden /> {t("{n} students", { n: lesson.studentCount })}
                </p>
                <div className="mt-auto flex flex-wrap gap-2 pt-2">
                  {lesson.sessionId ? (
                    <Button asChild variant={lesson.phase === "live" ? "leaf" : "default"} className="flex-1">
                      <Link href={onlineSessionPath(lesson.sessionId)}>
                        <VideoIcon aria-hidden /> {t("Open online class")}
                      </Link>
                    </Button>
                  ) : lesson.meetingUrl ? (
                    <Button asChild variant={lesson.phase === "live" ? "leaf" : "default"} className="flex-1">
                      <a href={lesson.meetingUrl} target="_blank" rel="noreferrer">
                        <VideoIcon aria-hidden /> {t("Open online class")}
                      </a>
                    </Button>
                  ) : (
                    <Button asChild className="flex-1">
                      <Link href={classPath(lesson.classId)}>{t("Open class")}</Link>
                    </Button>
                  )}
                  {canTakeAttendance && (
                    <Button asChild variant="outline" className="flex-1">
                      <Link href={classAttendancePath(lesson.classId, data.today)}>
                        <ClipboardCheckIcon aria-hidden /> {t("Take attendance")}
                      </Link>
                    </Button>
                  )}
                </div>
              </StaggerItem>
            ))}
          </Stagger>
        )}
      </section>

      {children}

      {data.classes.length > 0 && (
        <section className="grid gap-3" aria-labelledby="classes">
          <Heading id="classes" title={office ? t("Classes") : t("My classes")} link={{ href: routes.classes, label: t("See all") }} />
          <SimpleTable
            rows={data.classes.slice(0, 8)}
            rowKey={(c) => c.id}
            empty={null}
            columns={[
              {
                header: t("Class"),
                key: "class",
                cell: (c) => (
                  <Link href={classPath(c.id)} className="group flex items-center gap-3">
                    <SubjectBadge icon={c.course?.subject?.icon} className="size-8" />
                    <span className="grid">
                      <span className="font-medium group-hover:underline">{c.name}</span>
                      <span className="text-muted-foreground text-xs">{c.code}</span>
                    </span>
                  </Link>
                ),
              },
              {
                header: t("Schedule"),
                key: "schedule",
                cell: (c) =>
                  c.class_schedule_slots.length === 0
                    ? "—"
                    : [...c.class_schedule_slots]
                        .sort((a, b) => a.weekday - b.weekday)
                        .map((s) => `${t(WEEKDAYS[s.weekday - 1].short)} ${formatTime(s.starts_at)}`)
                        .join(", "),
              },
              { header: t("Students"), key: "students", cell: (c) => <span className="tabular-nums">{c.capacity ? `${c.studentCount}/${c.capacity}` : c.studentCount}</span> },
              {
                header: t("Online link"),
                key: "link",
                cell: (c) => {
                  const url = data.links.get(c.id)
                  return url ? (
                    <a href={url} target="_blank" rel="noreferrer" className="text-leaf inline-flex items-center gap-1.5 font-medium hover:underline">
                      <VideoIcon className="size-4" aria-hidden /> {t("Open")}
                    </a>
                  ) : (
                    "—"
                  )
                },
              },
              {
                header: t("Status"),
                key: "status",
                cell: (c) => <Badge className={c.status === "active" ? "bg-leaf text-leaf-foreground" : "bg-secondary text-secondary-foreground"}>{c.status === "active" ? t("Running") : t("Starting soon")}</Badge>,
              },
            ]}
          />
        </section>
      )}

      {data.debtors && (
        <section className="grid gap-3" aria-labelledby="debtors">
          <Heading id="debtors" title={t("Overdue tuition")} link={{ href: routes.tuitionDebts, label: t("See all") }} />
          {data.debtors.length === 0 ? (
            <Card>
              <CardContent>
                <Empty icon={WalletIcon} text={t("No overdue tuition. Well done!")} />
              </CardContent>
            </Card>
          ) : (
            <>
              <p className="border-amber-cta/40 border-l-amber-cta bg-amber-cta/8 flex flex-wrap items-center gap-2 rounded-xl border border-l-4 p-4 text-sm">
                <TriangleAlertIcon className="text-amber-cta size-5 shrink-0" aria-hidden />
                <span className="flex-1">
                  {t("{n} students owe {amount} past the due date.", { n: data.debtors.length, amount: formatVnd(data.debtors.reduce((sum, d) => sum + d.overdue_amount, 0)) })}
                </span>
                {paused > 0 && (
                  <Badge className="bg-amber-cta text-white dark:text-[#1e1208]">
                    <LockIcon aria-hidden /> {t("{n} paused", { n: paused })}
                  </Badge>
                )}
              </p>
              <SimpleTable
                rows={data.debtors.slice(0, 5)}
                rowKey={(d) => d.student_id}
                empty={null}
                columns={[
                  { header: t("Student"), key: "student", cell: (d) => <span className="font-medium">{d.student_name}</span> },
                  { header: t("Overdue"), key: "amount", cell: (d) => <span className="tabular-nums">{formatVnd(d.overdue_amount)}</span> },
                  { header: t("Due since"), key: "due", cell: (d) => formatDate(d.oldest_due_date) },
                  {
                    header: t("Lessons"),
                    key: "access",
                    cell: (d) =>
                      d.paused ? (
                        <Badge className="bg-amber-cta text-white dark:text-[#1e1208]">{t("Paused")}</Badge>
                      ) : (
                        <Badge variant="secondary">{d.pause_date ? t("Pause on {date}", { date: formatDate(d.pause_date) }) : t("Open")}</Badge>
                      ),
                  },
                ]}
              />
            </>
          )}
        </section>
      )}

      {data.finance && (
        <section className="grid gap-3" aria-labelledby="finance">
          <Heading id="finance" title={t("Income and household tax {year}", { year: data.finance.year })} link={{ href: routes.finance, label: t("See all") }} />
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>{t("Money in and out by month")}</CardTitle>
              {data.tax && <SeeAll href={routes.tax} label={t("Household tax")} />}
            </CardHeader>
            <CardContent className="grid gap-5 lg:grid-cols-[17rem_1fr]">
              <dl className="grid content-start gap-3 sm:grid-cols-3 lg:grid-cols-1">
                <Figure label={t("Money in")} value={formatVnd(data.finance.income)} />
                <Figure label={t("Money in less money out")} value={formatVnd(data.finance.income - data.finance.costs)} />
                {data.tax && (
                  <Figure
                    label={t("Estimated household tax")}
                    value={data.tax.exempt ? formatVnd(0) : formatVnd(data.tax.amount)}
                    hint={data.tax.exempt ? t("Within the tax-free limit of {amount} a year", { amount: formatVnd(data.tax.threshold) }) : t("Check with your tax office before filing.")}
                  />
                )}
              </dl>
              <div className="min-w-0">
                <IncomeChart data={data.finance.months} />
              </div>
            </CardContent>
          </Card>
        </section>
      )}
    </div>
  )
}

function Figure({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-muted/60 rounded-xl p-4">
      <dt className="text-sm">{label}</dt>
      <dd className="text-primary text-xl font-bold tabular-nums">{value}</dd>
      {hint && <dd className="text-muted-foreground mt-1 text-xs">{hint}</dd>}
    </div>
  )
}
