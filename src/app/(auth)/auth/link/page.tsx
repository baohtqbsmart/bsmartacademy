import type { Metadata } from "next"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { EmailLinkSignIn } from "@/features/auth/components/email-link-sign-in"
import { getT } from "@/i18n/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Opening your link") }
}

/** Landing page for links in auth e-mails; see createEmailLinkClient. */
export default async function EmailLinkPage({ searchParams }: PageProps<"/auth/link">) {
  const t = await getT()
  const { next } = await searchParams

  return (
    <Card>
      <CardHeader className="text-center">
        <CardTitle className="text-xl">
          <h1>{t("Opening your link")}</h1>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <EmailLinkSignIn next={typeof next === "string" ? next : undefined} />
      </CardContent>
    </Card>
  )
}
