import { OutsidePaymentDialog } from "@/features/tuition/components/outside-payment-dialog"
import { listBillableStudents, listInvoices } from "@/features/tuition/server/invoice-service"
import { can, type PermissionGrants } from "@/lib/auth/permissions"
import { todayInAcademy } from "@/lib/dates"
import { createClient } from "@/lib/supabase/server"

/** "Enter tuition paid": shown to staff who may record payments. */
export async function OutsidePaymentButton({ user, studentId }: { user: { permissions: PermissionGrants }; studentId?: string }) {
  if (!can(user.permissions, "payments.write")) return null
  const db = await createClient()
  const [students, invoices] = await Promise.all([listBillableStudents(db), listInvoices(db, { status: "outstanding", studentId })])
  return (
    <OutsidePaymentDialog
      students={students.map((s) => ({ id: s.id, label: `${s.full_name} · ${s.student_code}` }))}
      invoices={invoices.map((i) => ({ id: i.id, studentId: i.student_id, description: i.description, dueDate: i.due_date, remaining: i.remaining }))}
      today={todayInAcademy()}
      studentId={students.some((s) => s.id === studentId) ? studentId : undefined}
      canCharge={can(user.permissions, "tuition.write")}
    />
  )
}
