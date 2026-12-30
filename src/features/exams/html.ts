import { append, BOLD, FORMATS, ITALIC, rich, toMarkup, UNDERLINE, type Rich } from "@/features/exams/rich"

const BLOCKS = new Set(["P", "DIV", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "TR", "UL", "OL", "TABLE", "BLOCKQUOTE", "SECTION", "ARTICLE"])
const SKIP = new Set(["STYLE", "SCRIPT", "HEAD", "TITLE", "META", "LINK", "TEMPLATE"])

function marksOf(el: Element, marks: number) {
  const tag = el.tagName
  if (tag === "B" || tag === "STRONG") marks |= BOLD
  if (tag === "I" || tag === "EM") marks |= ITALIC
  if (tag === "U" || tag === "INS") marks |= UNDERLINE
  const style = (el.getAttribute("style") ?? "").toLowerCase()
  const weight = /font-weight\s*:\s*([^;]+)/.exec(style)?.[1].trim()
  if (weight) marks = /^(bold|bolder|[6-9]00)/.test(weight) ? marks | BOLD : marks & ~BOLD
  const slant = /font-style\s*:\s*([^;]+)/.exec(style)?.[1].trim()
  if (slant) marks = /^(italic|oblique)/.test(slant) ? marks | ITALIC : marks & ~ITALIC
  if (/text-decoration(?:-line)?\s*:[^;]*underline/.test(style)) marks |= UNDERLINE
  return marks
}

/** Text copied from Word or a web page, with its paragraphs, bold, italics and underlining. */
export function htmlToMarkup(html: string): string {
  const out: Rich = rich()
  const newLine = () => {
    if (out.text && !out.text.endsWith("\n")) append(out, rich("\n"))
  }
  const read = (node: Node, marks: number) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        const text = (child.textContent ?? "").replace(/\s+/g, " ")
        append(out, rich(!out.text || /\s$/.test(out.text) ? text.trimStart() : text, marks))
      } else if (child.nodeType === 1) {
        const el = child as Element
        if (SKIP.has(el.tagName)) continue
        if (el.tagName === "BR") {
          append(out, rich("\n"))
          continue
        }
        const block = BLOCKS.has(el.tagName)
        if (block) newLine()
        read(el, marksOf(el, marks))
        if (block) newLine()
        else if (el.tagName === "TD" || el.tagName === "TH") append(out, rich(" "))
      }
    }
  }
  read(new DOMParser().parseFromString(html, "text/html").body, 0)
  return toMarkup(out, FORMATS).replace(/\n{3,}/g, "\n\n")
}
