import type { Metadata } from "next"
import Link from "next/link"

import { Button } from "@/components/ui/button"
import { routes } from "@/config/routes"
import { FaqList } from "@/features/support/components/faq-list"
import { listFaqs } from "@/features/support/server/support-service"
import { getT } from "@/i18n/server"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return {
    title: t("Frequently asked questions"),
    description: t("Answers for students and parents of BSmart Academy."),
    alternates: { canonical: routes.faq },
  }
}

export default async function FaqPage() {
  const t = await getT()
  const faqs = (await listFaqs(await createClient())).filter((f) => f.is_published)
  return (
    <div className="mx-auto grid max-w-3xl gap-8 px-4 pt-10 pb-20 sm:px-6">
      <div className="grid gap-3 text-center">
        <h1 className="text-primary text-4xl font-semibold sm:text-5xl">{t("Frequently asked questions")}</h1>
        <p className="text-muted-foreground text-lg">{t("Answers for students and parents of BSmart Academy.")}</p>
      </div>
      <FaqList faqs={faqs} />
      <div className="grid justify-items-center gap-3 text-center">
        <p>{t("Did not find your answer?")}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild>
            <Link href={routes.support}>{t("Ask our staff")}</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={routes.contact}>{t("Contact us")}</Link>
          </Button>
        </div>
      </div>
    </div>
  )
}
