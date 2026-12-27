import "server-only"

import type { z } from "zod"

import type { approveRegistrationSchema, linkAccountSchema, registrationSchema, registrationStatusSchema } from "@/features/registrations/schemas"
import { fromPostgrestError } from "@/lib/errors"
import type { DbClient } from "@/lib/supabase/types"
import type { Enums } from "@/types/database"

export async function submitRegistration(db: DbClient, input: z.output<typeof registrationSchema>) {
  const { error } = await db.rpc("submit_registration", {
    student_name: input.studentName,
    date_of_birth: input.dateOfBirth!,
    school_name: input.schoolName!,
    parent_name: input.parentName!,
    phone: input.phone,
    email: input.email!,
    target_course: input.courseId!,
    message: input.message!,
    consent: input.consent,
  })
  if (error) throw fromPostgrestError(error)
}

export async function listRegistrations(db: DbClient, status?: Enums<"registration_status">) {
  let query = db
    .from("registrations")
    .select(
      "id, student_name, date_of_birth, school_name, parent_name, phone, email, message, status, staff_note, student_id, created_at, course:courses(name)"
    )
    .order("created_at", { ascending: false })
    .limit(300)
  if (status) query = query.eq("status", status)
  const { data, error } = await query
  if (error) throw fromPostgrestError(error)
  return data
}
export type RegistrationRow = Awaited<ReturnType<typeof listRegistrations>>[number]

export async function setRegistrationStatus(db: DbClient, input: z.output<typeof registrationStatusSchema>) {
  const { error } = await db.rpc("set_registration_status", {
    target_registration: input.registrationId,
    new_status: input.status,
    note: input.note ?? undefined,
  })
  if (error) throw fromPostgrestError(error)
}

/** Creates the student (and parent), enrols them and links their account. Returns the student's id. */
export async function approveRegistration(db: DbClient, input: z.output<typeof approveRegistrationSchema>) {
  const { data, error } = await db.rpc("approve_registration", {
    target_registration: input.registrationId,
    target_class: input.classId ?? undefined,
    account_for: input.accountFor ?? undefined,
  })
  if (error) throw fromPostgrestError(error)
  return data
}

export async function linkAccount(db: DbClient, input: z.output<typeof linkAccountSchema>) {
  const { error } = await db.rpc("link_person_account", {
    account_email: input.email,
    target_student: input.studentId,
    target_parent: input.parentId,
  })
  if (error) throw fromPostgrestError(error)
}
