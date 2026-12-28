import { ArrowRightIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { routes } from "@/config/routes"
import { EmailLinkForwarder } from "@/features/auth/components/email-link-forwarder"
import { AdviceForm } from "@/features/registrations/components/advice-form"
import { Hero } from "@/features/site/components/hero"
import { CallToAction, SectionTitle, SubjectCards, Testimonials, WhySection } from "@/features/site/components/home-sections"
import { LessonCards } from "@/features/site/components/resource-cards"
import { listPublicLessons } from "@/features/site/server/content-service"
import { getSiteSettings, listAchievements, listPublishedTestimonials, listWebsiteCourses, listWebsiteSubjects } from "@/features/site/server/site-service"
import { getT } from "@/i18n/server"
import { getCurrentUser } from "@/lib/auth/session"
import { publicMediaUrl } from "@/lib/public-media"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return {
    title: { absolute: `BSmart Academy – ${t("Spark knowledge, build the future")}` },
    description: t("BSmart Academy accompanies you on the journey to master knowledge and develop your skills."),
  }
}

export default async function HomePage() {
  const t = await getT()
  const db = await createClient()
  const [settings, subjects, courses, testimonials, lessons, achievements, user] = await Promise.all([
    getSiteSettings(db),
    listWebsiteSubjects(db),
    listWebsiteCourses(db),
    listPublishedTestimonials(db),
    listPublicLessons(db),
    listAchievements(db, { publishedOnly: true }),
    getCurrentUser(),
  ])

  return (
    <div className="grid gap-14 pb-16 sm:gap-16">
      <EmailLinkForwarder />
      <Hero imageUrl={publicMediaUrl(settings?.hero_image_path)} phone={settings?.contact_phone ?? null} />

      <section className="mx-auto grid w-full max-w-7xl gap-8 px-4 sm:px-6">
        <SectionTitle title={t("Our courses")} text={t("Programmes for every level, taught by our own teachers.")} />
        <SubjectCards subjects={subjects} />
      </section>

      <WhySection achievements={achievements} />

      {lessons.length > 0 && (
        <section className="mx-auto grid w-full max-w-7xl gap-8 px-4 sm:px-6">
          <SectionTitle title={t("Free learning content")} text={t("Sample lessons you can open right now, no account needed.")} />
          <LessonCards lessons={lessons.slice(0, 3)} />
          <Link href={routes.resources} className="text-leaf mx-auto inline-flex items-center gap-1 font-semibold hover:underline">
            {t("All resources")} <ArrowRightIcon className="size-4" aria-hidden />
          </Link>
        </section>
      )}

      <Testimonials items={testimonials} />
      <CallToAction>
        <AdviceForm courses={courses.map((c) => ({ id: c.id, name: c.name }))} email={user?.roleCode === "member" ? user.email : ""} />
      </CallToAction>
    </div>
  )
}
