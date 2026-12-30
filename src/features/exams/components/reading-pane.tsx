"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"
import { ExamText } from "@/features/exams/components/exam-text"
import { Passage } from "@/features/exams/components/passage"
import type { SectionData } from "@/features/exams/components/section-view"
import { useT } from "@/i18n/client"

const SIZES = ["text-[0.9375rem]", "text-base", "text-lg leading-8", "text-xl leading-9"]

/** A part's instructions, recording and reading text beside its questions. */
export function ReadingPane({ section, gap, filled, onGap, children }: { section: Omit<SectionData, "id">; gap?: number | null; filled?: Record<number, string>; onGap?: (number: number) => void; children?: React.ReactNode }) {
  const t = useT()
  const [size, setSize] = useState(1)
  return (
    <div className="mx-auto grid max-w-prose gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="grid min-w-0 gap-1">
          {section.title && (
            <h2 className="text-sm font-semibold">
              <ExamText>{section.title}</ExamText>
            </h2>
          )}
          {section.instructions && (
            <p className="text-muted-foreground text-sm whitespace-pre-wrap">
              <ExamText>{section.instructions}</ExamText>
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-1">
          <Button type="button" variant="outline" size="icon" aria-label={t("Smaller text")} disabled={size === 0} onClick={() => setSize((s) => s - 1)}>
            A−
          </Button>
          <Button type="button" variant="outline" size="icon" aria-label={t("Larger text")} disabled={size === SIZES.length - 1} onClick={() => setSize((s) => s + 1)}>
            A+
          </Button>
        </div>
      </div>
      {section.audioUrl && <audio controls src={section.audioUrl} className="w-full" aria-label={t("Recording")} />}
      {section.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={section.imageUrl} alt="" className="max-w-full rounded-md border" />
      )}
      {section.passage && <Passage text={section.passage} gap={gap} filled={filled} onGap={onGap} className={SIZES[size]} />}
      {children}
    </div>
  )
}
