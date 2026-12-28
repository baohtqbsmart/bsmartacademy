import { ArrowRightIcon, PhoneIcon } from "lucide-react"
import Link from "next/link"

import { MascotStudy } from "@/components/brand/mascot"
import { Button } from "@/components/ui/button"
import { routes } from "@/config/routes"
import { getT } from "@/i18n/server"
import { cn } from "@/lib/utils"

// Entrance: CSS animations with staggered delays (visible without JavaScript).
const enter = "animate-in fade-in slide-in-from-bottom-4 fill-mode-both duration-700 ease-out"
const delay = (step: number) => ({ animationDelay: `${step * 120}ms` })

/** Home hero: the promise and two ways in, beside the mascot (or the picture staff uploaded). */
export async function Hero({ imageUrl, phone }: { imageUrl: string | null; phone: string | null }) {
  const t = await getT()
  return (
    <section className="brand-surface relative overflow-hidden bg-[linear-gradient(115deg,#fdf8ee_35%,#f3e3c4)]">
      <div className="mx-auto grid max-w-7xl items-center gap-8 px-4 pt-10 pb-10 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:gap-10 lg:py-12 [&>*]:min-w-0">
        <div className="grid gap-6">
          <h1 className="text-primary text-[1.7rem] leading-[1.2] font-extrabold uppercase sm:text-5xl sm:leading-[1.15] lg:text-4xl xl:text-5xl">
            <span className={cn(enter, "block")} style={delay(0)}>
              {t("Spark knowledge")}
            </span>
            <span className={cn(enter, "block")} style={delay(1)}>
              {t("Build the future")}
            </span>
          </h1>
          <p className={cn(enter, "text-foreground/80 max-w-xl text-base leading-relaxed sm:text-lg")} style={delay(2)}>
            {t("BSmart Academy teaches online and stays beside each student, from the first lesson to the exam.")}
          </p>
          <div className={cn(enter, "flex flex-wrap gap-3")} style={delay(3)}>
            <Button asChild size="lg" variant="amber" className="group h-12 rounded-full px-6 text-base">
              <Link href={routes.programs}>
                {t("Explore courses")}
                <ArrowRightIcon className="transition-transform duration-200 group-hover:translate-x-1" aria-hidden />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="border-leaf text-leaf hover:bg-leaf/10 hover:text-leaf dark:border-leaf dark:hover:bg-leaf/10 h-12 rounded-full bg-transparent dark:bg-transparent px-6 text-base">
              <Link href={routes.resources}>{t("Try a free lesson")}</Link>
            </Button>
          </div>
          {phone && (
            <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className={cn(enter, "text-primary inline-flex w-fit items-center gap-2 font-semibold hover:underline")} style={delay(4)}>
              <PhoneIcon className="size-4" aria-hidden /> {t("Hotline")}: {phone}
            </a>
          )}
        </div>

        <div className="animate-in fade-in zoom-in-95 fill-mode-both duration-1000 ease-out" style={delay(1)}>
          {imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- public storage URL chosen by staff
            <img src={imageUrl} alt={t("Students learning online at BSmart Academy")} className="aspect-[6/5] w-full rounded-[2rem] object-cover shadow-xl" />
          ) : (
            <MascotStudy className="mx-auto w-full max-w-[34rem]" alt={t("The BSmart dragon with its books, a pen and a globe")} />
          )}
        </div>
      </div>
    </section>
  )
}
