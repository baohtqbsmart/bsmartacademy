"use client"

import { ExamText } from "@/features/exams/components/exam-text"
import { Passage } from "@/features/exams/components/passage"
import { useT } from "@/i18n/client"

export type SectionData = {
  id: string
  title: string
  instructions: string | null
  passage: string | null
  audioUrl: string | null
  imageUrl: string | null
}

/** The top of a part: what to do, the recording, the text to read. */
export function SectionView({ section }: { section: SectionData }) {
  const t = useT()
  if (!section.title && !section.instructions && !section.audioUrl && !section.imageUrl && !section.passage) return null
  return (
    <div className="grid gap-3 rounded-lg border bg-[#fbf8ef] p-4 dark:bg-muted/40">
      {section.title && (
        <h2 className="font-semibold">
          <ExamText>{section.title}</ExamText>
        </h2>
      )}
      {section.instructions && (
        <p className="text-sm whitespace-pre-wrap">
          <ExamText>{section.instructions}</ExamText>
        </p>
      )}
      {section.audioUrl && <audio controls src={section.audioUrl} className="w-full max-w-md" aria-label={t("Recording")} />}
      {section.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={section.imageUrl} alt="" className="max-h-96 rounded-md border" />
      )}
      {section.passage && (
        <div className="max-h-[60vh] overflow-y-auto rounded-md border bg-background p-4">
          <Passage text={section.passage} />
        </div>
      )}
    </div>
  )
}
