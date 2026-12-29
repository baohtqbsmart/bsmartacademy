"use client"

import { Loader2Icon, SparklesIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { enableMarkingAction, markEssayAction } from "@/features/exams/actions"
import { useT } from "@/i18n/client"

/** Has the essays of a handed-in test marked by the AI as soon as the result page opens. */
export function EssayMarker({ attemptId, questionIds, auto }: { attemptId: string; questionIds: string[]; /** Teachers start it themselves. */ auto: boolean }) {
  const t = useT()
  const [busy, setBusy] = useState(auto)
  const [error, setError] = useState<string | null>(null)
  const started = useRef(false)

  async function run() {
    setBusy(true)
    setError(null)
    // One after the other; the page refreshes itself after each.
    for (const questionId of questionIds) {
      const result = await markEssayAction({ attemptId, questionId })
      if (!result.ok) setError(result.error.message)
    }
    setBusy(false)
  }

  useEffect(() => {
    if (!auto || started.current) return
    started.current = true
    void run()
    // Runs once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <Alert>
      {busy ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
      <AlertTitle>{busy ? t("The AI is marking your writing…") : auto ? t("Your writing is not marked yet") : t("The writing is not marked yet")}</AlertTitle>
      <AlertDescription>
        {busy ? t("This takes about half a minute. Please keep this page open.") : error ?? t("Mark it yourself below, or let the AI mark it with the scheme of this test.")}
        {!busy && (
          <Button size="sm" variant="outline" className="mt-2" onClick={() => void run()}>
            {auto || error ? t("Try again") : t("Mark with AI")}
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}

/** Shown to super administrators once the AI key is on the server. */
export function EnableMarking() {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <Alert>
      <SparklesIcon aria-hidden />
      <AlertTitle>{t("AI marking of writing is ready to switch on")}</AlertTitle>
      <AlertDescription>
        {error ?? t("Students' essays are then sent to the AI service for marking, without their names, right after they hand in.")}
        <Button
          size="sm"
          className="mt-2"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            const result = await enableMarkingAction()
            if (!result.ok) setError(result.error.message)
            setBusy(false)
          }}
        >
          {busy && <Loader2Icon className="animate-spin" aria-hidden />} {t("Switch on")}
        </Button>
      </AlertDescription>
    </Alert>
  )
}
