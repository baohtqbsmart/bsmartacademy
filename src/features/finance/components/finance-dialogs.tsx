"use client"

import { BuildingIcon, PlusIcon, SettingsIcon } from "lucide-react"
import { useState } from "react"

import { ActionDialog } from "@/components/shared/action-dialog"
import { Field, OptionSelect } from "@/components/shared/option-select"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { EXPENSE_CATEGORY_LABELS, PAYMENT_METHOD_LABELS } from "@/config/labels"
import { createExpenseAction, saveBusinessProfileAction, saveTaxSettingsAction, voidExpenseAction } from "@/features/finance/actions"
import { EXPENSE_CATEGORIES, EXPENSE_METHODS, type TaxSettingsInput } from "@/features/finance/schemas"
import type { BusinessProfile, TaxSettings } from "@/features/finance/server/finance-service"
import { ReasonDialog } from "@/features/tuition/components/tuition-dialogs"
import { useT } from "@/i18n/client"
import { todayInAcademy } from "@/lib/dates"

export function ExpenseDialog({ cashlessFrom }: { cashlessFrom: string }) {
  const t = useT()
  const empty = () => ({ spentOn: todayInAcademy(), category: "", description: "", payee: "", amount: "", method: "bank_transfer", documentNumber: "" })
  const [values, setValues] = useState(empty)
  const set = (change: Partial<ReturnType<typeof empty>>) => setValues((current) => ({ ...current, ...change }))

  return (
    <ActionDialog
      trigger={
        <Button>
          <PlusIcon aria-hidden /> {t("Add expense")}
        </Button>
      }
      title={t("Add expense")}
      description={t("For tax, a cost counts only with an invoice or receipt, and from {amount} up it must be paid by transfer.", { amount: cashlessFrom })}
      submitLabel="Save"
      successMessage={t("Expense saved.")}
      onOpen={() => setValues(empty())}
      onSubmit={() => createExpenseAction(values)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="exp-date" label="Date">
          <Input id="exp-date" type="date" max={todayInAcademy()} value={values.spentOn} onChange={(e) => set({ spentOn: e.target.value })} />
        </Field>
        <Field id="exp-amount" label="Amount (₫)">
          <Input id="exp-amount" inputMode="numeric" value={values.amount} onChange={(e) => set({ amount: e.target.value })} />
        </Field>
      </div>
      <Field id="exp-category" label="Category">
        <OptionSelect
          id="exp-category"
          value={values.category}
          onChange={(category) => set({ category })}
          options={EXPENSE_CATEGORIES.map((c) => ({ id: c, label: EXPENSE_CATEGORY_LABELS[c] }))}
          placeholder={t("Choose a category")}
        />
      </Field>
      <Field id="exp-description" label="Description">
        <Input id="exp-description" value={values.description} onChange={(e) => set({ description: e.target.value })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="exp-payee" label="Paid to">
          <Input id="exp-payee" value={values.payee} onChange={(e) => set({ payee: e.target.value })} />
        </Field>
        <Field id="exp-method" label="Method">
          <OptionSelect
            id="exp-method"
            value={values.method}
            onChange={(method) => set({ method })}
            options={EXPENSE_METHODS.map((m) => ({ id: m, label: PAYMENT_METHOD_LABELS[m] }))}
            placeholder=""
          />
        </Field>
      </div>
      <Field id="exp-document" label="Invoice or receipt number">
        <Input id="exp-document" value={values.documentNumber} onChange={(e) => set({ documentNumber: e.target.value })} />
      </Field>
    </ActionDialog>
  )
}

export function VoidExpenseButton({ expenseId }: { expenseId: string }) {
  const t = useT()
  return (
    <ReasonDialog
      trigger={
        <Button variant="ghost" size="sm">
          {t("Void")}
        </Button>
      }
      title={t("Void this expense?")}
      description={t("It stays on record, marked void, and no longer counts.")}
      submitLabel="Void"
      successMessage={t("Expense voided.")}
      action={(reason) => voidExpenseAction({ expenseId, reason })}
    />
  )
}

export function BusinessProfileDialog({ profile }: { profile: BusinessProfile }) {
  const t = useT()
  const initial = {
    businessName: profile.business_name ?? "",
    ownerName: profile.owner_name ?? "",
    taxCode: profile.tax_code ?? "",
    address: profile.address ?? "",
  }
  const [values, setValues] = useState(initial)
  const fields = [
    { key: "businessName", label: "Business name" },
    { key: "ownerName", label: "Owner" },
    { key: "taxCode", label: "Tax code" },
    { key: "address", label: "Address" },
  ] as const
  return (
    <ActionDialog
      trigger={
        <Button variant="outline">
          <BuildingIcon aria-hidden /> {t("Business details")}
        </Button>
      }
      title={t("Business details")}
      description={t("Printed at the top of the ledgers.")}
      submitLabel="Save"
      successMessage={t("Changes saved.")}
      onOpen={() => setValues(initial)}
      onSubmit={() => saveBusinessProfileAction(values)}
    >
      {fields.map((f) => (
        <Field key={f.key} id={`biz-${f.key}`} label={f.label}>
          <Input id={`biz-${f.key}`} value={values[f.key]} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
        </Field>
      ))}
    </ActionDialog>
  )
}

const RATE_FIELDS = [
  { key: "pitTeaching", label: "PIT, teaching (%)" },
  { key: "vatTeaching", label: "VAT, teaching (%)" },
  { key: "pitGoods", label: "PIT, goods (%)" },
  { key: "vatGoods", label: "VAT, goods (%)" },
  { key: "pitOtherService", label: "PIT, other services (%)" },
  { key: "vatOtherService", label: "VAT, other services (%)" },
  { key: "incomeRateLow", label: "Income method, up to 3 billion (%)" },
  { key: "incomeRateMid", label: "Income method, 3 to 50 billion (%)" },
  { key: "incomeRateHigh", label: "Income method, above 50 billion (%)" },
  { key: "pitReduction", label: "PIT reduction (%)" },
  { key: "exemptThreshold", label: "Tax-free revenue a year (₫)" },
  { key: "revenueMethodMax", label: "Revenue method allowed up to (₫)" },
  { key: "pitReductionMax", label: "Reduction applies up to (₫)" },
] as const

type RateKey = (typeof RATE_FIELDS)[number]["key"]
type SettingsValues = Record<RateKey, string> & Pick<TaxSettingsInput, "method" | "basis" | "legalBasis">

function toValues({ rules, method, basis, legalBasis }: TaxSettings): SettingsValues {
  return {
    method,
    basis,
    legalBasis,
    pitTeaching: String(rules.pit.teaching),
    vatTeaching: String(rules.vat.teaching),
    pitGoods: String(rules.pit.goods),
    vatGoods: String(rules.vat.goods),
    pitOtherService: String(rules.pit.other_service),
    vatOtherService: String(rules.vat.other_service),
    incomeRateLow: String(rules.incomeRateLow),
    incomeRateMid: String(rules.incomeRateMid),
    incomeRateHigh: String(rules.incomeRateHigh),
    pitReduction: String(rules.pitReduction),
    exemptThreshold: String(rules.exemptThreshold),
    revenueMethodMax: String(rules.revenueMethodMax),
    pitReductionMax: String(rules.pitReductionMax),
  }
}

export function TaxSettingsDialog({ settings }: { settings: TaxSettings }) {
  const t = useT()
  const [values, setValues] = useState(() => toValues(settings))
  const set = (change: Partial<SettingsValues>) => setValues((current) => ({ ...current, ...change }))
  return (
    <ActionDialog
      trigger={
        <Button variant="outline">
          <SettingsIcon aria-hidden /> {t("Tax rules {year}", { year: settings.year })}
        </Button>
      }
      title={t("Tax rules {year}", { year: settings.year })}
      description={t("Change these when a new circular comes out. Each year keeps its own rules.")}
      submitLabel="Save"
      successMessage={t("Changes saved.")}
      onOpen={() => setValues(toValues(settings))}
      onSubmit={() => saveTaxSettingsAction({ year: settings.year, ...values })}
    >
      <div className="grid max-h-[55svh] gap-4 overflow-y-auto pr-1">
        <Field id="tax-method" label="Registered method">
          <OptionSelect
            id="tax-method"
            value={values.method}
            onChange={(method) => set({ method: method as SettingsValues["method"] })}
            options={[
              { id: "revenue", label: "On revenue" },
              { id: "income", label: "On income (revenue less costs)" },
            ]}
            placeholder=""
          />
        </Field>
        <Field id="tax-basis" label="Revenue counts">
          <OptionSelect
            id="tax-basis"
            value={values.basis}
            onChange={(basis) => set({ basis: basis as SettingsValues["basis"] })}
            options={[
              { id: "billed", label: "When tuition falls due" },
              { id: "collected", label: "When the money arrives" },
            ]}
            placeholder=""
          />
        </Field>
        <div className="grid items-end gap-4 sm:grid-cols-2">
          {RATE_FIELDS.map((f) => (
            <Field key={f.key} id={`tax-${f.key}`} label={f.label}>
              <Input id={`tax-${f.key}`} inputMode="decimal" value={values[f.key]} onChange={(e) => set({ [f.key]: e.target.value })} />
            </Field>
          ))}
        </div>
        <Field id="tax-legal" label="Legal basis">
          <Textarea id="tax-legal" rows={4} value={values.legalBasis} onChange={(e) => set({ legalBasis: e.target.value })} />
        </Field>
      </div>
    </ActionDialog>
  )
}
