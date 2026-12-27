import { ArrowLeftIcon, DownloadIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { ListFilters } from "@/components/shared/list-filters"
import { Button } from "@/components/ui/button"
import { routes } from "@/config/routes"
import { buildLedger, LEDGER_TITLES } from "@/features/finance/ledger"
import { getBusinessProfile, loadTaxYear } from "@/features/finance/server/finance-service"
import { LEDGER_KEYS, LEDGERS } from "@/features/finance/tax"
import { parseFinanceYear, parseQuarter, yearOptions } from "@/features/finance/year"
import { PrintButton } from "@/features/tuition/components/print-button"
import { getT } from "@/i18n/server"
import { requireRouteAccess } from "@/lib/auth/session"
import { formatDate } from "@/lib/format"
import { enumParam, withParams } from "@/lib/search-params"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Ledger") }
}

const amount = (value: number | null) => (value === null ? "" : value.toLocaleString("vi-VN"))

/** Printable ledger in the layout of Circular 152/2025/TT-BTC (always in Vietnamese). */
export default async function LedgerPage({ searchParams }: PageProps<"/finance/tax/ledger">) {
  const t = await getT()
  await requireRouteAccess(routes.taxLedger)
  const params = await searchParams
  const key = enumParam(params, "type", LEDGER_KEYS) ?? "s1a"
  const year = parseFinanceYear(params)
  const quarter = parseQuarter(params)
  const db = await createClient()
  const [data, profile] = await Promise.all([loadTaxYear(db, year), getBusinessProfile(db)])
  const lines = buildLedger(key, data, quarter)
  const query = { type: key, year: String(year), quarter: quarter ? String(quarter) : undefined }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={withParams(routes.tax, { year: String(year) })} className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm">
          <ArrowLeftIcon className="size-4" aria-hidden /> {t("Household tax")}
        </Link>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <a href={withParams(routes.taxExport, query)} download>
              <DownloadIcon aria-hidden /> {t("Excel (CSV)")}
            </a>
          </Button>
          <PrintButton label="Print" />
        </div>
      </div>
      <div className="print:hidden">
        <ListFilters
          basePath={routes.taxLedger}
          values={query}
          filters={[
            { param: "type", allLabel: "Ledger", defaultValue: key, options: LEDGER_KEYS.map((k) => ({ value: k, label: LEDGERS[k].code })) },
            { param: "year", allLabel: "Year", defaultValue: String(year), options: yearOptions() },
            { param: "quarter", allLabel: "Whole year", options: [1, 2, 3, 4].map((q) => ({ value: String(q), label: `Q${q}` })) },
          ]}
        />
      </div>

      <article lang="vi" className="mx-auto w-full max-w-4xl overflow-x-auto rounded-lg border bg-white p-6 text-sm text-black sm:p-8 print:max-w-none print:border-0 print:p-0">
        <header className="flex items-start justify-between gap-6">
          <dl className="grid gap-0.5">
            <div>HỘ, CÁ NHÂN KINH DOANH: <b>{profile.business_name ?? profile.owner_name ?? "…………………"}</b></div>
            <div>Địa chỉ: {profile.address ?? "…………………"}</div>
            <div>Mã số thuế: {profile.tax_code ?? "…………………"}</div>
          </dl>
          <div className="text-center">
            <p className="font-semibold">Mẫu số {LEDGERS[key].code}</p>
            <p className="text-xs text-neutral-600 italic">Theo Thông tư số 152/2025/TT-BTC</p>
          </div>
        </header>
        <h1 className="mt-6 text-center text-lg font-semibold uppercase">{LEDGER_TITLES[key]}</h1>
        <p className="mb-4 text-center">Kỳ kê khai: {quarter ? `Quý ${quarter} năm ${year}` : `Năm ${year}`}</p>
        <table className="w-full border-collapse [&_td]:border [&_td]:border-neutral-400 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-neutral-400 [&_th]:px-2 [&_th]:py-1">
          <thead>
            <tr>
              <th>Số hiệu chứng từ</th>
              <th>Ngày, tháng</th>
              <th>Diễn giải</th>
              <th>Số tiền (đồng)</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => (
              <tr key={index} className={line.kind === "entry" ? undefined : "font-semibold"}>
                <td className="font-mono text-xs">{line.document}</td>
                <td className="whitespace-nowrap">{line.date ? formatDate(line.date) : ""}</td>
                <td>{line.text}</td>
                <td className="text-right whitespace-nowrap tabular-nums">{amount(line.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <footer className="mt-8 flex justify-end text-center">
          <div>
            <p className="italic">Ngày …… tháng …… năm ……</p>
            <p className="font-semibold">NGƯỜI ĐẠI DIỆN HỘ, CÁ NHÂN KINH DOANH</p>
            <p className="text-xs italic">(Ký, ghi rõ họ tên)</p>
            <div className="h-16" />
            <p>{profile.owner_name}</p>
          </div>
        </footer>
      </article>
    </div>
  )
}
