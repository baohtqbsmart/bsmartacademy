"use client"

import { ChevronDownIcon, MenuIcon } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { navigationFor, type NavSection } from "@/config/navigation"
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

const TAB = "relative flex h-12 items-center gap-2 px-3 text-sm font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
const tabTone = (active: boolean) => (active ? "text-leaf" : "text-foreground/80 hover:text-leaf")

/** Phones and tablets: the menu button. Wide screens show the row of functions (SectionBar). */
export function MenuButton(props: TopNavProps) {
  return <MobileMenu {...useSections(props)} />
}

/** Every function of the app in one row below the brand; the content scrolls below. */
export function SectionBar(props: TopNavProps) {
  const t = useT()
  const { sections, activeHref } = useSections(props)

  return (
    <nav aria-label={t("Main")} className="hidden min-w-0 lg:block">
      <ul className="-ml-3 flex items-center">
        {sections.map((section) => {
          const active = section.items.some((item) => item.href === activeHref)
          const underline = active && <span aria-hidden className="bg-leaf absolute inset-x-3 bottom-0 h-0.5 rounded-full" />
          const only = section.items.length === 1 ? section.items[0] : null
          return (
            <li key={section.label}>
              {only ? (
                <Link href={only.href} aria-current={active ? "page" : undefined} className={cn(TAB, tabTone(active))}>
                  <section.icon className="size-4.5" aria-hidden />
                  {t(section.label)}
                  {underline}
                </Link>
              ) : (
                // modal={false}: the page keeps scrolling while a menu is open.
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger className={cn(TAB, tabTone(active), "group cursor-pointer")}>
                    <section.icon className="size-4.5" aria-hidden />
                    {t(section.label)}
                    <ChevronDownIcon className="size-3.5 opacity-60 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
                    {underline}
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className={cn("p-1.5", section.items.length > 7 ? "grid w-[28rem] grid-cols-2 gap-0.5" : "w-60")}>
                    {section.items.map((item) => (
                      <DropdownMenuItem key={item.href} asChild className={cn("py-2", item.href === activeHref && "text-leaf font-semibold")}>
                        <Link href={item.href} aria-current={item.href === activeHref ? "page" : undefined}>
                          <item.icon aria-hidden />
                          {t(item.title)}
                        </Link>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </li>
          )
        })}
      </ul>
    </nav>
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
                        item.href === activeHref ? "border-leaf/40 bg-leaf/10 text-leaf" : "hover:bg-muted"
                      )}
                    >
                      <item.icon className="text-leaf size-4 shrink-0" aria-hidden />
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
