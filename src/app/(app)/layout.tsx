import { LogOutIcon } from "lucide-react"
import Link from "next/link"
import { redirect } from "next/navigation"

import { MascotHelp } from "@/components/brand/mascot-help"
import { BrandLockup } from "@/components/layout/brand"
import { MobileTabBar } from "@/components/layout/mobile-tab-bar"
import { ThemeToggle } from "@/components/layout/theme-toggle"
import { MenuButton, SectionBar } from "@/components/layout/top-nav"
import { UserMenu } from "@/components/layout/user-menu"
import { routes } from "@/config/routes"
import { siteConfig } from "@/config/site"
import { signOutAction } from "@/features/auth/actions"
import { NotificationBell } from "@/features/communication/components/notification-bell"
import { TuitionBanner } from "@/features/tuition/components/tuition-banner"
import { getT } from "@/i18n/server"
import { roleLabel } from "@/lib/auth/roles"
import { requireUser } from "@/lib/auth/session"
import { BUCKETS, createSignedUrl } from "@/lib/storage"
import { createClient } from "@/lib/supabase/server"

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const t = await getT()
  const user = await requireUser()
  // Accounts handed out with a default password choose their own first.
  if (user.mustChangePassword) redirect(routes.setPassword)
  const avatarUrl = await createSignedUrl(await createClient(), BUCKETS.avatars, user.avatarPath)

  return (
    <div className="flex min-h-svh flex-col">
      <header className="bg-card/95 sticky top-0 z-30 border-b shadow-[0_1px_8px_rgb(74_38_11/0.06)] backdrop-blur-md print:hidden">
        <div className="mx-auto flex h-16 max-w-screen-2xl items-center gap-2 px-4 md:px-6">
          <MenuButton permissions={user.permissions} roleCode={user.roleCode} />
          <Link href={routes.dashboard} className="shrink-0" aria-label={siteConfig.name}>
            <BrandLockup />
          </Link>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <NotificationBell />
            <ThemeToggle />
            <UserMenu
              name={user.fullName}
              email={user.email}
              roleLabel={roleLabel(user.roleCode)}
              avatarUrl={avatarUrl}
            />
          </div>
        </div>
        <div className="hidden border-t lg:block">
          <div className="mx-auto flex max-w-screen-2xl items-center justify-between gap-4 px-6">
            <SectionBar permissions={user.permissions} roleCode={user.roleCode} />
            <form action={signOutAction}>
              <button type="submit" className="text-foreground/80 hover:text-primary flex h-12 cursor-pointer items-center gap-2 text-sm font-medium whitespace-nowrap">
                <LogOutIcon className="size-4.5" aria-hidden />
                <span className="hidden xl:inline">{t("Sign out")}</span>
                <span className="sr-only xl:hidden">{t("Sign out")}</span>
              </button>
            </form>
          </div>
        </div>
      </header>
      {/* Bottom padding keeps content clear of the phone tab bar. */}
      <main className="mx-auto flex w-full max-w-screen-2xl flex-1 flex-col gap-6 p-4 pb-24 md:p-6 md:pb-6 print:p-0">
        <TuitionBanner roleCode={user.roleCode} />
        {children}
      </main>
      <MascotHelp href={routes.support} className="bottom-20 md:bottom-6" />
      <MobileTabBar permissions={user.permissions} roleCode={user.roleCode} />
    </div>
  )
}
