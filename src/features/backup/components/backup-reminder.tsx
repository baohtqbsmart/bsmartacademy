import Link from "next/link"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { routes } from "@/config/routes"
import { getBackupStatus } from "@/features/backup/server/backup-service"
import { getT } from "@/i18n/server"
import { can, type PermissionGrants } from "@/lib/auth/permissions"
import { createClient } from "@/lib/supabase/server"

/** Dashboard notice for super administrators when no copy has left the website for a month. */
export async function BackupReminder({ user }: { user: { permissions: PermissionGrants } }) {
  if (!can(user.permissions, "data.backup")) return null
  // A reminder must never keep the dashboard from opening.
  const status = await getBackupStatus(await createClient()).catch(() => null)
  if (!status?.downloadDue) return null
  const t = await getT()
  return (
    <Card className="border-primary/30 bg-primary/5">
      <CardHeader>
        <CardTitle>{t("Time to back up your data")}</CardTitle>
        <CardDescription>{t("Download a copy to your computer once a month. It takes a few seconds.")}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild size="sm">
          <Link href={routes.backup}>{t("Open Backup")}</Link>
        </Button>
      </CardContent>
    </Card>
  )
}
