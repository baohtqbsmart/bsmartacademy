import { SimpleTable } from "@/components/shared/simple-table"
import { monthKey, monthLabel, rateText } from "@/features/tuition/rates"
import type { TuitionRate } from "@/features/tuition/server/rate-service"
import { getT } from "@/i18n/server"
import { formatDate } from "@/lib/format"

/** Every fee change and scholarship; for one student and class the latest month counts. */
export async function RateList({ rates, showStudent = true }: { rates: TuitionRate[]; showStudent?: boolean }) {
  const t = await getT()
  return (
    <SimpleTable
      rows={rates}
      rowKey={(r) => r.id}
      empty={t("No changes yet.")}
      columns={[
        ...(showStudent ? [{ header: "Applies to", cell: (r: TuitionRate) => <span className="font-medium">{r.student?.full_name ?? t("The whole class")}</span> }] : []),
        { header: "Class", cell: (r) => r.class?.code ?? t("All classes") },
        { header: "Tuition", cell: (r) => rateText(t, r) },
        { header: "From month", cell: (r) => <span className="tabular-nums">{monthLabel(monthKey(r.from_month))}</span> },
        { header: "Reason", cell: (r) => <span className="whitespace-normal">{r.reason ?? "—"}</span> },
        {
          header: "Entered by",
          cell: (r) => (
            <span className="text-muted-foreground text-xs">
              {r.created_by_name} · {formatDate(r.created_at)}
            </span>
          ),
        },
      ]}
    />
  )
}
