"use client"

import { HandCoinsIcon, PercentIcon } from "lucide-react"
import { useState } from "react"

import { ActionDialog } from "@/components/shared/action-dialog"
import { Field, OptionSelect } from "@/components/shared/option-select"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PAYMENT_METHOD_LABELS } from "@/config/labels"
import { recordTeacherPayoutAction, saveTeacherRateAction } from "@/features/finance/actions"
import { EXPENSE_METHODS } from "@/features/finance/schemas"
import { useT } from "@/i18n/client"
import { todayInAcademy } from "@/lib/dates"

export function TeacherRateDialog({ teacherId, name, percent }: { teacherId: string; name: string; percent: number | null }) {
  const t = useT()
  const [value, setValue] = useState(String(percent ?? ""))
  return (
    <ActionDialog
      trigger={
        <Button variant="ghost" size="sm" aria-label={t("Change the share of {name}", { name })}>
          {percent === null ? (
            <>
              <PercentIcon aria-hidden /> {t("Set share")}
            </>
          ) : (
            `${percent}%`
          )}
        </Button>
      }
      title={t("Share of {name}", { name })}
      description={t("Percentage of the tuition collected that goes to the teacher. Vouchers already written keep their figures.")}
      submitLabel="Save"
      successMessage={t("Changes saved.")}
      onOpen={() => setValue(String(percent ?? ""))}
      onSubmit={() => saveTeacherRateAction({ teacherId, percent: value === "" ? undefined : value })}
    >
      <Field id="rate-percent" label="Share (%)">
        <Input id="rate-percent" type="number" min={0} max={100} step="0.5" value={value} onChange={(e) => setValue(e.target.value)} />
      </Field>
    </ActionDialog>
  )
}

/** Records an advance or the month's pay; the database refuses pay above what is left. */
export function TeacherPayoutDialog({ kind, teacherId, name, month, remaining }: { kind: "advance" | "salary"; teacherId: string; name: string; month: string; remaining: number }) {
  const t = useT()
  const empty = () => ({ amount: kind === "salary" ? String(remaining) : "", paidOn: todayInAcademy(), method: "bank_transfer", note: "" })
  const [values, setValues] = useState(empty)
  const set = (change: Partial<ReturnType<typeof empty>>) => setValues((current) => ({ ...current, ...change }))
  const [year, number] = month.split("-")
  const title = kind === "salary" ? t("Pay {name}", { name }) : t("Advance for {name}", { name })
  return (
    <ActionDialog
      trigger={
        <Button variant={kind === "salary" ? "default" : "outline"} size="sm" aria-label={title}>
          {kind === "salary" && <HandCoinsIcon aria-hidden />} {kind === "salary" ? t("Pay teacher") : t("Advance")}
        </Button>
      }
      title={title}
      description={t("For month {month}. It is also recorded in expenses, and a voucher is ready to print.", { month: `${Number(number)}/${year}` })}
      submitLabel="Save"
      successMessage={t("Payment to the teacher recorded.")}
      onOpen={() => setValues(empty())}
      onSubmit={() => recordTeacherPayoutAction({ teacherId, month, kind, ...values })}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="payout-amount" label="Amount (₫)">
          <Input id="payout-amount" inputMode="numeric" value={values.amount} onChange={(e) => set({ amount: e.target.value })} />
        </Field>
        <Field id="payout-date" label="Date">
          <Input id="payout-date" type="date" max={todayInAcademy()} value={values.paidOn} onChange={(e) => set({ paidOn: e.target.value })} />
        </Field>
      </div>
      <Field id="payout-method" label="Method">
        <OptionSelect
          id="payout-method"
          value={values.method}
          onChange={(method) => set({ method })}
          options={EXPENSE_METHODS.map((m) => ({ id: m, label: PAYMENT_METHOD_LABELS[m] }))}
          placeholder=""
        />
      </Field>
      <Field id="payout-note" label="Notes">
        <Input id="payout-note" value={values.note} onChange={(e) => set({ note: e.target.value })} />
      </Field>
    </ActionDialog>
  )
}
