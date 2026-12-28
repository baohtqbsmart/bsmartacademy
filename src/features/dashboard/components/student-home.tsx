import {
  BellIcon,
  BookOpenIcon,
  CalendarClockIcon,
  ChevronRightIcon,
  ClipboardListIcon,
  FileTextIcon,
  FolderOpenIcon,
  VideoIcon,
  WalletIcon,
  type LucideIcon,
} from "lucide-react"
import Link from "next/link"

import { MascotBanner } from "@/components/brand/mascot"
import { SUBJECT_TONES, SubjectBadge, subjectIcon } from "@/components/brand/subject-art"
import { ProgressFill, Stagger, StaggerItem } from "@/components/motion/reveal"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { assignmentPath, classPath, libraryMaterialPath, onlineSessionPath, routes } from "@/config/routes"
import { SKILL_NAMES } from "@/features/analytics/metrics"
import { translateNotificationTitle } from "@/features/communication/notification-text"
import { courseProgress, type StudentDashboard } from "@/features/dashboard/server/student-dashboard"
import { StreakCard } from "@/features/progress/components/learning-path"
import { getT } from "@/i18n/server"
import { formatTime } from "@/lib/dates"
import { formatDate, formatDateTime } from "@/lib/format"
import { formatVnd } from "@/lib/money"
import { cn } from "@/lib/utils"

/** The skills shown on the home screen (pronunciation lives on the progress page). */
const HOME_SKILLS = ["listening", "reading", "speaking", "writing", "grammar", "vocabulary"] as const

export async function StudentHome({ data, name }: { data: StudentDashboard; name: string }) {
  const t = await getT()
  const lessons = data.todaySlots.length + data.todaySessions.length
  const next = data.todaySessions.find((s) => s.status === "live") ?? data.todaySessions.find((s) => s.status === "scheduled")
  const chips = [
    { label: "Average score", value: data.overall.averagePercent === null ? null : `${data.overall.averagePercent}%`, href: routes.analytics },
    { label: "Attendance", value: data.attendanceRate === null ? null : `${Math.round(data.attendanceRate * 100)}%`, href: routes.attendance },
    { label: "Learning streak", value: data.streak.current > 0 ? t("{n} days", { n: data.streak.current }) : null, href: routes.analytics },
  ].filter((chip) => chip.value !== null)
  const skills = HOME_SKILLS.map((skill) => ({ skill, value: data.skills.find((s) => s.skill === skill)?.averagePercent ?? null }))

  return (
    <div className="grid gap-8">
      <MascotBanner title={name ? t("Welcome back, {name}!", { name }) : t("Welcome back!")}>
        <p>
          {lessons > 0 ? t("You have {n} lessons today.", { n: lessons }) : t("No lessons today. Enjoy your free time!")}{" "}
          {data.open.length > 0 && t("{n} assignments are waiting for you.", { n: data.open.length })}
        </p>
        {chips.length > 0 && (
          <ul className="flex flex-wrap gap-2 text-sm">
            {chips.map((chip) => (
              <li key={chip.label}>
                <Link href={chip.href} className="bg-card/80 hover:bg-card inline-flex gap-1.5 rounded-lg px-3 py-1.5">
                  {t(chip.label)}: <strong className="tabular-nums">{chip.value}</strong>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <div>
          <Button asChild size="lg" variant="leaf">
            <Link href={next ? onlineSessionPath(next.id) : routes.classes}>{t("Start learning now")}</Link>
          </Button>
        </div>
      </MascotBanner>

      <section className="grid gap-3" aria-labelledby="my-courses">
        <Heading id="my-courses" title={t("My courses")} link={{ href: routes.classes, label: t("See all") }} />
        {data.classes.length === 0 ? (
          <Card>
            <CardContent>
              <Empty icon={BookOpenIcon} text={t("You are not in a class yet. The academy office will enrol you.")} />
            </CardContent>
          </Card>
        ) : (
          <Stagger className="grid gap-4 md:grid-cols-2">
            {data.classes.slice(0, 6).map((klass) => {
              const kind = subjectIcon(klass.course?.subject?.icon)
              const tone = SUBJECT_TONES[kind]
              const completed = data.completion.get(klass.id) ?? null
              const progress = completed ?? courseProgress(klass.start_date, klass.end_date, data.today)
              const lead = klass.class_members.find((m) => m.member_role === "lead_teacher")?.teacher?.full_name
              const session = data.todaySessions.find((s) => s.class_id === klass.id && s.status !== "ended")
              const slot = data.todaySlots.find((s) => s.class_id === klass.id)
              return (
                <StaggerItem key={klass.id} className={cn("bg-card flex h-full flex-col gap-3 rounded-2xl border-2 p-4 shadow-sm", tone.border)}>
                  <div className="flex items-center gap-3">
                    <SubjectBadge icon={kind} />
                    <h3 className={cn("font-heading min-w-0 flex-1 text-lg leading-tight font-bold", tone.text)}>{klass.course?.subject?.name ?? klass.name}</h3>
                    <Button asChild size="sm" variant="leaf">
                      <Link href={classPath(klass.id)} aria-label={t("Continue learning: {name}", { name: klass.name })}>
                        {t("Continue")}
                      </Link>
                    </Button>
                  </div>
                  {progress !== null && (
                    <div className="grid gap-1">
                      <div className="flex items-center gap-3">
                        <span className="bg-muted block h-2.5 flex-1 overflow-hidden rounded-full" aria-hidden>
                          <ProgressFill value={progress} className={cn("rounded-full", tone.solid)} />
                        </span>
                        <span className={cn("text-sm font-semibold tabular-nums", tone.text)}>{progress}%</span>
                      </div>
                      <span className="text-muted-foreground text-xs">
                        {completed !== null ? t("{value}% of the learning path completed", { value: progress }) : t("{value}% of the course calendar", { value: progress })}
                      </span>
                    </div>
                  )}
                  <p className="text-sm">
                    {klass.name}
                    {lead && <span className="text-muted-foreground"> · {t("Teacher:")} {lead}</span>}
                  </p>
                  {(session || slot) && (
                    <div className="mt-auto border-t pt-3">
                      {session ? (
                        <Button asChild variant="leaf" className="w-full">
                          <Link href={onlineSessionPath(session.id)}>
                            <VideoIcon aria-hidden /> {session.status === "live" ? t("Live now: join the class") : t("Online class at {time}", { time: formatDateTime(session.starts_at).slice(-5) })}
                          </Link>
                        </Button>
                      ) : slot?.meeting_url ? (
                        <Button asChild variant="leaf" className="w-full">
                          <a href={slot.meeting_url} target="_blank" rel="noreferrer">
                            <VideoIcon aria-hidden /> {t("Online class at {time}", { time: formatTime(slot.starts_at) })}
                          </a>
                        </Button>
                      ) : (
                        slot && (
                          <p className="text-leaf flex items-center gap-2 text-sm font-medium">
                            <CalendarClockIcon className="size-4" aria-hidden />
                            {t("Today")} {formatTime(slot.starts_at)}–{formatTime(slot.ends_at)}
                            {slot.room ? ` · ${slot.room}` : ""}
                          </p>
                        )
                      )}
                    </div>
                  )}
                </StaggerItem>
              )
            })}
          </Stagger>
        )}
      </section>

      <section className="grid gap-3" aria-labelledby="lessons-homework">
        <Heading id="lessons-homework" title={t("Lessons & homework")} />
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="gap-3">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>{t("Homework to hand in")}</CardTitle>
              <SeeAll href={routes.assignments} label={t("See all")} />
            </CardHeader>
            <CardContent>
              {data.open.length === 0 ? (
                <Empty icon={ClipboardListIcon} text={t("Nothing due. Well done!")} />
              ) : (
                <ul className="divide-y rounded-xl border">
                  {data.open.slice(0, 4).map((row) => (
                    <li key={row.key} className="flex flex-wrap items-center gap-3 p-3">
                      <ClipboardListIcon className="text-gold size-5 shrink-0" aria-hidden />
                      <span className="grid min-w-32 flex-1">
                        <span className="truncate text-sm font-medium">{row.assignment.title}</span>
                        <span className="text-muted-foreground text-xs">
                          {row.assignment.class?.name}
                          {row.assignment.due_at ? ` · ${t("due {dateTime}", { dateTime: formatDateTime(row.assignment.due_at) })}` : ""}
                        </span>
                      </span>
                      <Button asChild size="sm" variant="leaf">
                        <Link href={assignmentPath(row.assignment.id)}>{t("Do it now")}</Link>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <Card className="gap-3">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>{t("Lesson materials")}</CardTitle>
              <SeeAll href={routes.library} label={t("See all")} />
            </CardHeader>
            <CardContent>
              {data.materials.length === 0 ? (
                <Empty icon={FolderOpenIcon} text={t("Your teachers have not shared any materials yet.")} />
              ) : (
                <ul className="divide-y rounded-xl border">
                  {data.materials.map((material) => (
                    <li key={material.id} className="flex items-center gap-3 p-3">
                      <FileTextIcon className="text-leaf size-5 shrink-0" aria-hidden />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{material.title}</span>
                      <Button asChild size="sm" variant="outline">
                        <Link href={libraryMaterialPath(material.id)}>{t("Open")}</Link>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="grid gap-3" aria-labelledby="tuition-news">
        <Heading id="tuition-news" title={t("Tuition & notifications")} />
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="gap-3">
            <CardHeader>
              <CardTitle>{t("Tuition")}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              {data.tuition.invoices === 0 ? (
                <Empty icon={WalletIcon} text={t("No invoices yet.")} />
              ) : (
                <>
                  <dl className="grid gap-3 sm:grid-cols-2">
                    <div className="bg-muted/60 rounded-xl p-4">
                      <dt className="text-sm">{t("Paid so far")}</dt>
                      <dd className="text-leaf text-xl font-bold tabular-nums">{formatVnd(data.tuition.paid)}</dd>
                    </div>
                    <div className="bg-muted/60 rounded-xl p-4">
                      <dt className="text-sm">{t("Still to pay")}</dt>
                      <dd className={cn("text-xl font-bold tabular-nums", data.tuition.remaining > 0 && "text-[#b02a2a] dark:text-[#ef7b7b]")}>{formatVnd(data.tuition.remaining)}</dd>
                    </div>
                  </dl>
                  {data.tuition.next && (
                    <p className="border-gold/50 bg-gold/10 flex items-start gap-2 rounded-xl border p-3 text-sm">
                      <BellIcon className="text-gold mt-0.5 size-4 shrink-0" aria-hidden />
                      <span>{t("Next payment: {amount}, due {date}.", { amount: formatVnd(data.tuition.next.remaining), date: formatDate(data.tuition.next.due_date) })}</span>
                    </p>
                  )}
                  <div>
                    <Button asChild variant={data.tuition.remaining > 0 ? "leaf" : "outline"}>
                      <Link href={routes.tuition}>{data.tuition.remaining > 0 ? t("Pay now") : t("View tuition")}</Link>
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
          <Card className="gap-3">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>{t("Notifications")}</CardTitle>
              <SeeAll href={routes.notifications} label={t("See all")} />
            </CardHeader>
            <CardContent>
              {data.notifications.length === 0 ? (
                <Empty icon={BellIcon} text={t("No notifications yet")} />
              ) : (
                <ul className="grid gap-2">
                  {data.notifications.map((n) => (
                    <li key={n.id} className={cn("rounded-lg border p-3 text-sm", !n.read_at && "border-leaf/30 bg-leaf/5")}>
                      <span className={cn("block truncate", !n.read_at && "font-semibold")}>{translateNotificationTitle(t, n.title)}</span>
                      <span className="text-muted-foreground text-xs">{formatDateTime(n.created_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="grid gap-3" aria-labelledby="my-progress">
        <Heading id="my-progress" title={t("Learning progress")} link={{ href: routes.analytics, label: t("See all") }} />
        <div className="grid gap-4 lg:grid-cols-2">
          <StreakCard streak={data.streak} />
          {skills.some((s) => s.value !== null) && (
            <Card>
              <CardHeader>
                <CardTitle>{t("English skills")}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="grid gap-3 sm:grid-cols-2 sm:gap-x-6">
                  {skills.map(({ skill, value }) => (
                    <li key={skill} className="grid gap-1">
                      <span className="flex items-center justify-between text-sm">
                        {t(SKILL_NAMES[skill])}
                        <span className="text-muted-foreground tabular-nums">{value === null ? "—" : `${value}%`}</span>
                      </span>
                      <span className="bg-muted block h-2 overflow-hidden rounded-full" aria-hidden>
                        {value !== null && <ProgressFill value={value} className="bg-success rounded-full" />}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-muted-foreground mt-3 text-xs">{t("Published results of the last {days} days; “—” means no results yet.", { days: data.resultsDays })}</p>
              </CardContent>
            </Card>
          )}
        </div>
      </section>
    </div>
  )
}

/** Section title of the home screens. */
export function Heading({ id, title, link }: { id: string; title: string; link?: { href: string; label: string } }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <h2 id={id} className="text-primary text-lg font-bold sm:text-xl">
        {title}
      </h2>
      {link && <SeeAll {...link} />}
    </div>
  )
}

export async function QuickActions({ actions }: { actions: { label: string; href: string; icon: LucideIcon }[] }) {
  const t = await getT()
  return (
    <section aria-labelledby="quick-actions" className="grid gap-3">
      <Heading id="quick-actions" title={t("Quick actions")} />
      <Stagger inView className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {actions.map((action) => (
          <StaggerItem key={action.href}>
            <Link
              href={action.href}
              className="lift bg-card flex h-full flex-col items-center gap-2 rounded-xl border p-4 text-center text-sm font-medium"
            >
              <span className="bg-secondary text-secondary-foreground flex size-11 items-center justify-center rounded-full">
                <action.icon className="size-5" aria-hidden />
              </span>
              {t(action.label)}
            </Link>
          </StaggerItem>
        ))}
      </Stagger>
    </section>
  )
}

export function SeeAll({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="text-leaf hover:underline inline-flex shrink-0 items-center gap-0.5 text-sm font-medium">
      {label}
      <ChevronRightIcon className="size-3.5" aria-hidden />
    </Link>
  )
}

export function Empty({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <p className="text-muted-foreground flex flex-col items-center gap-2 py-6 text-center text-sm">
      <span className="bg-muted flex size-10 items-center justify-center rounded-full">
        <Icon className="size-5" aria-hidden />
      </span>
      {text}
    </p>
  )
}
