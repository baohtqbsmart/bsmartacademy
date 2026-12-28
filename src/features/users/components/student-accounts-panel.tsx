"use client"

import { DownloadIcon, KeyRoundIcon, PrinterIcon, RotateCcwKeyIcon } from "lucide-react"
import { useState } from "react"

import { ConfirmActionButton } from "@/components/shared/confirm-action-button"
import { FormAlert } from "@/components/shared/form-alert"
import { SimpleTable } from "@/components/shared/simple-table"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { toCsv } from "@/features/reports/catalog"
import { CopyButton } from "@/features/tuition/components/pay-dialog"
import { issueStudentPasswordsAction } from "@/features/users/actions"
import type { StudentAccount } from "@/features/users/server/user-service"
import { useT } from "@/i18n/client"

const STATUS = {
  none: { label: "No account yet", variant: "outline" },
  waiting: { label: "Password not changed yet", variant: "secondary" },
  in_use: { label: "Uses own password", variant: "default" },
  inactive: { label: "Deactivated", variant: "outline" },
} as const

type Issued = { studentId: string; login: string; password: string }

/**
 * Creates student accounts and hands out first passwords. The passwords exist
 * only in this component's state: leaving the page loses them, and staff then
 * issue new ones.
 */
export function StudentAccountsPanel({ students, loginUrl }: { students: StudentAccount[]; loginUrl: string }) {
  const t = useT()
  const [issued, setIssued] = useState<Record<string, Issued>>({})
  const without = students.filter((s) => s.status === "none")
  const waiting = students.filter((s) => s.status === "waiting" && !issued[s.id])
  const handout = students.flatMap((s) => (issued[s.id] ? [{ ...s, ...issued[s.id] }] : []))

  async function issue(studentIds: string[]) {
    const result = await issueStudentPasswordsAction({ studentIds })
    if (result.ok) setIssued((current) => ({ ...current, ...Object.fromEntries(result.data.map((row) => [row.studentId, row])) }))
    return result
  }

  function download() {
    const csv = toCsv(
      [
        { key: "code", label: "Student code", kind: "text" },
        { key: "name", label: "Student", kind: "text" },
        { key: "classes", label: "Class", kind: "text" },
        { key: "login", label: "Login name", kind: "text" },
        { key: "password", label: "Password", kind: "text" },
      ],
      handout.map(({ code, name, classes, login, password }) => ({ code, name, classes, login, password })),
      t
    )
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
    const link = document.createElement("a")
    link.href = url
    link.download = "tai-khoan-hoc-sinh.csv"
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      {handout.length > 0 && (
        <Card className="border-gold/60 border-2 print:border-0 print:py-0 print:shadow-none">
          <CardHeader>
            <CardTitle>
              <h2>{t("Accounts to hand out ({count})", { count: handout.length })}</h2>
            </CardTitle>
            <CardAction className="flex flex-wrap justify-end gap-2 print:hidden">
              <Button variant="outline" size="sm" onClick={download}>
                <DownloadIcon aria-hidden /> {t("Download Excel file")}
              </Button>
              <Button size="sm" onClick={() => window.print()}>
                <PrinterIcon aria-hidden /> {t("Print")}
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3">
            <div className="print:hidden">
              <FormAlert
                variant="success"
                message={t("Print or download this table now: passwords are not shown again after you leave this page. If you lose it, issue new passwords.")}
              />
            </div>
            <p className="text-sm">{t("Sign in at {url}. Students choose their own password the first time.", { url: loginUrl })}</p>
            <SimpleTable
              rows={handout}
              rowKey={(row) => row.id}
              empty=""
              columns={[
                { header: "Student", cell: (row) => <span className="font-medium">{row.name}</span> },
                { header: "Class", cell: (row) => row.classes || "—" },
                { header: "Login name", cell: (row) => <span className="font-mono">{row.login}</span> },
                { header: "Password", cell: (row) => <span className="font-mono">{row.password}</span> },
                {
                  key: "copy",
                  header: <span className="sr-only">{t("Copy")}</span>,
                  className: "w-10 print:hidden",
                  cell: (row) => (
                    <CopyButton
                      label={t("Copy the message for {name}", { name: row.name })}
                      text={t("BSmart Academy – account of {name}\nSign in: {url}\nLogin name: {login}\nPassword: {password}\nYou will choose your own password the first time you sign in.", {
                        name: row.name,
                        url: loginUrl,
                        login: row.login,
                        password: row.password,
                      })}
                    />
                  ),
                },
              ]}
            />
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 print:hidden">
        <div className="flex flex-wrap gap-2">
          {without.length > 0 && (
            <ConfirmActionButton
              variant="default"
              size="default"
              action={() => issue(without.map((s) => s.id))}
              title={t("Create accounts for {count} students?", { count: without.length })}
              description={t("Each student gets a login name and a random password. The table to hand out appears right after.")}
              confirmLabel="Create accounts"
              successMessage={t("Accounts created.")}
            >
              <KeyRoundIcon aria-hidden /> {t("Create accounts for {count} students", { count: without.length })}
            </ConfirmActionButton>
          )}
          {waiting.length > 0 && (
            <ConfirmActionButton
              size="default"
              action={() => issue(waiting.map((s) => s.id))}
              title={t("Issue new passwords for {count} students?", { count: waiting.length })}
              description={t("Only students who have not changed their first password yet. The passwords they were given before stop working.")}
              confirmLabel="Issue new passwords"
              successMessage={t("New passwords issued.")}
            >
              <RotateCcwKeyIcon aria-hidden /> {t("Issue again for {count} students who have not changed theirs", { count: waiting.length })}
            </ConfirmActionButton>
          )}
        </div>
        <SimpleTable
          rows={students}
          rowKey={(s) => s.id}
          empty={t("No students yet")}
          columns={[
            {
              header: "Student",
              cell: (s) => (
                <div className="grid">
                  <span className="font-medium">{s.name}</span>
                  <span className="text-muted-foreground text-xs">{s.code}</span>
                </div>
              ),
            },
            { header: "Class", cell: (s) => s.classes || "—" },
            { header: "Login name", cell: (s) => (s.login ? <span className="font-mono text-sm">{s.login}</span> : "—") },
            { header: "Status", cell: (s) => <Badge variant={STATUS[s.status].variant}>{t(STATUS[s.status].label)}</Badge> },
            {
              key: "manage",
              header: <span className="sr-only">{t("Manage")}</span>,
              className: "text-right",
              cell: (s) =>
                s.status !== "inactive" && (
                  <ConfirmActionButton
                    action={() => issue([s.id])}
                    title={s.status === "none" ? t("Create an account for {name}?", { name: s.name }) : t("Issue a new password for {name}?", { name: s.name })}
                    description={
                      s.status === "none"
                        ? t("The login name and password appear at the top of this page.")
                        : t("The current password stops working and the student is signed out everywhere.")
                    }
                    confirmLabel={s.status === "none" ? "Create account" : "Issue new password"}
                    successMessage={s.status === "none" ? t("Accounts created.") : t("New passwords issued.")}
                    aria-label={s.status === "none" ? t("Create an account for {name}", { name: s.name }) : t("New password for {name}", { name: s.name })}
                  >
                    {s.status === "none" ? t("Create account") : t("New password")}
                  </ConfirmActionButton>
                ),
            },
          ]}
        />
      </div>
    </div>
  )
}
