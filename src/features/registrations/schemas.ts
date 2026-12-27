import { z } from "zod"

import { optionalDate, optionalEmail, optionalText, optionalUuid, requiredText } from "@/lib/validation"

export const registrationSchema = z.object({
  studentName: requiredText(120, "Enter the student's name."),
  dateOfBirth: optionalDate,
  schoolName: optionalText(150),
  parentName: optionalText(120),
  phone: z.string().trim().regex(/^\+?[0-9 .-]{8,20}$/, "Enter a valid phone number."),
  email: optionalEmail,
  courseId: optionalUuid,
  message: optionalText(1000),
  consent: z.boolean().refine((value) => value, "Please tick this box so that we can contact you."),
  /** Hidden from people; automated form fillers complete it. */
  website: z.string().max(200).optional(),
})
export type RegistrationInput = z.input<typeof registrationSchema>

export const REGISTRATION_STATUSES = ["new", "contacted", "approved", "rejected"] as const
export const registrationStatusSchema = z.object({
  registrationId: z.uuid(),
  status: z.enum(["contacted", "rejected"]),
  note: optionalText(500),
})
export const approveRegistrationSchema = z.object({
  registrationId: z.uuid(),
  classId: optionalUuid,
  accountFor: z.enum(["", "student", "parent"]).transform((value) => value || null),
})
export const linkAccountSchema = z
  .object({ email: z.email("Enter a valid email address."), studentId: z.uuid().optional(), parentId: z.uuid().optional() })
  .refine((v) => Boolean(v.studentId) !== Boolean(v.parentId), "Choose a student or a parent.")
