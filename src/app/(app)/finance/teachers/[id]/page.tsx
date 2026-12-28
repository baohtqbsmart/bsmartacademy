import { ArrowLeftIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { z } from "zod"

import { SheetPrintStyle } from "@/components/shared/document-sheet"
import { routes } from "@/config/routes"
import { TeacherVoucherSheet } from "@/features/finance/components/teacher-voucher-sheet"
import { getTeacherVoucher } from "@/features/finance/server/teacher-pay-service"
import { PrintButton } from "@/features/tuition/components/print-button"
import { getT } from "@/i18n/server"
import { requireRouteAccess } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Teacher pay voucher") }
}

export default async function TeacherVoucherPage({ params }: PageProps<"/finance/teachers/[id]">) {
  const t = await getT()
  await requireRouteAccess(routes.teacherVoucher)
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const voucher = await getTeacherVoucher(await createClient(), id)
  if (!voucher) notFound()

  return (
    <div className="grid grid-cols-1 gap-4 print:block">
      <SheetPrintStyle size="A4" />
      <div className="flex items-center justify-between print:hidden">
        <Link href={`${routes.teacherPay}?month=${voucher.month}`} className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm">
          <ArrowLeftIcon className="size-4" aria-hidden /> {t("Teacher pay")}
        </Link>
        <PrintButton label="Print voucher" />
      </div>
      <TeacherVoucherSheet voucher={voucher} />
    </div>
  )
}
