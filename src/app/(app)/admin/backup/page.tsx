import { DownloadIcon, FileSpreadsheetIcon } from "lucide-react"
import type { Metadata } from "next"

import { PageHeader } from "@/components/layout/page-header"
import { SimpleTable } from "@/components/shared/simple-table"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { routes } from "@/config/routes"
import { getBackupStatus } from "@/features/backup/server/backup-service"
import { getT } from "@/i18n/server"
import { requireRouteAccess } from "@/lib/auth/session"
import { formatDateTime } from "@/lib/format"
import { createClient } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Backup") }
}

export default async function BackupPage() {
  const t = await getT()
  await requireRouteAccess(routes.backup)
  const { copies, lastDownload } = await getBackupStatus(await createClient())
  return (
    <>
      <PageHeader title={t("Backup")} description={t("Copies of all students, tuition, teacher pay, lessons and results.")} />
      <Card>
        <CardHeader>
          <CardTitle>{t("Keep a copy on your computer")}</CardTitle>
          <CardDescription>
            {lastDownload ? t("Last downloaded: {date}", { date: formatDateTime(lastDownload) }) : t("No copy has been downloaded yet.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <a href={routes.backupDownload} download>
                <DownloadIcon /> {t("Download the full copy")}
              </a>
            </Button>
            <Button asChild variant="outline">
              <a href={`${routes.backupDownload}?format=xlsx`} download>
                <FileSpreadsheetIcon /> {t("Download Excel to read")}
              </a>
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            {t("The full copy is the file the website can be rebuilt from. Do this once a month, and keep it private: it holds families' details. Passwords, pictures and uploaded files are not in it.")}
          </p>
        </CardContent>
      </Card>
      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">{t("Automatic daily copies")}</h2>
        <p className="text-sm text-muted-foreground">{t("Made every night at 2:00 and kept for 7 days, to bring back something deleted or changed by mistake.")}</p>
        <SimpleTable
          rows={copies}
          rowKey={(c) => String(c.id)}
          empty={<p className="p-4 text-sm text-muted-foreground">{t("No automatic copy yet.")}</p>}
          columns={[
            { header: "Date", cell: (c) => <span className="tabular-nums">{formatDateTime(c.created_at)}</span> },
            { header: "Records", cell: (c) => <span className="tabular-nums">{c.row_count.toLocaleString("vi-VN")}</span> },
            {
              key: "download",
              header: "",
              cell: (c) => (
                <Button asChild size="sm" variant="outline">
                  <a href={`${routes.backupDownload}?id=${c.id}`} download>
                    <DownloadIcon /> {t("Download")}
                  </a>
                </Button>
              ),
            },
          ]}
        />
      </section>
    </>
  )
}
