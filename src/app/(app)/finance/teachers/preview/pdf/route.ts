import { NextResponse, type NextRequest } from "next/server"

import { payPreviewPdf } from "@/features/finance/pay-preview-pdf"
import { loadPayPreview, loadTeacherPay } from "@/features/finance/server/teacher-pay-service"
import { payMonths, teacherMonth } from "@/features/finance/teacher-pay"
import { FIRST_TAX_YEAR } from "@/features/finance/year"
import { getT } from "@/i18n/server"
import { can } from "@/lib/auth/permissions"
import { getCurrentUser } from "@/lib/auth/session"
import { todayInAcademy } from "@/lib/dates"
import { formatDate } from "@/lib/format"
import { createClient } from "@/lib/supabase/server"

/** One teacher's month as a PDF to send to them: only their own classes and pay. */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser()
  const t = await getT()
  if (!user) return new NextResponse(t("Sign in first."), { status: 401 })
  if (!can(user.permissions, "finance.read")) return new NextResponse(t("Not found."), { status: 404 })
  const params = request.nextUrl.searchParams
  const today = todayInAcademy()
  const { month } = payMonths(params.get("month") ?? undefined, today, FIRST_TAX_YEAR)
  const db = await createClient()
  const { teachers, tuition, paid } = await loadTeacherPay(db, Number(month.slice(0, 4)))
  const teacher = teachers.find((x) => x.id === params.get("teacher"))
  if (!teacher) return new NextResponse(t("Not found."), { status: 404 })

  const file = await payPreviewPdf({
    teacher: teacher.name,
    month,
    percent: teacher.percent,
    figures: teacherMonth(teacher.id, teacher.percent, month, tuition, paid),
    classes: await loadPayPreview(db, teacher.id, month),
    printedOn: formatDate(today),
  })
  const name = `Thù lao ${month.slice(5)}-${month.slice(0, 4)} - ${teacher.name}`.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").slice(0, 120)
  return new NextResponse(file, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="thu-lao-${month}.pdf"; filename*=UTF-8''${encodeURIComponent(name)}.pdf`,
      // Names and debts: never cached by browsers or proxies.
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
