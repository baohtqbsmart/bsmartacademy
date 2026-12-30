"use client"

import { Loader2Icon, TypeIcon } from "lucide-react"
import { useRef, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { restoreFormatAction } from "@/features/exams/actions"
import { parseExam } from "@/features/exams/parse"
import { restoreFormat, type StoredQuestion, type StoredSection } from "@/features/exams/restore"
import { useT } from "@/i18n/client"
import { checkFile, fileExtension } from "@/lib/uploads"

/** Takes bold, italics, underlining and line breaks from the Word file again; questions, answers and results stay. */
export function RestoreFormat({ testId, sections, questions }: { testId: string; sections: StoredSection[]; questions: StoredQuestion[] }) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  async function open(file: File) {
    if (fileExtension(file.name) !== "docx") return void toast.error(t("Choose the Word file (.docx) of this test."))
    const check = checkFile(file)
    if (!check.ok) return void toast.error(t(check.message))
    setBusy(true)
    try {
      const { readDocx } = await import("@/features/exams/docx")
      const found = restoreFormat(parseExam(readDocx(new Uint8Array(await file.arrayBuffer())).blocks), sections, questions)
      if (found.matched === 0) return void toast.error(t("This file does not hold the texts of this test. Choose the file the test was made from."))
      if (found.sections.length + found.questions.length === 0) return void toast.success(t("The formatting is already the same as in the file."))
      const result = await restoreFormatAction({ testId, sections: found.sections, questions: found.questions })
      if (result.ok) toast.success(t("Formatting restored: {passages} reading texts and {questions} questions.", { passages: found.sections.length, questions: found.questions.length }))
      else toast.error(result.error.message)
    } catch (error) {
      console.error("[restore format]", error)
      toast.error(t("This file could not be read. Open it, save it again as .docx and try once more."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Loader2Icon className="animate-spin" aria-hidden /> : <TypeIcon aria-hidden />} {t("Take the formatting from the Word file")}
      </Button>
      <span className="text-muted-foreground text-xs">{t("Bold, italics, underlining and line breaks. Questions, answers and results stay as they are.")}</span>
      <input
        ref={input}
        type="file"
        accept=".docx"
        className="sr-only"
        tabIndex={-1}
        aria-label={t("Word file of this test")}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (file) void open(file)
        }}
      />
    </div>
  )
}
