import { promisify } from "node:util"
import { gzip } from "node:zlib"

import { NextResponse, type NextRequest } from "next/server"

import { downloadBackup } from "@/features/backup/server/backup-service"
import { backupSheets } from "@/features/backup/sheets"
import { getT } from "@/i18n/server"
import { can } from "@/lib/auth/permissions"
import { getCurrentUser } from "@/lib/auth/session"
import { AppError } from "@/lib/errors"
import { formatDate } from "@/lib/format"
import { createClient } from "@/lib/supabase/server"
import { toXlsx, XLSX_MIME } from "@/lib/xlsx"

/** All the academy's data as a file to keep (?id= for a daily copy, ?format=xlsx to read). */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser()
  const t = await getT()
  if (!user) return new NextResponse(t("Sign in first."), { status: 401 })
  if (!can(user.permissions, "data.backup")) return new NextResponse(t("Not found."), { status: 404 })
  const query = request.nextUrl.searchParams
  const id = query.get("id")
  if (id !== null && !/^\d{1,15}$/.test(id)) return new NextResponse(t("Not found."), { status: 404 })
  const excel = query.get("format") === "xlsx"

  let backup
  try {
    backup = await downloadBackup(await createClient(), { id: id ? Number(id) : undefined, forRestore: !excel })
  } catch (error) {
    if (error instanceof AppError) return new NextResponse(t(error.message), { status: 400 })
    throw error
  }
  // Local Vietnamese time, so the newest file is easy to find: bsmart-2026-12-29-2130
  const stamp = new Date(Date.parse(backup.created_at) + 7 * 3_600_000).toISOString().slice(0, 16).replace("T", "-").replace(":", "")
  const file = excel ? toXlsx(backupSheets(backup.tables, t, formatDate)) : new Uint8Array(await promisify(gzip)(JSON.stringify(backup)))
  return new NextResponse(file, {
    headers: {
      "Content-Type": excel ? XLSX_MIME : "application/gzip",
      "Content-Disposition": `attachment; filename="bsmart-${stamp}.${excel ? "xlsx" : "json.gz"}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
