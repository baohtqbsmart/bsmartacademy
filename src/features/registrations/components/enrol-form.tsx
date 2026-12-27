"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { PartyPopperIcon } from "lucide-react"
import Link from "next/link"
import { useState, useTransition } from "react"
import { useForm } from "react-hook-form"
import type { z } from "zod"

import { FormAlert } from "@/components/shared/form-alert"
import { SelectField, TextareaField, TextField } from "@/components/shared/form-fields"
import { SubmitButton } from "@/components/shared/submit-button"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { routes } from "@/config/routes"
import { submitRegistrationAction } from "@/features/registrations/actions"
import { registrationSchema, type RegistrationInput } from "@/features/registrations/schemas"
import { useT } from "@/i18n/client"
import { applyActionError } from "@/lib/action-result"

export function EnrolForm({ courses, courseId, email, signedIn }: { courses: { id: string; name: string }[]; courseId: string; email: string; signedIn: boolean }) {
  const t = useT()
  const [done, setDone] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const form = useForm<RegistrationInput, unknown, z.output<typeof registrationSchema>>({
    resolver: zodResolver(registrationSchema),
    defaultValues: { studentName: "", dateOfBirth: "", schoolName: "", parentName: "", phone: "", email, courseId, message: "", consent: false, website: "" },
  })

  if (done) {
    return (
      <div role="status" className="grid justify-items-center gap-4 py-8 text-center">
        <span className="bg-success/15 text-success flex size-16 items-center justify-center rounded-full">
          <PartyPopperIcon className="size-8" aria-hidden />
        </span>
        <h2 className="text-2xl font-semibold">{t("We have your registration!")}</h2>
        <p className="text-muted-foreground max-w-md">{t("The academy will call you to choose a suitable class. In the meantime, try a free lesson.")}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild>
            <Link href={routes.resources}>{t("Free lessons")}</Link>
          </Button>
          {!signedIn && (
            <Button asChild variant="outline">
              <Link href={routes.register}>{t("Create a free account")}</Link>
            </Button>
          )}
        </div>
      </div>
    )
  }

  return (
    <Form {...form}>
      <form
        noValidate
        className="grid items-start gap-5 sm:grid-cols-2"
        onSubmit={form.handleSubmit(() => {
          setFormError(null)
          startTransition(async () => {
            const result = await submitRegistrationAction(form.getValues())
            if (result.ok) setDone(true)
            else setFormError(applyActionError(form, result.error))
          })
        })}
      >
        {formError && (
          <div className="sm:col-span-2">
            <FormAlert message={formError} />
          </div>
        )}
        <TextField control={form.control} name="studentName" label="Student's full name" autoComplete="off" />
        <TextField control={form.control} name="dateOfBirth" label="Date of birth" type="date" />
        <TextField control={form.control} name="parentName" label="Parent's name (if under 16)" autoComplete="name" />
        <TextField control={form.control} name="phone" label="Phone or Zalo number" type="tel" autoComplete="tel" />
        <TextField control={form.control} name="email" label="Email (optional)" type="email" autoComplete="email" />
        <TextField control={form.control} name="schoolName" label="School (optional)" />
        {courses.length > 0 && (
          <SelectField
            control={form.control}
            name="courseId"
            label="Course you are interested in"
            className="sm:col-span-2"
            optional
            options={courses.map((c) => ({ value: c.id, label: c.name }))}
          />
        )}
        <TextareaField control={form.control} name="message" label="Goals or questions (optional)" className="sm:col-span-2" rows={3} />
        <div aria-hidden className="absolute -left-[9999px]">
          <input tabIndex={-1} autoComplete="off" {...form.register("website")} />
        </div>
        <FormField
          control={form.control}
          name="consent"
          render={({ field }) => (
            <FormItem className="sm:col-span-2">
              <div className="flex items-start gap-2">
                <FormControl>
                  <Checkbox checked={field.value} onCheckedChange={(v) => field.onChange(v === true)} className="mt-0.5" />
                </FormControl>
                <FormLabel className="leading-snug font-normal">
                  {t("I agree that BSmart Academy uses these details to advise and enrol the student.")}
                </FormLabel>
              </div>
              <FormMessage />
            </FormItem>
          )}
        />
        <SubmitButton pending={isPending} size="lg" className="sm:col-span-2">
          {t("Send registration")}
        </SubmitButton>
      </form>
    </Form>
  )
}
