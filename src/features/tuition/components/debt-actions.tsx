"use client"

import { BellRingIcon, CalendarPlusIcon, CheckIcon, SettingsIcon, XIcon } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"

import { ActionDialog } from "@/components/shared/action-dialog"
import { ConfirmActionButton } from "@/components/shared/confirm-action-button"
import { Field, OptionSelect } from "@/components/shared/option-select"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { BANKS } from "@/config/banks"
import {
  acceptTransferAction,
  extendAccessAction,
  rejectTransferAction,
  remindDebtorsAction,
  saveTuitionSettingsAction,
} from "@/features/tuition/actions"
import { ReasonDialog } from "@/features/tuition/components/tuition-dialogs"
import type { TuitionSettings } from "@/features/tuition/server/followup-service"
import { useT } from "@/i18n/client"
import { addDays, todayInAcademy } from "@/lib/dates"
import { formatVnd } from "@/lib/money"

export function RemindButton({ studentIds, label, variant = "outline" }: { studentIds: string[]; label: string; variant?: "outline" | "default" }) {
  const t = useT()
  const [isPending, startTransition] = useTransition()
  return (
    <Button
      size="sm"
      variant={variant}
      disabled={isPending || studentIds.length === 0}
      onClick={() =>
        startTransition(async () => {
          const result = await remindDebtorsAction({ studentIds })
          if (!result.ok) toast.error(result.error.message)
          else if (result.data === 0) toast.info(t("No reminder sent: they were already reminded today or have no account."))
          else toast.success(t("{n} reminders sent.", { n: result.data }))
        })
      }
    >
      <BellRingIcon aria-hidden /> {label}
    </Button>
  )
}

export function ExtendDialog({ studentId, name }: { studentId: string; name: string }) {
  const t = useT()
  const initial = addDays(todayInAcademy(), 14)
  const [until, setUntil] = useState(initial)
  const [reason, setReason] = useState("")
  return (
    <ActionDialog
      trigger={
        <Button size="sm" variant="ghost">
          <CalendarPlusIcon aria-hidden /> {t("Extend")}
        </Button>
      }
      title={t("Give {name} more time", { name })}
      description={t("Lessons stay open until this date, even if the tuition is still unpaid.")}
      submitLabel="Extend"
      successMessage={t("Extension saved.")}
      onOpen={() => {
        setUntil(initial)
        setReason("")
      }}
      onSubmit={() => extendAccessAction({ studentId, extendedUntil: until, reason })}
    >
      <Field id="extend-until" label="Open until">
        <Input id="extend-until" type="date" min={todayInAcademy()} value={until} onChange={(e) => setUntil(e.target.value)} />
      </Field>
      <Field id="extend-reason" label="Reason">
        <Input id="extend-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </ActionDialog>
  )
}

export function ClaimActions({ claimId, amount, name }: { claimId: string; amount: number; name: string }) {
  const t = useT()
  return (
    <div className="flex gap-1">
      <ConfirmActionButton
        variant="default"
        title={t("Confirm this transfer?")}
        description={t("Check your bank account first. {amount} from {name} is recorded as paid and the receipt is issued.", { amount: formatVnd(amount), name })}
        confirmLabel="Money received"
        successMessage={t("Payment recorded.")}
        action={acceptTransferAction.bind(null, { claimId })}
      >
        <CheckIcon aria-hidden /> {t("Money received")}
      </ConfirmActionButton>
      <ReasonDialog
        trigger={
          <Button size="sm" variant="ghost">
            <XIcon aria-hidden /> {t("Not found")}
          </Button>
        }
        title={t("Transfer not found?")}
        description={t("The family is told why, and can report the transfer again.")}
        submitLabel="Send"
        successMessage={t("The family has been told.")}
        action={(reason) => rejectTransferAction({ claimId, reason })}
      />
    </div>
  )
}

export function TuitionSettingsDialog({ settings }: { settings: TuitionSettings }) {
  const t = useT()
  const initial = {
    pauseEnabled: settings.pause_enabled,
    pauseAfterMonths: String(settings.pause_after_months),
    pauseFrom: settings.pause_from,
    bankBin: settings.bank_bin ?? "",
    bankAccount: settings.bank_account ?? "",
    bankHolder: settings.bank_holder ?? "",
  }
  const [values, setValues] = useState(initial)
  const set = (change: Partial<typeof initial>) => setValues((current) => ({ ...current, ...change }))

  return (
    <ActionDialog
      trigger={
        <Button variant="outline">
          <SettingsIcon aria-hidden /> {t("Bank account & rules")}
        </Button>
      }
      title={t("Bank account & rules")}
      description={t("Families see this account and its QR code when they pay.")}
      submitLabel="Save"
      successMessage={t("Changes saved.")}
      onOpen={() => setValues(initial)}
      onSubmit={() => saveTuitionSettingsAction(values)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="set-bank" label="Bank">
          <OptionSelect
            id="set-bank"
            value={values.bankBin}
            onChange={(bankBin) => set({ bankBin })}
            options={BANKS.map((bank) => ({ id: bank.bin, label: bank.name }))}
            placeholder={t("Choose a bank")}
          />
        </Field>
        <Field id="set-account" label="Account number">
          <Input id="set-account" value={values.bankAccount} onChange={(e) => set({ bankAccount: e.target.value })} />
        </Field>
      </div>
      <Field id="set-holder" label="Account holder">
        <Input id="set-holder" value={values.bankHolder} onChange={(e) => set({ bankHolder: e.target.value })} />
      </Field>
      <Label className="flex items-center gap-2 font-normal">
        <Checkbox checked={values.pauseEnabled} onCheckedChange={(v) => set({ pauseEnabled: v === true })} />
        {t("Pause lessons automatically when tuition stays unpaid")}
      </Label>
      {values.pauseEnabled && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="set-months" label="Months after the due date">
            <Input id="set-months" type="number" min={1} max={12} value={values.pauseAfterMonths} onChange={(e) => set({ pauseAfterMonths: e.target.value })} />
          </Field>
          <Field id="set-from" label="Never pause before">
            <Input id="set-from" type="date" value={values.pauseFrom} onChange={(e) => set({ pauseFrom: e.target.value })} />
          </Field>
        </div>
      )}
    </ActionDialog>
  )
}
