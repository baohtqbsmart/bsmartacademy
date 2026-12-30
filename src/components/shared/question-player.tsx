"use client"

import { BookOpenIcon, ChevronLeftIcon, ChevronRightIcon, ChevronUpIcon, Columns2Icon, ListChecksIcon, XIcon } from "lucide-react"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { createPortal } from "react-dom"

import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/client"
import { cn } from "@/lib/utils"

export type PlayerStep = { label: string; name: string; done: boolean; /** Not a question: left out of the count. */ extra?: boolean }

type QuestionPlayerProps = {
  title: string
  steps: PlayerStep[]
  index: number
  onIndex: (index: number) => void
  /** What the question is about (a reading text). It stays on the screen from question to question. */
  source?: React.ReactNode
  /** Remounts the source pane when the text changes. */
  sourceKey?: string
  /** The clock. */
  status?: React.ReactNode
  notice?: React.ReactNode
  /** Hand in: in the top bar, and in place of "Next" on the last step. */
  submit: (place: "top" | "end") => React.ReactNode
  exit?: React.ReactNode
  children: React.ReactNode
}

/** An answer to tap: the whole box, large enough for a thumb. */
export const CHOICE =
  "hover:bg-muted has-checked:border-primary has-checked:bg-primary/10 flex min-h-12 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5"

const VIEWS = [
  { value: "text", label: "Text", icon: BookOpenIcon },
  { value: "both", label: "Both", icon: Columns2Icon },
  { value: "question", label: "Question", icon: ListChecksIcon },
] as const
type View = (typeof VIEWS)[number]["value"]

const never = () => () => {}

/**
 * Work shown one question at a time on the whole screen, without the menus.
 * The reading text and the question scroll separately: side by side on a wide
 * screen, one above the other on a phone, where either can fill the screen.
 */
export function QuestionPlayer({ title, steps, index, onIndex, source, sourceKey, status, notice, submit, exit, children }: QuestionPlayerProps) {
  const t = useT()
  // Drawn on <body>: nothing around the page can clip or move it.
  const mounted = useSyncExternalStore(never, () => true, () => false)
  const [view, setView] = useState<View>("both")
  const [listOpen, setListOpen] = useState(false)
  const pane = useRef<HTMLDivElement>(null)
  const done = steps.filter((s) => s.done).length
  const count = steps.filter((s) => !s.extra).length
  const last = index === steps.length - 1

  useEffect(() => {
    const before = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = before
    }
  }, [])
  useEffect(() => {
    pane.current?.scrollTo({ top: 0 })
  }, [index])

  function go(to: number) {
    setListOpen(false)
    // Moving on from the text alone: show the question too.
    if (view === "text") setView("both")
    onIndex(Math.min(Math.max(to, 0), steps.length - 1))
  }

  if (!mounted) return null
  return createPortal(
    <div className="bg-background text-foreground fixed inset-0 z-40 flex h-dvh flex-col pt-[env(safe-area-inset-top)]">
      <header className="bg-card flex min-h-12 shrink-0 items-center gap-2 border-b px-3 py-1.5 md:px-6">
        {exit}
        <h1 className="text-primary min-w-0 flex-1 truncate text-sm font-semibold md:text-base">{title}</h1>
        {status}
        {submit("top")}
      </header>
      <div className="bg-muted h-1 shrink-0" role="progressbar" aria-label={t("Answered")} aria-valuemin={0} aria-valuemax={count} aria-valuenow={done}>
        <div className="bg-primary h-full transition-[width]" style={{ width: `${(done / Math.max(1, count)) * 100}%` }} />
      </div>
      {notice}

      {source && (
        <div role="group" aria-label={t("Show")} className="bg-card grid shrink-0 grid-cols-3 gap-1 border-b p-1.5 lg:hidden">
          {VIEWS.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => setView(value)}
              className={cn("flex h-10 items-center justify-center gap-1.5 rounded-md text-sm", view === value ? "bg-primary text-primary-foreground font-medium" : "hover:bg-muted")}
            >
              <Icon className="size-4" aria-hidden /> {t(label)}
            </button>
          ))}
        </div>
      )}

      <div className={cn("flex min-h-0 flex-1 flex-col", source && "lg:grid lg:grid-cols-[1.1fr_1fr]")}>
        {source && (
          <div
            key={sourceKey}
            data-scroll
            className={cn(
              "bg-[#fbf8ef] dark:bg-muted/30 overflow-y-auto overscroll-contain p-4 md:p-6 lg:block lg:h-auto lg:flex-none lg:border-r",
              view === "both" && "max-h-[42%] shrink-0 border-b-4 lg:border-b-0",
              view === "text" && "min-h-0 flex-1",
              view === "question" && "hidden"
            )}
          >
            {source}
          </div>
        )}
        <div ref={pane} className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 md:p-6 lg:block", source && view === "text" && "hidden")}>
          <div className="mx-auto grid max-w-3xl gap-4">{children}</div>
        </div>
      </div>

      {listOpen && (
        <div className="bg-card max-h-[55dvh] shrink-0 overflow-y-auto border-t p-4 shadow-[0_-4px_16px_rgb(74_38_11/0.12)]">
          <div className="mx-auto grid max-w-3xl gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm">{t("{done} of {count} answered. Coloured numbers are done.", { done, count })}</span>
              <Button type="button" variant="ghost" size="icon" aria-label={t("Close")} onClick={() => setListOpen(false)}>
                <XIcon aria-hidden />
              </Button>
            </div>
            <nav aria-label={t("Questions")} className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-2">
              {steps.map((s, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => go(i)}
                  aria-current={i === index ? "step" : undefined}
                  aria-label={s.done ? t("{name} (answered)", { name: s.name }) : s.name}
                  className={cn(
                    "flex h-11 items-center justify-center rounded-md border text-sm tabular-nums",
                    s.done && "bg-primary text-primary-foreground border-primary font-medium",
                    i === index && "ring-gold ring-3"
                  )}
                >
                  {s.label}
                </button>
              ))}
            </nav>
          </div>
        </div>
      )}

      <footer className="bg-card shrink-0 border-t px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:px-6">
        <div className="mx-auto grid max-w-3xl grid-cols-[1fr_auto_1fr] items-center gap-2">
          <Button type="button" variant="outline" className="h-12 text-base" disabled={index === 0} onClick={() => go(index - 1)}>
            <ChevronLeftIcon aria-hidden /> {t("Previous")}
          </Button>
          <Button type="button" variant="ghost" className="h-12 px-3 text-base tabular-nums" aria-expanded={listOpen} aria-label={t("List of questions")} onClick={() => setListOpen((o) => !o)}>
            {steps[index]?.extra ? steps[index].label : `${steps[index]?.label}/${count}`} <ChevronUpIcon className={cn("transition-transform", listOpen && "rotate-180")} aria-hidden />
          </Button>
          {last ? (
            submit("end")
          ) : (
            <Button type="button" className="h-12 text-base" onClick={() => go(index + 1)}>
              {t("Next")} <ChevronRightIcon aria-hidden />
            </Button>
          )}
        </div>
      </footer>
    </div>,
    document.body
  )
}
