"use client"

import { BoldIcon, EyeIcon, ItalicIcon, PencilIcon, UnderlineIcon } from "lucide-react"
import { useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Passage } from "@/features/exams/components/passage"
import { htmlToMarkup } from "@/features/exams/html"
import { useT } from "@/i18n/client"

/** Types into the field as the keyboard would, so that undo and onChange work. */
function insert(field: HTMLTextAreaElement, text: string) {
  field.focus()
  if (document.execCommand("insertText", false, text)) return
  field.setRangeText(text, field.selectionStart, field.selectionEnd, "end")
  field.dispatchEvent(new Event("input", { bubbles: true }))
}

const TOOLS = [
  { tag: "b", label: "Bold", icon: BoldIcon },
  { tag: "i", label: "Italic", icon: ItalicIcon },
  { tag: "u", label: "Underline", icon: UnderlineIcon },
] as const

/** A text field for longer texts: buttons for bold, italics and underlining, and pasting from Word keeps them. */
export function MarkupTextarea({ value, ...props }: Omit<React.ComponentProps<"textarea">, "value" | "ref"> & { value: string }) {
  const t = useT()
  const ref = useRef<HTMLTextAreaElement>(null)
  const [preview, setPreview] = useState(false)

  function mark(tag: string) {
    const field = ref.current
    if (!field) return
    const { selectionStart: from, selectionEnd: to } = field
    if (from === to) return field.focus()
    const selected = field.value.slice(from, to)
    const [open, close] = [`<${tag}>`, `</${tag}>`]
    const next = selected.startsWith(open) && selected.endsWith(close) ? selected.slice(open.length, -close.length) : `${open}${selected}${close}`
    insert(field, next)
    field.setSelectionRange(from, from + next.length)
  }

  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-1">
        {TOOLS.map(({ tag, label, icon: Icon }) => (
          <Button key={tag} type="button" variant="outline" size="icon-sm" aria-label={t(label)} title={t(label)} disabled={preview} onMouseDown={(e) => e.preventDefault()} onClick={() => mark(tag)}>
            <Icon aria-hidden />
          </Button>
        ))}
        <Button type="button" variant="ghost" size="sm" onClick={() => setPreview((p) => !p)}>
          {preview ? <PencilIcon aria-hidden /> : <EyeIcon aria-hidden />} {preview ? t("Write") : t("Preview")}
        </Button>
        <span className="text-muted-foreground text-xs">{t("Select text, then press a button. Text pasted from Word keeps its formatting.")}</span>
      </div>
      {preview ? (
        <div className="rounded-md border p-4 text-sm">{value.trim() ? <Passage text={value} /> : "—"}</div>
      ) : (
        <Textarea
          ref={ref}
          value={value}
          {...props}
          onPaste={(e) => {
            const html = e.clipboardData.getData("text/html")
            if (!html) return
            const text = htmlToMarkup(html)
            if (!text) return
            e.preventDefault()
            insert(e.currentTarget, text)
          }}
        />
      )}
    </div>
  )
}
