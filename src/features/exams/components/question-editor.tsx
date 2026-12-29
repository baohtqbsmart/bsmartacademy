"use client"

import { ImagePlusIcon, PencilIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { ExamText } from "@/features/exams/components/exam-text"
import { AREA_CODES, AREA_LABELS, EXAM_TYPES, gapCount, problemOf, splitAlternatives, type ExamQuestion, type ExamType, type Problem } from "@/features/exams/exam"
import type { ExamImage } from "@/features/exams/rich"
import { QUESTION_TYPE_LABELS } from "@/features/tests/questions"
import { useT } from "@/i18n/client"

export const FIELD = "border-input bg-background h-9 w-full rounded-md border px-2 text-sm"

const PROBLEMS: Record<Problem, string> = {
  no_text: "Type the question.",
  no_answer: "Give the right answer.",
  few_options: "Fill in at least two options.",
  no_gap: "Mark each gap with ___.",
}

/** One question found in the file: the answer is one click; the text opens for editing. */
export function QuestionEditor({
  question: q,
  position,
  image,
  onChange,
  onRemove,
  onImage,
}: {
  question: ExamQuestion
  position: number
  image: ExamImage | null
  onChange: (q: ExamQuestion) => void
  onRemove: () => void
  onImage: (image: ExamImage) => void
}) {
  const t = useT()
  const [editing, setEditing] = useState(false)
  const problem = problemOf(q)
  const set = (change: Partial<ExamQuestion>) => onChange({ ...q, ...change })

  const imageUrl = useMemo(() => (image ? URL.createObjectURL(new Blob([new Uint8Array(image.bytes)], { type: image.type })) : null), [image])
  useEffect(() => () => void (imageUrl && URL.revokeObjectURL(imageUrl)), [imageUrl])

  function changeType(type: ExamType) {
    set({
      type,
      correct: type === "multiple_choice" ? q.correct.slice(0, 1) : q.correct,
      options: type.startsWith("multiple") && q.options.length < 2 ? ["", ""] : q.options,
      values: type === "true_false" ? (q.statements.length >= 2 ? q.statements.map((_, i) => q.values[i] ?? null) : [q.values[0] ?? null]) : q.values,
      sourceText: (type === "sentence_transformation" || type === "error_correction") && !q.sourceText ? q.prompt : q.sourceText,
    })
  }

  return (
    <div className={`grid gap-3 rounded-lg border p-3 text-sm ${problem ? "border-[#fab219] bg-[#fab219]/10" : ""}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{t("Question {value}", { value: position })}</span>
        <Badge variant="outline">{t(QUESTION_TYPE_LABELS[q.type])}</Badge>
        {problem && <span className="font-medium text-[#8a5a00] dark:text-[#fab219]">{t(PROBLEMS[problem])}</span>}
        <span className="ml-auto flex gap-1">
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(!editing)} aria-expanded={editing}>
            <PencilIcon aria-hidden /> {editing ? t("Done") : t("Edit")}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onRemove} aria-label={t("Remove question {value}", { value: position })}>
            <Trash2Icon aria-hidden />
          </Button>
        </span>
      </div>

      {editing ? (
        <Textarea aria-label={t("Question text")} rows={Math.min(8, q.prompt.split("\n").length + 1)} maxLength={10000} value={q.prompt} onChange={(e) => set({ prompt: e.target.value })} />
      ) : (
        <p className="whitespace-pre-wrap">
          <ExamText>{q.prompt}</ExamText>
        </p>
      )}
      {(q.type === "sentence_transformation" || q.type === "error_correction") &&
        (editing ? (
          <Input aria-label={t("Sentence to work on")} value={q.sourceText} maxLength={5000} onChange={(e) => set({ sourceText: e.target.value })} />
        ) : (
          <p className="bg-muted/50 rounded-md px-3 py-2 italic">
            <ExamText>{q.sourceText}</ExamText>
          </p>
        ))}
      {imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl} alt="" className="max-h-60 rounded-md border" />
      )}

      <Answer q={q} set={set} editing={editing} />

      {editing && (
        <div className="grid gap-3 border-t pt-3 sm:grid-cols-3">
          <label className="grid gap-1">
            <span className="text-muted-foreground text-xs">{t("Kind of question")}</span>
            <select className={FIELD} value={q.type} onChange={(e) => changeType(e.target.value as ExamType)}>
              {EXAM_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(QUESTION_TYPE_LABELS[type])}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            <span className="text-muted-foreground text-xs">{t("What it tests (or type a topic)")}</span>
            <Input
              list={`areas-${q.id}`}
              maxLength={80}
              value={q.area ? (q.area in AREA_LABELS ? t(AREA_LABELS[q.area as keyof typeof AREA_LABELS]) : q.area) : ""}
              onChange={(e) => {
                const typed = e.target.value
                set({ area: AREA_CODES.find((c) => t(AREA_LABELS[c]) === typed) ?? (typed.trim() ? typed : null) })
              }}
            />
            <datalist id={`areas-${q.id}`}>
              {AREA_CODES.map((c) => (
                <option key={c} value={t(AREA_LABELS[c])} />
              ))}
            </datalist>
          </label>
          <PointsField value={q.points} onChange={(points) => set({ points })} />
          <label className="grid gap-1 sm:col-span-3">
            <span className="text-muted-foreground text-xs">{t("Explanation shown after the test")}</span>
            <Textarea rows={2} maxLength={5000} value={q.explanation} onChange={(e) => set({ explanation: e.target.value })} />
          </label>
          <span className="flex flex-wrap gap-2 sm:col-span-3">
            <label className="hover:bg-muted/50 flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5">
              <ImagePlusIcon className="size-4" aria-hidden /> {image ? t("Change the picture") : t("Add a picture")}
              <input
                type="file"
                accept=".png,.jpg,.jpeg"
                className="sr-only"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ""
                  if (!file) return
                  if ((file.type !== "image/png" && file.type !== "image/jpeg") || file.size > 5 * 1024 * 1024) return void toast.error(t("Choose a PNG or JPEG picture of at most 5 MB."))
                  onImage({ bytes: new Uint8Array(await file.arrayBuffer()), type: file.type })
                }}
              />
            </label>
            {q.image !== null && (
              <Button type="button" size="sm" variant="ghost" onClick={() => set({ image: null })}>
                <XIcon aria-hidden /> {t("Remove the picture")}
              </Button>
            )}
          </span>
        </div>
      )}
    </div>
  )
}

/** Keeps what is being typed ("0," on the way to "0,25") and reports only real numbers. */
function PointsField({ value, onChange }: { value: number; onChange: (points: number) => void }) {
  const t = useT()
  const [text, setText] = useState(String(value))
  const [last, setLast] = useState(value)
  if (value !== last) {
    setLast(value)
    if (Number(text.replace(",", ".")) !== value) setText(String(value))
  }
  return (
    <label className="grid gap-1">
      <span className="text-muted-foreground text-xs">{t("Points")}</span>
      <Input
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          const points = Number(e.target.value.replace(",", "."))
          if (points > 0 && points <= 100) onChange(Math.round(points * 100) / 100)
        }}
        onBlur={() => setText(String(value))}
      />
    </label>
  )
}

function Answer({ q, set, editing }: { q: ExamQuestion; set: (change: Partial<ExamQuestion>) => void; editing: boolean }) {
  const t = useT()
  switch (q.type) {
    case "multiple_choice":
    case "multiple_response": {
      const multi = q.type === "multiple_response"
      return (
        <div role={multi ? "group" : "radiogroup"} aria-label={t("Right answer")} className="grid gap-1">
          {q.options.map((option, i) => {
            const right = q.correct.includes(i)
            return (
              <div key={i} className="flex items-center gap-2">
                <label className={`flex min-w-0 items-center gap-2 rounded-md px-2 py-1 ${editing ? "" : "hover:bg-muted flex-1 cursor-pointer"} ${right ? "bg-[#0ca30c]/10 font-medium" : ""}`}>
                  <input
                    type={multi ? "checkbox" : "radio"}
                    name={`answer-${q.id}`}
                    className="accent-primary size-4 shrink-0"
                    checked={right}
                    onChange={(e) => set({ correct: multi ? (e.target.checked ? [...q.correct, i].sort() : q.correct.filter((c) => c !== i)) : [i] })}
                  />
                  <span>
                    {String.fromCharCode(65 + i)}. {!editing && <ExamText>{option}</ExamText>}
                  </span>
                </label>
                {editing && (
                  <>
                    <Input aria-label={t("Option {letter}", { letter: String.fromCharCode(65 + i) })} maxLength={500} value={option} onChange={(e) => set({ options: q.options.map((o, j) => (j === i ? e.target.value : o)) })} />
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={q.options.length <= 2}
                      aria-label={t("Remove option {letter}", { letter: String.fromCharCode(65 + i) })}
                      onClick={() => set({ options: q.options.filter((_, j) => j !== i), correct: q.correct.filter((c) => c !== i).map((c) => (c > i ? c - 1 : c)) })}
                    >
                      <XIcon aria-hidden />
                    </Button>
                  </>
                )}
              </div>
            )
          })}
          {editing && q.options.length < 8 && (
            <Button type="button" size="sm" variant="ghost" className="w-fit" onClick={() => set({ options: [...q.options, ""] })}>
              <PlusIcon aria-hidden /> {t("Add an option")}
            </Button>
          )}
        </div>
      )
    }
    case "true_false": {
      const statements = q.statements.length >= 2 ? q.statements : [null]
      return (
        <ul className="grid gap-2">
          {statements.map((statement, i) => (
            <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {statement !== null && (
                <span className="min-w-0 flex-1 basis-60">
                  {editing ? (
                    <Input aria-label={t("Statement {letter}", { letter: String.fromCharCode(97 + i) })} value={statement} maxLength={2000} onChange={(e) => set({ statements: q.statements.map((s, j) => (j === i ? e.target.value : s)) })} />
                  ) : (
                    <>
                      {String.fromCharCode(97 + i)}) <ExamText>{statement}</ExamText>
                    </>
                  )}
                </span>
              )}
              <span role="radiogroup" aria-label={t("Right answer")} className="flex gap-4">
                {[true, false].map((value) => (
                  <label key={String(value)} className="flex cursor-pointer items-center gap-2">
                    <input
                      type="radio"
                      name={`answer-${q.id}-${i}`}
                      className="accent-primary size-4"
                      checked={q.values[i] === value}
                      onChange={() => set({ values: statements.map((_, j) => (j === i ? value : q.values[j] ?? null)) })}
                    />
                    {value ? t("True") : t("False")}
                  </label>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )
    }
    case "essay":
      return (
        <div className="flex flex-wrap gap-3">
          {(["minWords", "maxWords"] as const).map((field) => (
            <label key={field} className="flex items-center gap-2">
              {field === "minWords" ? t("Words: at least") : t("at most")}
              <Input
                className="w-20"
                inputMode="numeric"
                value={q[field] ?? ""}
                onChange={(e) => {
                  const n = Number(e.target.value)
                  if (e.target.value === "" || (Number.isInteger(n) && n > 0 && n <= 2000)) set({ [field]: e.target.value === "" ? null : n })
                }}
              />
            </label>
          ))}
        </div>
      )
    default: {
      const rows = q.type === "fill_blank" ? Math.max(1, gapCount(q.prompt)) : 1
      return (
        <div className="grid gap-2">
          {Array.from({ length: rows }, (_, i) => (
            <AcceptedField
              key={i}
              label={rows > 1 ? t("Right answer for gap {n}", { n: i + 1 }) : t("Right answer")}
              value={q.accepted[i] ?? []}
              onChange={(answers) => set({ accepted: Array.from({ length: rows }, (_, j) => (j === i ? answers : q.accepted[j] ?? [])) })}
            />
          ))}
          <p className="text-muted-foreground text-xs">{t("Several right answers: put “ / ” between them. Any other answer is marked wrong at once.")}</p>
        </div>
      )
    }
  }
}

function AcceptedField({ label, value, onChange }: { label: string; value: string[]; onChange: (answers: string[]) => void }) {
  const [text, setText] = useState(value.join(" / "))
  return (
    <label className="grid gap-1 sm:flex sm:items-center sm:gap-2">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <Input
        value={text}
        maxLength={2000}
        onChange={(e) => {
          setText(e.target.value)
          onChange(splitAlternatives(e.target.value))
        }}
      />
    </label>
  )
}
