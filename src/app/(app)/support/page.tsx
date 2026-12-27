import { LifeBuoyIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { PageHeader } from "@/components/layout/page-header"
import { EmptyState } from "@/components/shared/empty-state"
import { SimpleTable } from "@/components/shared/simple-table"
import { TabNav } from "@/components/shared/tab-nav"
import { Badge } from "@/components/ui/badge"
import { SUPPORT_TOPIC_LABELS } from "@/config/labels"
import { routes, supportRequestPath } from "@/config/routes"
import { FaqList } from "@/features/support/components/faq-list"
import { AssistantBox, DeleteFaqButton, FaqDialog, NewSupportDialog } from "@/features/support/components/support-controls"
import { SupportStatusBadge } from "@/features/support/components/support-status"
import { listFaqs, listSupportRequests } from "@/features/support/server/support-service"
import { getT } from "@/i18n/server"
import { aiStatus } from "@/lib/ai"
import { can } from "@/lib/auth/permissions"
import { requireUser } from "@/lib/auth/session"
import { formatDateTime } from "@/lib/format"
import { enumParam, withParams } from "@/lib/search-params"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Help & support") }
}

const TABS = [
  { value: "open", label: "To answer" },
  { value: "answered", label: "Answered" },
  { value: "closed", label: "Solved" },
  { value: "faq", label: "Questions and answers" },
] as const

/** Staff: the inbox and the FAQ. Everyone else: answers first, then their own questions. */
export default async function SupportPage({ searchParams }: PageProps<"/support">) {
  const t = await getT()
  const user = await requireUser()
  const db = await createClient()

  if (can(user.permissions, "support.manage")) {
    const tab = enumParam(await searchParams, "tab", TABS.map((x) => x.value)) ?? "open"
    const [requests, faqs] = await Promise.all([tab === "faq" ? [] : listSupportRequests(db, tab), tab === "faq" ? listFaqs(db) : []])
    return (
      <>
        <PageHeader title={t("Help & support")} description={t("Questions from students, parents and teachers.")} actions={tab === "faq" && <FaqDialog />} />
        <TabNav label="Help & support" active={tab} tabs={TABS.map((x) => ({ ...x, href: withParams(routes.support, { tab: x.value === "open" ? undefined : x.value }) }))} />
        {tab === "faq" ? (
          <SimpleTable
            rows={faqs}
            rowKey={(f) => f.id}
            empty={t("No questions yet.")}
            columns={[
              {
                header: t("Question"),
                key: "question",
                cell: (f) => (
                  <div className="grid max-w-2xl gap-0.5 whitespace-normal">
                    <span className="font-medium">{f.question}</span>
                    <span className="text-muted-foreground line-clamp-2 text-sm">{f.answer}</span>
                  </div>
                ),
              },
              { header: t("Topic"), key: "topic", cell: (f) => t(SUPPORT_TOPIC_LABELS[f.topic]) },
              { header: t("Status"), key: "status", cell: (f) => <Badge variant={f.is_published ? "secondary" : "outline"}>{f.is_published ? t("Published") : t("Draft")}</Badge> },
              {
                header: "",
                key: "actions",
                cell: (f) => (
                  <div className="flex gap-1">
                    <FaqDialog faq={f} />
                    <DeleteFaqButton id={f.id} />
                  </div>
                ),
              },
            ]}
          />
        ) : (
          <SimpleTable
            rows={requests}
            rowKey={(r) => r.id}
            empty={<EmptyState icon={LifeBuoyIcon} title={t("Nothing here right now")} />}
            columns={[
              {
                header: t("Question"),
                key: "subject",
                cell: (r) => (
                  <Link href={supportRequestPath(r.id)} className="grid whitespace-normal hover:underline">
                    <span className="font-medium">{r.subject}</span>
                    <span className="text-muted-foreground text-xs">{r.number}</span>
                  </Link>
                ),
              },
              { header: t("From"), key: "from", cell: (r) => r.requester_name },
              { header: t("Topic"), key: "topic", cell: (r) => t(SUPPORT_TOPIC_LABELS[r.topic]) },
              { header: t("Last message"), key: "last", cell: (r) => formatDateTime(r.last_message_at) },
            ]}
          />
        )}
      </>
    )
  }

  const [requests, faqs] = await Promise.all([listSupportRequests(db), listFaqs(db)])
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <PageHeader title={t("Help & support")} description={t("Find an answer, or ask us. We are glad to help.")} actions={<NewSupportDialog />} />
      {aiStatus().configured && <AssistantBox />}
      {requests.length > 0 && (
        <section className="grid gap-2">
          <h2 className="font-semibold">{t("Your questions")}</h2>
          <ul className="grid gap-2">
            {requests.map((r) => (
              <li key={r.id}>
                <Link href={supportRequestPath(r.id)} className="bg-card hover:border-primary/40 flex items-center justify-between gap-3 rounded-xl border p-4 transition-colors">
                  <span className="grid min-w-0">
                    <span className="truncate font-medium">{r.subject}</span>
                    <span className="text-muted-foreground text-xs">{formatDateTime(r.last_message_at)}</span>
                  </span>
                  <SupportStatusBadge status={r.status} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="grid gap-2">
        <h2 className="font-semibold">{t("Frequently asked questions")}</h2>
        <FaqList faqs={faqs} />
      </section>
    </div>
  )
}
