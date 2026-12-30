"use client"

import { ArrowLeftIcon, CheckIcon, Loader2Icon, SendIcon, TimerIcon, TriangleAlertIcon } from "lucide-react"
import Link from "next/link"
import { useCallback, useEffect, useRef, useState, useTransition } from "react"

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
import { Textarea } from "@/components/ui/textarea"
import { testPath } from "@/config/routes"
import { FileUploader } from "@/features/assignments/components/file-uploader"
import { ExamText } from "@/features/exams/components/exam-text"
import { ReadingPane } from "@/features/exams/components/reading-pane"
import { SectionView, type SectionData } from "@/features/exams/components/section-view"
import { saveAnswerAction, submitAttemptAction } from "@/features/tests/actions"
import { useLeaveGuard } from "@/features/tests/components/use-leave-guard"
import {
  asContent,
  describeResponse,
  isAnswered,
  optionOrder,
  splitBlanks,
  type QuestionType,
  type Response,
} from "@/features/tests/questions"
import { formatDateTime } from "@/lib/format"
import type { Json } from "@/types/database"
import { useT } from "@/i18n/client"

export type TakeQuestion = {
  id: string
  question_type: QuestionType
  prompt: string
  content: Json
  points: number
  mediaUrl: string | null
  sectionId?: string | null
}

type TakeTestProps = {
  title: string
  instructions?: string | null
  testId: string
  attemptId: string
  attemptNumber: number
  deadline: string | null
  optionOrders: Json
  questions: TakeQuestion[]
  sections?: SectionData[]
  /** Leaving the screen is recorded; the second time the attempt is handed in. */
  leaveGuard: boolean
  initialLeaves: number
  initialResponses: Record<string, Json | null>
}

type SaveState = "idle" | "saving" | "saved" | "error"

export function TakeTest({ title, instructions, testId, attemptId, attemptNumber, deadline, optionOrders, questions, sections = [], leaveGuard, initialLeaves, initialResponses }: TakeTestProps) {
  const t = useT()
  const [responses, setResponses] = useState<Record<string, Response>>(
    () => Object.fromEntries(Object.entries(initialResponses).map(([id, r]) => [id, (r ?? {}) as Response]))
  )
  const [saveState, setSaveState] = useState<Record<string, SaveState>>({})
  const [error, setError] = useState<string | null>(null)
  // Continues at the first question without an answer.
  const [index, setIndex] = useState(() => Math.max(0, questions.findIndex((q) => !isAnswered((initialResponses[q.id] ?? {}) as Response))))
  const [isSubmitting, startSubmit] = useTransition()
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const pending = useRef<Record<string, Response>>({})

  const persist = useCallback(
    async (questionId: string) => {
      const response = pending.current[questionId]
      if (!response) return true
      delete pending.current[questionId]
      setSaveState((s) => ({ ...s, [questionId]: "saving" }))
      const result = await saveAnswerAction({ attemptId, questionId, response })
      setSaveState((s) => ({ ...s, [questionId]: result.ok ? "saved" : "error" }))
      if (!result.ok) {
        // Kept for another try, unless a newer answer is already waiting.
        pending.current[questionId] ??= response
        setError(result.error.message)
      }
      return result.ok
    },
    [attemptId]
  )

  function update(questionId: string, response: Response) {
    setResponses((r) => ({ ...r, [questionId]: response }))
    pending.current[questionId] = response
    clearTimeout(timers.current[questionId])
    timers.current[questionId] = setTimeout(() => void persist(questionId), 700)
  }

  const flush = useCallback(async () => {
    let saved = true
    for (const id of Object.keys(pending.current)) {
      clearTimeout(timers.current[id])
      saved = (await persist(id)) && saved
    }
    return saved
  }, [persist])

  const guard = useLeaveGuard({ enabled: leaveGuard, testId, attemptId, initialLeaves, flush })

  const handIn = useCallback((timeIsUp: boolean) => {
    setError(null)
    startSubmit(async () => {
      const saved = await flush()
      // Never hand in without the student's answers while there is time to try again.
      if (!saved && !timeIsUp) return
      const result = await submitAttemptAction({ attemptId, testId })
      if (result && !result.ok) setError(result.error.message)
    })
  }, [attemptId, testId, flush])

  // Countdown; hands the attempt in when time runs out.
  const timeLeft = useTimeLeft(deadline)
  const handedIn = useRef(false)
  useEffect(() => {
    if (timeLeft !== null && timeLeft <= 0 && !handedIn.current) {
      handedIn.current = true
      handIn(true)
    }
  }, [timeLeft, handIn])

  const sectionById = new Map(sections.map((s) => [s.id, s]))
  const done = questions.map((q) => isAnswered(responses[q.id]))
  const answered = done.filter(Boolean).length
  const open = done.flatMap((d, i) => (d ? [] : [i + 1]))

  const question = questions[index]
  const section = question?.sectionId ? sectionById.get(question.sectionId) : undefined
  const printed = question ? asContent(question.content).number : undefined
  // The numbered gaps of a text belong to this part's questions; what is chosen appears in the text.
  const numbered = section?.passage ? questions.flatMap((q, i) => (q.sectionId === section.id ? [{ q, i, number: asContent(q.content).number ?? i + 1 }] : [])) : []
  const filled = Object.fromEntries(
    numbered.flatMap(({ q, number }) => {
      const answer = q.question_type === "essay" ? null : describeResponse(q.question_type, asContent(q.content), responses[q.id])
      return answer ? [[number, answer]] : []
    })
  )

  const submit = (place: "top" | "end") => (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button disabled={isSubmitting} variant={place === "top" ? "outline" : "default"} className={place === "top" ? "h-10" : "h-12 text-base"}>
          {isSubmitting ? <Loader2Icon className="animate-spin" aria-hidden /> : <SendIcon aria-hidden />} {t("Submit")}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("Hand in your test?")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("You have answered {answered} of {length} questions. After submitting you cannot change your answers.", { answered, length: questions.length })}
            {open.length > 0 && ` ${t("Not answered yet: {list}.", { list: open.slice(0, 20).join(", ") + (open.length > 20 ? "…" : "") })}`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("Keep working")}</AlertDialogCancel>
          <AlertDialogAction onClick={() => handIn(false)}>{t("Submit")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )

  return (
    <>
      <QuestionPlayer
        title={title}
        steps={questions.map((_, i) => ({ label: String(i + 1), name: t("Question {value}", { value: i + 1 }), done: done[i] }))}
        index={index}
        onIndex={setIndex}
        sourceKey={section?.id}
        source={
          section?.passage ? (
            <ReadingPane
              section={section}
              gap={printed ?? index + 1}
              filled={filled}
              onGap={(number) => {
                const target = numbered.find((n) => n.number === number)
                if (target) setIndex(target.i)
              }}
            />
          ) : undefined
        }
        status={
          deadline && (
            <span
              className={`flex shrink-0 items-center gap-1 text-sm font-medium tabular-nums ${timeLeft !== null && timeLeft < 60_000 ? "text-[#b02a2a] dark:text-[#ef7b7b]" : ""}`}
              title={t("· ends {dateTime}", { dateTime: formatDateTime(deadline) })}
            >
              <TimerIcon className="size-4" aria-hidden />
              {timeLeft !== null && timeLeft > 0 ? formatCountdown(timeLeft) : t("Time is up")}
            </span>
          )
        }
        notice={
          leaveGuard &&
          (guard.leaves > 0 || index === 0) && (
            <p className={`flex shrink-0 items-start gap-2 border-b px-4 py-2 text-xs md:px-6 md:text-sm ${guard.leaves > 0 ? "font-medium text-[#b02a2a] dark:text-[#ef7b7b]" : "text-muted-foreground"}`}>
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
              {guard.leaves > 0
                ? t("You have left the test screen once. The next time, the test is locked and handed in.")
                : t("Stay on the test screen: opening another tab or app is recorded, and the second time the test is locked and handed in.")}
            </p>
          )
        }
        submit={submit}
        // With the leave guard on, leaving is not something to do in passing.
        exit={
          leaveGuard ? null : (
            <Button asChild variant="ghost" size="icon">
              <Link href={testPath(testId)} aria-label={t("Leave the test (your answers are kept)")} onClick={() => void flush()}>
                <ArrowLeftIcon aria-hidden />
              </Link>
            </Button>
          )
        }
      >
        {index === 0 && instructions && <p className="text-muted-foreground text-sm whitespace-pre-wrap">{instructions}</p>}
        {/* The key keeps a recording playing from one question of a part to the next. */}
        {section && !section.passage && <SectionView key={section.id} section={section} />}
        {question && (
          <div key={question.id} className="grid gap-3">
            <div className="flex items-start justify-between gap-2">
              <span id={`label-${question.id}`} className="font-semibold">
                {t("Question {value}", { value: index + 1 })}
                {section?.passage && printed !== undefined && printed !== index + 1 && (
                  <span className="text-muted-foreground font-normal"> {t("(number {number} in the text)", { number: printed })}</span>
                )}
              </span>
              <span className="text-muted-foreground flex items-center gap-2 text-xs tabular-nums">
                <SaveIndicator state={saveState[question.id]} />
                {t("{number} pt{value}", { number: Number(question.points), value: Number(question.points) === 1 ? "" : "s" })}
              </span>
            </div>
            <QuestionInput
              // The part's instructions already say it.
              question={section?.instructions?.includes(question.prompt) ? { ...question, prompt: "" } : question}
              order={optionOrder(optionOrders, question.id, (asContent(question.content).options ?? asContent(question.content).right ?? []).length)}
              response={responses[question.id] ?? {}}
              onChange={(r) => update(question.id, r)}
              attemptId={attemptId}
              saved={(initialResponses[question.id] ?? {}) as Response}
            />
          </div>
        )}
        <FormAlert message={error} />
        <p className="text-muted-foreground text-xs">{t("Attempt {attempt}", { attempt: attemptNumber })} · {t("Answers are saved as you go.")}</p>
      </QuestionPlayer>

      <AlertDialog open={guard.warning} onOpenChange={(open) => !open && guard.dismiss()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("You left the test screen")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("This has been recorded and your teacher can see it. If you leave once more, the test is locked and handed in straight away.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction>{t("I understand, continue")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function SaveIndicator({ state }: { state?: SaveState }) {
  const t = useT()
  if (state === "saving") return <Loader2Icon className="size-3 animate-spin" aria-label={t("Saving")} />
  if (state === "saved") return <CheckIcon className="size-3" aria-label={t("Saved")} />
  if (state === "error") return <TriangleAlertIcon className="size-3 text-[#b02a2a] dark:text-[#ef7b7b]" aria-label={t("Not saved")} />
  return null
}

/** One question's answer input (shared with English lesson exercises). */
export function QuestionInput({
  question,
  order,
  response,
  onChange,
  attemptId,
  saved,
}: {
  question: TakeQuestion
  order: number[]
  response: Response
  onChange: (response: Response) => void
  attemptId: string
  /** The server's copy (recordings are saved by the upload, not by this form). */
  saved: Response
}) {
  const t = useT()
  const content = asContent(question.content)
  const type = question.question_type
  const labelledBy = `label-${question.id}`
  const text = question.prompt ? (
    <p className="whitespace-pre-wrap">
      <ExamText>{question.prompt}</ExamText>
    </p>
  ) : null

  const media = question.mediaUrl ? (
    type === "listening" ? (
      <audio controls src={question.mediaUrl} className="w-full max-w-md" />
    ) : (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={question.mediaUrl} alt="" className="max-h-64 rounded-md border" />
    )
  ) : type === "listening" ? (
    <p className="text-muted-foreground text-sm">{t("No audio has been attached to this question.")}</p>
  ) : null

  if (type === "multiple_choice" || type === "multiple_response" || (type === "listening" && content.format === "choice")) {
    const multi = type === "multiple_response"
    const options = content.options ?? []
    return (
      <>
        {text}
        {media}
        <div role={multi ? "group" : "radiogroup"} aria-labelledby={labelledBy} className="grid gap-2">
          {multi && <p className="text-muted-foreground text-xs">{t("Choose all that apply.")}</p>}
          {order.map((i, place) => (
            <label key={i} className={CHOICE}>
              <input
                type={multi ? "checkbox" : "radio"}
                name={`q-${question.id}`}
                className="accent-primary mt-0.5 size-5 shrink-0"
                checked={multi ? (response.choices ?? []).includes(i) : response.choice === i}
                onChange={(e) =>
                  onChange(
                    multi
                      ? { choices: e.target.checked ? [...(response.choices ?? []), i] : (response.choices ?? []).filter((c) => c !== i) }
                      : { choice: i }
                  )
                }
              />
              <span className="min-w-0">
                <span className="font-medium">{String.fromCharCode(65 + place)}.</span> <ExamText>{options[i]}</ExamText>
              </span>
            </label>
          ))}
        </div>
      </>
    )
  }

  switch (type) {
    case "true_false":
      if (content.statements) {
        const statements = content.statements
        const values = statements.map((_, i) => response.values?.[i] ?? null)
        return (
          <>
            {text}
            {media}
            <ul className="grid gap-2">
              {statements.map((statement, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-md border px-3 py-2">
                  <span id={`${labelledBy}-${i}`} className="min-w-0 flex-1 basis-60 whitespace-pre-wrap">
                    {String.fromCharCode(97 + i)}) <ExamText>{statement}</ExamText>
                  </span>
                  <span role="radiogroup" aria-labelledby={`${labelledBy}-${i}`} className="flex gap-2">
                    {[true, false].map((value) => (
                      <label key={String(value)} className={CHOICE}>
                        <input
                          type="radio"
                          name={`q-${question.id}-${i}`}
                          className="accent-primary size-5"
                          checked={values[i] === value}
                          onChange={() => onChange({ values: values.map((v, j) => (j === i ? value : v)) })}
                        />
                        {value ? t("True") : t("False")}
                      </label>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )
      }
      return (
        <>
          {text}
          {media}
          <div role="radiogroup" aria-labelledby={labelledBy} className="grid grid-cols-2 gap-2">
            {[true, false].map((value) => (
              <label key={String(value)} className={CHOICE}>
                <input type="radio" name={`q-${question.id}`} className="accent-primary size-5" checked={response.value === value} onChange={() => onChange({ value })} />
                {value ? t("True") : t("False")}
              </label>
            ))}
          </div>
        </>
      )
    case "matching": {
      const left = content.left ?? []
      const right = content.right ?? []
      const pairs = response.pairs ?? left.map(() => -1)
      return (
        <>
          {text}
          <div className="grid gap-2">
            {left.map((item, i) => (
              <label key={i} className="grid items-center gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr]">
                <span>{item}</span>
                <select
                  className="border-input bg-background h-11 w-full min-w-0 rounded-md border px-2 text-base"
                  value={pairs[i] ?? -1}
                  onChange={(e) => onChange({ pairs: left.map((_, j) => (j === i ? Number(e.target.value) : pairs[j] ?? -1)) })}
                >
                  <option value={-1}>{t("Choose…")}</option>
                  {order.map((r) => (
                    <option key={r} value={r}>
                      {right[r]}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </>
      )
    }
    case "fill_blank": {
      const parts = splitBlanks(question.prompt)
      const blanks = response.blanks ?? parts.slice(1).map(() => "")
      return (
        <>
        {media}
        <p className="leading-[3.25rem]">
          {parts.map((part, i) => (
            <span key={i} className="whitespace-pre-wrap">
              <ExamText>{part}</ExamText>
              {i < parts.length - 1 && (
                <Input
                  className="mx-1 inline-block h-11 w-40 align-baseline md:text-base"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-label={t("Blank {value}", { value: i + 1 })}
                  maxLength={200}
                  value={blanks[i] ?? ""}
                  onChange={(e) => onChange({ blanks: parts.slice(1).map((_, j) => (j === i ? e.target.value : blanks[j] ?? "")) })}
                />
              )}
            </span>
          ))}
        </p>
        </>
      )
    }
    case "speaking":
      return (
        <>
          {text}
          {content.max_seconds && <p className="text-muted-foreground text-xs">{t("Up to {max_seconds} seconds.", { max_seconds: content.max_seconds })}</p>}
          {saved.file ? <p className="text-sm">{t("Uploaded: {name}", { name: saved.file.name })}</p> : <p className="text-muted-foreground text-sm">{t("No recording yet.")}</p>}
          <FileUploader
            target={{ kind: "spoken", attemptId, questionId: question.id }}
            remaining={1}
            label={saved.file ? t("Replace recording") : t("Upload recording")}
            accept=".mp3,.m4a,.wav,.webm"
          />
        </>
      )
    case "essay": {
      const words = (response.text ?? "").trim().split(/\s+/).filter(Boolean).length
      return (
        <>
          {text}
          {media}
          <Textarea className="min-h-48 md:text-base" spellCheck={false} aria-labelledby={labelledBy} rows={8} maxLength={10000} value={response.text ?? ""} onChange={(e) => onChange({ text: e.target.value })} />
          <p className="text-muted-foreground text-xs tabular-nums">
            {t("{words} words", { words })}
            {content.min_words && t(" · at least {min_words}", { min_words: content.min_words })}
            {content.max_words && t(" · at most {max_words}", { max_words: content.max_words })}
          </p>
        </>
      )
    }
    default:
      // short answer, sentence transformation, error correction, written listening
      return (
        <>
          {text}
          {media}
          {content.source_text && <p className="bg-muted/50 rounded-md px-3 py-2 italic"><ExamText>{content.source_text}</ExamText></p>}
          {type === "listening" ? (
            <Textarea aria-labelledby={labelledBy} rows={3} maxLength={10000} value={response.text ?? ""} onChange={(e) => onChange({ text: e.target.value })} />
          ) : (
            <Input className="h-12 md:text-base" autoComplete="off" spellCheck={false} aria-labelledby={labelledBy} maxLength={1000} value={response.text ?? ""} onChange={(e) => onChange({ text: e.target.value })} />
          )}
        </>
      )
  }
}

function useTimeLeft(deadline: string | null) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!deadline) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [deadline])
  return deadline ? new Date(deadline).getTime() - now : null
}

function formatCountdown(ms: number) {
  const total = Math.ceil(ms / 1000)
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, "0")}`
}
