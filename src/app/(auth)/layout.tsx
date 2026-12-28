import Link from "next/link"

import { MascotStudy } from "@/components/brand/mascot"
import { BrandLogo } from "@/components/layout/brand"
import { routes } from "@/config/routes"
import { LanguageSwitcher } from "@/i18n/language-switcher"

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="brand-surface relative flex min-h-svh items-center justify-center overflow-hidden bg-[linear-gradient(115deg,#fdf8ee_35%,#f3e3c4)] p-6 md:p-10">
      <LanguageSwitcher className="bg-card absolute top-4 right-4 w-36" />
      <div className="grid w-full max-w-5xl items-center gap-12 lg:grid-cols-2">
        <MascotStudy className="mx-auto hidden w-full max-w-md lg:block" />
        <div className="mx-auto flex w-full max-w-sm flex-col gap-6 pt-12 lg:pt-0">
          <Link href={routes.home} className="self-center" aria-label="BSmart Academy">
            <BrandLogo className="w-32" />
          </Link>
          <div className="[&>[data-slot=card]]:border-gold/60 [&>[data-slot=card]]:rounded-2xl [&>[data-slot=card]]:border-2">{children}</div>
        </div>
      </div>
    </main>
  )
}
