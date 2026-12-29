import {
  CLASS_STATUS,
  ENROLLMENT_STATUS,
  EXPENSE_CATEGORY_LABELS,
  PAYMENT_METHOD_LABELS,
  RELATIONSHIP_LABELS,
  STAFF_STATUS,
  STUDENT_STATUS,
} from "@/config/labels"
import type { Cell, Sheet } from "@/lib/xlsx"

type Row = Record<string, unknown>
type Translate = (key: string) => string

const text = (value: unknown): Cell => (typeof value === "string" || typeof value === "number" ? value : null)

/** The main records of a backup as readable Excel sheets. The full file stays the one to restore from. */
export function backupSheets(tables: Record<string, Row[]>, t: Translate, formatDate: (value: string | null) => string): Sheet[] {
  const rows = (name: string) => tables[name] ?? []
  const live = (name: string) => rows(name).filter((r) => !r.deleted_at)
  const byId = (name: string) => new Map(rows(name).map((r) => [r.id, r]))
  const students = byId("students")
  const parents = byId("parents")
  const classes = byId("classes")
  const invoices = byId("invoices")
  const date = (value: unknown) => (typeof value === "string" ? formatDate(value) : null)
  const label = (map: Record<string, string | { label: string }>, value: unknown) => {
    const found = map[String(value)]
    return found ? t(typeof found === "string" ? found : found.label) : text(value)
  }
  const student = (id: unknown) => [text(students.get(id)?.student_code), text(students.get(id)?.full_name)]
  const sheet = (name: string, header: string[], body: Cell[][]): Sheet => ({ name: t(name), rows: [header.map((h) => t(h)), ...body], headerRows: 1 })
  const sort = (list: Row[], key: string) => [...list].sort((a, b) => String(a[key]).localeCompare(String(b[key]), "vi"))
  const voided = (row: Row) => (row.voided_at ? t("Voided") : null)

  return [
    sheet("Students", ["Student code", "Full name", "Date of birth", "School", "Phone", "Email", "Address", "Status"],
      sort(live("students"), "student_code").map((s) => [text(s.student_code), text(s.full_name), date(s.date_of_birth), text(s.school_name), text(s.phone), text(s.email), text(s.address), label(STUDENT_STATUS, s.status)])),
    sheet("Parents", ["Student code", "Student", "Relationship", "Full name", "Phone", "Email", "Address"],
      rows("student_parents").map((l) => {
        const p = parents.get(l.parent_id)
        return [...student(l.student_id), label(RELATIONSHIP_LABELS, l.relationship), text(p?.full_name), text(p?.phone), text(p?.email), text(p?.address)]
      })),
    sheet("Teachers", ["Code", "Full name", "Phone", "Email", "Status"],
      sort(live("teachers"), "teacher_code").map((r) => [text(r.teacher_code), text(r.full_name), text(r.phone), text(r.email), label(STAFF_STATUS, r.status)])),
    sheet("Classes", ["Code", "Class", "Start date", "End date", "Status"],
      sort(live("classes"), "code").map((c) => [text(c.code), text(c.name), date(c.start_date), date(c.end_date), label(CLASS_STATUS, c.status)])),
    sheet("Class lists", ["Class", "Student code", "Student", "Start date", "End date", "Status"],
      rows("enrollments").map((e) => [text(classes.get(e.class_id)?.name), ...student(e.student_id), date(e.enrolled_on), date(e.ended_on), label(ENROLLMENT_STATUS, e.status)])),
    sheet("Invoices", ["Invoice", "Student code", "Student", "Description", "Amount", "Issue date", "Due date", "Note"],
      sort(rows("invoices"), "invoice_number").map((i) => [text(i.invoice_number), ...student(i.student_id), text(i.description), text(i.amount), date(i.issue_date), date(i.due_date), voided(i)])),
    sheet("Payments", ["Receipt", "Student code", "Student", "Description", "Amount", "Date", "Method", "Note"],
      sort(rows("payments"), "receipt_number").map((p) => [text(p.receipt_number), ...student(p.student_id), text(invoices.get(p.invoice_id)?.description), text(p.amount), date(p.paid_on), label(PAYMENT_METHOD_LABELS, p.method), voided(p) ?? text(p.notes)])),
    sheet("Expenses", ["Voucher", "Date", "Paid to", "Category", "Description", "Amount", "Method", "Note"],
      sort(rows("expenses"), "voucher_number").map((x) => [text(x.voucher_number), date(x.spent_on), text(x.payee), label(EXPENSE_CATEGORY_LABELS, x.category), text(x.description), text(x.amount), label(PAYMENT_METHOD_LABELS, x.method), voided(x)])),
  ]
}
