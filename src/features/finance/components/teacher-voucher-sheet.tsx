import { DocumentSheet, SheetLogo, SheetRow, SheetSignatures } from "@/components/shared/document-sheet"
import type { TeacherVoucher } from "@/features/finance/server/teacher-pay-service"
import { formatDate } from "@/lib/format"
import { amountInVietnameseWords, formatVnd } from "@/lib/money"

const METHODS: Record<TeacherVoucher["expense"]["method"], string | null> = { cash: "Tiền mặt", bank_transfer: "Chuyển khoản", other: null }

const cell = "border border-[#4a260b]/60 px-1.5 py-1"

/**
 * Voucher for a payment to a teacher (biên lai chi thù lao). The table lists the
 * tuition the pay is based on, as in the academy's own pay slip, because
 * teachers earn a share of the tuition and not a price per lesson.
 */
export function TeacherVoucherSheet({ voucher }: { voucher: TeacherVoucher }) {
  const { expense, lines } = voucher
  const [year, month] = voucher.month.split("-")
  const period = `tháng ${Number(month)}/${year}`
  const classes = [...new Set(lines.map((l) => l.class))].sort().join(", ")
  const totals: [string, string][] = [
    ["Tổng học phí đã thu", formatVnd(voucher.collected)],
    [`Thù lao (${String(voucher.percent).replace(".", ",")}% học phí đã thu)`, formatVnd(voucher.gross)],
    ...(voucher.paid_before > 0 ? ([["Đã ứng / đã chi trước", `−${formatVnd(voucher.paid_before)}`]] as [string, string][]) : []),
    ["Thực nhận lần này", formatVnd(expense.amount)],
  ]
  return (
    <DocumentSheet label={`Biên lai ${expense.voucher_number}`} accent="leaf" voidedLabel={expense.status === "voided" ? "Đã hủy" : undefined}>
      <div className="flex flex-col gap-3 sm:relative sm:block print:relative print:block">
        <SheetLogo />
        <div className="grid gap-1 self-end border border-[#4a260b] px-3 py-1.5 text-sm sm:absolute sm:top-0 sm:right-0 print:absolute print:top-0 print:right-0 print:text-xs">
          <p>
            Số: <span className="font-semibold">{expense.voucher_number}</span>
          </p>
          <p>
            Ngày: <span className="font-semibold">{formatDate(expense.spent_on)}</span>
          </p>
        </div>
      </div>
      <p className="mt-3 text-center text-xs sm:text-sm">HỆ THỐNG GIÁO DỤC TRỰC TUYẾN BSMART ACADEMY</p>
      <h2 className="text-center text-xl font-bold text-[#4a260b] sm:text-3xl print:text-xl">BIÊN LAI CHI THÙ LAO GIÁO VIÊN</h2>
      <p className="text-center">({voucher.kind === "advance" ? "PHIẾU ỨNG THÙ LAO GIẢNG DẠY" : "PHIẾU CHI THÙ LAO GIẢNG DẠY"})</p>
      <dl className="mt-4 grid gap-2.5 print:gap-1.5">
        <SheetRow label="Họ và tên giáo viên">{voucher.teacher?.full_name}</SheetRow>
        {voucher.kind === "salary" && <SheetRow label="Lớp giảng dạy">{classes}</SheetRow>}
        <SheetRow label="Số tiền">{formatVnd(expense.amount)}</SheetRow>
        <SheetRow label="Bằng chữ">{amountInVietnameseWords(expense.amount)}</SheetRow>
        <SheetRow label="Hình thức chi">{METHODS[expense.method]}</SheetRow>
        <SheetRow label="Nội dung chi">
          {voucher.kind === "advance" ? `Ứng thù lao giảng dạy ${period}` : `Thù lao giảng dạy ${period}`}
          {voucher.note && `. ${voucher.note}`}
        </SheetRow>
      </dl>
      {voucher.kind === "salary" && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[34rem] border-collapse print:min-w-0 text-xs sm:text-sm print:text-[11px] print:leading-tight">
            <thead>
              <tr className="bg-[#1f6e3d] text-white">
                {["STT", "Tên học sinh", "Lớp", "Nội dung", "Ngày đóng", "Số tiền thu"].map((h) => (
                  <th key={h} className={cell}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map((line, i) => (
                <tr key={line.receipt}>
                  <td className={`${cell} text-center`}>{i + 1}</td>
                  <td className={cell}>{line.student}</td>
                  <td className={`${cell} text-center`}>{line.class}</td>
                  <td className={cell}>{line.description}</td>
                  <td className={`${cell} text-center whitespace-nowrap`}>{formatDate(line.date)}</td>
                  <td className={`${cell} text-right whitespace-nowrap tabular-nums`}>{formatVnd(line.amount)}</td>
                </tr>
              ))}
              {totals.map(([label, value]) => (
                <tr key={label} className="font-semibold">
                  <td colSpan={5} className={`${cell} text-right`}>
                    {label}:
                  </td>
                  <td className={`${cell} text-right whitespace-nowrap tabular-nums`}>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {expense.status === "voided" && (
        <p className="mt-3 text-red-700">
          Biên lai đã hủy ngày {formatDate(expense.voided_at)}: {expense.void_reason}
        </p>
      )}
      <SheetSignatures people={[{ title: "Người lập phiếu", name: expense.recorded_by_name }, { title: "Người nhận tiền" }]} />
    </DocumentSheet>
  )
}
