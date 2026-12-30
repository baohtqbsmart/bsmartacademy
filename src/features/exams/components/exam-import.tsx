"use client"

import { CircleCheckIcon, FileUpIcon, Loader2Icon, MusicIcon, TriangleAlertIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useMemo, useState, useTransition } from "react"
import { toast } from "sonner"

import { FormAlert } from "@/components/shared/form-alert"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { testPath } from "@/config/routes"
import { createExamAction, setExamMediaAction } from "@/features/exams/actions"
import { MarkupTextarea } from "@/features/exams/components/markup-textarea"
import { FIELD, QuestionEditor } from "@/features/exams/components/question-editor"
import {
  problemOf,
  SCHEME_LABELS,
  SCHEME_LEVELS,
  SCHEMES,
  toDatabase,
  withPoints,
  type ExamDraft,
  type ExamQuestion,
  type ExamScheme,
  type ExamSection,
} from "@/features/exams/exam"
import { parseExam } from "@/features/exams/parse"
import type { ExamImage, FileNote } from "@/features/exams/rich"
import { CEFR_LABELS, type CefrLevel } from "@/features/tests/questions"
import { useT } from "@/i18n/client"
import { BUCKETS } from "@/lib/storage"
import { createClient } from "@/lib/supabase/client"
import { checkFile, fileExtension, UPLOAD_RULES } from "@/lib/uploads"

type ClassOption = { id: string; name: string }
type Media = { target: "section_audio" | "section_image" | "question_image"; targetId: string; name: string; type: string; body: Blob }

const NOTES: Record<FileNote, string> = {
  unreadable_images: "Some pictures or old-style equations (MathType) in the file cannot be read. Look for questions with missing parts and type them in.",
  pdf_images: "Pictures inside a PDF are not taken over. Use the Word file if questions need them, or add the picture to the question.",
  pdf_underline: "A PDF does not tell which letters are underlined. For pronunciation questions, use the Word file or put <u> and </u> around the letters.",
  pdf_reading: "A PDF does not tell which words are underlined, and paragraphs are worked out from the page. Check the reading texts, or use the Word file.",
}

export function ExamImport({ classes, defaultClassId, aiMarking }: { classes: ClassOption[]; defaultClassId: string; aiMarking: boolean }) {
  const t = useT()
  const router = useRouter()
  const [classId, setClassId] = useState(defaultClassId)
  const [scheme, setScheme] = useState<ExamScheme>("moet")
  const [level, setLevel] = useState<CefrLevel>("b1")
  const [title, setTitle] = useState("")
  const [minutes, setMinutes] = useState("")
  const [total, setTotal] = useState("10")
  const [draft, setDraft] = useState<ExamDraft | null>(null)
  const [images, setImages] = useState<(ExamImage | null)[]>([])
  const [notes, setNotes] = useState<FileNote[]>([])
  const [recordings, setRecordings] = useState<Record<string, File>>({})
  const [fileName, setFileName] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const [saving, startSaving] = useTransition()

  const className = classes.find((c) => c.id === classId)?.name ?? ""
  const isMaths = (name: string) => /toán|math/iu.test(name)

  async function openFile(file: File) {
    setError(null)
    const extension = fileExtension(file.name)
    if (extension === "doc") return setError(t("This is an old Word file (.doc). Open it in Word, choose Save As and pick .docx."))
    if (extension !== "docx" && extension !== "pdf") return setError(t("Choose a Word (.docx) or PDF file."))
    const check = checkFile(file)
    if (!check.ok) return setError(t(check.message))
    setReading(true)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      // Loaded only when needed: the readers are large.
      const read = extension === "docx" ? (await import("@/features/exams/docx")).readDocx(bytes) : await (await import("@/features/exams/pdf")).readPdf(bytes)
      const parsed = parseExam(read.blocks)
      if (parsed.sections.length === 0) {
        setError(t("No questions were found. Questions should start with “Câu 1”, “Question 1” or “1.”, with options A, B, C, D."))
        return
      }
      setDraft(withPoints(parsed, scheme, level, isMaths(className)))
      setImages(read.images)
      setNotes(read.notes.filter((n) => n !== "pdf_reading" || parsed.sections.some((s) => s.passage)).filter((n) => n !== "pdf_underline" || parsed.sections.some((s) => s.questions.some((q) => q.area === "pronunciation"))))
      setRecordings({})
      setFileName(file.name)
      setTitle(parsed.title.slice(0, 200) || file.name.replace(/\.[^.]+$/, "").slice(0, 200))
      setMinutes(parsed.minutes ? String(parsed.minutes) : "")
    } catch (e) {
      console.error("[exam import]", e)
      const scanned = extension === "pdf" && (await import("@/features/exams/pdf")).ScannedPdfError
      setError(
        scanned && e instanceof scanned
          ? t("This PDF only holds pictures of the pages, so its text cannot be read. Please use the Word file.")
          : t("This file could not be read. Open it, save it again as .docx and try once more.")
      )
    } finally {
      setReading(false)
    }
  }

  function changeScheme(next: ExamScheme) {
    const nextLevel = SCHEME_LEVELS[next].includes(level) ? level : SCHEME_LEVELS[next][0]
    setScheme(next)
    setLevel(nextLevel)
    setTotal(next === "moet" ? "10" : "100")
    setDraft((d) => d && withPoints(d, next, nextLevel, isMaths(className)))
  }

  const updateSection = (id: string, change: Partial<ExamSection>) => setDraft((d) => d && { ...d, sections: d.sections.map((s) => (s.id === id ? { ...s, ...change } : s)) })
  const updateQuestion = (sectionId: string, question: ExamQuestion) =>
    setDraft((d) => d && { ...d, sections: d.sections.map((s) => (s.id === sectionId ? { ...s, questions: s.questions.map((q) => (q.id === question.id ? question : q)) } : s)) })
  const removeQuestion = (sectionId: string, id: string) =>
    setDraft((d) => d && { ...d, sections: d.sections.map((s) => (s.id === sectionId ? { ...s, questions: s.questions.filter((q) => q.id !== id) } : s)).filter((s) => s.questions.length > 0) })

  const all = useMemo(() => draft?.sections.flatMap((s) => s.questions) ?? [], [draft])
  const incomplete = all.filter((q) => problemOf(q) !== null)
  const essays = all.filter((q) => q.type === "essay").length
  const silent = draft?.sections.filter((s) => s.needsAudio && !recordings[s.id]) ?? []
  const points = Math.round(all.reduce((sum, q) => sum + q.points, 0) * 100) / 100
  const order = new Map(all.map((q, i) => [q.id, i + 1]))

  function save() {
    if (!draft) return
    setError(null)
    if (!classId) return setError(t("Choose a class."))
    if (incomplete.length > 0) return setError(t("{count} questions are not complete yet. They are marked in yellow.", { count: incomplete.length }))
    const time = minutes.trim() === "" ? null : Number(minutes)
    const score = Number(total.replace(",", "."))
    if (time !== null && !(Number.isInteger(time) && time >= 1 && time <= 600)) return setError(t("Time limit must be a whole number between 1 and 600."))
    if (!(score > 0 && score <= 1000)) return setError(t("Total score must be between 0 and 1000."))

    startSaving(async () => {
      const result = await createExamAction({
        classId,
        title,
        scheme,
        level,
        timeLimitMinutes: time,
        totalScore: score,
        sections: draft.sections.map((s) => ({
          title: s.title,
          instructions: s.instructions,
          passage: s.passage,
          questions: s.questions.map((q) => ({ ...toDatabase(q, scheme), explanation: q.explanation, points: q.points, area: q.area })),
        })),
      })
      if (!result.ok) return setError(result.error.fieldErrors ? `${result.error.message} ${Object.values(result.error.fieldErrors).flat()[0] ?? ""}` : result.error.message)

      // The test exists now: add its recordings and pictures.
      const { test_id: testId, section_ids: sectionIds, question_ids: questionIds } = result.data
      const media: Media[] = []
      const picture = (index: number | null, target: Media["target"], targetId: string) => {
        const image = index === null ? null : images[index]
        if (image) media.push({ target, targetId, name: `image.${image.type === "image/png" ? "png" : "jpg"}`, type: image.type, body: new Blob([new Uint8Array(image.bytes)], { type: image.type }) })
      }
      draft.sections.forEach((s, i) => {
        const file = recordings[s.id]
        const check = file && checkFile(file)
        if (file && check?.ok) media.push({ target: "section_audio", targetId: sectionIds[i], name: file.name, type: check.mimeType, body: file })
        picture(s.image, "section_image", sectionIds[i])
      })
      all.forEach((q, i) => picture(q.image, "question_image", questionIds[i]))

      const storage = createClient().storage.from(BUCKETS.assignmentFiles)
      let failed = 0
      for (const m of media) {
        const objectPath = `tests/${testId}/${crypto.randomUUID()}.${fileExtension(m.name)}`
        const { error: uploadError } = await storage.upload(objectPath, m.body, { contentType: m.type, upsert: false })
        const saved = uploadError ? null : await setExamMediaAction({ testId, target: m.target, targetId: m.targetId, objectPath, fileName: m.name })
        if (!saved?.ok) failed++
      }
      if (failed > 0) toast.error(t("{failed} recordings or pictures could not be added. Add them on the test's page.", { failed }))
      else toast.success(t("Saved as a draft. Check it once more, then publish it."))
      router.push(testPath(testId))
    })
  }

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{t("1. Class and marking scheme")}</CardTitle>
          <CardDescription>{t("The scheme decides the points of each question and how writing is marked. You can change it until you save.")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <div className="grid gap-2">
            <Label htmlFor="exam-class">{t("Class")}</Label>
            <select id="exam-class" className={FIELD} value={classId} onChange={(e) => { setClassId(e.target.value); const name = classes.find((c) => c.id === e.target.value)?.name ?? ""; if (isMaths(name) !== isMaths(className)) setDraft((d) => d && withPoints(d, scheme, level, isMaths(name))) }}>
              <option value="">{t("Choose a class")}</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="exam-scheme">{t("Marking scheme")}</Label>
            <select id="exam-scheme" className={FIELD} value={scheme} onChange={(e) => changeScheme(e.target.value as ExamScheme)}>
              {SCHEMES.map((s) => (
                <option key={s} value={s}>
                  {t(SCHEME_LABELS[s])}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="exam-level">{t("Level (for writing)")}</Label>
            <select
              id="exam-level"
              className={FIELD}
              value={level}
              onChange={(e) => {
                const next = e.target.value as CefrLevel
                setLevel(next)
                setDraft((d) => d && withPoints(d, scheme, next, isMaths(className)))
              }}
            >
              {SCHEME_LEVELS[scheme].map((l) => (
                <option key={l} value={l}>
                  {CEFR_LABELS[l]}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("2. Exercise file")}</CardTitle>
          <CardDescription>{t("Word (.docx) works best: underlined letters, pictures and marked answers are kept. The answer key can stand at the end of the file.")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <label
            className="hover:bg-muted/50 focus-within:ring-ring flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed p-8 text-center focus-within:ring-2"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              const file = e.dataTransfer.files[0]
              if (file && !reading) void openFile(file)
            }}
          >
            {reading ? <Loader2Icon className="size-8 animate-spin" aria-hidden /> : <FileUpIcon className="text-primary size-8" aria-hidden />}
            <span className="font-medium">{reading ? t("Reading the file…") : fileName ? t("{fileName} · choose another file", { fileName }) : t("Choose a file or drop it here")}</span>
            <span className="text-muted-foreground text-sm">{t("Word (.docx) or PDF, up to {value} MB", { value: UPLOAD_RULES.maxBytes / 1024 / 1024 })}</span>
            <input
              type="file"
              accept=".docx,.pdf"
              className="sr-only"
              disabled={reading || saving}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void openFile(file)
                e.target.value = ""
              }}
            />
          </label>
          {!draft && <FormAlert message={error} />}
        </CardContent>
      </Card>

      {draft && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{t("3. Check the questions")}</CardTitle>
              <CardDescription>
                {t("Found {count} questions in {parts} parts, {points} points in total, scaled to the score below.", { count: all.length, parts: draft.sections.length, points })}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-4">
                <div className="grid gap-2 sm:col-span-2">
                  <Label htmlFor="exam-title">{t("Title")}</Label>
                  <Input id="exam-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="exam-minutes">{t("Time limit (minutes)")}</Label>
                  <Input id="exam-minutes" inputMode="numeric" value={minutes} placeholder={t("None")} onChange={(e) => setMinutes(e.target.value)} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="exam-total">{t("Total score")}</Label>
                  <Input id="exam-total" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} />
                </div>
              </div>
              {incomplete.length > 0 ? (
                <Alert className="border-[#fab219]/60 bg-[#fab219]/10">
                  <TriangleAlertIcon />
                  <AlertTitle>{t("{count} questions still need you", { count: incomplete.length })}</AlertTitle>
                  <AlertDescription>
                    <span>{t("Usually the answer was not found in the file: click the right option or type the answer.")}</span>
                    <span className="flex flex-wrap gap-1">
                      {incomplete.map((q) => (
                        <a key={q.id} href={`#${q.id}`} className="rounded border bg-background px-2 py-0.5 tabular-nums hover:underline">
                          {t("Question {value}", { value: order.get(q.id) ?? "" })}
                        </a>
                      ))}
                    </span>
                  </AlertDescription>
                </Alert>
              ) : (
                <Alert>
                  <CircleCheckIcon />
                  <AlertTitle>{t("Every question has its answer")}</AlertTitle>
                  <AlertDescription>{t("Still look them over: the computer only follows the file.")}</AlertDescription>
                </Alert>
              )}
              {notes.map((n) => (
                <p key={n} className="text-muted-foreground flex gap-2 text-sm">
                  <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden /> {t(NOTES[n])}
                </p>
              ))}
              {silent.length > 0 && <p className="text-sm">{t("Listening parts need a recording: add it below, or later on the test's page.")}</p>}
              {essays > 0 && (
                <p className="text-muted-foreground text-sm">
                  {aiMarking ? t("Writing is marked by AI as soon as a student hands in; you can change any mark.") : t("AI marking is not switched on yet, so writing waits for you to mark it.")}
                </p>
              )}
            </CardContent>
          </Card>

          {draft.sections.map((section, index) => (
            <Card key={section.id}>
              <CardHeader>
                <CardTitle>{section.title || t("Part {n}", { n: index + 1 })}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4">
                <details className="rounded-md border px-3 py-2">
                  <summary className="cursor-pointer text-sm">{section.passage ? t("Instructions and reading text") : t("Instructions")}</summary>
                  <div className="grid gap-3 py-3">
                    <Input aria-label={t("Title of the part")} value={section.title} maxLength={300} onChange={(e) => updateSection(section.id, { title: e.target.value })} />
                    <Textarea aria-label={t("Instructions")} rows={2} maxLength={5000} value={section.instructions} onChange={(e) => updateSection(section.id, { instructions: e.target.value })} />
                    <MarkupTextarea aria-label={t("Reading text")} placeholder={t("Reading text")} rows={section.passage ? 8 : 2} maxLength={30000} value={section.passage} onChange={(e) => updateSection(section.id, { passage: e.target.value })} />
                  </div>
                </details>
                {(section.needsAudio || recordings[section.id]) && (
                  <label className="hover:bg-muted/50 flex w-fit cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
                    <MusicIcon className="size-4" aria-hidden />
                    {recordings[section.id]?.name ?? t("Choose the recording (MP3, M4A, WAV)")}
                    <input
                      type="file"
                      accept=".mp3,.m4a,.wav,.webm"
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0]
                        if (!file) return
                        const check = checkFile(file)
                        if (!check.ok) return void toast.error(t(check.message))
                        if (!check.mimeType.startsWith("audio/")) return void toast.error(t("Please upload an audio recording."))
                        setRecordings((r) => ({ ...r, [section.id]: file }))
                      }}
                    />
                  </label>
                )}
                <ol className="grid gap-3">
                  {section.questions.map((q) => (
                    <li key={q.id} id={q.id} className="scroll-mt-20">
                      <QuestionEditor
                        question={q}
                        position={order.get(q.id) ?? 0}
                        image={q.image === null ? null : images[q.image]}
                        onChange={(next) => updateQuestion(section.id, next)}
                        onRemove={() => removeQuestion(section.id, q.id)}
                        onImage={(image) => {
                          setImages((list) => [...list, image])
                          updateQuestion(section.id, { ...q, image: images.length })
                        }}
                      />
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          ))}

          <div className="bg-background/95 sticky bottom-0 z-10 grid gap-2 border-t py-3 backdrop-blur">
            <FormAlert message={error} />
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={save} disabled={saving}>
                {saving && <Loader2Icon className="animate-spin" aria-hidden />} {saving ? t("Saving…") : t("Save as a draft")}
              </Button>
              <span className="text-muted-foreground text-sm">{t("Students see it only after you publish it on the next page.")}</span>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
