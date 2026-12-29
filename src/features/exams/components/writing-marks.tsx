import { ScoreBar } from "@/features/exams/components/area-summary"
import type { WritingGrade } from "@/features/exams/server/exam-service"
import { SCHEME_LABELS } from "@/features/exams/exam"
import { criterionLabel } from "@/features/exams/writing"
import { CEFR_LABELS, type CefrLevel } from "@/features/tests/questions"
import { getT } from "@/i18n/server"

/** The AI's marks for one essay: every criterion of the scheme, what is good and what to practise. */
export async function WritingMarks({ grade }: { grade: WritingGrade }) {
  const t = await getT()
  return (
    <section className="grid gap-4 rounded-lg border bg-[#f6faef] p-4 dark:bg-muted/40">
      <div>
        <h3 className="font-semibold">{t("Marks for writing")}</h3>
        <p className="text-muted-foreground text-xs">
          {t("Marked by AI with the {scheme} criteria, level {level}. Your teacher can change the mark.", {
            scheme: t(SCHEME_LABELS[grade.scheme ?? "cambridge"]),
            level: CEFR_LABELS[(grade.level ?? "b1") as CefrLevel],
          })}
        </p>
      </div>
      <ul className="grid gap-3">
        {grade.criteria.map((c) => (
          <li key={c.code} className="grid gap-1">
            <ScoreBar label={t(criterionLabel(c.code))} earned={c.band} possible={c.max} />
            <p className="text-muted-foreground">{c.comment}</p>
          </li>
        ))}
      </ul>
      <p>{grade.summary}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Points title={t("What went well")} items={grade.strengths} />
        <Points title={t("What to practise next")} items={grade.improvements} />
      </div>
      {grade.corrections.length > 0 && (
        <div className="grid gap-2">
          <h4 className="font-medium">{t("Corrections")}</h4>
          <ul className="grid gap-2">
            {grade.corrections.map((c, i) => (
              <li key={i} className="border-l-2 pl-3">
                <del className="text-[#b02a2a] dark:text-[#ef7b7b]">{c.original}</del> → <ins className="font-medium text-[#006300] no-underline dark:text-[#0ca30c]">{c.corrected}</ins>
                <p className="text-muted-foreground text-xs">{c.reason}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function Points({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null
  return (
    <div className="grid content-start gap-1">
      <h4 className="font-medium">{title}</h4>
      <ul className="list-disc pl-5">
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </div>
  )
}
