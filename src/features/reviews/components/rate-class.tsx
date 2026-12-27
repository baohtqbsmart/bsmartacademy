"use client"

import { StarIcon } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"

import { SubmitButton } from "@/components/shared/submit-button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"
import { rateClassAction } from "@/features/reviews/actions"
import { useT } from "@/i18n/client"
import { cn } from "@/lib/utils"

/** Five big stars and an optional comment; can be changed at any time. */
export function RateClass({ classId, review }: { classId: string; review: { rating: number; comment: string } | null }) {
  const t = useT()
  const [rating, setRating] = useState(review?.rating ?? 0)
  const [comment, setComment] = useState(review?.comment ?? "")
  const [isPending, startTransition] = useTransition()
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("How do you like this class?")}</CardTitle>
        <CardDescription>{t("Only the academy office reads this, not your teacher.")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            startTransition(async () => {
              const result = await rateClassAction({ classId, rating, comment })
              if (result.ok) toast.success(t("Thank you for telling us!"))
              else toast.error(result.error.message)
            })
          }}
        >
          <div role="radiogroup" aria-label={t("Stars")} className="flex gap-1">
            {[1, 2, 3, 4, 5].map((stars) => (
              <label key={stars} className="has-focus-visible:ring-ring cursor-pointer rounded-md p-0.5 has-focus-visible:ring-2">
                <input type="radio" name="stars" value={stars} checked={rating === stars} onChange={() => setRating(stars)} className="sr-only" aria-label={t("{n} of 5 stars", { n: stars })} />
                <StarIcon className={cn("size-9 transition-transform hover:scale-110", stars <= rating ? "fill-[#fab219] text-[#fab219]" : "text-muted-foreground/50")} aria-hidden />
              </label>
            ))}
          </div>
          <Textarea value={comment} maxLength={1000} rows={2} onChange={(e) => setComment(e.target.value)} aria-label={t("Comment")} placeholder={t("What do you enjoy? What could be better?")} />
          <SubmitButton pending={isPending} disabled={rating === 0} className="justify-self-start">
            {review ? t("Update") : t("Send")}
          </SubmitButton>
        </form>
      </CardContent>
    </Card>
  )
}
