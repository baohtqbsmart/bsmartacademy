/**
 * Text with the formatting that carries meaning in an exam: underlined
 * letters (pronunciation), and the bold / coloured / highlighted answers
 * teachers mark in their files. Every character has its own set of marks, so
 * lines can be cut anywhere without losing them.
 */
export const UNDERLINE = 1
export const BOLD = 2
export const COLOUR = 4
export const ITALIC = 8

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

/** The formats a text can keep, in the order their tags are nested. */
const TAGS = [["b", BOLD], ["i", ITALIC], ["u", UNDERLINE]] as const
export const FORMATS = BOLD | ITALIC | UNDERLINE

/** Removes the marks where a pattern matches: formatting around a gap must not cut it in two. */
export function unmark(r: Rich, pattern: RegExp): Rich {
  const out = { text: r.text, marks: [...r.marks] }
  for (const m of r.text.matchAll(pattern)) out.marks.fill(0, m.index, m.index + m[0].length)
  return out
}

/**
 * Plain text with tags around the formats asked for: only underlining by
 * default (pronunciation), bold and italics too for reading texts.
 */
export function toMarkup(r: Rich, keep: number = UNDERLINE): string {
  let out = ""
  let open = 0
  const change = (next: number) => {
    if (next === open) return
    // Tags are always properly nested: close all, then open what is needed.
    for (const [tag, mark] of [...TAGS].reverse()) if (open & mark) out += `</${tag}>`
    for (const [tag, mark] of TAGS) if (next & mark) out += `<${tag}>`
    open = next
  }
  for (let i = 0; i < r.text.length; i++) {
    const blank = /\s/.test(r.text[i])
    // Spaces keep what is open, so that a bold sentence is one piece; lines are closed.
    change(r.text[i] === "\n" ? 0 : blank ? open & r.marks[i] : r.marks[i] & keep)
    out += r.text[i]
  }
  change(0)
  out = out.replace(IMAGE, "")
  // A formatted run of spaces or underscores is a gap, not a word.
  for (let before = ""; before !== out; ) {
    before = out
    out = out.replace(/<([biu])>([\s_.…]*)<\/\1>/g, "$2")
  }
  return out
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ *\n */g, "\n")
    .trim()
}

/** Exam text without its markup, for tables, files and the AI. */
export const plainText = (value: string) => value.replace(/<\/?[biu]>/g, "")

export type MarkupPart = { text: string; bold: boolean; italic: boolean; underlined: boolean }

/** Splits exam text into parts with the same formatting, for display. Tags that do not match are dropped. */
export function markupParts(value: string): MarkupPart[] {
  const on = { b: 0, i: 0, u: 0 }
  const parts: MarkupPart[] = []
  value.split(/(<\/?[biu]>)/).forEach((piece) => {
    const tag = /^<(\/?)([biu])>$/.exec(piece)
    if (tag) {
      const name = tag[2] as keyof typeof on
      on[name] = Math.max(0, on[name] + (tag[1] ? -1 : 1))
    } else if (piece) parts.push({ text: piece, bold: on.b > 0, italic: on.i > 0, underlined: on.u > 0 })
  })
  return parts
}

/** Text to compare apart from its formatting and spacing, as private.plain_text does in the database. */
export const comparable = (value: string) => plainText(value).replace(/\s+/g, " ").trim().normalize("NFC")

export type Block = { kind: "line"; line: Rich } | { kind: "table"; rows: Rich[][] }

export type ExamImage = { bytes: Uint8Array; type: "image/png" | "image/jpeg" }
/** What a file reader hands to the exam parser. A null image could not be read (old equation pictures, vector drawings). */
export type ExamFile = { blocks: Block[]; images: (ExamImage | null)[]; source: "docx" | "pdf"; notes: FileNote[] }
export type FileNote = "unreadable_images" | "pdf_images" | "pdf_underline" | "pdf_reading"
