"use client"

import { useRouter } from "next/navigation"
import { useCallback, useEffect, useRef, useState } from "react"

import { testAttemptPath } from "@/config/routes"
import { reportScreenAction } from "@/features/tests/actions"
import type { ScreenEvent } from "@/features/tests/schemas"

// Whether this document has shown a test before: only its first one can be a reload.
let shownBefore = false

function openingEvent(): ScreenEvent {
  const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined
  const reloaded = !shownBefore && entry?.type === "reload" && new URL(entry.name).pathname === window.location.pathname
  shownBefore = true
  return reloaded ? "reloaded" : "opened"
}

type Options = {
  enabled: boolean
  testId: string
  attemptId: string
  initialLeaves: number
  /** Saves the answers still waiting, so a locked attempt loses nothing. */
  flush: () => Promise<unknown>
}

/**
 * Reports leaving the test screen (another tab or app, or coming back to the
 * page after closing it). The database counts and hands the attempt in.
 */
export function useLeaveGuard({ enabled, testId, attemptId, initialLeaves, flush }: Options) {
  const router = useRouter()
  const [leaves, setLeaves] = useState(initialLeaves)
  const [warning, setWarning] = useState(false)
  const known = useRef(initialLeaves)
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  const report = useCallback(
    (events: () => ScreenEvent[]) => {
      // One after the other: "returned" must never overtake "left".
      queue.current = queue.current.then(async () => {
        for (const event of events()) {
          await flush().catch(() => undefined)
          const result = await reportScreenAction({ attemptId, event }).catch(() => null)
          if (!result?.ok) return event
          if (result.data.closed) {
            router.replace(testAttemptPath(testId, attemptId))
            return
          }
          if (result.data.leaves > known.current) setWarning(true)
          known.current = result.data.leaves
          setLeaves(result.data.leaves)
        }
      })
      return queue.current
    },
    [attemptId, testId, flush, router]
  )

  useEffect(() => {
    if (!enabled) return
    let unloading = false
    let away = false
    let unsentLeave = false
    let wakeLock: WakeLockSentinel | null = null

    // A phone that dims while the student reads must not count as leaving.
    const keepAwake = async () => {
      wakeLock = (await navigator.wakeLock?.request("screen").catch(() => null)) ?? null
    }

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        // Closing or reloading: decided when the page opens again.
        if (unloading || away) return
        away = true
        void report(() => ["left"]).then((failed) => {
          unsentLeave = failed === "left"
        })
      } else {
        void keepAwake()
        if (!away) return
        away = false
        void report(() => (unsentLeave ? ["left", "returned"] : ["returned"])).then((failed) => {
          unsentLeave = failed === "left"
        })
      }
    }
    const onPageHide = () => {
      unloading = true
    }
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      // Back from another page, restored from memory.
      unloading = false
      away = false
      void report(() => ["opened"])
    }

    const opening = setTimeout(() => void report(() => [openingEvent()]), 0)
    void keepAwake()
    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("pagehide", onPageHide)
    window.addEventListener("pageshow", onPageShow)
    return () => {
      clearTimeout(opening)
      void wakeLock?.release().catch(() => undefined)
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("pagehide", onPageHide)
      window.removeEventListener("pageshow", onPageShow)
    }
  }, [enabled, report])

  return { leaves, warning, dismiss: () => setWarning(false) }
}
