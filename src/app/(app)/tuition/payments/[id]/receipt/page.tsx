import { ArrowLeftIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { z } from "zod"

import { SheetPrintStyle } from "@/components/shared/document-sheet"
import { routes } from "@/config/routes"
import { getSiteSettings } from "@/features/site/server/site-service"
import { PrintButton } from "@/features/tuition/components/print-button"
import { ReceiptSheet } from "@/features/tuition/components/receipt-sheet"
import { getPayment } from "@/features/tuition/server/payment-service"
import { can } from "@/lib/auth/permissions"
import { requireRouteAccess } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"
import { getT } from "@/i18n/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Receipt") }
}

/**
 * Printable receipt (biên lai thu tiền). Students and parents can open receipts for
 * their own payments; RLS returns nothing for anyone else's (404).
 */
export default async function ReceiptPage({ params }: PageProps<"/tuition/payments/[id]/receipt">) {
  const t = await getT()
  const user = await requireRouteAccess(routes.receipt)
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const db = await createClient()
  const [payment, site] = await Promise.all([getPayment(db, id), getSiteSettings(db)])
  if (!payment) notFound()

  const backHref = can(user.permissions, "tuition.read", ["all"]) ? routes.payments : routes.tuition

  return (
    <div className="grid grid-cols-1 gap-4 print:block">
      <SheetPrintStyle />
      <div className="flex items-center justify-between print:hidden">
        <Link href={backHref} className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm">
          <ArrowLeftIcon className="size-4" aria-hidden /> {t("Back")}
        </Link>
        <PrintButton />
      </div>

      <ReceiptSheet payment={payment} phone={site?.contact_phone} />
    </div>
  )
}
