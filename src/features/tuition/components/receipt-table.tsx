import { PrinterIcon } from "lucide-react"
import Link from "next/link"

import { SimpleTable } from "@/components/shared/simple-table"
import { Button } from "@/components/ui/button"
import { receiptPath } from "@/config/routes"
import type { PaymentListRow } from "@/features/tuition/server/payment-service"
import { getT } from "@/i18n/server"
import { formatDate } from "@/lib/format"
import { formatVnd } from "@/lib/money"

/** Receipts of one student. */
export async function ReceiptTable({ payments }: { payments: PaymentListRow[] }) {
  const t = await getT()
  return (
    <SimpleTable
      rows={payments}
      rowKey={(p) => p.id}
      empty={null}
      footer={
        <p className="text-muted-foreground text-sm tabular-nums">
          {t("{n} receipts · {total}", { n: payments.length, total: formatVnd(payments.reduce((sum, p) => sum + p.amount, 0)) })}
        </p>
      }
      columns={[
        { header: "Receipt", cell: (p) => <span className="font-mono text-xs">{p.receipt_number}</span> },
        { header: "Date", cell: (p) => formatDate(p.paid_on) },
        { header: "Description", cell: (p) => <span className="block min-w-40 whitespace-normal">{p.invoice?.description}</span> },
        { header: "Amount", cell: (p) => <span className="font-medium tabular-nums">{formatVnd(p.amount)}</span> },
        {
          header: "",
          key: "print",
          cell: (p) => (
            <Button variant="outline" size="sm" asChild>
              <Link href={receiptPath(p.id)}>
                <PrinterIcon aria-hidden /> {t("View receipt")}
              </Link>
            </Button>
          ),
        },
      ]}
    />
  )
}
