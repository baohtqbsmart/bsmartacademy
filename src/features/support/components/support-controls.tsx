"use client"

import { MessageCircleQuestionIcon, PencilIcon, PlusIcon, SendIcon, SparklesIcon, Trash2Icon } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"

import { ActionDialog } from "@/components/shared/action-dialog"
import { ConfirmActionButton } from "@/components/shared/confirm-action-button"
import { Field, OptionSelect } from "@/components/shared/option-select"
import { SubmitButton } from "@/components/shared/submit-button"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { SUPPORT_TOPIC_LABELS } from "@/config/labels"
import { askAssistantAction, closeSupportAction, deleteFaqAction, openSupportAction, replySupportAction, saveFaqAction } from "@/features/support/actions"
import { SUPPORT_TOPICS } from "@/features/support/schemas"
import type { Faq } from "@/features/support/server/support-service"
import { useT } from "@/i18n/client"

const topicOptions = SUPPORT_TOPICS.map((topic) => ({ id: topic, label: SUPPORT_TOPIC_LABELS[topic] }))

/** Instant answer from the FAQ (AI); the academy is one tap away when it does not help. */
export function AssistantBox() {
  const t = useT()
  const [question, setQuestion] = useState("")
  const [asked, setAsked] = useState("")
  const [answer, setAnswer] = useState<string | null | undefined>(undefined)
  const [isPending, startTransition] = useTransition()

  return (
    <div className="bg-card grid gap-4 rounded-2xl border p-5">
      <div className="flex items-center gap-2 font-semibold">
        <SparklesIcon className="text-primary size-5" aria-hidden /> {t("Ask and get an answer right away")}
      </div>
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault()
          const text = question.trim()
          if (!text) return
          startTransition(async () => {
            const result = await askAssistantAction({ question: text })
            if (result.ok) {
              setAsked(text)
              setAnswer(result.data.answer)
            } else toast.error(result.error.message)
          })
        }}
      >
        <Input value={question} maxLength={500} onChange={(e) => setQuestion(e.target.value)} aria-label={t("Your question")} placeholder={t("e.g. How do I hand in homework?")} />
        <SubmitButton pending={isPending} disabled={!question.trim()}>
          {t("Ask")}
        </SubmitButton>
      </form>
      {answer !== undefined && (
        <div role="status" className="bg-muted grid gap-3 rounded-xl p-4 text-sm">
          <p className="leading-relaxed whitespace-pre-line">{answer ?? t("I don't have a sure answer to that. Our staff can help you.")}</p>
          <div className="flex flex-wrap items-center gap-3">
            <NewSupportDialog initialMessage={asked} />
            {answer && <span className="text-muted-foreground text-xs">{t("Automatic answer from the academy's FAQ. Ask our staff if anything is unclear.")}</span>}
          </div>
        </div>
      )}
    </div>
  )
}

export function NewSupportDialog({ initialMessage = "" }: { initialMessage?: string }) {
  const t = useT()
  const empty = { topic: "", subject: initialMessage.slice(0, 150), message: initialMessage }
  const [values, setValues] = useState(empty)
  return (
    <ActionDialog
      trigger={
        <Button>
          <MessageCircleQuestionIcon aria-hidden /> {t("Ask our staff")}
        </Button>
      }
      title={t("Ask our staff")}
      description={t("We answer here and send you a notification.")}
      submitLabel="Send"
      successMessage={t("Your question has been sent.")}
      onOpen={() => setValues(empty)}
      onSubmit={() => openSupportAction(values)}
    >
      <Field id="support-topic" label="Topic">
        <OptionSelect id="support-topic" value={values.topic} onChange={(topic) => setValues((v) => ({ ...v, topic }))} options={topicOptions} placeholder={t("Choose a topic")} />
      </Field>
      <Field id="support-subject" label="In a few words">
        <Input id="support-subject" maxLength={150} value={values.subject} onChange={(e) => setValues((v) => ({ ...v, subject: e.target.value }))} />
      </Field>
      <Field id="support-message" label="Your question">
        <Textarea id="support-message" rows={5} maxLength={4000} value={values.message} onChange={(e) => setValues((v) => ({ ...v, message: e.target.value }))} />
      </Field>
    </ActionDialog>
  )
}

export function SupportReply({ requestId }: { requestId: string }) {
  const t = useT()
  const [message, setMessage] = useState("")
  const [isPending, startTransition] = useTransition()
  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        const text = message.trim()
        if (!text) return
        startTransition(async () => {
          const result = await replySupportAction({ requestId, message: text })
          if (result.ok) setMessage("")
          else toast.error(result.error.message)
        })
      }}
    >
      <Textarea value={message} rows={3} maxLength={4000} onChange={(e) => setMessage(e.target.value)} aria-label={t("Your message")} placeholder={t("Write a message")} />
      <SubmitButton pending={isPending} disabled={!message.trim()} className="justify-self-end">
        <SendIcon aria-hidden /> {t("Send")}
      </SubmitButton>
    </form>
  )
}

export function CloseSupportButton({ requestId }: { requestId: string }) {
  const t = useT()
  return (
    <ConfirmActionButton
      title={t("Mark as solved?")}
      description={t("Writing another message opens it again.")}
      confirmLabel="Solved"
      successMessage={t("Marked as solved.")}
      action={closeSupportAction.bind(null, { requestId })}
    >
      {t("Solved")}
    </ConfirmActionButton>
  )
}

export function FaqDialog({ faq }: { faq?: Faq }) {
  const t = useT()
  const initial = {
    id: faq?.id ?? "",
    topic: faq?.topic ?? "other",
    question: faq?.question ?? "",
    answer: faq?.answer ?? "",
    isPublished: faq?.is_published ?? true,
    sortOrder: String(faq?.sort_order ?? 100),
  }
  const [values, setValues] = useState(initial)
  const set = (change: Partial<typeof initial>) => setValues((current) => ({ ...current, ...change }))
  return (
    <ActionDialog
      trigger={
        faq ? (
          <Button size="sm" variant="ghost">
            <PencilIcon aria-hidden /> {t("Edit")}
          </Button>
        ) : (
          <Button>
            <PlusIcon aria-hidden /> {t("Add a question")}
          </Button>
        )
      }
      title={faq ? t("Edit question") : t("Add a question")}
      description={t("Shown to families and on the website; automatic answers use it too.")}
      submitLabel="Save"
      successMessage={t("Changes saved.")}
      onOpen={() => setValues(initial)}
      onSubmit={() => saveFaqAction(values)}
    >
      <Field id="faq-question" label="Question">
        <Input id="faq-question" maxLength={300} value={values.question} onChange={(e) => set({ question: e.target.value })} />
      </Field>
      <Field id="faq-answer" label="Answer">
        <Textarea id="faq-answer" rows={5} maxLength={3000} value={values.answer} onChange={(e) => set({ answer: e.target.value })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="faq-topic" label="Topic">
          <OptionSelect id="faq-topic" value={values.topic} onChange={(topic) => set({ topic: topic as typeof initial.topic })} options={topicOptions} placeholder="" />
        </Field>
        <Field id="faq-order" label="Order">
          <Input id="faq-order" type="number" min={0} max={999} value={values.sortOrder} onChange={(e) => set({ sortOrder: e.target.value })} />
        </Field>
      </div>
      <Label className="flex items-center gap-2 font-normal">
        <Checkbox checked={values.isPublished} onCheckedChange={(v) => set({ isPublished: v === true })} />
        {t("Published")}
      </Label>
    </ActionDialog>
  )
}

export function DeleteFaqButton({ id }: { id: string }) {
  const t = useT()
  return (
    <ConfirmActionButton
      variant="ghost"
      title={t("Delete this question?")}
      description={t("It disappears from the help pages straight away.")}
      confirmLabel="Delete"
      successMessage={t("Question deleted.")}
      destructive
      action={deleteFaqAction.bind(null, { id })}
    >
      <Trash2Icon aria-hidden /> {t("Delete")}
    </ConfirmActionButton>
  )
}
