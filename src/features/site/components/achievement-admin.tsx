"use client"

import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { useState } from "react"

import { ActionDialog } from "@/components/shared/action-dialog"
import { ConfirmActionButton } from "@/components/shared/confirm-action-button"
import { Field } from "@/components/shared/option-select"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { deleteAchievementAction, saveAchievementAction } from "@/features/site/actions"
import type { Achievement } from "@/features/site/server/site-service"
import { useT } from "@/i18n/client"

export function AchievementList({ items }: { items: Achievement[] }) {
  const t = useT()
  return (
    <div className="grid gap-4">
      <div>
        <AchievementDialog />
      </div>
      {items.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {items.map((item) => (
            <li key={item.id} className="bg-card grid content-start gap-1 rounded-xl border p-4">
              <div className="flex items-start justify-between gap-2">
                <span className="font-heading text-primary text-2xl font-semibold">{item.value}</span>
                <Badge variant={item.is_published ? "default" : "outline"}>{item.is_published ? t("Published") : t("Draft")}</Badge>
              </div>
              <span className="font-medium">{item.label}</span>
              {item.detail && <span className="text-muted-foreground text-sm">{item.detail}</span>}
              <div className="flex gap-1 pt-1">
                <AchievementDialog item={item} />
                <ConfirmActionButton
                  variant="ghost"
                  title={t("Delete this achievement?")}
                  description={t("It is removed from the website straight away.")}
                  confirmLabel="Delete"
                  successMessage={t("Achievement deleted.")}
                  destructive
                  action={deleteAchievementAction.bind(null, { id: item.id })}
                >
                  <Trash2Icon aria-hidden /> {t("Delete")}
                </ConfirmActionButton>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function AchievementDialog({ item }: { item?: Achievement }) {
  const t = useT()
  const initial = {
    value: item?.value ?? "",
    label: item?.label ?? "",
    detail: item?.detail ?? "",
    isPublished: item?.is_published ?? false,
    sortOrder: String(item?.sort_order ?? 0),
  }
  const [values, setValues] = useState(initial)
  const set = (change: Partial<typeof initial>) => setValues((current) => ({ ...current, ...change }))
  return (
    <ActionDialog
      trigger={
        item ? (
          <Button size="sm" variant="ghost">
            <PencilIcon aria-hidden /> {t("Edit")}
          </Button>
        ) : (
          <Button size="sm">
            <PlusIcon aria-hidden /> {t("Add an achievement")}
          </Button>
        )
      }
      title={item ? t("Edit achievement") : t("Add an achievement")}
      description={t("Only publish figures you can prove.")}
      submitLabel="Save"
      successMessage={t("Changes saved.")}
      onOpen={() => setValues(initial)}
      onSubmit={() => saveAchievementAction({ id: item?.id, ...values })}
    >
      <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
        <Field id="ach-value" label="Figure or award">
          <Input id="ach-value" maxLength={30} value={values.value} onChange={(e) => set({ value: e.target.value })} />
        </Field>
        <Field id="ach-order" label="Order">
          <Input id="ach-order" type="number" min={0} max={999} value={values.sortOrder} onChange={(e) => set({ sortOrder: e.target.value })} />
        </Field>
      </div>
      <Field id="ach-label" label="What it stands for">
        <Input id="ach-label" maxLength={120} value={values.label} onChange={(e) => set({ label: e.target.value })} />
      </Field>
      <Field id="ach-detail" label="Details (optional)">
        <Input id="ach-detail" maxLength={300} value={values.detail} onChange={(e) => set({ detail: e.target.value })} />
      </Field>
      <Label className="flex items-center gap-2 font-normal">
        <Checkbox checked={values.isPublished} onCheckedChange={(v) => set({ isPublished: v === true })} />
        {t("Publish on the website")}
      </Label>
    </ActionDialog>
  )
}
