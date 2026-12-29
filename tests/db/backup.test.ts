import { readFileSync } from "node:fs"
import path from "node:path"

import { beforeAll, describe, expect, it } from "vitest"

import { as, createTestDb, userId, type TestDb } from "./harness"

type Backup = { format: string; row_count: number; tables: Record<string, Record<string, unknown>[]>; accounts: Record<string, unknown>[]; sequences: Record<string, number> }

let db: TestDb
let superadmin: string
let admin: string

beforeAll(async () => {
  db = await createTestDb()
  superadmin = await userId(db, "superadmin@bsmart.test")
  admin = await userId(db, "admin@bsmart.test")
})

const build = async (from: TestDb) => (await from.query<{ b: Backup }>("select private.build_data_backup() b")).rows[0].b
const sorted = (rows: unknown[]) => rows.map((r) => JSON.stringify(r)).sort()

describe("data backups", () => {
  it("only a super administrator can list or download them", async () => {
    for (const user of [admin, await userId(db, "gv.hung@bsmart.test"), await userId(db, "hs.huy@bsmart.test")]) {
      await expect(as(db, user, (tx) => tx.query("select public.download_data_backup()"))).rejects.toThrow(/permission/)
      await expect(as(db, user, (tx) => tx.query("select public.data_backup_status()"))).rejects.toThrow(/permission/)
    }
    await expect(as(db, null, (tx) => tx.query("select public.download_data_backup()"))).rejects.toThrow(/permission denied/)
  })

  it("the stored copies and the internal functions are out of reach, even for a super administrator", async () => {
    await expect(as(db, superadmin, (tx) => tx.query("select * from private.data_backups"))).rejects.toThrow(/permission denied/)
    await expect(as(db, superadmin, (tx) => tx.query("select private.build_data_backup()"))).rejects.toThrow(/permission denied/)
    await expect(as(db, superadmin, (tx) => tx.query("select private.take_data_backup()"))).rejects.toThrow(/permission denied/)
  })

  it("a download holds every table and no password, and is remembered", async () => {
    await as(db, superadmin, async (tx) => {
      const { b } = (await tx.query<{ b: Backup }>("select public.download_data_backup() b")).rows[0]
      expect(b.tables.students.length).toBeGreaterThan(0)
      expect(b.tables.payments.length).toBeGreaterThan(0)
      expect(b.accounts.length).toBeGreaterThan(0)
      expect(JSON.stringify(b)).not.toMatch(/encrypted_password|\$2[aby]\$/)
      const { s } = (await tx.query<{ s: { copies: { id: number }[]; last_download: string | null } }>("select public.data_backup_status() s")).rows[0]
      expect(s.last_download).not.toBeNull()
      expect(s.copies.length).toBeGreaterThan(0)
      await tx.query("select public.download_data_backup($1)", [s.copies[0].id])
    })
  })

  it("the Excel overview does not count as a backup", async () => {
    await as(db, superadmin, async (tx) => {
      await tx.query("select public.download_data_backup(null, false)")
      const { s } = (await tx.query<{ s: { last_download: string | null } }>("select public.data_backup_status() s")).rows[0]
      expect(s.last_download).toBeNull()
    })
  })

  it("keeps seven days and never drops the newest copy", async () => {
    await db.exec("update private.data_backups set created_at = now() - interval '8 days'")
    await db.exec("select private.take_data_backup()")
    const { rows } = await db.query<{ n: number }>("select count(*)::int n from private.data_backups")
    expect(rows[0].n).toBe(1)
  })

  it("a backup put into an empty database gives the same data back", async () => {
    const before = await build(db)
    const target = await createTestDb({ seed: false })
    const script = readFileSync(path.resolve(import.meta.dirname, "../../supabase/restore/restore.sql"), "utf8").split("-- psql only")[0]
    await target.exec(script)
    const restore = () =>
      target.transaction(async (tx) => {
        await tx.exec("set local session_replication_role = replica")
        return tx.query<{ n: number }>("select pg_temp.restore_data_backup($1::jsonb)::int n", [JSON.stringify(before)])
      })
    const { rows } = await restore()
    expect(rows[0].n).toBe(before.row_count)

    const after = await build(target)
    expect(Object.keys(after.tables)).toEqual(Object.keys(before.tables))
    for (const table of Object.keys(before.tables)) expect(sorted(after.tables[table]), table).toEqual(sorted(before.tables[table]))
    expect(after.accounts.map((a) => a.email).sort()).toEqual(before.accounts.map((a) => a.email).sort())
    expect(after.sequences).toEqual(before.sequences)

    // It works as a website again: people see their own rows, triggers and checks are back on.
    const huy = await userId(target, "hs.huy@bsmart.test")
    await as(target, huy, async (tx) => {
      expect((await tx.query("select id from public.students")).rows).toHaveLength(1)
    })
    await expect(target.exec("update public.payments set invoice_id = gen_random_uuid()")).rejects.toThrow()
    // A second run would wipe live data, so it is refused.
    await expect(restore()).rejects.toThrow(/already has students/)
  })
})
