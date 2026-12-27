import { ChevronDownIcon } from "lucide-react"

import type { Faq } from "@/features/support/server/support-service"

/** Questions that open on tap; works without JavaScript. */
export function FaqList({ faqs }: { faqs: Pick<Faq, "id" | "question" | "answer">[] }) {
  return (
    <div className="bg-card divide-y rounded-2xl border">
      {faqs.map((faq) => (
        <details key={faq.id} className="group px-5">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-4 font-medium [&::-webkit-details-marker]:hidden">
            {faq.question}
            <ChevronDownIcon className="text-muted-foreground size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <p className="text-muted-foreground pb-4 leading-relaxed whitespace-pre-line">{faq.answer}</p>
        </details>
      ))}
    </div>
  )
}
