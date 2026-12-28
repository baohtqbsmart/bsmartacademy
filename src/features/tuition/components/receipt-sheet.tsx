import { DocumentSheet, SheetLogo, SheetRow, SheetSignatures } from "@/components/shared/document-sheet"
import type { PaymentListRow } from "@/features/tuition/server/payment-service"
import { formatDate } from "@/lib/format"
import { amountInVietnameseWords, formatVnd } from "@/lib/money"

/** "Khác" says nothing on paper, so that line stays empty to fill in by hand. */
const METHODS: Record<PaymentListRow["method"], string | null> = { cash: "Tiền mặt", bank_transfer: "Chuyển khoản", other: null }

/** Tuition receipt (biên lai thu tiền học phí). */
export function ReceiptSheet({ payment, phone }: { payment: PaymentListRow; phone?: string | null }) {
  const voided = payment.status === "voided"
  return (
    <DocumentSheet label={`Biên lai ${payment.receipt_number}`} accent="gold" voidedLabel={voided ? "Đã hủy" : undefined}>
      <SheetLogo />
      <h2 className="mx-auto mt-5 border-b-2 border-[#d59b2c] pb-1.5 text-center text-xl font-bold text-[#4a260b] sm:text-3xl print:text-2xl">BIÊN LAI THU TIỀN HỌC PHÍ</h2>
      <div className="mt-4 ml-auto grid gap-1">
        <p>
          Số: <span className="font-semibold">{payment.receipt_number}</span>
        </p>
        <p>
          Ngày: <span className="font-semibold">{formatDate(payment.paid_on)}</span>
        </p>
      </div>
      <dl className="mt-5 grid gap-3.5 print:gap-2.5">
        <SheetRow label="Họ và tên học viên">
          {payment.student?.full_name} {payment.student && <span className="font-normal">({payment.student.student_code})</span>}
        </SheetRow>
        <SheetRow label="Lớp / Khóa học">{payment.invoice?.tuition?.course_name}</SheetRow>
        <SheetRow label="Số tiền">{formatVnd(payment.amount)}</SheetRow>
        <SheetRow label="Bằng chữ">{amountInVietnameseWords(payment.amount)}</SheetRow>
        <SheetRow label="Hình thức thanh toán">
          {METHODS[payment.method]}
          {payment.transaction_reference && ` (mã giao dịch ${payment.transaction_reference})`}
        </SheetRow>
        <SheetRow label="Nội dung thu">{payment.invoice?.description}</SheetRow>
      </dl>
      {voided && (
        <p className="mt-3 text-red-700">
          Biên lai đã hủy ngày {formatDate(payment.voided_at)}: {payment.void_reason}
        </p>
      )}
      <SheetSignatures people={[{ title: "Người nộp tiền" }, { title: "Người thu tiền", name: payment.recorded_by_name }]} />
      <p className="mt-auto pt-6 text-center text-xs tracking-wide text-[#4a260b]">BSMART ACADEMY{phone && ` · ${phone}`}</p>
    </DocumentSheet>
  )
}
