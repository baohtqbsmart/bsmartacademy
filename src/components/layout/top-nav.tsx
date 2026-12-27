"use client"

import { ChevronDownIcon, MenuIcon } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useState } from "react"

import { BrandMark } from "@/components/layout/brand"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { navigationFor, type NavSection } from "@/config/navigation"
import { routes } from "@/config/routes"
import { siteConfig } from "@/config/site"
import { useT } from "@/i18n/client"
import type { PermissionGrants } from "@/lib/auth/permissions"
import { cn } from "@/lib/utils"

type TopNavProps = { permissions: PermissionGrants; roleCode: string }

/** Highlight only the most specific matching item ("/tuition/invoices", not also "/tuition"). */
function useSections({ permissions, roleCode }: TopNavProps) {
  const pathname = usePathname()
  const sections = navigationFor(permissions, roleCode)
  const activeHref = sections
    .flatMap((section) => section.items.map((item) => item.href))
    .filter((href) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.length - a.length)[0]
  return { sections, activeHref }
}

/** The brand and every function of the app, across the top of the page; the content scrolls below. */
export function TopNav(props: TopNavProps) {
  const t = useT()
  const { sections, activeHref } = useSections(props)

  return (
    <>
      <MobileMenu sections={sections} activeHref={activeHref} />
      <Link href={routes.dashboard} className="flex shrink-0 items-center gap-2" aria-label={siteConfig.name}>
        <BrandMark />
        <span className="font-heading hidden text-base font-semibold sm:inline lg:hidden 2xl:inline">{siteConfig.name}</span>
      </Link>
      <nav aria-label={t("Main")} className="hidden min-w-0 flex-1 lg:block">
        <ul className="flex items-center gap-0.5">
          {sections.map((section) => {
            const active = section.items.some((item) => item.href === activeHref)
            return (
              <li key={section.label}>
                {/* modal={false}: the page keeps scrolling while a menu is open. */}
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      className={cn("gap-1 px-2.5 text-sm font-medium xl:px-3", active && "bg-accent text-accent-foreground")}
                    >
                      {t(section.label)}
                      <ChevronDownIcon className="size-3.5 opacity-60" aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className={cn("p-1.5", section.items.length > 7 ? "grid w-[28rem] grid-cols-2 gap-0.5" : "w-60")}>
                    {section.items.map((item) => (
                      <DropdownMenuItem key={item.href} asChild className={cn("py-2", item.href === activeHref && "text-primary font-semibold")}>
                        <Link href={item.href} aria-current={item.href === activeHref ? "page" : undefined}>
                          <item.icon aria-hidden />
                          {t(item.title)}
                        </Link>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            )
          })}
        </ul>
      </nav>
    </>
  )
}

function MobileMenu({ sections, activeHref }: { sections: NavSection[]; activeHref: string | undefined }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="-ml-2 lg:hidden" aria-label={t("Open menu")}>
          <MenuIcon />
        </Button>
      </SheetTrigger>
      <SheetContent side="top" className="max-h-[85svh] overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{t("Menu")}</SheetTitle>
        </SheetHeader>
        <nav aria-label={t("Main")} className="grid gap-5 px-4 pb-6">
          {sections.map((section) => (
            <div key={section.label} className="grid gap-1.5">
              <h2 className="text-muted-foreground text-xs font-semibold">{t(section.label)}</h2>
              <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {section.items.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setOpen(false)}
                      aria-current={item.href === activeHref ? "page" : undefined}
                      className={cn(
                        "flex h-full min-h-11 items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium",
                        item.href === activeHref ? "border-primary/40 bg-accent text-accent-foreground" : "hover:bg-muted"
                      )}
                    >
                      <item.icon className="text-primary size-4 shrink-0" aria-hidden />
                      {t(item.title)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </SheetContent>
    </Sheet>
  )
}
