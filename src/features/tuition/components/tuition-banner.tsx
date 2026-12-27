import { CircleAlertIcon, LockIcon } from "lucide-react"
import Link from "next/link"

import { Button } from "@/components/ui/button"
import { routes } from "@/config/routes"
import { loadMyTuitionAlerts } from "@/features/tuition/server/followup-service"
import { getT } from "@/i18n/server"
import { formatDate } from "@/lib/format"
import { formatVnd } from "@/lib/money"
import { cn } from "@/lib/utils"

/** Reminder on every page while tuition is overdue; says plainly when learning pauses or why it did. */
export async function TuitionBanner({ roleCode }: { roleCode: string }) {
  if (roleCode !== "student" && roleCode !== "parent") return null
  const alerts = await loadMyTuitionAlerts()
  if (alerts.length === 0) return null
  const t = await getT()

  return (
    <div className="grid gap-2 print:hidden">
      {alerts.map((alert) => {
        const Icon = alert.paused ? LockIcon : CircleAlertIcon
        const values = { name: alert.student_name, amount: formatVnd(alert.overdue_amount), date: formatDate(alert.pause_date) }
        return (
          <div
            key={alert.student_id}
            role="status"
            className={cn(
              "flex flex-wrap items-center gap-3 rounded-xl border p-4 text-sm",
              alert.paused ? "border-[#d03b3b]/40 bg-[#d03b3b]/8" : "border-[#fab219]/50 bg-[#fab219]/12"
            )}
          >
            <Icon className="size-5 shrink-0" aria-hidden />
            <div className="grid min-w-56 flex-1 gap-0.5">
              <p className="font-semibold">
                {alert.paused ? t("{name}: lessons are paused until the tuition is paid", values) : t("{name}: tuition of {amount} is overdue", values)}
              </p>
              <p className="text-muted-foreground">
                {alert.paused
                  ? t("{amount} is overdue. All work and grades are kept, and everything opens again as soon as the payment is confirmed.", values)
                  : alert.pause_date
                    ? t("Please pay before {date} so that lessons are not interrupted.", values)
                    : t("Please pay as soon as you can.")}
              </p>
            </div>
            <div className="flex gap-2">
              <Button size="sm" asChild>
                <Link href={routes.tuition}>{t("Pay now")}</Link>
              </Button>
              <Button size="sm" variant="outline" asChild>
                <Link href={routes.support}>{t("Ask for help")}</Link>
              </Button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
