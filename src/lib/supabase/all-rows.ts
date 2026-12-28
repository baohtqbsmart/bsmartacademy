import { fromPostgrestError } from "@/lib/errors"

const PAGE = 1000

/** The API returns at most 1,000 rows per request; use this (with a stable order) when every row is needed. */
export async function allRows<T>(load: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: Parameters<typeof fromPostgrestError>[0] | null }>) {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await load(from, from + PAGE - 1)
    if (error) throw fromPostgrestError(error)
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return rows
  }
}
