"use client"

import { FlaskConicalIcon } from "lucide-react"
import { useState } from "react"

import { ConfirmActionButton } from "@/components/shared/confirm-action-button"
import { FormAlert } from "@/components/shared/form-alert"
import { SimpleTable } from "@/components/shared/simple-table"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { CopyButton } from "@/features/tuition/components/pay-dialog"
import { issueSampleAccountsAction } from "@/features/users/actions"
import type { SampleAccount } from "@/features/users/server/user-service"
import { useT } from "@/i18n/client"

const NAMES = { student: "Sample student", teacher: "Sample teacher" } as const

/** One student and one teacher to try the website with. Their passwords exist only in this component's state. */
export function SampleAccountsCard({ accounts, loginUrl }: { accounts: SampleAccount[]; loginUrl: string }) {
  const t = useT()
  const [issued, setIssued] = useState<(SampleAccount & { password: string })[]>([])
  const exists = accounts.length > 0
  const rows: (SampleAccount & { password?: string })[] = issued.length > 0 ? issued : accounts

  async function issue() {
    const result = await issueSampleAccountsAction()
    if (result.ok) setIssued(result.data)
    return result
  }

  return (
    <Card className="print:hidden">
      <CardHeader>
        <CardTitle>
          <h2>{t("Sample accounts")}</h2>
        </CardTitle>
        <CardDescription>
          {t("One student and one teacher in a sample class of their own, to try or show the website. They are not counted anywhere: no tuition, pay, tax, lists or reports.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-4">
        {issued.length > 0 && <FormAlert variant="success" message={t("Save these passwords now: they are not shown again after you leave this page.")} />}
        {rows.length > 0 && (
          <SimpleTable
            rows={rows}
            rowKey={(row) => row.kind}
            empty=""
            columns={[
              { header: "Account", cell: (row) => <span className="font-medium">{t(NAMES[row.kind])}</span> },
              { header: "Login name", cell: (row) => <span className="font-mono text-sm">{row.login}</span> },
              { header: "Password", cell: (row) => (row.password ? <span className="font-mono">{row.password}</span> : "••••••") },
              {
                key: "copy",
                header: <span className="sr-only">{t("Copy")}</span>,
                className: "w-10",
                cell: (row) =>
                  row.password && (
                    <CopyButton
                      label={t("Copy the message for {name}", { name: t(NAMES[row.kind]) })}
                      text={`${t(NAMES[row.kind])}\n${loginUrl}\n${t("Login name")}: ${row.login}\n${t("Password")}: ${row.password}`}
                    />
                  ),
              },
            ]}
          />
        )}
        <div>
          <ConfirmActionButton
            variant={exists ? "outline" : "default"}
            size="default"
            action={issue}
            title={exists ? t("New passwords for both sample accounts?") : t("Create the sample accounts?")}
            description={
              exists ? t("The current passwords stop working and both accounts are signed out.") : t("The login names and passwords appear right here.")
            }
            confirmLabel={exists ? "Issue new passwords" : "Create accounts"}
            successMessage={exists ? t("New passwords issued.") : t("Accounts created.")}
          >
            <FlaskConicalIcon aria-hidden /> {exists ? t("New passwords for the sample accounts") : t("Create the sample accounts")}
          </ConfirmActionButton>
        </div>
      </CardContent>
    </Card>
  )
}
