import { ArchiveIcon, FilePenLineIcon, LockIcon, RotateCcwIcon, SendIcon, TriangleAlertIcon, type LucideIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { lockedForLeaving, TEST_STATUS_LABELS, type TestStatus } from "@/features/tests/questions"
import { cn } from "@/lib/utils"
import { getT } from "@/i18n/server"

const STATUS: Record<TestStatus, { icon: LucideIcon; className: string }> = {
  draft: { icon: FilePenLineIcon, className: "text-muted-foreground" },
  published: { icon: SendIcon, className: "border-transparent bg-[#0ca30c]/12 text-[#006300] dark:text-[#0ca30c]" },
  closed: { icon: LockIcon, className: "text-foreground" },
  archived: { icon: ArchiveIcon, className: "text-muted-foreground" },
}

export async function TestStatusBadge({ status }: { status: TestStatus }) {
  const t = await getT()
  const { icon: Icon, className } = STATUS[status]
  return (
    <Badge variant="outline" className={cn("gap-1", className)}>
      <Icon className="size-3" aria-hidden />
      {t(TEST_STATUS_LABELS[status])}
    </Badge>
  )
}

/** "Left the test screen once" / "Locked", for students, parents and teachers alike. */
export async function LeaveNote({ attempt }: { attempt: { leave_count: number; auto_submitted: boolean } }) {
  const t = await getT()
  if (attempt.leave_count === 0) return null
  return (
    <Badge variant="outline" className="gap-1 text-[#b02a2a] dark:text-[#ef7b7b]">
      {lockedForLeaving(attempt) ? <LockIcon className="size-3" aria-hidden /> : <TriangleAlertIcon className="size-3" aria-hidden />}
      {lockedForLeaving(attempt) ? t("Locked: left the screen twice") : t("Left the screen once")}
    </Badge>
  )
}

/** The teacher lets the student do it once more, and the student has not started yet. */
export async function ReopenedNote() {
  const t = await getT()
  return (
    <Badge variant="outline" className="gap-1">
      <RotateCcwIcon className="size-3" aria-hidden /> {t("Reopened")}
    </Badge>
  )
}

export async function AttemptStatusText({ status, score, total }: { status: string; score: number | null; total: number }) {
  const t = await getT()
  if (status === "in_progress") return <span className="text-muted-foreground">{t("In progress")}</span>
  if (status === "submitted") return <span className="text-muted-foreground">{t("Waiting for marking")}</span>
  return <span className="font-medium tabular-nums">{`${Number(score ?? 0)} / ${Number(total)}`}</span>
}
