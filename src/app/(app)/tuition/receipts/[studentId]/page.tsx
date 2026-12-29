import { ArrowLeftIcon, ReceiptIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { z } from "zod"

import { PageHeader } from "@/components/layout/page-header"
import { SheetPrintStyle } from "@/components/shared/document-sheet"
import { EmptyState } from "@/components/shared/empty-state"
import { routes } from "@/config/routes"
import { getSiteSettings } from "@/features/site/server/site-service"
import { OutsidePaymentButton } from "@/features/tuition/components/outside-payment-button"
import { PrintButton } from "@/features/tuition/components/print-button"
import { ReceiptSheet } from "@/features/tuition/components/receipt-sheet"
import { ReceiptTable } from "@/features/tuition/components/receipt-table"
import { listPayments } from "@/features/tuition/server/payment-service"
import { getT } from "@/i18n/server"
import { can } from "@/lib/auth/permissions"
import { requireRouteAccess } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Tuition receipts") }
}

/** Every receipt of one student: a list on screen, and all of them in one print job. RLS limits families to their own. */
export default async function StudentReceiptsPage({ params }: PageProps<"/tuition/receipts/[studentId]">) {
  const t = await getT()
  const user = await requireRouteAccess(routes.studentReceipts)
  const { studentId } = await params
  if (!z.uuid().safeParse(studentId).success) notFound()
  const db = await createClient()
  const [payments, site] = await Promise.all([listPayments(db, { studentId, status: "completed" }), getSiteSettings(db)])
  const student = payments[0]?.student

  return (
    <div className="grid gap-6 print:block">
      <SheetPrintStyle />
      <div className="grid gap-4 print:hidden">
        <Link
          href={can(user.permissions, "tuition.read", ["all"]) ? routes.payments : routes.tuition}
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <ArrowLeftIcon className="size-4" aria-hidden /> {t("Back")}
        </Link>
        <PageHeader
          title={student ? t("Receipts of {name}", { name: student.full_name }) : t("Tuition receipts")}
          description={t("Every tuition payment received, newest first.")}
          actions={
            <>
              <OutsidePaymentButton user={user} studentId={studentId} />
              {payments.length > 0 && <PrintButton label="Print all receipts" />}
            </>
          }
        />
        {payments.length > 0 ? <ReceiptTable payments={payments} /> : <EmptyState icon={ReceiptIcon} title={t("No payments yet")} />}
      </div>
      <div className="hidden print:block">
        {payments.map((payment) => (
          <ReceiptSheet key={payment.id} payment={payment} phone={site?.contact_phone} />
        ))}
      </div>
    </div>
  )
}
