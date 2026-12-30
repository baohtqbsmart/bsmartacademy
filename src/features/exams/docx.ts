import { strFromU8, unzipSync } from "fflate"

import { append, BOLD, COLOUR, imageChar, ITALIC, rich, trim, UNDERLINE, type Block, type ExamFile, type ExamImage, type Rich } from "@/features/exams/rich"

// ---------------------------------------------------------------------------
// A small XML reader: enough for WordprocessingML, and the same in the
// browser and in tests.
// ---------------------------------------------------------------------------

type Node = { name: string; attrs: Record<string, string>; children: Node[]; text: string }

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }
const decode = (value: string) =>
  value.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e: string) => {
    if (e[0] !== "#") return ENTITIES[e] ?? all
    const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ""
  })

export function parseXml(source: string): Node {
  const root: Node = { name: "", attrs: {}, children: [], text: "" }
  const stack = [root]
  const tag = /<(?:!--[\s\S]*?--|\?[\s\S]*?\?|![^>]*|(\/)?([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/)?)>/g
  let last = 0
  for (let m = tag.exec(source); m; m = tag.exec(source)) {
    const top = stack[stack.length - 1]
    if (m.index > last) top.text += decode(source.slice(last, m.index))
    last = tag.lastIndex
    if (!m[2]) continue
    if (m[1]) {
      if (stack.length > 1) stack.pop()
      continue
    }
    const node: Node = { name: m[2], attrs: {}, children: [], text: "" }
    for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attrs[a[1]] = decode(a[2] ?? a[3] ?? "")
    top.children.push(node)
    if (!m[4]) stack.push(node)
  }
  return root
}

const child = (node: Node | undefined, name: string) => node?.children.find((c) => c.name === name)
const value = (node: Node | undefined) => node?.attrs["w:val"] ?? node?.attrs["m:val"]
function find(node: Node, name: string): Node | undefined {
  if (node.name === name) return node
  for (const c of node.children) {
    const hit = find(c, name)
    if (hit) return hit
  }
}

// ---------------------------------------------------------------------------
// Numbers and formulas
// ---------------------------------------------------------------------------

const SUPERSCRIPT: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "-": "⁻", "−": "⁻", "(": "⁽", ")": "⁾", n: "ⁿ", x: "ˣ" }
const SUBSCRIPT: Record<string, string> = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉", "+": "₊", "-": "₋", "(": "₍", ")": "₎", n: "ₙ", x: "ₓ" }

function script(text: string, map: Record<string, string>, sign: string) {
  if (!text) return ""
  if ([...text].every((c) => c in map)) return [...text].map((c) => map[c]).join("")
  return text.length === 1 ? `${sign}${text}` : `${sign}(${text})`
}

const wrap = (text: string) => (/^[\p{L}\p{N}.,√²³°]*$/u.test(text) ? text : `(${text})`)

/** An equation as one line of text: (a+b)/2, x², √(x+1). */
function mathText(node: Node): string {
  const part = (name: string) => {
    const n = child(node, name)
    return n ? n.children.map(mathText).join("") : ""
  }
  switch (node.name) {
    case "m:t":
      return node.text
    case "m:f":
      return `${wrap(part("m:num"))}/${wrap(part("m:den"))}`
    case "m:sSup":
      return part("m:e") + script(part("m:sup"), SUPERSCRIPT, "^")
    case "m:sSub":
      return part("m:e") + script(part("m:sub"), SUBSCRIPT, "_")
    case "m:sSubSup":
      return part("m:e") + script(part("m:sub"), SUBSCRIPT, "_") + script(part("m:sup"), SUPERSCRIPT, "^")
    case "m:rad": {
      const degree = part("m:deg")
      return `${degree ? script(degree, SUPERSCRIPT, "^") : ""}√${wrap(part("m:e"))}`
    }
    case "m:d": {
      const props = child(node, "m:dPr")
      const open = child(props, "m:begChr")
      const close = child(props, "m:endChr")
      const inner = node.children.filter((c) => c.name === "m:e").map((e) => e.children.map(mathText).join(""))
      return (open ? value(open) ?? "" : "(") + inner.join("; ") + (close ? value(close) ?? "" : ")")
    }
    case "m:nary": {
      const symbol = value(child(child(node, "m:naryPr"), "m:chr")) ?? "∫"
      return `${symbol}${script(part("m:sub"), SUBSCRIPT, "_")}${script(part("m:sup"), SUPERSCRIPT, "^")} ${part("m:e")}`
    }
    case "m:acc":
      return value(child(child(node, "m:accPr"), "m:chr")) === "⃗" ? `vectơ ${part("m:e")}` : part("m:e")
    case "m:limLow":
      return `${part("m:e")}(${part("m:lim")}) `
    case "m:eqArr":
      return node.children.filter((c) => c.name === "m:e").map((e) => e.children.map(mathText).join("")).join("; ")
    case "m:mr":
      return node.children.map((e) => e.children.map(mathText).join("")).join(" ") + "; "
    default:
      return node.name.endsWith("Pr") ? "" : node.children.map(mathText).join("")
  }
}

// ---------------------------------------------------------------------------
// Automatic numbering ("Câu 1.", "A.") is not in the text: rebuild it.
// ---------------------------------------------------------------------------

type Level = { format: string; text: string; start: number }

const roman = (n: number) =>
  ([["x", 10], ["ix", 9], ["v", 5], ["iv", 4], ["i", 1]] as const).reduce((out, [s, v]) => {
    while (n >= v) {
      out += s
      n -= v
    }
    return out
  }, "")
const letter = (n: number) => String.fromCharCode(97 + ((n - 1) % 26))

function formatNumber(n: number, format: string) {
  switch (format) {
    case "lowerLetter":
      return letter(n)
    case "upperLetter":
      return letter(n).toUpperCase()
    case "lowerRoman":
      return roman(n)
    case "upperRoman":
      return roman(n).toUpperCase()
    case "decimalZero":
      return String(n).padStart(2, "0")
    default:
      return String(n)
  }
}

class Numbering {
  private readonly abstract = new Map<string, Map<number, Level>>()
  private readonly nums = new Map<string, { abstractId: string; overrides: Map<number, number> }>()
  private readonly counters = new Map<string, number[]>()
  private readonly started = new Set<string>()

  constructor(xml: Node | null) {
    const root = xml && find(xml, "w:numbering")
    for (const n of root?.children ?? []) {
      if (n.name === "w:abstractNum") {
        const levels = new Map<number, Level>()
        for (const l of n.children.filter((c) => c.name === "w:lvl")) {
          levels.set(Number(l.attrs["w:ilvl"]), {
            format: value(child(l, "w:numFmt")) ?? "decimal",
            text: value(child(l, "w:lvlText")) ?? "",
            start: Number(value(child(l, "w:start")) ?? 1),
          })
        }
        this.abstract.set(n.attrs["w:abstractNumId"], levels)
      } else if (n.name === "w:num") {
        const overrides = new Map<number, number>()
        for (const o of n.children.filter((c) => c.name === "w:lvlOverride")) {
          const start = value(child(o, "w:startOverride"))
          if (start !== undefined) overrides.set(Number(o.attrs["w:ilvl"]), Number(start))
        }
        this.nums.set(n.attrs["w:numId"], { abstractId: value(child(n, "w:abstractNumId")) ?? "", overrides })
      }
    }
  }

  next(numId: string, level: number): string {
    const num = this.nums.get(numId)
    const levels = num && this.abstract.get(num.abstractId)
    const current = levels?.get(level)
    if (!num || !levels || !current || current.format === "bullet" || current.format === "none") return ""
    const counts = this.counters.get(num.abstractId) ?? []
    this.counters.set(num.abstractId, counts)
    // A list that restarts does so the first time it is used.
    if (!this.started.has(numId)) {
      this.started.add(numId)
      for (const [l, start] of num.overrides) counts[l] = start - 1
    }
    counts[level] = (counts[level] ?? current.start - 1) + 1
    counts.length = level + 1
    return current.text.replace(/%(\d)/g, (_, d: string) => {
      const l = levels.get(Number(d) - 1)
      return l ? formatNumber(counts[Number(d) - 1] ?? l.start, l.format) : ""
    })
  }
}

// ---------------------------------------------------------------------------

const isOn = (node: Node | undefined) => node !== undefined && !["0", "false", "none", "off"].includes(value(node) ?? "1")

const FORMAT_TAGS = [["w:b", BOLD], ["w:i", ITALIC], ["w:u", UNDERLINE]] as const

/** Bold, italics and underlining of a run; what it does not say itself comes from its style. */
function runMarks(props: Node | undefined, inherited = 0) {
  if (!props) return inherited
  let marks = 0
  for (const [name, mark] of FORMAT_TAGS) {
    const own = child(props, name)
    if (own ? isOn(own) : inherited & mark) marks |= mark
  }
  const colour = value(child(props, "w:color"))
  const shade = child(props, "w:shd")?.attrs["w:fill"]
  if (
    (colour && !/^(auto|000000)$/i.test(colour)) ||
    isOn(child(props, "w:highlight")) ||
    (shade && !/^(auto|ffffff)$/i.test(shade))
  ) {
    marks |= COLOUR
  }
  return marks
}

function imageType(bytes: Uint8Array): ExamImage["type"] | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "image/png"
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg"
  return null
}

// Far more than any exam holds; stops a file built to exhaust memory.
const MAX_UNPACKED = 80 * 1024 * 1024

/** Reads a Word file into lines and tables, keeping numbering, answer marks, formulas and pictures. */
export function readDocx(file: Uint8Array): ExamFile {
  let unpacked = 0
  const parts = unzipSync(file, {
    filter: (entry) => {
      if (!/^word\/(document|numbering|styles)\.xml$|^word\/_rels\/document\.xml\.rels$|^word\/media\//.test(entry.name)) return false
      unpacked += entry.originalSize
      return unpacked <= MAX_UNPACKED
    },
  })
  const xml = (name: string) => (parts[name] ? parseXml(strFromU8(parts[name])) : null)
  const body = xml("word/document.xml")
  const root = body && find(body, "w:body")
  if (!root) throw new Error("not a Word document")

  const links = new Map((find(xml("word/_rels/document.xml.rels") ?? { name: "", attrs: {}, children: [], text: "" }, "Relationships")?.children ?? []).map((r) => [r.attrs.Id, r.attrs.Target]))
  const styles = new Map((find(xml("word/styles.xml") ?? { name: "", attrs: {}, children: [], text: "" }, "w:styles")?.children ?? []).map((s) => [s.attrs["w:styleId"], s]))
  const numbering = new Numbering(xml("word/numbering.xml"))
  const images: ExamFile["images"] = []

  function addImage(id: string | undefined): Rich {
    const target = id ? links.get(id) : undefined
    if (!target) return rich()
    const bytes = parts[target.startsWith("/") ? target.slice(1) : `word/${target}`]
    const type = bytes ? imageType(bytes) : null
    images.push(bytes && type ? { bytes, type } : null)
    return rich(imageChar(images.length - 1))
  }

  /** The formats a paragraph or character style brings along (with the styles it is based on). */
  function styleMarks(id: string | undefined): number {
    const chain: Node[] = []
    for (let style = styles.get(id ?? ""); style && chain.length < 8; style = styles.get(value(child(style, "w:basedOn")) ?? "")) chain.unshift(style)
    return chain.reduce((marks, style) => runMarks(child(style, "w:rPr"), marks) & (BOLD | ITALIC | UNDERLINE), 0)
  }

  /** Paragraph content as one or more lines (line breaks), plus text boxes found inside. */
  function readInline(node: Node, line: Rich, boxes: Node[], marks = 0) {
    for (const n of node.children) {
      switch (n.name) {
        case "w:r": {
          const props = child(n, "w:rPr")
          const character = value(child(props, "w:rStyle"))
          const own = runMarks(props, marks | (character ? styleMarks(character) : 0))
          const vertical = value(child(props, "w:vertAlign"))
          if (vertical === "superscript" || vertical === "subscript") {
            const text = n.children.filter((c) => c.name === "w:t").map((c) => c.text).join("")
            append(line, rich(vertical === "superscript" ? script(text, SUPERSCRIPT, "^") : script(text, SUBSCRIPT, "_"), own))
          } else readInline(n, line, boxes, own)
          break
        }
        case "w:t":
          append(line, rich(n.text.replace(/\u00a0/g, " "), marks))
          break
        case "w:tab":
          append(line, rich("\t"))
          break
        case "w:br":
        case "w:cr":
          append(line, rich(n.attrs["w:type"] === "page" ? " " : "\n"))
          break
        case "w:noBreakHyphen":
          append(line, rich("-", marks))
          break
        case "m:oMath":
          append(line, rich(mathText(n), marks))
          break
        case "a:blip":
          append(line, addImage(n.attrs["r:embed"]))
          break
        case "v:imagedata":
          append(line, addImage(n.attrs["r:id"]))
          break
        case "w:txbxContent":
          boxes.push(n)
          break
        case "mc:AlternateContent":
          readInline({ ...n, children: n.children.filter((c) => c.name === "mc:Choice").slice(0, 1) }, line, boxes, marks)
          break
        case "w:del":
        case "w:pPr":
        case "w:rPr":
        case "w:instrText":
          break
        default:
          readInline(n, line, boxes, marks)
      }
    }
  }

  function numberOf(props: Node | undefined) {
    let num = child(props, "w:numPr")
    let style = styles.get(value(child(props, "w:pStyle")) ?? "")
    for (let depth = 0; !num && style && depth < 8; depth++) {
      num = child(child(style, "w:pPr"), "w:numPr")
      style = styles.get(value(child(style, "w:basedOn")) ?? "")
    }
    const id = value(child(num, "w:numId"))
    return id && id !== "0" ? numbering.next(id, Number(value(child(num, "w:ilvl")) ?? 0)) : ""
  }

  function readParagraph(p: Node): { lines: Rich[]; boxes: Block[] } {
    const props = child(p, "w:pPr")
    const line = rich()
    const boxes: Node[] = []
    const label = numberOf(props)
    const styled = styleMarks(value(child(props, "w:pStyle")))
    if (label) append(line, rich(`${label} `, runMarks(child(props, "w:rPr"), styled) & ~UNDERLINE))
    readInline(p, line, boxes, styled)
    const lines: Rich[] = []
    let from = 0
    for (let i = 0; i <= line.text.length; i++) {
      if (i < line.text.length && line.text[i] !== "\n") continue
      const piece = trim({ text: line.text.slice(from, i), marks: line.marks.slice(from, i) })
      if (piece.text) lines.push(piece)
      from = i + 1
    }
    return { lines, boxes: boxes.flatMap((b) => readBlocks(b)) }
  }

  function readBlocks(container: Node): Block[] {
    const out: Block[] = []
    for (const n of container.children) {
      if (n.name === "w:p") {
        const { lines, boxes } = readParagraph(n)
        out.push(...lines.map((line) => ({ kind: "line", line }) as const), ...boxes)
      } else if (n.name === "w:tbl") {
        const rows = n.children.filter((c) => c.name === "w:tr").map((tr) => tr.children.filter((c) => c.name === "w:tc").map((tc) => readBlocks(tc)))
        // Tables used for layout (long cells, one column) read as plain lines.
        const simple = rows.every((cells) => cells.length > 1 && cells.every((c) => c.length <= 1 && c.every((b) => b.kind === "line")))
        if (simple) out.push({ kind: "table", rows: rows.map((cells) => cells.map((c) => (c[0]?.kind === "line" ? c[0].line : rich()))) })
        else out.push(...rows.flat(2))
      } else if (n.name === "w:sdt" || n.name === "w:sdtContent" || n.name === "w:customXml" || n.name === "w:ins") {
        out.push(...readBlocks(n))
      }
    }
    return out
  }

  const blocks = readBlocks(root)
  return { blocks, images, source: "docx", notes: images.includes(null) ? ["unreadable_images"] : [] }
}
