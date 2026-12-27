import { NextResponse, type NextRequest } from "next/server"

import { buildLedger, ledgerFileName } from "@/features/finance/ledger"
import { loadTaxYear } from "@/features/finance/server/finance-service"
import { LEDGER_KEYS } from "@/features/finance/tax"
import { parseFinanceYear, parseQuarter } from "@/features/finance/year"
import { toCsv } from "@/features/reports/catalog"
import { getT } from "@/i18n/server"
import { can } from "@/lib/auth/permissions"
import { getCurrentUser } from "@/lib/auth/session"
import { formatDate } from "@/lib/format"
import { enumParam } from "@/lib/search-params"
import { createClient } from "@/lib/supabase/server"

/** CSV download of a tax ledger: same permission, data (RLS) and rows as the printable page. */
export async function GET(request: NextRequest) {
  const t = await getT()
  const user = await getCurrentUser()
  if (!user) return new NextResponse(t("Sign in first."), { status: 401 })
  const params = Object.fromEntries(request.nextUrl.searchParams)
  const key = enumParam(params, "type", LEDGER_KEYS)
  if (!key || !can(user.permissions, "finance.read")) return new NextResponse(t("Not found."), { status: 404 })

  const year = parseFinanceYear(params)
  const quarter = parseQuarter(params)
  const lines = buildLedger(key, await loadTaxYear(await createClient(), year), quarter)
  const csv = toCsv(
    [
      { key: "document", label: "Số hiệu chứng từ", kind: "text" },
      { key: "date", label: "Ngày, tháng", kind: "text" },
      { key: "text", label: "Diễn giải", kind: "text" },
      { key: "amount", label: "Số tiền", kind: "number" },
    ],
    lines.map((line) => ({ document: line.document, date: line.date ? formatDate(line.date) : "", text: line.text, amount: line.amount }))
  )
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${ledgerFileName(key, year, quarter)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
