import { LifeBuoyIcon } from "lucide-react"
import Link from "next/link"
import { redirect } from "next/navigation"

import { MobileTabBar } from "@/components/layout/mobile-tab-bar"
import { ThemeToggle } from "@/components/layout/theme-toggle"
import { TopNav } from "@/components/layout/top-nav"
import { UserMenu } from "@/components/layout/user-menu"
import { Button } from "@/components/ui/button"
import { routes } from "@/config/routes"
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
      <header className="bg-background/90 sticky top-0 z-30 border-b backdrop-blur-md print:hidden">
        <div className="mx-auto flex h-16 max-w-screen-2xl items-center gap-2 px-4 md:px-6">
          <TopNav permissions={user.permissions} roleCode={user.roleCode} />
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <Button variant="ghost" size="icon" asChild>
              <Link href={routes.support} aria-label={t("Help & support")} title={t("Help & support")}>
                <LifeBuoyIcon />
              </Link>
            </Button>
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
      </header>
      {/* Bottom padding keeps content clear of the phone tab bar. */}
      <main className="mx-auto flex w-full max-w-screen-2xl flex-1 flex-col gap-6 p-4 pb-24 md:p-6 md:pb-6 print:p-0">
        <TuitionBanner roleCode={user.roleCode} />
        {children}
      </main>
      <MobileTabBar permissions={user.permissions} roleCode={user.roleCode} />
    </div>
  )
}
