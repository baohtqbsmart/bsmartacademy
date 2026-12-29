import { CircleAlertIcon, CircleCheckIcon, CircleMinusIcon } from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { SCHEME_LABELS, type ExamScheme } from "@/features/exams/exam"
import { strengthOf, STRENGTH_LABELS, type AreaScore, type Strength } from "@/features/exams/results"
import { getT } from "@/i18n/server"

const LOOK: Record<Strength, { icon: typeof CircleCheckIcon; bar: string; text: string }> = {
  strong: { icon: CircleCheckIcon, bar: "bg-[#4f9a3a]", text: "text-[#006300] dark:text-[#0ca30c]" },
  practise: { icon: CircleMinusIcon, bar: "bg-[#e0a526]", text: "text-[#8a5a00] dark:text-[#fab219]" },
  weak: { icon: CircleAlertIcon, bar: "bg-[#d03b3b]", text: "text-[#b02a2a] dark:text-[#ef7b7b]" },
}

/** A labelled bar with the mark and a word for how it went (never colour alone). */
export async function ScoreBar({ label, earned, possible, note }: { label: string; earned: number; possible: number; note?: string }) {
  const t = await getT()
  const strength = strengthOf(earned, possible)
  const { icon: Icon, bar, text } = LOOK[strength]
  const share = possible > 0 ? Math.round((earned / possible) * 100) : 0
  return (
    <div className="grid gap-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="font-medium">{label}</span>
        <span className="flex items-center gap-2 tabular-nums">
          {note && <span className="text-muted-foreground text-xs">{note}</span>}
          <span>{`${earned} / ${possible}`}</span>
          <span className={`flex items-center gap-1 text-xs font-medium ${text}`}>
            <Icon className="size-3.5" aria-hidden /> {t(STRENGTH_LABELS[strength])}
          </span>
        </span>
      </div>
      <div className="bg-muted h-2 overflow-hidden rounded-full" aria-hidden>
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${share}%` }} />
      </div>
    </div>
  )
}

/** Where the student is strong and what to practise, area by area, weakest first. */
export async function AreaSummary({ areas, scheme }: { areas: AreaScore[]; scheme: ExamScheme | null }) {
  const t = await getT()
  const marked = areas.filter((a) => a.awaiting === 0 && a.possible > 0).sort((a, b) => a.earned / a.possible - b.earned / b.possible)
  if (marked.length === 0) return null
  const weak = marked.filter((a) => strengthOf(a.earned, a.possible) === "weak")
  const strong = marked.filter((a) => strengthOf(a.earned, a.possible) === "strong")
  const names = (list: AreaScore[]) => list.map((a) => t(a.label)).join(", ")
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("Strengths and weak points")}</CardTitle>
        <CardDescription>
          {scheme ? t("Points follow the {scheme} scheme your teacher chose.", { scheme: t(SCHEME_LABELS[scheme]) }) : null}{" "}
          {t("Below half the points is weak, from three quarters is doing well.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {weak.length > 0 && <p className="text-sm">{t("Practise first: {areas}.", { areas: names(weak) })}</p>}
        {weak.length === 0 && strong.length === marked.length && <p className="text-sm">{t("Great work: no weak point in this test!")}</p>}
        <ul className="grid gap-4">
          {marked.map((a) => (
            <li key={a.label}>
              <ScoreBar label={t(a.label)} earned={a.earned} possible={a.possible} note={t("{full} of {questions} questions right", { full: a.full, questions: a.questions })} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
