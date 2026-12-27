import { StarIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { PageHeader } from "@/components/layout/page-header"
import { EmptyState } from "@/components/shared/empty-state"
import { SimpleTable } from "@/components/shared/simple-table"
import { classPath, routes } from "@/config/routes"
import { listReviews } from "@/features/reviews/server/review-service"
import { getT } from "@/i18n/server"
import { requireRouteAccess } from "@/lib/auth/session"
import { formatDateTime } from "@/lib/format"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Class ratings") }
}

export default async function ReviewsPage() {
  const t = await getT()
  await requireRouteAccess(routes.classReviews)
  const reviews = await listReviews(await createClient())
  const classes = new Map<string, { id: string; name: string; total: number; count: number }>()
  for (const review of reviews) {
    if (!review.class) continue
    const row = classes.get(review.class.id) ?? { id: review.class.id, name: review.class.name, total: 0, count: 0 }
    classes.set(row.id, { ...row, total: row.total + review.rating, count: row.count + 1 })
  }
  const averages = [...classes.values()].sort((a, b) => a.total / a.count - b.total / b.count)
  const stars = (value: string | number) => (
    <span className="inline-flex items-center gap-1 font-medium tabular-nums">
      <StarIcon className="size-4 fill-[#fab219] text-[#fab219]" aria-hidden /> {value}
    </span>
  )

  return (
    <>
      <PageHeader title={t("Class ratings")} description={t("What students say about their classes. Teachers do not see this page.")} />
      {reviews.length === 0 ? (
        <EmptyState icon={StarIcon} title={t("No ratings yet")} description={t("Students rate a class at the bottom of its page.")} />
      ) : (
        <>
          <SimpleTable
            rows={averages}
            rowKey={(c) => c.id}
            empty={null}
            columns={[
              {
                header: t("Class"),
                key: "class",
                cell: (c) => (
                  <Link href={classPath(c.id)} className="font-medium hover:underline">
                    {c.name}
                  </Link>
                ),
              },
              { header: t("Average"), key: "average", cell: (c) => stars((c.total / c.count).toLocaleString("vi-VN", { maximumFractionDigits: 1 })) },
              { header: t("Ratings"), key: "count", cell: (c) => <span className="tabular-nums">{c.count}</span> },
            ]}
          />
          <SimpleTable
            rows={reviews}
            rowKey={(r) => r.id}
            empty={null}
            columns={[
              { header: t("Student"), key: "student", cell: (r) => r.student?.full_name ?? "—" },
              { header: t("Class"), key: "class", cell: (r) => r.class?.name ?? "—" },
              { header: t("Rating"), key: "rating", cell: (r) => stars(r.rating) },
              { header: t("Comment"), key: "comment", cell: (r) => <span className="block max-w-xl whitespace-normal">{r.comment || "—"}</span> },
              { header: t("Date"), key: "date", cell: (r) => formatDateTime(r.updated_at) },
            ]}
          />
        </>
      )}
    </>
  )
}
