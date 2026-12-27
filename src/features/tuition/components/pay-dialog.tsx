"use client"

import { CheckIcon, CopyIcon, HourglassIcon, QrCodeIcon } from "lucide-react"
import Image from "next/image"
import Link from "next/link"
import { useState } from "react"
import { toast } from "sonner"

import { ActionDialog } from "@/components/shared/action-dialog"
import { Field } from "@/components/shared/option-select"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { routes } from "@/config/routes"
import { reportTransferAction } from "@/features/tuition/actions"
import type { PaymentRequest } from "@/features/tuition/server/followup-service"
import { useT } from "@/i18n/client"
import { todayInAcademy } from "@/lib/dates"
import { formatDate } from "@/lib/format"
import { formatVnd } from "@/lib/money"

export function CopyButton({ text, label }: { text: string; label: string }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        } catch {
          toast.error(t("Could not copy. Select the text and copy it instead."))
        }
      }}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </Button>
  )
}

/** One unpaid invoice: the amount, a QR code to scan and "I have transferred". */
export function PayCard({ request, pending, showStudent }: { request: PaymentRequest; pending: boolean; showStudent?: boolean }) {
  const t = useT()
  return (
    <div className="bg-card flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
      <div className="grid gap-0.5">
        <span className="text-xl font-semibold tabular-nums">{formatVnd(request.amount)}</span>
        <span className="text-sm">{request.description}</span>
        <span className={request.overdue ? "text-destructive text-sm font-medium" : "text-sm"}>
          {request.overdue ? t("Overdue since {date}", { date: formatDate(request.dueDate) }) : t("Due {date}", { date: formatDate(request.dueDate) })}
        </span>
        <span className="text-muted-foreground text-xs">
          {request.invoiceNumber}
          {showStudent && ` · ${request.studentName}`}
        </span>
      </div>
      {pending ? (
        <span className="text-muted-foreground flex items-center gap-2 text-sm">
          <HourglassIcon className="size-4" aria-hidden /> {t("Transfer reported, being checked")}
        </span>
      ) : (
        <PayDialog request={request} />
      )}
    </div>
  )
}

function PayDialog({ request }: { request: PaymentRequest }) {
  const t = useT()
  const [transferredOn, setTransferredOn] = useState(todayInAcademy())
  const [amount, setAmount] = useState(String(request.amount))
  const { transfer } = request

  if (!transfer) {
    return (
      <Button variant="outline" asChild>
        <Link href={routes.support}>{t("Ask how to pay")}</Link>
      </Button>
    )
  }
  const rows = [
    { label: "Bank", value: transfer.bankName },
    { label: "Account number", value: transfer.account, copy: true },
    ...(transfer.holder ? [{ label: "Account holder", value: transfer.holder }] : []),
    { label: "Transfer content", value: transfer.content, copy: true },
  ]

  return (
    <ActionDialog
      trigger={
        <Button>
          <QrCodeIcon aria-hidden /> {t("Pay")}
        </Button>
      }
      title={t("Pay {amount}", { amount: formatVnd(request.amount) })}
      description={t("Scan the code with your banking app. When the transfer is done, tell us with the button below.")}
      submitLabel="I have transferred"
      successMessage={t("Thank you! We will check the transfer and send the receipt.")}
      onOpen={() => {
        setTransferredOn(todayInAcademy())
        setAmount(String(request.amount))
      }}
      onSubmit={() => reportTransferAction({ invoiceId: request.invoiceId, amount, transferredOn, reference: "" })}
    >
      <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-center">
        <Image src={transfer.qr} alt={t("VietQR code for this payment")} width={200} height={200} unoptimized className="mx-auto rounded-lg border bg-white p-1" />
        <dl className="grid gap-2 text-sm">
          {rows.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-2">
              <div className="grid">
                <dt className="text-muted-foreground text-xs">{t(row.label)}</dt>
                <dd className="font-medium break-all">{row.value}</dd>
              </div>
              {row.copy && <CopyButton text={row.value} label={t("Copy {label}", { label: t(row.label).toLowerCase() })} />}
            </div>
          ))}
        </dl>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="paid-amount" label="Amount transferred (₫)">
          <Input id="paid-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field id="paid-on" label="Date of transfer">
          <Input id="paid-on" type="date" max={todayInAcademy()} value={transferredOn} onChange={(e) => setTransferredOn(e.target.value)} />
        </Field>
      </div>
    </ActionDialog>
  )
}
