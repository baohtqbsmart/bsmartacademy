import { CheckIcon } from "lucide-react"
import type { Metadata } from "next"

import { Reveal } from "@/components/motion/reveal"
import { routes } from "@/config/routes"
import { EnrolForm } from "@/features/registrations/components/enrol-form"
import { listWebsiteCourses } from "@/features/site/server/site-service"
import { getT } from "@/i18n/server"
import { getCurrentUser } from "@/lib/auth/session"
import { uuidParam } from "@/lib/search-params"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return {
    title: t("Register for a course"),
    description: t("Leave your details and BSmart Academy will help you choose a suitable class."),
    alternates: { canonical: routes.enrol },
  }
}

const STEPS = ["Fill in this short form", "We call you to choose a class", "Start learning online"]

export default async function EnrolPage({ searchParams }: PageProps<"/enrol">) {
  const t = await getT()
  const [courses, user, params] = await Promise.all([createClient().then(listWebsiteCourses), getCurrentUser(), searchParams])
  const requested = uuidParam(params, "course")
  const courseId = courses.some((c) => c.id === requested) ? requested! : ""

  return (
    <div className="mx-auto grid max-w-6xl gap-8 px-4 pt-10 pb-20 sm:px-6 lg:grid-cols-[1fr_1.5fr] lg:gap-14">
      <Reveal className="grid content-start gap-5">
        <h1 className="text-primary text-4xl font-semibold sm:text-5xl">{t("Register for a course")}</h1>
        <p className="text-muted-foreground text-lg">{t("Leave your details and BSmart Academy will help you choose a suitable class.")}</p>
        <ul className="grid gap-3">
          {STEPS.map((step) => (
            <li key={step} className="flex items-center gap-3 font-medium">
              <span className="bg-success/15 text-success flex size-7 items-center justify-center rounded-full">
                <CheckIcon className="size-4" aria-hidden />
              </span>
              {t(step)}
            </li>
          ))}
        </ul>
      </Reveal>
      <div className="bg-card relative rounded-3xl border p-6 shadow-sm sm:p-8">
        <EnrolForm courses={courses.map((c) => ({ id: c.id, name: c.name }))} courseId={courseId} email={user?.roleCode === "member" ? user.email : ""} signedIn={Boolean(user)} />
      </div>
    </div>
  )
}
