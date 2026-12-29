import "server-only"

import { z } from "zod"

import { fromPostgrestError } from "@/lib/errors"
import type { DbClient } from "@/lib/supabase/types"

const statusSchema = z.object({
  copies: z.array(z.object({ id: z.number(), created_at: z.string(), row_count: z.number() })),
  last_download: z.string().nullable(),
})
const backupSchema = z.looseObject({
  created_at: z.string(),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
})
export type Backup = z.infer<typeof backupSchema>

/** After this many days without a download the dashboard reminds. */
export const REMIND_AFTER_DAYS = 30

/** The daily copies and the last download (super administrators only; checked by the database). */
export async function getBackupStatus(db: DbClient) {
  const { data, error } = await db.rpc("data_backup_status")
  if (error) throw fromPostgrestError(error)
  const status = statusSchema.parse(data)
  const age = status.last_download ? Date.now() - Date.parse(status.last_download) : Infinity
  return { copies: status.copies, lastDownload: status.last_download, downloadDue: age > REMIND_AFTER_DAYS * 86_400_000 }
}

/** All data: a stored copy, or as it is now. */
export async function downloadBackup(db: DbClient, options: { id?: number; forRestore: boolean }): Promise<Backup> {
  const { data, error } = await db.rpc("download_data_backup", { backup_id: options.id ?? null, for_restore: options.forRestore })
  if (error) throw fromPostgrestError(error)
  return backupSchema.parse(data)
}
