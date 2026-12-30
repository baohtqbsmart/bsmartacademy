"use client"

import { PencilIcon, ReceiptTextIcon } from "lucide-react"
import Link from "next/link"
import { useState } from "react"

import { ActionDialog } from "@/components/shared/action-dialog"
import { EmptyState } from "@/components/shared/empty-state"
import { Field, type Option } from "@/components/shared/option-select"
import { SimpleTable } from "@/components/shared/simple-table"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { studentPath } from "@/config/routes"
import { issueMonthAction } from "@/features/tuition/actions"
import { RateDialog } from "@/features/tuition/components/rate-dialogs"
import { monthLabel } from "@/features/tuition/rates"
import type { MonthlyLine } from "@/features/tuition/server/rate-service"
import { useT } from "@/i18n/client"
import { formatVnd } from "@/lib/money"

const keyOf = (l: MonthlyLine) => `${l.student_id}:${l.class_id}`
const canIssue = (l: MonthlyLine) => l.invoiced === null && l.has_plan && (l.fee ?? 0) > 0

/** The month's list: fees, what changes them, and the invoices to make. */
export function MonthlyTuition({ lines, month, classes, canWrite }: { lines: MonthlyLine[]; month: string; classes: Option[]; canWrite: boolean }) {
  const t = useT()
  // Everyone is chosen, except students who may already have been charged another way.
  const [skipped, setSkipped] = useState<Record<string, boolean>>({})
  const [dueOn, setDueOn] = useState(`${month}-10`)
  const isChosen = (l: MonthlyLine) => canIssue(l) && !(skipped[keyOf(l)] ?? l.other_charge)
  const chosen = lines.filter(isChosen)
  const total = chosen.reduce((sum, l) => sum + (l.fee ?? 0), 0)

  return (
    <SimpleTable
      rows={lines}
      rowKey={keyOf}
      empty={<EmptyState icon={ReceiptTextIcon} title={t("No students match.")} />}
      footer={
        canWrite &&
        lines.some(canIssue) && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm tabular-nums">{t("{count} invoices chosen · {amount}", { count: chosen.length, amount: formatVnd(total) })}</span>
            <ActionDialog
              trigger={
                <Button disabled={chosen.length === 0}>
                  <ReceiptTextIcon aria-hidden /> {t("Make invoices for {month}", { month: monthLabel(month) })}
                </Button>
              }
              title={t("Make {count} invoices for {month}?", { count: chosen.length, month: monthLabel(month) })}
              description={t("{amount} in total. Families see the invoices at once.", { amount: formatVnd(total) })}
              submitLabel="Make invoices"
              successMessage={(count) => t("{count} invoices made.", { count: Number(count) })}
              onSubmit={() => issueMonthAction({ month, dueOn, items: chosen.map((l) => ({ studentId: l.student_id, classId: l.class_id, fee: l.fee })) })}
            >
              <Field id="month-due" label="Due date">
                <Input id="month-due" type="date" min={`${month}-01`} value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
              </Field>
            </ActionDialog>
          </div>
        )
      }
      columns={[
        ...(canWrite
          ? [
              {
                header: "",
                key: "choose",
                cell: (l: MonthlyLine) =>
                  canIssue(l) && (
                    <Checkbox
                      aria-label={t("Make an invoice for {name}, {class}", { name: l.student_name, class: l.class_code })}
                      checked={isChosen(l)}
                      onCheckedChange={(on) => setSkipped((s) => ({ ...s, [keyOf(l)]: on !== true }))}
                    />
                  ),
              },
            ]
          : []),
        {
          header: "Student",
          cell: (l) => (
            <Link href={studentPath(l.student_id, "tuition")} className="font-medium hover:underline">
              {l.student_name}
            </Link>
          ),
        },
        { header: "Class", cell: (l) => l.class_code },
        { header: "Class fee", cell: (l) => <span className="tabular-nums">{l.base === null ? "—" : formatVnd(l.base)}</span> },
        { header: "Reduction", key: "reduction", cell: (l) => <Reduction line={l} /> },
        { header: "Fee this month", cell: (l) => <span className="font-medium tabular-nums">{l.fee === null ? "—" : formatVnd(l.fee)}</span> },
        { header: "Last invoice", cell: (l) => <span className="text-muted-foreground tabular-nums">{l.previous_amount === null ? "—" : formatVnd(l.previous_amount)}</span> },
        { header: "Status", cell: (l) => <LineStatus line={l} /> },
        ...(canWrite
          ? [
              {
                header: "",
                key: "change",
                cell: (l: MonthlyLine) => (
                  <RateDialog
                    trigger={
                      <Button size="sm" variant="ghost">
                        <PencilIcon aria-hidden /> {t("Change")}
                      </Button>
                    }
                    classes={classes.filter((c) => lines.some((x) => x.student_id === l.student_id && x.class_id === c.id))}
                    month={month}
                    studentId={l.student_id}
                    studentName={l.student_name}
                    classId={l.class_id}
                  />
                ),
              },
            ]
          : []),
      ]}
    />
  )
}

function Reduction({ line }: { line: MonthlyLine }) {
  const t = useT()
  if (line.kind === "scholarship") {
    return (
      <span className="grid gap-0.5">
        <Badge variant="outline" className="border-transparent bg-[#0ca30c]/12 text-[#006300] dark:text-[#0ca30c]">
          {line.percent === 100 ? t("Full scholarship") : t("Scholarship {percent}%", { percent: line.percent })}
        </Badge>
        {line.reason && <span className="text-muted-foreground text-xs whitespace-normal">{line.reason}</span>}
      </span>
    )
  }
  if (line.kind === "fee") {
    return (
      <span className="grid gap-0.5 text-sm">
        {t("Own fee")}
        {line.reason && <span className="text-muted-foreground text-xs whitespace-normal">{line.reason}</span>}
      </span>
    )
  }
  if (line.percent > 0) return <span className="text-sm">{t("{count} subjects: {percent}% off", { count: line.subjects, percent: line.percent })}</span>
  return <span className="text-muted-foreground">—</span>
}

function LineStatus({ line }: { line: MonthlyLine }) {
  const t = useT()
  if (line.invoiced !== null) {
    const differs = line.fee !== null && line.fee !== line.invoiced
    return (
      <span className="grid">
        <span>{line.paid >= line.invoiced ? t("Paid") : line.paid > 0 ? t("Partially paid") : t("Invoice made")}</span>
        {differs && <span className="text-muted-foreground text-xs">{t("Invoice: {amount}", { amount: formatVnd(line.invoiced) })}</span>}
      </span>
    )
  }
  if (line.fee === 0) return <span className="text-muted-foreground">{t("Nothing to pay")}</span>
  if (!line.has_plan) return <span className="text-[#b02a2a] dark:text-[#ef7b7b]">{t("The course has no monthly plan")}</span>
  return (
    <span className="grid">
      <span className="text-muted-foreground">{t("No invoice yet")}</span>
      {line.other_charge && <span className="text-xs whitespace-normal">{t("Already has another charge this month: please check")}</span>}
    </span>
  )
}
