import { Trans } from "@/i18n/client"

type PageHeaderProps = {
  title: string
  description?: string
  /** Primary actions (buttons, links) aligned to the right. */
  actions?: React.ReactNode
}

export function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="grid gap-1">
        <h1 className="text-primary text-2xl font-bold tracking-tight">{title}</h1>
        {description && <p className="text-muted-foreground text-sm"><Trans>{description}</Trans></p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
