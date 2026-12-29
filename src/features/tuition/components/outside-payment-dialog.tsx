"use client"

import { BanknoteIcon } from "lucide-react"
import { useState } from "react"

import { ActionDialog } from "@/components/shared/action-dialog"
import { Field, OptionSelect, type Option } from "@/components/shared/option-select"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { PAYMENT_METHOD_LABELS } from "@/config/labels"
import { recordOutsidePaymentAction } from "@/features/tuition/actions"
import { PAYMENT_METHOD_VALUES } from "@/features/tuition/schemas"
import { useT } from "@/i18n/client"
import { formatDate } from "@/lib/format"
import { formatVnd } from "@/lib/money"

type OpenInvoice = { id: string; studentId: string; description: string; dueDate: string; remaining: number }

export function OutsidePaymentDialog({
  students,
  invoices,
  today,
  studentId: fixed,
  canCharge,
}: {
  students: Option[]
  invoices: OpenInvoice[]
  today: string
  /** On a student's own page. */
  studentId?: string
  /** May also enter money that has no invoice yet. */
  canCharge: boolean
}) {
  const t = useT()
  const [studentId, setStudentId] = useState("")
  const [chosen, setChosen] = useState<string[]>([])
  const [charge, setCharge] = useState("")
  const [amount, setAmount] = useState("")
  const [paidOn, setPaidOn] = useState(today)
  const [method, setMethod] = useState("cash")
  const [reference, setReference] = useState("")
  const [notes, setNotes] = useState("")

  const own = invoices.filter((i) => i.studentId === studentId)
  const sum = (ids: string[]) => own.filter((i) => ids.includes(i.id)).reduce((total, i) => total + i.remaining, 0)

  function pick(student: string) {
    const open = invoices.filter((i) => i.studentId === student)
    // What is due by now, or else the next one.
    const due = open.filter((i) => i.dueDate <= today)
    const first = due.length > 0 ? due : open.slice(0, 1)
    setStudentId(student)
    setChosen(first.map((i) => i.id))
    setAmount(first.length > 0 ? String(first.reduce((total, i) => total + i.remaining, 0)) : "")
    setCharge("")
  }

  function toggle(id: string, on: boolean) {
    const next = on ? [...chosen, id] : chosen.filter((x) => x !== id)
    setChosen(next)
    setAmount(next.length > 0 ? String(sum(next)) : "")
  }

  return (
    <ActionDialog
      trigger={
        <Button>
          <BanknoteIcon aria-hidden /> {t("Enter tuition paid")}
        </Button>
      }
      title={t("Enter tuition paid outside the website")}
      description={t("For cash or a transfer the academy has already received. A receipt is made and the debt goes down at once.")}
      submitLabel={t("Save and make the receipt")}
      successMessage={t("Payment recorded.")}
      onOpen={() => {
        pick(fixed ?? "")
        setPaidOn(today)
        setMethod("cash")
        setReference("")
        setNotes("")
      }}
      onSubmit={() => recordOutsidePaymentAction({ studentId, invoiceIds: chosen, chargeDescription: chosen.length > 0 ? "" : charge, amount, paidOn, method, reference, notes })}
    >
      {!fixed && (
        <Field id="outside-student" label={t("Student")}>
          <OptionSelect id="outside-student" value={studentId} onChange={pick} options={students} placeholder={t("Choose a student")} />
        </Field>
      )}
      {studentId && (
        <>
          {own.length > 0 && (
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm font-medium">{t("Paid for")}</legend>
              <div className="grid max-h-48 gap-1 overflow-y-auto rounded-md border p-2">
                {own.map((i) => (
                  <label key={i.id} className="hover:bg-muted flex cursor-pointer items-start gap-2 rounded px-2 py-1.5 text-sm">
                    <Checkbox className="mt-0.5" checked={chosen.includes(i.id)} onCheckedChange={(on) => toggle(i.id, on === true)} />
                    <span className="min-w-0 flex-1">
                      {i.description}
                      <span className="text-muted-foreground block text-xs">{t("Due {date}", { date: formatDate(i.dueDate) })}</span>
                    </span>
                    <span className="tabular-nums">{formatVnd(i.remaining)}</span>
                  </label>
                ))}
              </div>
              {chosen.length > 1 && <p className="text-muted-foreground text-xs">{t("If less was paid, the oldest one is settled first. Each invoice gets its own receipt.")}</p>}
            </fieldset>
          )}
          {chosen.length === 0 &&
            (canCharge ? (
              <Field id="outside-charge" label={own.length > 0 ? t("Or something without an invoice") : t("Paid for")}>
                <Input id="outside-charge" value={charge} maxLength={300} onChange={(e) => setCharge(e.target.value)} placeholder={t("e.g. Tuition for January 2027")} />
              </Field>
            ) : (
              <p className="text-muted-foreground text-sm">{t("Choose an invoice. This student has {count} unpaid invoices.", { count: own.length })}</p>
            ))}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="outside-amount" label={t("Amount (₫)")}>
              <Input id="outside-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field id="outside-date" label={t("Date received")}>
              <Input id="outside-date" type="date" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} />
            </Field>
            <Field id="outside-method" label={t("Method")}>
              <OptionSelect id="outside-method" value={method} onChange={setMethod} options={PAYMENT_METHOD_VALUES.map((m) => ({ id: m, label: PAYMENT_METHOD_LABELS[m] }))} placeholder={t("Method")} />
            </Field>
            {method !== "cash" && (
              <Field id="outside-reference" label={t("Transaction reference")}>
                <Input id="outside-reference" value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} placeholder={t("Bank transfer code")} />
              </Field>
            )}
          </div>
          <Field id="outside-notes" label={t("Notes")}>
            <Input id="outside-notes" value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </>
      )}
    </ActionDialog>
  )
}
