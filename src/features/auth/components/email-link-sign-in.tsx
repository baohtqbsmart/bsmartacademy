"use client"

import Link from "next/link"
import { startTransition, useEffect, useRef, useState } from "react"

import { FormAlert } from "@/components/shared/form-alert"
import { routes } from "@/config/routes"
import { completeEmailLinkAction } from "@/features/auth/actions"
import { useT } from "@/i18n/client"

/** Reads the session from the URL fragment (only the browser sees it) and hands it to the server. */
export function EmailLinkSignIn({ next }: { next?: string }) {
  const t = useT()
  const [failed, setFailed] = useState(false)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true

    const fragment = new URLSearchParams(window.location.hash.slice(1))
    // Keep the tokens out of the address bar and the browser history.
    window.history.replaceState(null, "", window.location.pathname + window.location.search)

    startTransition(async () => {
      // On success the action redirects.
      const result = await completeEmailLinkAction(
        { accessToken: fragment.get("access_token") ?? "", refreshToken: fragment.get("refresh_token") ?? "" },
        next
      )
      if (!result.ok) setFailed(true)
    })
  }, [next])

  if (!failed) {
    return (
      <p role="status" className="text-muted-foreground text-center text-sm">
        {t("One moment, please…")}
      </p>
    )
  }

  return (
    <div className="grid gap-4">
      <FormAlert message={t("That link is invalid or has expired. Please request a new one.")} />
      <Link href={routes.forgotPassword} className="text-primary text-center text-sm font-medium underline-offset-4 hover:underline">
        {t("Request a new link")}
      </Link>
      <Link href={routes.login} className="text-muted-foreground text-center text-sm underline-offset-4 hover:underline">
        {t("Back to sign in")}
      </Link>
    </div>
  )
}
