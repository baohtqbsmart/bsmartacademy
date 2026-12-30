"use client"

import { PercentIcon } from "lucide-react"
import { useState } from "react"

import { ActionDialog } from "@/components/shared/action-dialog"
import { Field, OptionSelect, type Option } from "@/components/shared/option-select"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { saveSubjectDiscountsAction, setTuitionRateAction } from "@/features/tuition/actions"
import { addMonths, DISCOUNT_SUBJECTS, monthLabel, type RateKind } from "@/features/tuition/rates"
import { useT } from "@/i18n/client"

const ALL = "all"

/** Changes the monthly fee of a class or of one student; scholarships included. */
export function RateDialog({
  trigger,
  classes,
  students = [],
  month,
  studentId: fixedStudent,
  studentName,
  classId: startClass,
}: {
  trigger: React.ReactNode
  classes: Option[]
  students?: Option[]
  /** The month the change starts in unless another one is chosen ("2027-01"). */
  month: string
  /** One student only (their page, or a row of the list). */
  studentId?: string
  studentName?: string
  classId?: string
}) {
  const t = useT()
  const [target, setTarget] = useState<"class" | "student">("student")
  const [classId, setClassId] = useState("")
  const [studentId, setStudentId] = useState("")
  const [kind, setKind] = useState<RateKind>("fee")
  const [amount, setAmount] = useState("")
  const [percent, setPercent] = useState("100")
  const [from, setFrom] = useState(month)
  const [reason, setReason] = useState("")
  const [changeUnpaid, setChangeUnpaid] = useState(true)

  const forClass = target === "class"
  const months = Array.from({ length: 19 }, (_, i) => addMonths(month, 6 - i))

  return (
    <ActionDialog
      trigger={trigger}
      title={studentName ? t("Tuition of {name}", { name: studentName }) : t("Change tuition")}
      description={t("The new fee is used for the monthly invoices from the chosen month on. Invoices with a payment never change.")}
      submitLabel="Save"
      successMessage={(data) => {
        const { changed, removed, kept } = data as { changed: number; removed: number; kept: number }
        return [
          t("Tuition saved."),
          changed > 0 && t("{count} unpaid invoices changed.", { count: changed }),
          removed > 0 && t("{count} unpaid invoices removed.", { count: removed }),
          kept > 0 && t("{count} invoices with a payment kept.", { count: kept }),
        ]
          .filter(Boolean)
          .join(" ")
      }}
      onOpen={() => {
        setTarget(fixedStudent ? "student" : "class")
        setClassId(startClass ?? (fixedStudent ? ALL : ""))
        setStudentId(fixedStudent ?? "")
        setKind("fee")
        setAmount("")
        setPercent("100")
        setFrom(month)
        setReason("")
        setChangeUnpaid(true)
      }}
      onSubmit={() =>
        setTuitionRateAction({
          target,
          classId: classId === ALL ? "" : classId,
          studentId: forClass ? "" : studentId,
          kind: forClass ? "fee" : kind,
          amount,
          percent,
          fromMonth: from,
          reason,
          changeUnpaid,
        })
      }
    >
      {!fixedStudent && (
        <Field id="rate-target" label="Applies to">
          <OptionSelect
            id="rate-target"
            value={target}
            onChange={(value) => {
              setTarget(value as "class" | "student")
              setClassId(value === "class" ? "" : ALL)
            }}
            options={[
              { id: "class", label: "The whole class" },
              { id: "student", label: "One student" },
            ]}
            placeholder=""
          />
        </Field>
      )}
      {!forClass && !fixedStudent && (
        <Field id="rate-student" label="Student">
          <OptionSelect id="rate-student" value={studentId} onChange={setStudentId} options={students} placeholder={t("Choose a student")} />
        </Field>
      )}
      <Field id="rate-class" label="Class">
        <OptionSelect
          id="rate-class"
          value={classId}
          onChange={setClassId}
          options={forClass ? classes : [{ id: ALL, label: "All the student's classes" }, ...classes]}
          placeholder={t("Choose a class")}
        />
      </Field>
      {!forClass && (
        <Field id="rate-kind" label="Change">
          <OptionSelect
            id="rate-kind"
            value={kind}
            onChange={(value) => setKind(value as RateKind)}
            options={[
              { id: "scholarship", label: "Scholarship" },
              { id: "fee", label: "A fee of their own" },
              { id: "standard", label: "Back to the class fee" },
            ]}
            placeholder=""
          />
        </Field>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {(forClass || kind === "fee") && (
          <Field id="rate-amount" label="Fee per month for each class (₫)">
            <Input id="rate-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
        )}
        {!forClass && kind === "scholarship" && (
          <Field id="rate-percent" label="Percent off (100 = free)">
            <Input id="rate-percent" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} />
          </Field>
        )}
        <Field id="rate-from" label="From month">
          <OptionSelect id="rate-from" value={from} onChange={setFrom} options={months.map((m) => ({ id: m, label: monthLabel(m) }))} placeholder="" />
        </Field>
      </div>
      <Field id="rate-reason" label="Reason">
        <Input id="rate-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <Label className="flex items-start gap-2 font-normal">
        <Checkbox className="mt-0.5" checked={changeUnpaid} onCheckedChange={(on) => setChangeUnpaid(on === true)} />
        {t("Also change unpaid invoices from that month on")}
      </Label>
      {forClass && <p className="text-muted-foreground text-xs">{t("Students with a scholarship or a fee of their own keep it.")}</p>}
    </ActionDialog>
  )
}

const FIELDS = { 2: "two", 3: "three", 4: "four", 5: "five" } as const

export function SubjectDiscountDialog({ discounts }: { discounts: number[] }) {
  const t = useT()
  const initial = () =>
    Object.fromEntries(DISCOUNT_SUBJECTS.map((n) => [FIELDS[n], String(discounts[Math.min(n, discounts.length) - 1] ?? 0)])) as Record<(typeof FIELDS)[2 | 3 | 4 | 5], string>
  const [values, setValues] = useState(initial)
  return (
    <ActionDialog
      trigger={
        <Button variant="outline">
          <PercentIcon aria-hidden /> {t("Discount for several subjects")}
        </Button>
      }
      title={t("Discount for several subjects")}
      description={t("Percent off the monthly fee of every subject the student takes. Used for invoices made from now on; a scholarship replaces it when it is higher.")}
      submitLabel="Save"
      successMessage={t("Changes saved.")}
      onOpen={() => setValues(initial())}
      onSubmit={() => saveSubjectDiscountsAction(values)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {DISCOUNT_SUBJECTS.map((n) => (
          <Field key={n} id={`discount-${n}`} label={n === 5 ? t("5 subjects or more (%)") : t("{count} subjects (%)", { count: n })}>
            <Input id={`discount-${n}`} inputMode="decimal" value={values[FIELDS[n]]} onChange={(e) => setValues((v) => ({ ...v, [FIELDS[n]]: e.target.value }))} />
          </Field>
        ))}
      </div>
    </ActionDialog>
  )
}
