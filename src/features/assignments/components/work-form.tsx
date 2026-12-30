"use client"

import { ArrowLeftIcon, SaveIcon, SendIcon, TimerIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useState, useTransition } from "react"
import { toast } from "sonner"

import { FormAlert } from "@/components/shared/form-alert"
import { CHOICE, QuestionPlayer } from "@/components/shared/question-player"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { saveWorkAction, submitWorkAction } from "@/features/assignments/actions"
import { FileList } from "@/features/assignments/components/file-list"
import { FileUploader } from "@/features/assignments/components/file-uploader"
import type { QuestionKind } from "@/features/assignments/status"
import { ExamText } from "@/features/exams/components/exam-text"
import { ReadingPane } from "@/features/exams/components/reading-pane"
import { assignmentPath } from "@/config/routes"
import { formatDateTime } from "@/lib/format"
import { UPLOAD_RULES } from "@/lib/uploads"
import { useT } from "@/i18n/client"

type Answer = { choice?: number; text?: string }

type WorkFormProps = {
  title: string
  instructions: string | null
  attachments: React.ComponentProps<typeof FileList>["files"]
  assignmentId: string
  submission: {
    id: string
    attempt: number
    answers: Record<string, Answer>
    response_text: string | null
    deadline_at: string | null
  }
  questions: { id: string; position: number; kind: QuestionKind; prompt: string; options: string[] | null; points: number }[]
  files: { id: string; file_name: string; size_bytes: number; url: string | null }[]
  requiresFile: boolean
}

export function WorkForm({ title, instructions, attachments, assignmentId, submission, questions, files, requiresFile }: WorkFormProps) {
  const t = useT()
  const router = useRouter()
  const [answers, setAnswers] = useState<Record<string, Answer>>(submission.answers)
  const [responseText, setResponseText] = useState(submission.response_text ?? "")
  const [index, setIndex] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const timeLeft = useTimeLeft(submission.deadline_at)
  const timeUp = timeLeft !== null && timeLeft <= 0

  const save = () =>
    saveWorkAction({
      submissionId: submission.id,
      // Empty text answers are left out.
      answers: Object.fromEntries(Object.entries(answers).filter(([, a]) => a.choice !== undefined || (a.text ?? "").trim() !== "")),
      responseText,
    })

  function saveDraft() {
    setError(null)
    startTransition(async () => {
      const result = await save()
      if (result.ok) toast.success(t("Your work is saved. You can come back and finish it later."))
      else setError(result.error.message)
    })
  }

  function handIn() {
    setError(null)
    startTransition(async () => {
      if (!timeUp) {
        const saved = await save()
        if (!saved.ok) {
          setError(saved.error.message)
          return
        }
      }
      const result = await submitWorkAction({ submissionId: submission.id })
      if (!result.ok) {
        setError(result.error.message)
        return
      }
      router.push(`${assignmentPath(assignmentId)}?submitted=${submission.id}`)
    })
  }

  /** Saves in passing, when the student moves on or leaves; a failure is shown. */
  async function saveQuietly() {
    if (timeUp || isPending) return
    const result = await save()
    setError(result.ok ? null : result.error.message)
  }

  const isDone = (q: (typeof questions)[number]) => answers[q.id]?.choice !== undefined || (answers[q.id]?.text ?? "").trim() !== ""
  const open = questions.flatMap((q, i) => (isDone(q) ? [] : [i + 1]))

  const submit = (large: boolean) => (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" disabled={isPending} className={large ? "h-12 text-base" : undefined}>
          <SendIcon aria-hidden /> {t("Submit")}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("Hand in your work?")}</AlertDialogTitle>
          <AlertDialogDescription>
            {questions.length > 0 && t("You have answered {answered} of {length} questions. ", { answered: questions.length - open.length, length: questions.length })}
            {questions.length > 0 && open.length > 0 && `${t("Not answered yet: {list}.", { list: open.slice(0, 20).join(", ") + (open.length > 20 ? "…" : "") })} `}
            {t("After submitting you cannot change your work unless your teacher allows a resubmission.")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("Keep working")}</AlertDialogCancel>
          <AlertDialogAction onClick={handIn}>{t("Submit")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )

  const timer = submission.deadline_at && (
    <p className="flex items-center gap-2 text-sm" aria-live="polite">
      <TimerIcon className="size-4 shrink-0" aria-hidden />
      {timeUp
        ? t("Time is up. Your saved answers can still be handed in.")
        : t("Hand in by {dateTime} ({Math} min left).", { dateTime: formatDateTime(submission.deadline_at), Math: Math.ceil((timeLeft ?? 0) / 60000) })}
    </p>
  )

  // The student's own text and files: the whole work, or the last step after the questions.
  const ownWork = (
    <>
      <div className="grid gap-2">
        <Label htmlFor="response-text">{questions.length > 0 ? t("Anything else for your teacher (optional)") : t("Your answer")}</Label>
        <Textarea
          id="response-text"
          rows={questions.length > 0 ? 3 : 8}
          value={responseText}
          maxLength={20000}
          disabled={timeUp}
          onChange={(e) => setResponseText(e.target.value)}
        />
      </div>

      <div className="grid gap-2">
        <span className="text-sm font-medium">{t("Files")}{requiresFile && t(" (required)")}</span>
        <FileList files={files} removable="submission" empty={requiresFile ? t("Upload at least one file.") : t("No files yet.")} />
        <FileUploader
          target={{ kind: "submission", submissionId: submission.id }}
          remaining={UPLOAD_RULES.maxFilesPerSubmission - files.length}
        />
      </div>
    </>
  )
  const draft = (
    <Button type="button" variant="outline" onClick={saveDraft} disabled={isPending || timeUp}>
      <SaveIcon aria-hidden /> {t("Save draft")}
    </Button>
  )

  if (questions.length === 0) {
    return (
      <div className="grid gap-4">
        {timer}
        {ownWork}
        <FormAlert message={error} />
        <div className="flex flex-wrap items-center gap-2">
          {draft}
          {submit(false)}
          <span className="text-muted-foreground text-sm">{t("Attempt {attempt}", { attempt: submission.attempt })}</span>
        </div>
      </div>
    )
  }

  const q = questions[index]
  const answer = q && answers[q.id]
  const setText = (text: string) => setAnswers((c) => ({ ...c, [q.id]: { text } }))
  return (
    <QuestionPlayer
      title={title}
      steps={[
        ...questions.map((item, i) => ({ label: String(i + 1), name: t("Question {value}", { value: i + 1 }), done: isDone(item) })),
        { label: "✓", name: t("Files and handing in"), done: false, extra: true },
      ]}
      index={index}
      onIndex={(next) => {
        setIndex(next)
        void saveQuietly()
      }}
      source={
        instructions || attachments.length > 0 ? (
          <ReadingPane section={{ title: t("Instructions"), instructions: null, passage: instructions, audioUrl: null, imageUrl: null }}>
            {attachments.length > 0 && <FileList files={attachments} />}
          </ReadingPane>
        ) : undefined
      }
      status={isPending ? <span className="text-muted-foreground text-xs">{t("Saving…")}</span> : null}
      notice={timer && <div className="shrink-0 border-b px-4 py-2 md:px-6">{timer}</div>}
      exit={
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t("Save and go back")}
          onClick={async () => {
            await saveQuietly()
            router.push(assignmentPath(assignmentId))
          }}
        >
          <ArrowLeftIcon aria-hidden />
        </Button>
      }
      submit={(place) => (place === "end" ? submit(true) : null)}
    >
      {q ? (
        <div key={q.id} className="grid gap-3">
          <div className="flex justify-between gap-2">
            <p id={`q-${q.id}`} className="font-medium whitespace-pre-wrap">
              {index + 1}. <ExamText>{q.prompt}</ExamText>
            </p>
            <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
              {t("{number} pt{value}", { number: Number(q.points), value: Number(q.points) === 1 ? "" : "s" })}
            </span>
          </div>
          {q.kind === "multiple_choice" ? (
            <div role="radiogroup" aria-labelledby={`q-${q.id}`} className="grid gap-2">
              {(q.options ?? []).map((option, i) => (
                <label key={i} className={CHOICE}>
                  <input
                    type="radio"
                    name={`q-${q.id}`}
                    className="accent-primary mt-0.5 size-5 shrink-0"
                    checked={answer?.choice === i}
                    disabled={timeUp}
                    onChange={() => setAnswers((c) => ({ ...c, [q.id]: { choice: i } }))}
                  />
                  <span className="min-w-0">
                    <span className="font-medium">{String.fromCharCode(65 + i)}.</span> <ExamText>{option}</ExamText>
                  </span>
                </label>
              ))}
            </div>
          ) : q.kind === "short_answer" ? (
            <Input className="h-12 md:text-base" autoComplete="off" spellCheck={false} aria-labelledby={`q-${q.id}`} value={answer?.text ?? ""} maxLength={5000} disabled={timeUp} onChange={(e) => setText(e.target.value)} />
          ) : (
            <Textarea className="min-h-48 md:text-base" spellCheck={false} aria-labelledby={`q-${q.id}`} rows={8} value={answer?.text ?? ""} maxLength={5000} disabled={timeUp} onChange={(e) => setText(e.target.value)} />
          )}
        </div>
      ) : (
        <>
          <h2 className="font-semibold">{t("Files and handing in")}</h2>
          {ownWork}
          <div>{draft}</div>
        </>
      )}
      <FormAlert message={error} />
      <p className="text-muted-foreground text-xs">{t("Attempt {attempt}", { attempt: submission.attempt })} · {t("Answers are saved when you move to another question.")}</p>
    </QuestionPlayer>
  )
}

/** Milliseconds until `deadline`, updated every 15 s; null without a deadline. */
function useTimeLeft(deadline: string | null) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!deadline) return
    const timer = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [deadline])
  return deadline ? new Date(deadline).getTime() - now : null
}
