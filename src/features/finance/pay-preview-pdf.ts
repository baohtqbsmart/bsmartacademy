import { readFile } from "node:fs/promises"
import path from "node:path"

import { jsPDF } from "jspdf"

import type { PreviewClass, PreviewStatus } from "@/features/finance/teacher-pay"
import { formatVnd } from "@/lib/money"

export type PayPreviewDocument = {
  teacher: string
  /** "YYYY-MM" */
  month: string
  percent: number | null
  figures: { collected: number; gross: number; advances: number; salary: number; remaining: number }
  classes: PreviewClass[]
  /** Date of printing, already formatted. */
  printedOn: string
}

type Line = { kind: "class" | "row" | "total"; label: string; value: string }

/** What stands in place of an amount for a student who paid nothing. The document is Vietnamese, like the academy's receipts. */
const NOTHING_PAID: Record<PreviewStatus, string> = {
  paid: "",
  part: "",
  unpaid: "Chưa đóng",
  no_invoice: "Chưa có hóa đơn",
  earlier: "Đóng tháng khác",
  free: "Học bổng",
}

/** The two columns: every student of the month, and those who still owe. */
export function previewColumns(classes: PreviewClass[]): { students: Line[]; debts: Line[] } {
  const students: Line[] = []
  const debts: Line[] = []
  for (const c of classes) {
    students.push({ kind: "class", label: c.code, value: formatVnd(c.collected) })
    c.rows.forEach((r, i) => students.push({ kind: "row", label: `${i + 1}. ${r.student}`, value: r.collected > 0 ? formatVnd(r.collected) : NOTHING_PAID[r.status] }))
    const owing = c.rows.filter((r) => r.owed > 0)
    if (owing.length === 0) continue
    debts.push({ kind: "class", label: c.code, value: formatVnd(c.owed) })
    owing.forEach((r, i) => debts.push({ kind: "row", label: `${i + 1}. ${r.student}`, value: formatVnd(r.owed) }))
  }
  const sum = (key: "collected" | "owed") => formatVnd(classes.reduce((total, c) => total + c[key], 0))
  students.push({ kind: "total", label: "Tổng đã thu", value: sum("collected") })
  debts.push({ kind: "total", label: "Tổng còn nợ", value: sum("owed") })
  return { students, debts }
}

const BROWN = "#4a260b"
const GREEN = "#1f6e3d"
const RED = "#a52a1f"
const PAGE = { width: 210, height: 297, margin: 14 }
const GAP = 8
const ROW = 6.2

/** One teacher's month as an A4 PDF, to send to that teacher. */
export async function payPreviewPdf({ teacher, month, percent, figures, classes, printedOn }: PayPreviewDocument): Promise<ArrayBuffer> {
  const asset = (...parts: string[]) => readFile(path.join(process.cwd(), ...parts), "base64")
  const [regular, bold, logo] = await Promise.all([
    asset("src/assets/fonts/BeVietnamPro_400Regular.ttf"),
    asset("src/assets/fonts/BeVietnamPro_700Bold.ttf"),
    asset("public/brand/logo-mark.png"),
  ])
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true })
  // The built-in PDF fonts have no Vietnamese letters.
  doc.addFileToVFS("regular.ttf", regular)
  doc.addFont("regular.ttf", "Sans", "normal")
  doc.addFileToVFS("bold.ttf", bold)
  doc.addFont("bold.ttf", "Sans", "bold")

  const period = `${Number(month.slice(5))}/${month.slice(0, 4)}`
  doc.setProperties({ title: `Bảng kê học phí và thù lao ${period} - ${teacher}`, creator: "Bsmart Academy" })
  const right = PAGE.width - PAGE.margin
  const text = (value: string, x: number, y: number, { size = 10, weight = "normal", colour = "#1d1712", align = "left" }: { size?: number; weight?: "normal" | "bold"; colour?: string; align?: "left" | "center" | "right" } = {}) => {
    doc.setFont("Sans", weight).setFontSize(size).setTextColor(colour)
    doc.text(value, x, y, { align })
  }
  /** Cuts a text that would run into its neighbour. */
  const fit = (value: string, width: number, size: number, weight: "normal" | "bold") => {
    doc.setFont("Sans", weight).setFontSize(size)
    if (doc.getTextWidth(value) <= width) return value
    let cut = value
    while (cut.length > 1 && doc.getTextWidth(`${cut}…`) > width) cut = cut.slice(0, -1)
    return `${cut.trimEnd()}…`
  }

  // Head
  const image = doc.getImageProperties(`data:image/png;base64,${logo}`)
  const size = Math.min(16 / image.height, 26 / image.width)
  doc.addImage(`data:image/png;base64,${logo}`, "PNG", PAGE.margin, 11, image.width * size, image.height * size)
  text("BSMART ACADEMY", right, 16, { weight: "bold", colour: BROWN, align: "right" })
  text(`Ngày lập: ${printedOn}`, right, 21, { size: 9, align: "right" })
  text("BẢNG KÊ HỌC PHÍ VÀ THÙ LAO", PAGE.width / 2, 36, { size: 16, weight: "bold", colour: BROWN, align: "center" })
  text(`Giáo viên: ${teacher}   ·   Tháng ${period}`, PAGE.width / 2, 43, { size: 11, align: "center" })

  // Figures
  const paid = figures.advances + figures.salary
  const boxes: [string, string][] = [
    ["Học phí đã thu", formatVnd(figures.collected)],
    [percent === null ? "Thù lao" : `Thù lao (${String(percent).replace(".", ",")}%)`, formatVnd(figures.gross)],
    ["Đã ứng / đã chi", formatVnd(paid)],
    [figures.remaining < 0 ? "Ứng dư" : "Còn nhận", formatVnd(Math.abs(figures.remaining))],
  ]
  const boxWidth = (right - PAGE.margin) / boxes.length
  doc.setDrawColor(BROWN).setLineWidth(0.3).roundedRect(PAGE.margin, 48, right - PAGE.margin, 15, 2, 2)
  boxes.forEach(([label, value], i) => {
    const centre = PAGE.margin + boxWidth * (i + 0.5)
    text(label, centre, 53.5, { size: 8.5, align: "center" })
    text(value, centre, 59.5, { size: 11.5, weight: "bold", colour: i === 3 ? GREEN : BROWN, align: "center" })
  })

  // The two columns, side by side on every page.
  const { students, debts } = previewColumns(classes)
  const width = (right - PAGE.margin - GAP) / 2
  const columns = [
    { title: "HỌC SINH TRONG THÁNG", x: PAGE.margin, lines: students, colour: GREEN },
    { title: "CÔNG NỢ CHƯA THU", x: PAGE.margin + width + GAP, lines: debts, colour: RED },
  ]
  let top = 69
  for (let from = 0; ; ) {
    const room = Math.floor((PAGE.height - 18 - (top + 8)) / ROW)
    for (const { title, x, lines, colour } of columns) {
      const part = lines.slice(from, from + room)
      if (part.length === 0) continue
      doc.setFillColor(colour).rect(x, top, width, 7, "F")
      text(title, x + width / 2, top + 4.9, { size: 9.5, weight: "bold", colour: "#ffffff", align: "center" })
      part.forEach(({ kind, label, value }, i) => {
        const y = top + 7 + i * ROW
        if (kind !== "row") doc.setFillColor(kind === "total" ? "#efe4d2" : "#f7f1e6").rect(x, y, width, ROW, "F")
        doc.setDrawColor("#d9cbb5").setLineWidth(0.15).line(x, y + ROW, x + width, y + ROW)
        const weight = kind === "row" ? "normal" : "bold"
        text(value, x + width - 2, y + 4.3, { size: 9.5, weight, align: "right" })
        const taken = doc.getTextWidth(value)
        text(fit(label, width - taken - 7, 9.5, weight), x + 2, y + 4.3, { size: 9.5, weight })
      })
    }
    from += room
    if (from >= Math.max(students.length, debts.length)) break
    doc.addPage()
    top = 14
  }
  const pages = doc.getNumberOfPages()
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page)
    text("Học phí được tính theo ngày học sinh thực đóng. Khoản còn nợ được tính thù lao khi học sinh đóng.", PAGE.margin, PAGE.height - 9, { size: 8, colour: "#6b5d50" })
    if (pages > 1) text(`${page}/${pages}`, right, PAGE.height - 9, { size: 8, colour: "#6b5d50", align: "right" })
  }
  return doc.output("arraybuffer")
}
