import { markupParts } from "@/features/exams/rich"

/** Exam text with its underlined letters; everything else is plain text. */
export function ExamText({ children }: { children: string }) {
  if (!children.includes("<")) return children
  return markupParts(children).map((part, i) => (part.underlined ? <u key={i}>{part.text}</u> : part.text))
}
