import { areaLabel } from "@/features/exams/exam"
import { criterionLabel } from "@/features/exams/writing"
import { plainText } from "@/features/exams/rich"
import {
  asContent,
  asResponse,
  describeResponse,
  QUESTION_TYPE_LABELS,
  type QuestionType,
} from "@/features/tests/questions"
import type { TFunction } from "@/i18n/translate"
import type { Cell, Sheet } from "@/lib/xlsx"
import type { Json } from "@/types/database"

export type AreaScore = { label: string; earned: number; possible: number; questions: number; full: number; awaiting: number }

/**
 * How well an area went. The three bands are this website's own guide, not
 * part of the MOET or Cambridge schemes.
 */
export type Strength = "strong" | "practise" | "weak"
export const STRENGTH_LABELS: Record<Strength, string> = { strong: "Doing well", practise: "Needs practice", weak: "Weak" }
export function strengthOf(earned: number, possible: number): Strength {
  const share = possible > 0 ? earned / possible : 0
  return share >= 0.75 ? "strong" : share >= 0.5 ? "practise" : "weak"
}

export function areaScores(
  rows: { area: string | null; question_type: QuestionType | null; earned: number; possible: number; questions: number; full_marks: number; awaiting: number }[]
): AreaScore[] {
  return rows.map((r) => ({
    label: r.area ? areaLabel(r.area) : QUESTION_TYPE_LABELS[r.question_type ?? "short_answer"],
    earned: r.earned,
    possible: r.possible,
    questions: r.questions,
    full: r.full_marks,
    awaiting: r.awaiting,
  }))
}

// ---------------------------------------------------------------------------
// The results file
// ---------------------------------------------------------------------------

type ExportQuestion = { id: string; position: number; question_type: QuestionType; prompt: string; content: Json; points: number; area: string | null }
type ExportAttempt = {
  id: string
  attempt_number: number
  status: string
  submitted_at: string | null
  score: number | null
  raw_score: number | null
  raw_max: number | null
  student: { full_name: string; student_code: string | null } | null
}
type ExportAnswer = { attempt_id: string; test_question_id: string; response: Json | null; score: number | null; needs_review: boolean; feedback: string | null }
type ExportGrade = {
  attemptId: string
  questionId: string
  criteria: { code: string; band: number; max: number; comment: string }[]
  summary: string
  improvements: string[]
}

const round = (n: number) => Math.round(n * 100) / 100
const percent = (earned: number, possible: number) => (possible > 0 ? Math.round((earned / possible) * 100) : null)

export function resultSheets(
  input: {
    total: number
    questions: ExportQuestion[]
    attempts: ExportAttempt[]
    answers: ExportAnswer[]
    grades: ExportGrade[]
    /** Students of the class who have not handed in anything. */
    missing: { full_name: string; student_code: string | null }[]
    formatDate: (iso: string | null) => string
  },
  t: TFunction
): Sheet[] {
  const { questions, total } = input
  const attempts = [...input.attempts]
    .filter((a) => a.status !== "in_progress")
    .sort((a, b) => (a.student?.full_name ?? "").localeCompare(b.student?.full_name ?? "", "vi") || a.attempt_number - b.attempt_number)
  const answers = new Map(input.answers.map((a) => [`${a.attempt_id} ${a.test_question_id}`, a]))
  const label = (q: ExportQuestion) => t(q.area ? areaLabel(q.area) : QUESTION_TYPE_LABELS[q.question_type])
  const areas = [...new Set(questions.map(label))]
  const number = (n: number | null) => (n === null ? null : Number(n))

  const overview: Cell[][] = [
    [t("Student"), t("Student code"), t("Attempt"), t("Handed in"), t("Status"), t("Score out of {total}", { total }), ...areas.map((a) => `${a} (%)`), t("Weak areas")],
  ]
  for (const a of attempts) {
    const shares = areas.map((area) => {
      const own = questions.filter((q) => label(q) === area).map((q) => ({ q, answer: answers.get(`${a.id} ${q.id}`) }))
      // An area with an essay still to be marked has no result yet.
      if (own.some((x) => x.answer?.needs_review)) return null
      return { earned: own.reduce((s, x) => s + Number(x.answer?.score ?? 0), 0), possible: own.reduce((s, x) => s + Number(x.q.points), 0) }
    })
    overview.push([
      a.student?.full_name ?? "",
      a.student?.student_code ?? "",
      a.attempt_number,
      input.formatDate(a.submitted_at),
      a.status === "graded" ? t("Marked") : t("Waiting for marking"),
      a.status === "graded" ? number(a.score) : null,
      ...shares.map((s) => (s ? percent(s.earned, s.possible) : null)),
      areas.filter((_, i) => shares[i] && strengthOf(shares[i]!.earned, shares[i]!.possible) === "weak").join(", "),
    ])
  }
  for (const s of input.missing) overview.push([s.full_name, s.student_code ?? "", null, "", t("Not attempted")])

  const byQuestion: Cell[][] = [
    [t("Question"), t("What it tests"), t("Content of the question"), t("Points"), t("Average mark"), t("Full marks (%)"), t("Left blank")],
    ...questions.map((q, i) => {
      const own = attempts.flatMap((a) => answers.get(`${a.id} ${q.id}`) ?? []).filter((x) => !x.needs_review)
      const scores = own.map((x) => Number(x.score ?? 0))
      return [
        i + 1,
        label(q),
        plainText(q.prompt).slice(0, 300),
        Number(q.points),
        scores.length ? round(scores.reduce((s, x) => s + x, 0) / scores.length) : null,
        scores.length ? percent(scores.filter((x) => x >= Number(q.points)).length, scores.length) : null,
        own.filter((x) => x.response === null || JSON.stringify(x.response) === "{}").length,
      ] as Cell[]
    }),
  ]

  const translated = (text: string) => text.replace(/\bTrue\b/g, t("True")).replace(/\bFalse\b/g, t("False"))
  const detail: Cell[][] = [
    [t("Student"), t("Attempt"), ...questions.flatMap((_, i) => [t("Question {value}", { value: i + 1 }), t("Mark {n}", { n: i + 1 })])],
    ...attempts.map((a) => [
      a.student?.full_name ?? "",
      a.attempt_number,
      ...questions.flatMap((q): Cell[] => {
        const answer = answers.get(`${a.id} ${q.id}`)
        const given = answer ? describeResponse(q.question_type, asContent(q.content), asResponse(answer.response)) : null
        const isWords = q.question_type === "true_false"
        return [given === null ? "" : isWords ? translated(given) : q.question_type === "multiple_choice" || q.question_type === "multiple_response" ? plainText(given) : given, answer && !answer.needs_review ? Number(answer.score ?? 0) : null]
      }),
    ]),
  ]

  const sheets: Sheet[] = [
    { name: t("Results"), rows: overview },
    { name: t("By question"), rows: byQuestion },
    { name: t("Answers"), rows: detail },
  ]
  if (input.grades.length > 0) {
    const names = new Map(attempts.map((a) => [a.id, a]))
    const index = new Map(questions.map((q, i) => [q.id, i + 1]))
    sheets.push({
      name: t("Writing"),
      rows: [
        [t("Student"), t("Attempt"), t("Question"), t("Criterion"), t("Score"), t("Out of"), t("Comment")],
        ...input.grades
          .filter((g) => names.has(g.attemptId))
          .flatMap((g) =>
            [
              ...g.criteria.map((c): Cell[] => [t(criterionLabel(c.code)), c.band, c.max, c.comment]),
              [t("Overall comment"), null, null, [g.summary, ...g.improvements.map((x) => `- ${x}`)].join("\n")] as Cell[],
            ].map((row) => [names.get(g.attemptId)!.student?.full_name ?? "", names.get(g.attemptId)!.attempt_number, index.get(g.questionId) ?? null, ...row])
          ),
      ],
    })
  }
  return sheets
}
