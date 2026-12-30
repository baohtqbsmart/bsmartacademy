import "server-only"

import { fromPostgrestError } from "@/lib/errors"
import type { DbClient } from "@/lib/supabase/types"

export async function listUsers(db: DbClient) {
  const { data, error } = await db
    .from("profiles")
    .select("id, email, full_name, role_code, is_active, created_at")
    .order("full_name")
  if (error) throw fromPostgrestError(error)
  return data
}

export async function listRoles(db: DbClient) {
  const { data, error } = await db
    .from("roles")
    .select("code, name, rank")
    .order("rank", { ascending: false })
  if (error) throw fromPostgrestError(error)
  return data
}

// Rank rules (who may manage whom) are enforced inside these SQL functions.
export async function setUserRole(db: DbClient, userId: string, roleCode: string) {
  const { error } = await db.rpc("set_user_role", { target_user_id: userId, new_role_code: roleCode })
  if (error) throw fromPostgrestError(error)
}

export async function setUserActive(db: DbClient, userId: string, active: boolean) {
  const { error } = await db.rpc("set_user_active", { target_user_id: userId, active })
  if (error) throw fromPostgrestError(error)
}

/** Individual grants, by user id (scope "all"). */
export async function listUserGrants(db: DbClient) {
  const { data, error } = await db.from("user_permissions").select("profile_id, permission_code, scope")
  if (error) throw fromPostgrestError(error)
  const byUser: Record<string, string[]> = {}
  for (const grant of data) {
    if (grant.scope === "all") (byUser[grant.profile_id] ??= []).push(grant.permission_code)
  }
  return byUser
}

// The database checks that the caller may manage the user and holds the permission.
export async function setUserPermission(db: DbClient, userId: string, permission: string, granted: boolean) {
  const { error } = granted
    ? await db.rpc("grant_user_permission", { target_user_id: userId, target_permission: permission })
    : await db.rpc("revoke_user_permission", { target_user_id: userId, target_permission: permission })
  if (error) throw fromPostgrestError(error)
}

export async function listPermissionDescriptions(db: DbClient) {
  const { data, error } = await db.from("permissions").select("code, description").order("code")
  if (error) throw fromPostgrestError(error)
  return data
}

/** Current students with their sign-in account, if any. */
export async function listStudentAccounts(db: DbClient) {
  const { data, error } = await db
    .from("students")
    .select(
      "id, student_code, full_name, account:profiles(email, is_active, must_change_password), enrollments(status, class:classes(code))"
    )
    .eq("status", "active")
    .is("deleted_at", null)
    .order("student_code")
  if (error) throw fromPostgrestError(error)
  return data.map(({ id, student_code, full_name, account, enrollments }) => ({
    id,
    code: student_code,
    name: full_name,
    classes: enrollments.flatMap((e) => (e.status === "active" && e.class ? [e.class.code] : [])).sort().join(", "),
    login: account?.email ?? null,
    status: !account ? ("none" as const) : !account.is_active ? ("inactive" as const) : account.must_change_password ? ("waiting" as const) : ("in_use" as const),
  }))
}

export type StudentAccount = Awaited<ReturnType<typeof listStudentAccounts>>[number]

export async function issueStudentPasswords(db: DbClient, studentIds: string[]) {
  const { data, error } = await db.rpc("issue_student_passwords", { target_students: studentIds })
  if (error) throw fromPostgrestError(error)
  return data.map((row) => ({ studentId: row.student_id, login: row.login_name, password: row.initial_password }))
}

export type SampleAccount = { kind: "student" | "teacher"; login: string }
const sampleKind = (kind: string) => (kind === "teacher" ? ("teacher" as const) : ("student" as const))

/** The sample student and teacher, hidden from every list and figure (docs/ARCHITECTURE.md §43). */
export async function listSampleAccounts(db: DbClient): Promise<SampleAccount[]> {
  const { data, error } = await db.rpc("sample_accounts")
  if (error) throw fromPostgrestError(error)
  return data.map((row) => ({ kind: sampleKind(row.account_kind), login: row.login_name }))
}

/** Creates them the first time; always returns new passwords, once. */
export async function issueSampleAccounts(db: DbClient) {
  const { data, error } = await db.rpc("issue_sample_accounts")
  if (error) throw fromPostgrestError(error)
  return data.map((row) => ({ kind: sampleKind(row.account_kind), login: row.login_name, password: row.initial_password }))
}
