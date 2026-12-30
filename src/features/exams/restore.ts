import { toDatabase, type ExamDraft } from "@/features/exams/exam"
import { comparable } from "@/features/exams/rich"
import type { QuestionContent } from "@/features/tests/questions"

export type StoredSection = { id: string; passage: string | null }
export type StoredQuestion = { id: string; prompt: string; content: QuestionContent }

const same = (a: string, b: string) => comparable(a) === comparable(b)
const sameList = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((x, i) => same(x, b[i]))

/**
 * Finds the texts of a saved test in the file it came from and returns those
 * whose formatting differs. Only texts with the same words are touched, so the
 * questions and their answers cannot change.
 */
export function restoreFormat(draft: ExamDraft, sections: StoredSection[], questions: StoredQuestion[]) {
  const passages = draft.sections.map((s) => s.passage.trim()).filter(Boolean)
  const parsed = draft.sections.flatMap((s) => s.questions).map((q) => toDatabase(q, "moet"))

  const changedSections = sections.flatMap(({ id, passage }) => {
    const found = passage && passages.find((p) => same(p, passage))
    return found && found !== passage ? [{ id, passage: found }] : []
  })
  let matched = sections.filter((s) => s.passage && passages.some((p) => same(p, s.passage!))).length

  const changedQuestions = questions.flatMap(({ id, prompt, content }) => {
    const candidates = parsed.filter((p) => same(p.prompt, prompt))
    const found =
      candidates.find((p) => p.content.number === content.number && sameList(p.content.options, content.options)) ??
      candidates.find((p) => sameList(p.content.options, content.options)) ??
      candidates.find((p) => p.content.number !== undefined && p.content.number === content.number)
    if (!found) return []
    matched++
    const next: QuestionContent = { ...content }
    if (content.options && sameList(found.content.options, content.options)) next.options = found.content.options
    if (content.statements && sameList(found.content.statements, content.statements)) next.statements = found.content.statements
    if (content.source_text && found.content.source_text && same(found.content.source_text, content.source_text)) next.source_text = found.content.source_text
    return found.prompt === prompt && JSON.stringify(next) === JSON.stringify(content) ? [] : [{ id, prompt: found.prompt, content: next }]
  })
  return { sections: changedSections, questions: changedQuestions, matched }
}
