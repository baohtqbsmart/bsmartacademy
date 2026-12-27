"use server"

import { refresh } from "next/cache"

import { approveRegistrationSchema, linkAccountSchema, registrationSchema, registrationStatusSchema } from "@/features/registrations/schemas"
import { approveRegistration, linkAccount, setRegistrationStatus, submitRegistration } from "@/features/registrations/server/registration-service"
import { runAction } from "@/lib/action"
import { requirePermission } from "@/lib/auth/session"
import { createClient } from "@/lib/supabase/server"

/** Public by design: visitors register without an account. The database validates and limits repeats. */
export async function submitRegistrationAction(input: unknown) {
  return runAction(registrationSchema, input, async (data) => {
    // A filled trap field means an automated submission: answer as usual, store nothing.
    if (data.website) return
    await submitRegistration(await createClient(), data)
  })
}

export async function setRegistrationStatusAction(input: unknown) {
  return runAction(registrationStatusSchema, input, async (data) => {
    await requirePermission("students.write")
    await setRegistrationStatus(await createClient(), data)
    refresh()
  })
}

export async function approveRegistrationAction(input: unknown) {
  return runAction(approveRegistrationSchema, input, async (data) => {
    await requirePermission("students.write")
    const studentId = await approveRegistration(await createClient(), data)
    refresh()
    return studentId
  })
}

export async function linkAccountAction(input: unknown) {
  return runAction(linkAccountSchema, input, async (data) => {
    await requirePermission("users.manage")
    await linkAccount(await createClient(), data)
    refresh()
  })
}
