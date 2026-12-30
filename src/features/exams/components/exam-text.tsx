import { markupParts, type MarkupPart } from "@/features/exams/rich"

export function formatted(part: MarkupPart, content: React.ReactNode, key: React.Key) {
  if (part.underlined) content = <u className="underline-offset-4">{content}</u>
  if (part.italic) content = <em>{content}</em>
  if (part.bold) content = <strong className="font-bold">{content}</strong>
  return <span key={key}>{content}</span>
}

/** Exam text with its bold, italic and underlined parts; everything else is plain text. */
export function ExamText({ children }: { children: string }) {
  if (!children.includes("<")) return children
  return markupParts(children).map((part, i) => (part.bold || part.italic || part.underlined ? formatted(part, part.text, i) : part.text))
}
