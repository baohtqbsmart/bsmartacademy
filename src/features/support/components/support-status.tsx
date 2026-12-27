import { Badge } from "@/components/ui/badge"
import { getT } from "@/i18n/server"
import type { Enums } from "@/types/database"

const STATUS = {
  open: { label: "Waiting for an answer", variant: "outline" },
  answered: { label: "Answered", variant: "default" },
  closed: { label: "Solved", variant: "secondary" },
} as const

export async function SupportStatusBadge({ status }: { status: Enums<"support_status"> }) {
  const t = await getT()
  return <Badge variant={STATUS[status].variant}>{t(STATUS[status].label)}</Badge>
}
