import { RotateCcwIcon, UndoIcon } from "lucide-react"

import { ConfirmActionButton } from "@/components/shared/confirm-action-button"
import { getT } from "@/i18n/server"
import type { ActionResult } from "@/lib/action-result"

/** Lets one student do handed-in work once more, or takes that back while it has not been started. */
export async function ReopenButton({
  student,
  reopened,
  description,
  action,
}: {
  student: string
  reopened: boolean
  description: string
  /** Sets it to the opposite of `reopened`. */
  action: () => Promise<ActionResult<unknown>>
}) {
  const t = await getT()
  return reopened ? (
    <ConfirmActionButton
      variant="ghost"
      title={t("Take the reopening back?")}
      description={t("{student} has not started again yet and will no longer be able to.", { student })}
      confirmLabel="Take back"
      successMessage={t("Taken back.")}
      action={action}
    >
      <UndoIcon aria-hidden /> {t("Take the reopening back")}
    </ConfirmActionButton>
  ) : (
    <ConfirmActionButton
      title={t("Reopen for {student}?", { student })}
      description={description}
      confirmLabel="Reopen work"
      successMessage={t("Reopened. The student has been notified.")}
      action={action}
    >
      <RotateCcwIcon aria-hidden /> {t("Reopen work")}
    </ConfirmActionButton>
  )
}
