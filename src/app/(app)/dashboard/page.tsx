import { BanknoteIcon, CalendarCheckIcon, ClipboardListIcon, ClipboardPenIcon, CloudUploadIcon, FileBarChartIcon, PenLineIcon, ReceiptIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { MascotBanner } from "@/components/brand/mascot"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { canAccessRoute } from "@/config/access"
import { navigationFor } from "@/config/navigation"
import { routes } from "@/config/routes"
import { BackupReminder } from "@/features/backup/components/backup-reminder"
import { MemberHome } from "@/features/dashboard/components/member-home"
import { StaffHome } from "@/features/dashboard/components/staff-home"
import { QuickActions, StudentHome } from "@/features/dashboard/components/student-home"
import { listPublicLessons, listPublishedArticles } from "@/features/site/server/content-service"
import { loadStaffDashboard } from "@/features/dashboard/server/staff-dashboard"
import { loadStudentDashboard } from "@/features/dashboard/server/student-dashboard"
import { getOwnStudentId } from "@/features/students/server/student-service"
import { getT } from "@/i18n/server"
import { can } from "@/lib/auth/permissions"
import { requireUser } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Dashboard") }
}

/** What staff do most; each shows only to those who may open the page. */
const STAFF_ACTIONS = [
  { label: "Upload materials", href: routes.libraryNew, icon: CloudUploadIcon },
  { label: "Give homework", href: routes.assignmentNew, icon: ClipboardListIcon },
  { label: "Attendance", href: routes.attendance, icon: CalendarCheckIcon },
  { label: "Marks and comments", href: routes.assessments, icon: PenLineIcon },
  { label: "Registrations", href: routes.registrations, icon: ClipboardPenIcon },
  { label: "Payments", href: routes.payments, icon: BanknoteIcon },
  { label: "Expenses", href: routes.expenses, icon: ReceiptIcon },
  { label: "Reports", href: routes.reports, icon: FileBarChartIcon },
]

export default async function DashboardPage() {
  const [t, user] = await Promise.all([getT(), requireUser()])
  const db = await createClient()
  // Students see their learning, staff their day; families and members get shortcuts.
  const ownStudentId = user.roleCode === "student" ? await getOwnStudentId(db, user.id) : null
  const studentData = ownStudentId ? await loadStudentDashboard(db, ownStudentId) : null
  const staff = !(["student", "parent", "member"] as string[]).includes(user.roleCode)
  const staffData = staff ? await loadStaffDashboard(db, user.permissions) : null
  const shortcuts = navigationFor(user.permissions, user.roleCode)
    .flatMap((section) => section.items)
    .filter((item) => item.href !== routes.dashboard && item.href !== routes.profile && item.href !== routes.notifications)
    .slice(0, 8)

  return (
    <>
      {!studentData && !staffData && (
        <MascotBanner title={user.fullName ? t("Hello, {name}!", { name: user.fullName }) : t("Welcome")}>
          <p>{user.roleCode === "parent" ? t("Follow your child's lessons, results and tuition here.") : t("Have a great day of learning!")}</p>
          {user.roleCode === "parent" && canAccessRoute(user.permissions, routes.family) && (
            <div>
              <Button asChild size="lg" variant="leaf">
                <Link href={routes.family}>{t("See my child")}</Link>
              </Button>
            </div>
          )}
        </MascotBanner>
      )}

      <BackupReminder user={user} />

      {!user.fullName && (
        <Card className="border-primary/30 bg-primary/5">
          <CardHeader>
            <CardTitle>{t("Complete your profile")}</CardTitle>
            <CardDescription>{t("Add your name so teachers and classmates recognise you.")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild size="sm">
              <Link href={routes.profile}>{t("Edit profile")}</Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {user.roleCode === "member" ? (
        <MemberHome lessons={await listPublicLessons(db)} articles={await listPublishedArticles(db, 3)} />
      ) : studentData ? (
        <StudentHome data={studentData} name={user.fullName} />
      ) : user.roleCode === "student" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("Your account is not linked to a student record yet.")}</CardTitle>
            <CardDescription>{t("Please contact the academy office.")}</CardDescription>
          </CardHeader>
        </Card>
      ) : staffData ? (
        <StaffHome
          data={staffData}
          name={user.fullName}
          office={can(user.permissions, "classes.read", ["all"])}
          canTakeAttendance={can(user.permissions, "attendance.write")}
        >
          <QuickActions actions={STAFF_ACTIONS.filter((action) => canAccessRoute(user.permissions, action.href)).slice(0, 8)} />
        </StaffHome>
      ) : (
        shortcuts.length > 0 && (
          <QuickActions actions={shortcuts.map((item) => ({ label: item.title, href: item.href, icon: item.icon }))} />
        )
      )}
    </>
  )
}
