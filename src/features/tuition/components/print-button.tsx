"use client"

import { PrinterIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/client"

export function PrintButton({ label = "Print receipt" }: { label?: string }) {
  const t = useT()
  return (
    <Button onClick={() => window.print()} className="print:hidden">
      <PrinterIcon aria-hidden /> {t(label)}
    </Button>
  )
}
