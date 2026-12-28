"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { PartyPopperIcon } from "lucide-react"
import { useState, useTransition } from "react"
import { useForm } from "react-hook-form"
import type { z } from "zod"

import { FormAlert } from "@/components/shared/form-alert"
import { SelectField, TextField } from "@/components/shared/form-fields"
import { SubmitButton } from "@/components/shared/submit-button"
import { Checkbox } from "@/components/ui/checkbox"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { submitRegistrationAction } from "@/features/registrations/actions"
import { registrationSchema, type RegistrationInput } from "@/features/registrations/schemas"
import { useT } from "@/i18n/client"
import { applyActionError } from "@/lib/action-result"

/** The short version of the enrolment form on the home page: a name, a phone number and a course. */
export function AdviceForm({ courses, email }: { courses: { id: string; name: string }[]; email: string }) {
  const t = useT()
  const [done, setDone] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const form = useForm<RegistrationInput, unknown, z.output<typeof registrationSchema>>({
    resolver: zodResolver(registrationSchema),
    defaultValues: { studentName: "", dateOfBirth: "", schoolName: "", parentName: "", phone: "", email, courseId: "", message: "", consent: false, website: "" },
  })

  return (
    <div className="brand-surface bg-card rounded-2xl p-5 shadow-md">
      {done ? (
        <div role="status" className="grid justify-items-center gap-3 py-8 text-center">
          <PartyPopperIcon className="text-leaf size-10" aria-hidden />
          <p className="text-lg font-semibold">{t("We have your registration!")}</p>
          <p className="text-muted-foreground text-sm">{t("The academy will call you to choose a suitable class. In the meantime, try a free lesson.")}</p>
        </div>
      ) : (
        <Form {...form}>
          <form
            noValidate
            className="relative grid gap-4"
            onSubmit={form.handleSubmit(() => {
              setFormError(null)
              startTransition(async () => {
                const result = await submitRegistrationAction(form.getValues())
                if (result.ok) setDone(true)
                else setFormError(applyActionError(form, result.error))
              })
            })}
          >
            {formError && <FormAlert message={formError} />}
            <TextField control={form.control} name="studentName" label="Student's full name" autoComplete="off" />
            <TextField control={form.control} name="phone" label="Phone or Zalo number" type="tel" autoComplete="tel" />
            {courses.length > 0 && (
              <SelectField control={form.control} name="courseId" label="Course you are interested in" optional options={courses.map((c) => ({ value: c.id, label: c.name }))} />
            )}
            <div aria-hidden className="absolute -left-[9999px]">
              <input tabIndex={-1} autoComplete="off" {...form.register("website")} />
            </div>
            <FormField
              control={form.control}
              name="consent"
              render={({ field }) => (
                <FormItem>
                  <div className="flex items-start gap-2">
                    <FormControl>
                      <Checkbox checked={field.value} onCheckedChange={(v) => field.onChange(v === true)} className="mt-0.5" />
                    </FormControl>
                    <FormLabel className="text-xs leading-snug font-normal">
                      {t("I agree that BSmart Academy uses these details to advise and enrol the student.")}
                    </FormLabel>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
            <SubmitButton pending={isPending} size="lg" variant="amber" className="rounded-full">
              {t("Ask for advice")}
            </SubmitButton>
          </form>
        </Form>
      )}
    </div>
  )
}
