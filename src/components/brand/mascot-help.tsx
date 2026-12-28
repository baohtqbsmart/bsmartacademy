"use client"

import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"

import { useT } from "@/i18n/client"
import { cn } from "@/lib/utils"

/** Floating mascot that opens the help page (questions and answers, and staff). */
export function MascotHelp({ href, className }: { href: string; className?: string }) {
  const t = useT()
  const pathname = usePathname()
  if (pathname === href || pathname.startsWith(`${href}/`)) return null
  return (
    <Link
      href={href}
      aria-label={t("Need help? Ask BSmart")}
      className={cn("group fixed right-4 z-30 flex items-center gap-2 outline-none md:right-6 print:hidden", className)}
    >
      <span className="bg-card text-card-foreground hidden rounded-xl border px-3 py-2 text-sm font-medium shadow-md transition-transform group-hover:-translate-x-0.5 lg:block">
        {t("Need help? Ask BSmart")}
      </span>
      <Image
        src="/brand/mascot-avatar.webp"
        alt=""
        width={192}
        height={192}
        className="border-gold group-focus-visible:ring-ring size-14 rounded-full border-2 shadow-lg transition-transform group-hover:scale-105 group-focus-visible:ring-3 md:size-16"
      />
    </Link>
  )
}
