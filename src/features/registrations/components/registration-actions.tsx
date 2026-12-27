"use client"

import { CheckIcon, LinkIcon, PhoneIcon } from "lucide-react"
import { useState } from "react"

import { ActionDialog } from "@/components/shared/action-dialog"
import { ConfirmActionButton } from "@/components/shared/confirm-action-button"
import { Field, OptionSelect, type Option } from "@/components/shared/option-select"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { approveRegistrationAction, linkAccountAction, setRegistrationStatusAction } from "@/features/registrations/actions"
import type { RegistrationRow } from "@/features/registrations/server/registration-service"
import { useT } from "@/i18n/client"

const NONE = "none"

export function RegistrationActions({ registration, classes }: { registration: RegistrationRow; classes: Option[] }) {
  const t = useT()
  return (
    <div className="flex flex-wrap gap-1">
      <ApproveDialog registration={registration} classes={classes} />
      {registration.status !== "contacted" && (
        <ConfirmActionButton
          variant="ghost"
          title={t("Mark as contacted?")}
          description={t("The registration stays open until you approve or decline it.")}
          confirmLabel="Contacted"
          successMessage={t("Changes saved.")}
          action={setRegistrationStatusAction.bind(null, { registrationId: registration.id, status: "contacted", note: "" })}
        >
          <PhoneIcon aria-hidden /> {t("Contacted")}
        </ConfirmActionButton>
      )}
      {registration.status !== "rejected" && <DeclineDialog registrationId={registration.id} />}
    </div>
  )
}

function ApproveDialog({ registration, classes }: { registration: RegistrationRow; classes: Option[] }) {
  const t = useT()
  const [classId, setClassId] = useState(NONE)
  const [accountFor, setAccountFor] = useState(NONE)
  return (
    <ActionDialog
      trigger={
        <Button size="sm">
          <CheckIcon aria-hidden /> {t("Approve")}
        </Button>
      }
      title={t("Approve {name}", { name: registration.student_name })}
      description={t("Creates the student record, and the parent's when a name was given.")}
      submitLabel="Approve"
      successMessage={t("The student has been added.")}
      onOpen={() => {
        setClassId(NONE)
        setAccountFor(NONE)
      }}
      onSubmit={() =>
        approveRegistrationAction({
          registrationId: registration.id,
          classId: classId === NONE ? "" : classId,
          accountFor: accountFor === NONE ? "" : accountFor,
        })
      }
    >
      <Field id="approve-class" label="Put in class">
        <OptionSelect id="approve-class" value={classId} onChange={setClassId} options={[{ id: NONE, label: "Not yet" }, ...classes]} placeholder="" />
      </Field>
      {registration.email && (
        <Field id="approve-account" label="Sign-in account">
          <OptionSelect
            id="approve-account"
            value={accountFor}
            onChange={setAccountFor}
            options={[
              { id: NONE, label: "Link later" },
              { id: "student", label: "Give {email} to the student" },
              ...(registration.parent_name ? [{ id: "parent", label: "Give {email} to the parent" }] : []),
            ].map((o) => ({ ...o, label: t(o.label, { email: registration.email! }) }))}
            placeholder=""
          />
          <p className="text-muted-foreground text-xs">{t("Works when this e-mail has already signed up on the website.")}</p>
        </Field>
      )}
    </ActionDialog>
  )
}

function DeclineDialog({ registrationId }: { registrationId: string }) {
  const t = useT()
  const [note, setNote] = useState("")
  return (
    <ActionDialog
      trigger={
        <Button size="sm" variant="ghost">
          {t("Decline")}
        </Button>
      }
      title={t("Decline this registration?")}
      description={t("The note is for staff only. You can still approve it later.")}
      submitLabel="Decline"
      successMessage={t("Changes saved.")}
      onOpen={() => setNote("")}
      onSubmit={() => setRegistrationStatusAction({ registrationId, status: "rejected", note })}
    >
      <Field id="decline-note" label="Note">
        <Input id="decline-note" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </ActionDialog>
  )
}

/** Gives an account that signed up on the website to a student or parent record. */
export function LinkAccountDialog({ person, name, email }: { person: { studentId: string } | { parentId: string }; name: string; email: string | null }) {
  const t = useT()
  const [value, setValue] = useState(email ?? "")
  return (
    <ActionDialog
      trigger={
        <Button size="sm" variant="outline">
          <LinkIcon aria-hidden /> {t("Link sign-in account")}
        </Button>
      }
      title={t("Sign-in account for {name}", { name })}
      description={t("First they sign up on the website for free. Then enter that e-mail here: the account opens their classes, homework and tuition.")}
      submitLabel="Link"
      successMessage={t("Account linked.")}
      onOpen={() => setValue(email ?? "")}
      onSubmit={() => linkAccountAction({ email: value.trim(), ...person })}
    >
      <Field id="link-email" label="E-mail of the account">
        <Input id="link-email" type="email" value={value} onChange={(e) => setValue(e.target.value)} />
      </Field>
    </ActionDialog>
  )
}
