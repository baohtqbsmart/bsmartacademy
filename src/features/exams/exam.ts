import type { AnswerKey, CefrLevel, QuestionContent, QuestionType } from "@/features/tests/questions"
import { plainText } from "@/features/exams/rich"
import type { Enums } from "@/types/database"

export type ExamScheme = Enums<"exam_scheme">

export const SCHEMES = ["moet", "cambridge"] as const satisfies readonly ExamScheme[]
export const SCHEME_LABELS: Record<ExamScheme, string> = {
  moet: "Ministry of Education (MOET)",
  cambridge: "Cambridge",
}
/** MOET publishes writing criteria for levels 3-5 (B1-C1); Cambridge for A2-C2. */
export const SCHEME_LEVELS: Record<ExamScheme, readonly CefrLevel[]> = {
  moet: ["b1", "b2", "c1"],
  cambridge: ["a2", "b1", "b2", "c1", "c2"],
}

/** What a question tests. Teachers may also type their own (a maths topic, say). */
export const AREA_LABELS = {
  listening: "Listening",
  reading: "Reading",
  cloze: "Gap-fill passage",
  pronunciation: "Pronunciation",
  stress: "Word stress",
  vocabulary_grammar: "Vocabulary and grammar",
  synonym: "Words with the same meaning",
  antonym: "Words with the opposite meaning",
  word_form: "Word forms",
  error: "Finding mistakes",
  communication: "Everyday communication",
  ordering: "Putting sentences in order",
  rewriting: "Rewriting sentences",
  writing: "Writing",
} as const
export type AreaCode = keyof typeof AREA_LABELS
export const AREA_CODES = Object.keys(AREA_LABELS) as AreaCode[]
/** The label to translate for a known area, or the teacher's own words. */
export const areaLabel = (area: string) => (area in AREA_LABELS ? AREA_LABELS[area as AreaCode] : area)

/** The question types an exam file can become. */
export const EXAM_TYPES = [
  "multiple_choice",
  "multiple_response",
  "true_false",
  "fill_blank",
  "short_answer",
  "sentence_transformation",
  "error_correction",
  "essay",
] as const satisfies readonly QuestionType[]
export type ExamType = (typeof EXAM_TYPES)[number]

export type ExamQuestion = {
  id: string
  /** The number printed in the file. */
  number: number | null
  type: ExamType
  /** Text may hold <b>, <i> and <u>; gaps are ___. */
  prompt: string
  options: string[]
  /** Indexes of the right options. */
  correct: number[]
  /** true_false: one empty statement means the prompt itself is judged. */
  statements: string[]
  values: (boolean | null)[]
  /** Accepted answers: one line per gap (fill_blank) or a single list. Alternatives are separated by " / " in the editor. */
  accepted: string[][]
  sourceText: string
  minWords: number | null
  maxWords: number | null
  explanation: string
  area: string | null
  points: number
  image: number | null
}

export type ExamSection = {
  id: string
  title: string
  instructions: string
  passage: string
  needsAudio: boolean
  image: number | null
  questions: ExamQuestion[]
}

export type ExamDraft = { title: string; minutes: number | null; sections: ExamSection[] }

export const gapCount = (prompt: string) => prompt.split("___").length - 1

export type Problem = "no_text" | "no_answer" | "few_options" | "no_gap"

/** What stops this question from being marked by the computer. */
export function problemOf(q: ExamQuestion): Problem | null {
  if (!q.prompt.trim()) return "no_text"
  switch (q.type) {
    case "multiple_choice":
    case "multiple_response":
      if (q.options.length < 2 || q.options.some((o) => !o.trim())) return "few_options"
      return q.correct.length === 0 ? "no_answer" : null
    case "true_false":
      return q.values.length === 0 || q.values.some((v) => v === null) ? "no_answer" : null
    case "fill_blank":
      if (gapCount(q.prompt) === 0) return "no_gap"
      return Array.from({ length: gapCount(q.prompt) }, (_, i) => q.accepted[i] ?? []).some((a) => a.length === 0) ? "no_answer" : null
    case "essay":
      return null
    default:
      return (q.accepted[0] ?? []).length === 0 ? "no_answer" : null
  }
}

/** "colour / color" -> ["colour", "color"]; fractions and units such as 1/2 or km/h stay whole. */
export function splitAlternatives(text: string): string[] {
  const parts = text.split(/\s+\/\s*|\s*\/\s+|\s*\|\s*/).map((p) => p.trim())
  return [...new Set(parts.filter(Boolean))]
}

/** An answer written with an optional part, "the man (that) I met", is right with and without it. */
function withOptionalParts(answers: string[]): string[] {
  return [
    ...new Set(
      answers.flatMap((a) =>
        /\([^()]{1,40}\)/.test(a) ? [a, a.replace(/[()]/g, ""), a.replace(/\s*\([^()]*\)/g, "")].map((x) => x.replace(/\s+/g, " ").trim()) : [a]
      )
    ),
  ].filter(Boolean)
}

/** For "If ______", both the whole sentence and only the missing part are right. */
function withStarter(answers: string[], prompt: string): string[] {
  const starter = plainText(prompt).replace(/[_.…\s]+$/g, "").replace(/^[-=>→⇒\s]+/, "").trim()
  if (!starter || starter.split(/\s+/).length > 8) return answers
  const low = starter.toLowerCase()
  return [...new Set(answers.flatMap((a) => (a.toLowerCase().startsWith(low) ? [a, a.slice(starter.length).replace(/^[\s,]+/, "")] : [a, `${starter} ${a}`])))].filter(Boolean)
}

/** A question in the database's format (content and key). */
export function toDatabase(q: ExamQuestion, scheme: ExamScheme): { question_type: ExamType; prompt: string; content: QuestionContent; answer: AnswerKey } {
  const number = q.number ?? undefined
  const base = { question_type: q.type, prompt: q.prompt.trim() }
  switch (q.type) {
    case "multiple_choice":
      return { ...base, content: { number, options: q.options.map((o) => o.trim()) }, answer: { correct: q.correct[0] } }
    case "multiple_response":
      return { ...base, content: { number, options: q.options.map((o) => o.trim()) }, answer: { correct: q.correct } }
    case "true_false":
      if (q.statements.length < 2) return { ...base, content: { number }, answer: { correct: q.values[0] ?? undefined } }
      return {
        ...base,
        content: { number, statements: q.statements.map((s) => s.trim()), ...(scheme === "moet" && q.statements.length === 4 ? { scale: "moet" as const } : {}) },
        answer: { values: q.values.map(Boolean) },
      }
    case "fill_blank":
      return { ...base, content: { number }, answer: { blanks: q.accepted.slice(0, gapCount(q.prompt)).map(withOptionalParts) } }
    case "essay":
      return { ...base, content: { number, min_words: q.minWords ?? undefined, max_words: q.maxWords ?? undefined }, answer: {} }
    default: {
      const accepted = withOptionalParts(q.accepted[0] ?? [])
      const source = q.sourceText.trim()
      return {
        ...base,
        question_type: q.type !== "short_answer" && !source ? "short_answer" : q.type,
        content: { number, ...(source ? { source_text: source } : {}) },
        answer: { accepted: q.type === "sentence_transformation" ? withStarter(accepted, q.prompt) : accepted, strict: true },
      }
    }
  }
}

/**
 * Points as each scheme gives them.
 *   MOET (Decision 764/QĐ-BGDĐT, 2024): multiple choice 0.25; a group of four
 *   true/false statements 1; short answers 0.5 in mathematics, 0.25 elsewhere.
 *   Two writing tasks weigh 1 : 2 (VSTEP levels 3-5).
 *   Cambridge: 1 mark per question; writing 5 marks per criterion.
 */
export function withPoints(draft: ExamDraft, scheme: ExamScheme, level: CefrLevel, maths: boolean): ExamDraft {
  const all = draft.sections.flatMap((s) => s.questions)
  const essays = all.filter((q) => q.type === "essay")
  const onlyEssays = essays.length === all.length
  const points = (q: ExamQuestion) => {
    if (scheme === "cambridge") return q.type === "essay" ? (level === "a2" ? 15 : 20) : q.type === "true_false" ? Math.max(1, q.statements.length) : q.type === "fill_blank" ? Math.max(1, gapCount(q.prompt)) : 1
    if (q.type === "essay") return onlyEssays && essays.length === 2 ? (q === essays[0] ? 10 : 20) : onlyEssays ? 10 : 2
    if (q.type === "true_false") return q.statements.length === 4 ? 1 : 0.25 * Math.max(1, q.statements.length)
    if (q.type === "short_answer") return maths ? 0.5 : 0.25
    if (q.type === "fill_blank") return 0.25 * Math.max(1, gapCount(q.prompt))
    return q.type === "sentence_transformation" ? 0.5 : 0.25
  }
  return { ...draft, sections: draft.sections.map((s) => ({ ...s, questions: s.questions.map((q) => ({ ...q, points: points(q) })) })) }
}
