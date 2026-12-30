import { append, BOLD, ITALIC, rich, trim, type Block, type ExamFile, type FileNote, type Rich } from "@/features/exams/rich"

export type PdfPiece = { text: string; x: number; y: number; width: number; height: number; bold: boolean; italic?: boolean }

/** Groups the pieces of one page into lines, top to bottom; reads two-column pages column by column. */
export function layoutPage(pieces: PdfPiece[], pageWidth: number): Rich[] {
  const middle = pageWidth / 2
  const starts = (p: PdfPiece) => /^\s*(Câu|Question)\s*\d+/i.test(p.text)
  const right = pieces.filter((p) => p.x >= middle - 5)
  const crossing = pieces.filter((p) => p.text.trim() && p.x < middle - 20 && p.x + p.width > middle + 20)
  // Two columns only when questions really begin in the right half.
  const columns = right.filter(starts).length >= 2 && crossing.length <= 4 ? [pieces.filter((p) => p.x < middle - 5), right] : [pieces]
  return columns.flatMap(layoutColumn)
}

function layoutColumn(pieces: PdfPiece[]): Rich[] {
  const rows: PdfPiece[][] = []
  for (const piece of [...pieces].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.find((r) => Math.abs(r[0].y - piece.y) <= Math.max(2, Math.min(r[0].height, piece.height) * 0.4))
    if (row) row.push(piece)
    else rows.push([piece])
  }
  const lines = rows
    .sort((a, b) => b[0].y - a[0].y)
    .map((row) => {
      const line = rich()
      let end: number | null = null
      for (const p of row.sort((a, b) => a.x - b.x)) {
        if (end !== null) {
          const gap = p.x - end
          const size = p.height || 10
          if (gap > size * 1.5) append(line, rich("   "))
          else if (gap > size * 0.25 && !/\s$/.test(line.text) && !/^\s/.test(p.text)) append(line, rich(" "))
        }
        append(line, rich(p.text, (p.bold ? BOLD : 0) | (p.italic ? ITALIC : 0)))
        end = p.x + p.width
      }
      const from = Math.min(...row.map((p) => p.x))
      return { line: trim(line), from, to: end ?? from, y: row[0].y, size: Math.max(...row.map((p) => p.height || 10)) }
    })
    .filter((l) => l.line.text !== "")
  // A line that fills the column goes on in the next one: the same paragraph.
  const left = Math.min(...lines.map((l) => l.from))
  const right = Math.max(...lines.map((l) => l.to))
  const out: Rich[] = []
  lines.forEach((l, i) => {
    const before = lines[i - 1]
    const goesOn =
      before !== undefined &&
      right - left > before.size * 20 &&
      before.to >= right - (right - left) * 0.12 &&
      l.from <= left + l.size &&
      before.y - l.y <= l.size * 2 &&
      !STARTS_SOMETHING.test(l.line.text)
    if (goesOn) {
      append(out[out.length - 1], rich(" "))
      append(out[out.length - 1], l.line)
    } else out.push(l.line)
  })
  return out
}

/** Questions, options, numbered and bulleted points, answers: never the rest of a sentence. */
const STARTS_SOMETHING = /^(?:câu|question|đáp án|answer|bài|phần|part|section)\s*[\dIVX:.]|^\(?(?:\d{1,3}|[A-Ha-h]|[IVX]+)\s*[.):]|^[-–•+*▪➢]\s/iu

/** Page numbers and running heads repeat on most pages; they are not part of the exam. */
export function dropRunningLines(pages: Rich[][]): Rich[] {
  const key = (r: Rich) => r.text.replace(/\d+/g, "#")
  const seen = new Map<string, number>()
  for (const page of pages) for (const k of new Set([...page.slice(0, 2), ...page.slice(-2)].map(key))) seen.set(k, (seen.get(k) ?? 0) + 1)
  return pages.flatMap((page) =>
    page.filter((line, i) => {
      const edge = i < 2 || i >= page.length - 2
      if (!edge) return true
      if (/^(trang|page)?\s*\d+\s*(\/\s*\d+)?$/i.test(line.text)) return false
      // Never drop questions or options just because they look alike.
      return !(pages.length >= 3 && (seen.get(key(line)) ?? 0) >= pages.length - 1 && !/^(câu|question|[A-H][.)]|\d+[.)])/i.test(line.text))
    })
  )
}

/** A sentence that runs over the edge of the page becomes one line again. */
export function joinWrapped(lines: Rich[]): Rich[] {
  const out: Rich[] = []
  for (const line of lines) {
    const last = out[out.length - 1]
    if (last && last.text.length > 45 && /[\p{L}\p{N},;)]$/u.test(last.text) && /^[\p{Ll}(]/u.test(line.text) && !/^\(?[a-h]\s*[.)]|^\(\d/.test(line.text)) {
      append(last, rich(" "))
      append(last, line)
    } else out.push({ text: line.text, marks: [...line.marks] })
  }
  return out
}

/** Thrown for a PDF that only holds pictures of pages. */
export class ScannedPdfError extends Error {}

/** Reads the text of a PDF in the browser. */
export async function readPdf(file: Uint8Array): Promise<ExamFile> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs")
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString()
  const task = pdfjs.getDocument({ data: file })
  const doc = await task.promise
  const pages: Rich[][] = []
  let hasImages = false
  try {
    for (let n = 1; n <= Math.min(doc.numPages, 60); n++) {
      const page = await doc.getPage(n)
      const viewport = page.getViewport({ scale: 1 })
      const content = await page.getTextContent()
      // Loads the fonts, whose names tell bold text apart.
      const operators = await page.getOperatorList()
      hasImages ||= operators.fnArray.some((f) => f === pdfjs.OPS.paintImageXObject || f === pdfjs.OPS.paintInlineImageXObject)
      const names = new Map<string, string>()
      const fontName = (font: string) => {
        if (!names.has(font)) {
          let name = ""
          try {
            name = String((page.commonObjs.get(font) as { name?: string } | null)?.name ?? "")
          } catch {
            // Font not loaded: treated as regular.
          }
          names.set(font, name)
        }
        return names.get(font)!
      }
      const pieces = content.items.flatMap((item) =>
        "str" in item && item.str !== ""
          ? [{ text: item.str.normalize("NFC").replace(/\u00a0/g, " "), x: item.transform[4], y: item.transform[5], width: item.width, height: item.height || Math.abs(item.transform[3]), bold: /bold|black|heavy/i.test(fontName(item.fontName)), italic: /italic|oblique/i.test(fontName(item.fontName)) }]
          : []
      )
      pages.push(layoutPage(pieces, viewport.width))
      page.cleanup()
    }
  } finally {
    await task.destroy()
  }
  const lines = joinWrapped(dropRunningLines(pages))
  if (lines.reduce((sum, l) => sum + l.text.replace(/\s/g, "").length, 0) < 40 * Math.min(pages.length, 3)) throw new ScannedPdfError()
  const notes: FileNote[] = ["pdf_underline", "pdf_reading"]
  if (hasImages) notes.push("pdf_images")
  return { blocks: lines.map((line): Block => ({ kind: "line", line })), images: [], source: "pdf", notes }
}
