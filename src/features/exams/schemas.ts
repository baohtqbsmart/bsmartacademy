import { z } from "zod"

import { EXAM_TYPES, SCHEME_LEVELS, SCHEMES } from "@/features/exams/exam"
import { CEFR_LEVELS } from "@/features/tests/questions"

const text = (max: number) => z.string().max(max)
const index = z.number().int().min(0).max(20)

const questionSchema = z.object({
  question_type: z.enum(EXAM_TYPES),
  prompt: text(10000).trim().min(1, "Every question needs a text."),
  content: z.object({
    number: z.number().int().min(0).max(999).optional(),
    options: z.array(text(500)).max(8, "A question can have at most 8 options.").optional(),
    statements: z.array(text(2000)).max(10).optional(),
    scale: z.literal("moet").optional(),
    source_text: text(5000).optional(),
    min_words: z.number().int().min(1).max(2000).optional(),
    max_words: z.number().int().min(1).max(2000).optional(),
  }),
  answer: z.object({
    correct: z.union([index, z.array(index).max(8), z.boolean()]).optional(),
    values: z.array(z.boolean()).max(10).optional(),
    blanks: z.array(z.array(text(200)).max(20)).max(20).optional(),
    accepted: z.array(text(1000)).max(50).optional(),
    strict: z.boolean().optional(),
  }),
  explanation: text(5000).optional(),
  points: z.number().positive("Points must be above 0.").max(100),
  area: text(80).nullable(),
})

export const createExamSchema = z
  .object({
    classId: z.uuid("Choose a class."),
    title: z.string().trim().min(1, "Enter a title.").max(200),
    scheme: z.enum(SCHEMES),
    level: z.enum(CEFR_LEVELS),
    timeLimitMinutes: z.number().int().min(1).max(600).nullable(),
    totalScore: z.number().positive().max(1000),
    sections: z
      .array(
        z.object({
          title: text(300),
          instructions: text(5000),
          passage: text(30000),
          questions: z.array(questionSchema).min(1).max(200),
        })
      )
      .min(1, "Add at least one question.")
      .max(40, "An exam can have at most 40 parts."),
  })
  .refine((v) => SCHEME_LEVELS[v.scheme].includes(v.level), { message: "This scheme has no writing criteria for that level.", path: ["level"] })

export type CreateExamInput = z.input<typeof createExamSchema>
export type CreateExam = z.output<typeof createExamSchema>

export const examMediaSchema = z.object({
  testId: z.uuid(),
  target: z.enum(["section_audio", "section_image", "question_image"]),
  targetId: z.uuid(),
  objectPath: z.string().min(1).max(300),
  fileName: z.string().min(1).max(255),
})

export const restoreFormatSchema = z.object({
  testId: z.uuid(),
  sections: z.array(z.object({ id: z.uuid(), passage: text(30000) })).max(40),
  questions: z.array(z.object({ id: z.uuid(), prompt: text(10000).min(1), content: z.record(z.string(), z.json()) })).max(500),
})

export const deleteTestSchema = z.object({ testId: z.uuid(), attempts: z.number().int().min(0) })
export const essaySchema = z.object({ attemptId: z.uuid(), questionId: z.uuid() })
