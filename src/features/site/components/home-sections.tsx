import {
  ArrowRightIcon,
  BrainCircuitIcon,
  GraduationCapIcon,
  LaptopIcon,
  QuoteIcon,
  RouteIcon,
  type LucideIcon,
} from "lucide-react"
import Link from "next/link"

import { SUBJECT_ICON_COMPONENTS, SUBJECT_TONES, subjectIcon } from "@/components/brand/subject-art"
import { Reveal, Stagger, StaggerItem } from "@/components/motion/reveal"
import { Button } from "@/components/ui/button"
import { programPath, routes } from "@/config/routes"
import type { Achievement, WebsiteSubject } from "@/features/site/server/site-service"
import { getT } from "@/i18n/server"
import { publicMediaUrl } from "@/lib/public-media"
import { cn } from "@/lib/utils"

export const USPS: { title: string; text: string; icon: LucideIcon }[] = [
  { title: "Personalised learning path", text: "Matched to each learner's level and goals.", icon: RouteIcon },
  { title: "High-quality teachers", text: "Experienced, caring and well trained.", icon: GraduationCapIcon },
  { title: "Flexible online learning", text: "Learn anytime, anywhere.", icon: LaptopIcon },
  { title: "Smart learning system", text: "Assignments, feedback and progress in one place.", icon: BrainCircuitIcon },
]

/** Centred section title, as used down the home page. */
export function SectionTitle({ title, text }: { title: string; text?: string }) {
  return (
    <Reveal className="mx-auto grid max-w-3xl gap-2 text-center">
      <h2 className="text-primary text-2xl font-bold uppercase sm:text-3xl">{title}</h2>
      {text && <p className="text-muted-foreground">{text}</p>}
    </Reveal>
  )
}

export async function SubjectCards({ subjects }: { subjects: WebsiteSubject[] }) {
  const t = await getT()
  if (subjects.length === 0) {
    return <p className="text-muted-foreground rounded-xl border border-dashed p-8 text-center">{t("Our programmes will be announced soon.")}</p>
  }
  return (
    <Stagger inView className="grid gap-5 md:grid-cols-2">
      {subjects.map((subject) => {
        const kind = subjectIcon(subject.icon)
        const tone = SUBJECT_TONES[kind]
        const Icon = SUBJECT_ICON_COMPONENTS[kind]
        const image = publicMediaUrl(subject.image_path)
        const courses = Number(subject.course_count)
        return (
          <StaggerItem key={subject.id}>
            <Link href={programPath(subject.code)} className={cn("lift group bg-card flex h-full items-center gap-4 rounded-2xl border-2 p-4 sm:gap-6 sm:p-5", tone.border)}>
              <span aria-hidden className={cn("flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl sm:size-28", tone.soft, tone.text)}>
                {image ? (
                  // eslint-disable-next-line @next/next/no-img-element -- public storage URL chosen by staff
                  <img src={image} alt="" loading="lazy" className="size-full object-cover" />
                ) : (
                  <Icon className="size-10 sm:size-14" strokeWidth={1.6} />
                )}
              </span>
              <div className="grid min-w-0 flex-1 gap-2">
                <h3 className={cn("font-heading text-xl font-bold sm:text-2xl", tone.text)}>{subject.name}</h3>
                {subject.description && <p className="text-muted-foreground line-clamp-2 text-sm">{subject.description}</p>}
                {(subject.audience || courses > 0) && (
                  <div className="flex flex-wrap gap-1.5">
                    {courses > 0 && <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium", tone.soft, tone.text)}>{t("{n} courses", { n: courses })}</span>}
                    {subject.audience && <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium", tone.soft, tone.text)}>{subject.audience}</span>}
                  </div>
                )}
                <span className="bg-primary text-primary-foreground mt-1 ml-auto inline-flex items-center gap-1 rounded-full px-4 py-1.5 text-sm font-medium">
                  {t("View details")}
                  <ArrowRightIcon className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
                </span>
              </div>
            </Link>
          </StaggerItem>
        )
      })}
    </Stagger>
  )
}

const USP_TONES = ["text-[#b85a08]", "text-[#c08216]", "text-leaf", "text-primary"]

/** Why families choose us; the academy's own published figures join in once there are any. */
export async function WhySection({ achievements }: { achievements: Achievement[] }) {
  const t = await getT()
  return (
    <section className="bg-brand-cream dark:bg-card/40 py-14 sm:py-16">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 sm:px-6">
        <SectionTitle title={t("Why choose BSmart Academy?")} />
        {achievements.length > 0 && (
          <Stagger inView className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {achievements.map((item) => (
              <StaggerItem key={item.id} className="bg-card grid content-start justify-items-center gap-1 rounded-2xl border p-5 text-center shadow-sm">
                <span className="font-heading text-amber-cta text-3xl font-bold">{item.value}</span>
                <span className="font-medium">{item.label}</span>
                {item.detail && <span className="text-muted-foreground text-sm">{item.detail}</span>}
              </StaggerItem>
            ))}
          </Stagger>
        )}
        <Stagger inView className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {USPS.map((usp, index) => (
            <StaggerItem key={usp.title} className="bg-card grid content-start justify-items-center gap-2 rounded-2xl border p-6 text-center shadow-sm">
              <usp.icon className={cn("size-10", USP_TONES[index % USP_TONES.length])} strokeWidth={1.7} aria-hidden />
              <h3 className="font-heading text-lg font-semibold">{t(usp.title)}</h3>
              <p className="text-muted-foreground text-sm">{t(usp.text)}</p>
            </StaggerItem>
          ))}
        </Stagger>
      </div>
    </section>
  )
}

export async function Testimonials({ items }: { items: { id: string; author_name: string; author_role: string; quote: string }[] }) {
  const t = await getT()
  if (items.length === 0) return null
  return (
    <section className="mx-auto grid max-w-7xl gap-8 px-4 sm:px-6">
      <SectionTitle title={t("What students and parents say")} />
      <Stagger inView className="-mx-4 flex snap-x snap-mandatory gap-5 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3">
        {items.map((item) => (
          <StaggerItem key={item.id} className="w-[85%] shrink-0 snap-start sm:w-auto">
            <figure className="bg-card grid h-full gap-4 rounded-2xl border p-6 shadow-sm">
              <QuoteIcon className="text-gold size-8" aria-hidden />
              <blockquote className="leading-relaxed">“{item.quote}”</blockquote>
              <figcaption className="mt-auto grid">
                <span className="font-semibold">{item.author_name}</span>
                {item.author_role && <span className="text-muted-foreground text-sm">{item.author_role}</span>}
              </figcaption>
            </figure>
          </StaggerItem>
        ))}
      </Stagger>
    </section>
  )
}

/** Brown and green call to action. With `children` (the short request form) it fills the green side. */
export async function CallToAction({ children }: { children?: React.ReactNode }) {
  const t = await getT()
  return (
    <section className="mx-auto w-full max-w-7xl px-4 sm:px-6">
      <Reveal className="border-gold grid overflow-hidden rounded-3xl border-4 bg-[#1f6e3d] text-white shadow-lg lg:grid-cols-2">
        <div className="grid content-center gap-3 bg-[#5a2f0f] p-7 sm:p-10 lg:mr-6 lg:pr-16 lg:[clip-path:polygon(0_0,100%_0,90%_100%,0_100%)]">
          <h2 className="text-2xl font-bold uppercase sm:text-3xl">{t("Get free advice on what to study")}</h2>
          <p className="max-w-md text-white/85">{t("Leave your details: our teachers will call to suggest the class that fits the student best.")}</p>
        </div>
        <div className="p-6 sm:p-8">
          {children ?? (
            <div className="flex h-full flex-wrap content-center items-center justify-center gap-3">
              <Button asChild size="lg" className="h-12 rounded-full bg-[#b85a08] px-6 text-base text-white hover:bg-[#a34f06]">
                <Link href={routes.enrol}>{t("Register for a course")}</Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="h-12 rounded-full border-white/60 bg-transparent px-6 text-base text-white hover:bg-white/10 hover:text-white">
                <Link href={routes.contact}>{t("Contact us")}</Link>
              </Button>
            </div>
          )}
        </div>
      </Reveal>
    </section>
  )
}
