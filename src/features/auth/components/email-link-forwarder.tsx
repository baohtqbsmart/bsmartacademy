"use client"

import { useEffect } from "react"

import { routes } from "@/config/routes"

/**
 * E-mails sent from the Supabase dashboard (invitation, password recovery)
 * always lead to the Site URL, with the session or an error in the fragment.
 * This passes them on to /auth/link.
 */
export function EmailLinkForwarder() {
  useEffect(() => {
    const { hash } = window.location
    const fragment = new URLSearchParams(hash.slice(1))
    if (!fragment.has("access_token") && !fragment.has("error_code")) return
    const type = fragment.get("type")
    const next = type === "recovery" || type === "invite" ? routes.setPassword : routes.dashboard
    window.location.replace(`${routes.authLink}?next=${encodeURIComponent(next)}${hash}`)
  }, [])
  return null
}
