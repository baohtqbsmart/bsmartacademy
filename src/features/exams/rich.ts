/**
 * Text with the formatting that carries meaning in an exam: underlined
 * letters (pronunciation), and the bold / coloured / highlighted answers
 * teachers mark in their files. Every character has its own set of marks, so
 * lines can be cut anywhere without losing them.
 */
export const UNDERLINE = 1
export const BOLD = 2
export const COLOUR = 4

export type Rich = { text: string; marks: number[] }

/** A picture inside a line is one private-use character: IMAGE_BASE + its index. */
const IMAGE_BASE = 0xe000
const IMAGE = /[\ue000-\uf8ff]/g
export const imageChar = (index: number) => String.fromCharCode(IMAGE_BASE + index)

export const rich = (text = "", mark = 0): Rich => ({ text, marks: Array.from({ length: text.length }, () => mark) })

export function append(target: Rich, piece: Rich) {
  target.text += piece.text
  for (const m of piece.marks) target.marks.push(m)
}

export function join(pieces: Rich[], separator: string): Rich {
  const out = rich()
  pieces.forEach((p, i) => {
    if (i > 0) append(out, rich(separator))
    append(out, p)
  })
  return out
}

export const slice = (r: Rich, from: number, to = r.text.length): Rich => ({ text: r.text.slice(from, to), marks: r.marks.slice(from, to) })

export function trim(r: Rich): Rich {
  const start = r.text.length - r.text.trimStart().length
  return start === r.text.length ? rich() : slice(r, start, r.text.trimEnd().length)
}

/** The pictures in a piece of text, and the text without them. */
export function takeImages(r: Rich): { text: Rich; images: number[] } {
  const images: number[] = []
  const out = rich()
  for (let i = 0; i < r.text.length; i++) {
    const code = r.text.charCodeAt(i)
    if (code >= IMAGE_BASE && code <= 0xf8ff) images.push(code - IMAGE_BASE)
    else {
      out.text += r.text[i]
      out.marks.push(r.marks[i])
    }
  }
  return { text: out, images }
}

/** Does most of the visible text carry this mark? */
export function isMarked(r: Rich, mark: number) {
  let visible = 0
  let marked = 0
  for (let i = 0; i < r.text.length; i++) {
    if (!/[\p{L}\p{N}]/u.test(r.text[i])) continue
    visible++
    if (r.marks[i] & mark) marked++
  }
  return visible > 0 && marked / visible > 0.6
}

/** Plain text with <u>…</u> around underlined letters (the only markup exams keep). */
export function toMarkup(r: Rich): string {
  let out = ""
  let open = false
  for (let i = 0; i < r.text.length; i++) {
    const underlined = Boolean(r.marks[i] & UNDERLINE) && r.text[i] !== "\n"
    if (underlined !== open) {
      out += underlined ? "<u>" : "</u>"
      open = underlined
    }
    out += r.text[i]
  }
  if (open) out += "</u>"
  // An underlined run of spaces or underscores is a gap, not an underlined word.
  return out
    .replace(IMAGE, "")
    .replace(/<u>([\s_.…]*)<\/u>/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ *\n */g, "\n")
    .trim()
}

/** Exam text without its markup, for tables, files and the AI. */
export const plainText = (value: string) => value.replace(/<\/?u>/g, "")

/** Splits exam text into plain and underlined parts for display. */
export function markupParts(value: string): { text: string; underlined: boolean }[] {
  return value
    .split(/(<u>[\s\S]*?<\/u>)/)
    .filter(Boolean)
    .map((part) => (part.startsWith("<u>") && part.endsWith("</u>") ? { text: part.slice(3, -4), underlined: true } : { text: plainText(part), underlined: false }))
}

export type Block = { kind: "line"; line: Rich } | { kind: "table"; rows: Rich[][] }

export type ExamImage = { bytes: Uint8Array; type: "image/png" | "image/jpeg" }
/** What a file reader hands to the exam parser. A null image could not be read (old equation pictures, vector drawings). */
export type ExamFile = { blocks: Block[]; images: (ExamImage | null)[]; source: "docx" | "pdf"; notes: FileNote[] }
export type FileNote = "unreadable_images" | "pdf_images" | "pdf_underline"
