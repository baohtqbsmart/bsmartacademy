import {
  DatabaseBackupIcon,
  AlarmClockIcon,
  BanknoteIcon,
  BookOpenIcon,
  ChartColumnIcon,
  FileTextIcon,
  ReceiptTextIcon,
  TagsIcon,
  WalletIcon,
  CalendarCheckIcon,
  ClipboardListIcon,
  FileCheckIcon,
  KeyRoundIcon,
  LibraryBigIcon,
  LanguagesIcon,
  BookAIcon,
  NotebookTextIcon,
  PenLineIcon,
  VideoIcon,
  CalendarDaysIcon,
  LibraryIcon,
  GraduationCapIcon,
  LayoutDashboardIcon,
  PresentationIcon,
  PaletteIcon,
  FolderOpenIcon,
  TrendingUpIcon,
  HeartHandshakeIcon,
  HouseIcon,
  GaugeIcon,
  SparklesIcon,
  FileBarChartIcon,
  MegaphoneIcon,
  MessagesSquareIcon,
  ShieldCheckIcon,
  UsersIcon,
  UsersRoundIcon,
  AwardIcon,
  BookMarkedIcon,
  ScrollTextIcon,
  GlobeIcon,
  NewspaperIcon,
  ReceiptIcon,
  HandCoinsIcon,
  LandmarkIcon,
  LifeBuoyIcon,
  ClipboardPenIcon,
  StarIcon,
  PiggyBankIcon,
  type LucideIcon,
} from "lucide-react"

import { canAccessRoute } from "@/config/access"
import { routes } from "@/config/routes"
import type { PermissionGrants } from "@/lib/auth/permissions"

export type NavItem = {
  title: string
  href: string
  icon: LucideIcon
}

export type NavSection = {
  label: string
  icon: LucideIcon
  items: NavItem[]
}

/**
 * Top menu: one dropdown per section, or a plain link when a section holds one page. Add an entry only when the route exists. Visibility is
 * derived from config/access.ts, the same rules the pages enforce.
 */
export const navigation: NavSection[] = [
  {
    label: "Overview",
    icon: HouseIcon,
    items: [
      { title: "Dashboard", href: routes.dashboard, icon: LayoutDashboardIcon },
      { title: "Admin dashboard", href: routes.adminDashboard, icon: GaugeIcon },
      { title: "Reports", href: routes.reports, icon: FileBarChartIcon },
      { title: "My family", href: routes.family, icon: HeartHandshakeIcon },
      { title: "Progress", href: routes.analytics, icon: TrendingUpIcon },
      { title: "Certificates", href: routes.certificates, icon: AwardIcon },
    ],
  },
  {
    label: "Academics",
    icon: PresentationIcon,
    items: [
      { title: "Timetable", href: routes.timetable, icon: CalendarDaysIcon },
      { title: "Online classes", href: routes.online, icon: VideoIcon },
      { title: "Attendance", href: routes.attendance, icon: CalendarCheckIcon },
      { title: "Assignments", href: routes.assignments, icon: ClipboardListIcon },
      { title: "Tests", href: routes.tests, icon: FileCheckIcon },
      { title: "Question bank", href: routes.questionBank, icon: LibraryBigIcon },
      { title: "Lesson designer", href: routes.designs, icon: PaletteIcon },
      { title: "Material library", href: routes.library, icon: FolderOpenIcon },
      { title: "AI assistant", href: routes.ai, icon: SparklesIcon },
      { title: "Classes", href: routes.classes, icon: PresentationIcon },
      { title: "Courses", href: routes.courses, icon: BookOpenIcon },
      { title: "Subjects & levels", href: routes.subjects, icon: LibraryIcon },
    ],
  },
  {
    label: "People",
    icon: UsersIcon,
    items: [
      { title: "Registrations", href: routes.registrations, icon: ClipboardPenIcon },
      { title: "Students", href: routes.students, icon: GraduationCapIcon },
      { title: "Parents", href: routes.parents, icon: UsersRoundIcon },
      { title: "Teachers", href: routes.teachers, icon: UsersIcon },
      { title: "Class ratings", href: routes.classReviews, icon: StarIcon },
    ],
  },
  {
    label: "Finance",
    icon: WalletIcon,
    items: [
      { title: "Tuition", href: routes.tuition, icon: WalletIcon },
      { title: "Monthly tuition", href: routes.tuitionMonthly, icon: CalendarDaysIcon },
      { title: "Student tuition", href: routes.tuitionStudents, icon: ReceiptTextIcon },
      { title: "Overdue & reminders", href: routes.tuitionDebts, icon: AlarmClockIcon },
      { title: "Invoices", href: routes.invoices, icon: FileTextIcon },
      { title: "Tuition receipts", href: routes.payments, icon: BanknoteIcon },
      { title: "Tuition plans", href: routes.tuitionPlans, icon: TagsIcon },
      { title: "Tuition report", href: routes.tuitionReports, icon: ChartColumnIcon },
      { title: "Income & expenses", href: routes.finance, icon: PiggyBankIcon },
      { title: "Teacher pay", href: routes.teacherPay, icon: HandCoinsIcon },
      { title: "Expenses", href: routes.expenses, icon: ReceiptIcon },
      { title: "Household tax", href: routes.tax, icon: LandmarkIcon },
    ],
  },
  {
    label: "English",
    icon: LanguagesIcon,
    items: [
      { title: "English dashboard", href: routes.english, icon: LanguagesIcon },
      { title: "Vocabulary", href: routes.vocabulary, icon: BookAIcon },
      { title: "Lessons", href: routes.lessons, icon: NotebookTextIcon },
      { title: "Writing & speaking", href: routes.assessments, icon: PenLineIcon },
      { title: "Dictionary", href: routes.dictionary, icon: BookMarkedIcon },
    ],
  },
  {
    label: "Communication",
    icon: MessagesSquareIcon,
    items: [
      { title: "Announcements", href: routes.announcements, icon: MegaphoneIcon },
      { title: "Messages", href: routes.messages, icon: MessagesSquareIcon },
      { title: "Help & support", href: routes.support, icon: LifeBuoyIcon },
    ],
  },
  {
    label: "Administration",
    icon: ShieldCheckIcon,
    items: [
      { title: "Users & roles", href: routes.users, icon: ShieldCheckIcon },
      { title: "Student accounts", href: routes.studentAccounts, icon: KeyRoundIcon },
      { title: "Website", href: routes.website, icon: GlobeIcon },
      { title: "Articles", href: routes.adminArticles, icon: NewspaperIcon },
      { title: "Audit log", href: routes.audit, icon: ScrollTextIcon },
      { title: "Backup", href: routes.backup, icon: DatabaseBackupIcon },
    ],
  },
]

/**
 * Students get a shorter, task-first menu (the brand mock-ups): learning first,
 * then what they follow up on. Every entry still goes through config/access.ts.
 */
export const learnerNavigation: NavSection[] = [
  {
    label: "Home",
    icon: HouseIcon,
    items: [{ title: "Home", href: routes.dashboard, icon: LayoutDashboardIcon }],
  },
  {
    label: "My courses",
    icon: BookOpenIcon,
    items: [
      { title: "My courses", href: routes.classes, icon: BookOpenIcon },
      { title: "Timetable", href: routes.timetable, icon: CalendarDaysIcon },
      { title: "Online classes", href: routes.online, icon: VideoIcon },
      { title: "Attendance", href: routes.attendance, icon: CalendarCheckIcon },
    ],
  },
  {
    label: "Lessons & homework",
    icon: ClipboardListIcon,
    items: [
      { title: "Assignments", href: routes.assignments, icon: ClipboardListIcon },
      { title: "Tests", href: routes.tests, icon: FileCheckIcon },
      { title: "Materials", href: routes.library, icon: FolderOpenIcon },
    ],
  },
  {
    label: "English",
    icon: LanguagesIcon,
    items: [
      { title: "English dashboard", href: routes.english, icon: LanguagesIcon },
      { title: "Vocabulary", href: routes.vocabulary, icon: BookAIcon },
      { title: "Lessons", href: routes.lessons, icon: NotebookTextIcon },
      { title: "Writing & speaking", href: routes.assessments, icon: PenLineIcon },
      { title: "Dictionary", href: routes.dictionary, icon: BookMarkedIcon },
    ],
  },
  {
    label: "Grades",
    icon: AwardIcon,
    items: [
      { title: "Learning progress", href: routes.analytics, icon: TrendingUpIcon },
      { title: "Certificates", href: routes.certificates, icon: AwardIcon },
    ],
  },
  {
    label: "Tuition",
    icon: WalletIcon,
    items: [{ title: "Tuition", href: routes.tuition, icon: WalletIcon }],
  },
  {
    label: "Help",
    icon: LifeBuoyIcon,
    items: [
      { title: "Announcements", href: routes.announcements, icon: MegaphoneIcon },
      { title: "Help & support", href: routes.support, icon: LifeBuoyIcon },
    ],
  },
]

/** Website members: what they signed up for, and how to enrol. */
export const memberNavigation: NavSection[] = [
  {
    label: "Learning",
    icon: BookOpenIcon,
    items: [
      { title: "Dashboard", href: routes.dashboard, icon: LayoutDashboardIcon },
      { title: "Free lessons", href: routes.resources, icon: NotebookTextIcon },
      { title: "Dictionary", href: routes.dictionary, icon: BookMarkedIcon },
      { title: "Courses", href: routes.programs, icon: BookOpenIcon },
      { title: "Register for a course", href: routes.enrol, icon: ClipboardPenIcon },
      { title: "Help & support", href: routes.support, icon: LifeBuoyIcon },
    ],
  },
]

export function navigationFor(grants: PermissionGrants, roleCode?: string): NavSection[] {
  return (roleCode === "student" ? learnerNavigation : roleCode === "member" ? memberNavigation : navigation)
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => canAccessRoute(grants, item.href)),
    }))
    .filter((section) => section.items.length > 0)
}
