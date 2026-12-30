"use client"

import { useEffect, useRef } from "react"

import { formatted } from "@/features/exams/components/exam-text"
import { markupParts, plainText } from "@/features/exams/rich"
import { useT } from "@/i18n/client"
import { cn } from "@/lib/utils"

const GAP = /(\(\d{1,3}\)\s*___)/

/** A short first line in capitals or all bold is the title of the text. */
const isHeading = (line: string) => {
  const text = plainText(line).trim()
  return text.length > 0 && text.length <= 120 && !/___/.test(text) && (text === text.toUpperCase() || /^<b>[^<]*<\/b>$/.test(line.trim())) && /\p{L}/u.test(text)
}

type PassageProps = {
  text: string
  /** The numbered gap the current question is about. */
  gap?: number | null
  /** What the student chose for the numbered gaps. */
  filled?: Record<number, string>
  onGap?: (number: number) => void
  className?: string
}

/** A reading text: one paragraph per line of the file, with its formatting and its numbered gaps. */
export function Passage({ text, gap = null, filled = {}, onGap, className }: PassageProps) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)

  // Brings the current gap into view, moving only the box the text scrolls in.
  useEffect(() => {
    const mark = gap === null ? null : ref.current?.querySelector<HTMLElement>(`[data-gap="${gap}"]`)
    const box = mark?.closest<HTMLElement>("[data-scroll]")
    if (!mark || !box) return
    const offset = mark.getBoundingClientRect().top - box.getBoundingClientRect().top
    box.scrollTo({ top: box.scrollTop + offset - box.clientHeight / 3, behavior: "smooth" })
  }, [gap])

  const withGaps = (value: string) =>
    value.split(GAP).map((piece, i) => {
      if (i % 2 === 0) return piece
      const number = Number(/\d+/.exec(piece)![0])
      const answer = filled[number]
      const style = cn(
        "mx-0.5 rounded px-1 font-medium",
        number === gap ? "bg-[#fab219]/35 ring-1 ring-[#fab219]" : "bg-muted",
        answer && "underline decoration-dotted underline-offset-4"
      )
      const label = `(${number})\u00a0${answer ? plainText(answer) : "……"}`
      return onGap ? (
        <button key={i} type="button" data-gap={number} className={cn(style, "cursor-pointer text-left")} aria-label={t("Go to gap {number}", { number })} onClick={() => onGap(number)}>
          {label}
        </button>
      ) : (
        <span key={i} data-gap={number} className={style}>
          {label}
        </span>
      )
    })

  return (
    <div ref={ref} className={cn("grid gap-3 leading-7", className)}>
      {text
        .split("\n")
        .filter((line) => line.trim())
        .map((line, index) => (
          <p key={index} className={index === 0 && isHeading(line) ? "text-center font-bold" : undefined}>
            {markupParts(line).map((part, i) => formatted(part, withGaps(part.text), i))}
          </p>
        ))}
    </div>
  )
}
