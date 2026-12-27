import { z } from "zod"

export const rateClassSchema = z.object({
  classId: z.uuid(),
  rating: z.number().int().min(1, "Choose 1 to 5 stars.").max(5, "Choose 1 to 5 stars."),
  comment: z.string().trim().max(1000, "Use at most 1000 characters."),
})
