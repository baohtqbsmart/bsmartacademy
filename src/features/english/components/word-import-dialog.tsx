"use client"

import { FileUpIcon } from "lucide-react"
import { useState } from "react"

import { ActionDialog } from "@/components/shared/action-dialog"
import { FormAlert } from "@/components/shared/form-alert"
import { Field } from "@/components/shared/option-select"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { importWordsAction } from "@/features/english/actions"
import { parseWordList, type WordListError, type WordListRow } from "@/features/english/word-list"
import { useT } from "@/i18n/client"

export function WordImportDialog() {
  const t = useT()
  const [list, setList] = useState<{ rows: WordListRow[]; errors: WordListError[] } | null>(null)

  async function read(file: File | undefined) {
    setList(file ? parseWordList(await file.text()) : null)
  }

  const [first] = list?.errors ?? []
  return (
    <ActionDialog
      trigger={
        <Button variant="outline">
          <FileUpIcon aria-hidden /> {t("Import words")}
        </Button>
      }
      title={t("Import a word list")}
      description={t("A CSV file with the columns Từ, Phiên âm, Từ loại, Nghĩa tiếng Việt, Ví dụ, Từ đồng nghĩa, Trình độ and Chủ đề. In Excel, save as CSV UTF-8. Words already in the word bank are kept as they are.")}
      submitLabel="Add to the dictionary"
      successMessage={(result) => {
        const { added, skipped } = result as { added: number; skipped: number }
        return t("{added} words added, {skipped} already there.", { added, skipped })
      }}
      onOpen={() => setList(null)}
      onSubmit={() => importWordsAction({ rows: list && !first ? list.rows : [] })}
    >
      <Field id="word-file" label="Word list (CSV)">
        <Input id="word-file" type="file" accept=".csv,.txt,text/csv" onChange={(e) => read(e.target.files?.[0])} />
      </Field>
      {first ? (
        <FormAlert
          message={
            t("Line {line}: {message}", { line: first.line, message: t(first.message) }) +
            (list!.errors.length > 1 ? ` ${t("({count} more lines to correct)", { count: list!.errors.length - 1 })}` : "")
          }
        />
      ) : (
        list && <p className="text-sm">{t("{count} words ready to add.", { count: list.rows.length })}</p>
      )}
    </ActionDialog>
  )
}
