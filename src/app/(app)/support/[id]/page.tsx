import { ArrowLeftIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { z } from "zod"

import { PageHeader } from "@/components/layout/page-header"
import { SUPPORT_TOPIC_LABELS } from "@/config/labels"
import { routes } from "@/config/routes"
import { CloseSupportButton, SupportReply } from "@/features/support/components/support-controls"
import { SupportStatusBadge } from "@/features/support/components/support-status"
import { getSupportRequest } from "@/features/support/server/support-service"
import { getT } from "@/i18n/server"
import { requireUser } from "@/lib/auth/session"
import { formatDateTime } from "@/lib/format"
import { createClient } from "@/lib/supabase/server"
import { cn } from "@/lib/utils"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Help & support") }
}

export default async function SupportRequestPage({ params }: PageProps<"/support/[id]">) {
  const t = await getT()
  const user = await requireUser()
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  // RLS: only the person who asked and support staff; 404 for anyone else.
  const request = await getSupportRequest(await createClient(), id)
  if (!request) notFound()
  const asker = request.requester_id === user.id

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <Link href={routes.support} className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm">
        <ArrowLeftIcon className="size-4" aria-hidden /> {t("Help & support")}
      </Link>
      <PageHeader
        title={request.subject}
        description={[request.number, t(SUPPORT_TOPIC_LABELS[request.topic]), ...(asker ? [] : [request.requester_name])].join(" · ")}
        actions={
          <>
            <SupportStatusBadge status={request.status} />
            {request.status !== "closed" && <CloseSupportButton requestId={request.id} />}
          </>
        }
      />
      <ol className="grid gap-3" aria-label={t("Messages")}>
        {request.support_messages.map((m) => {
          const mine = m.from_staff !== asker
          return (
            <li key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
              <div className={cn("grid max-w-[85%] gap-1 rounded-2xl border px-4 py-3", mine ? "bg-primary/8 border-primary/25" : "bg-card")}>
                <span className="text-muted-foreground text-xs">
                  {m.from_staff ? `${m.sender_name} · BSmart Academy` : m.sender_name} · {formatDateTime(m.created_at)}
                </span>
                <p className="text-sm break-words whitespace-pre-wrap">{m.body}</p>
              </div>
            </li>
          )
        })}
      </ol>
      <SupportReply requestId={request.id} />
    </div>
  )
}
