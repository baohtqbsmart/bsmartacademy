import { BrandLogo } from "@/components/layout/brand"
import { cn } from "@/lib/utils"

/*
 * Building blocks of the academy's printed receipts: a cream sheet with a
 * double frame and notched corners, dotted fill-in rows and two signatures.
 * The wording on these documents is Vietnamese by law and custom, so callers
 * pass it as is. Colours are fixed: a sheet looks the same in dark mode.
 */

/** Print settings for pages that show sheets: each sheet starts a page, colours kept. */
export function SheetPrintStyle({ size = "A5" }: { size?: "A5" | "A4" }) {
  return (
    <style>
      {`@page { size: ${size} portrait; margin: 0 }
@media print {
  body { background: #fff }
  .document-sheet { -webkit-print-color-adjust: exact; print-color-adjust: exact; break-after: page; break-inside: avoid; box-shadow: none; max-width: none; min-height: ${size === "A5" ? 209 : 296}mm; border-radius: 0; font-size: 12px }
  .document-sheet:last-child { break-after: auto }
}`}
    </style>
  )
}

const CORNERS = ["top-0 left-0 border-r-2 border-b-2 rounded-br-full", "top-0 right-0 border-b-2 border-l-2 rounded-bl-full", "bottom-0 left-0 border-t-2 border-r-2 rounded-tr-full", "right-0 bottom-0 border-t-2 border-l-2 rounded-tl-full"]

export function DocumentSheet({ label, accent, voidedLabel, children }: { label: string; accent: "gold" | "leaf"; voidedLabel?: string; children: React.ReactNode }) {
  return (
    <article lang="vi" aria-label={label} className="document-sheet relative mx-auto flex w-full max-w-2xl flex-col bg-[#faf6ee] p-3 text-sm text-[#1d1712] shadow-md sm:p-5 sm:text-[15px]">
      <div className="relative flex flex-1 flex-col border-2 border-[#4a260b] p-1.5">
        {CORNERS.map((corner) => (
          <span key={corner} aria-hidden className={cn("absolute z-10 -m-0.5 size-6 border-[#4a260b] bg-[#faf6ee]", corner)} />
        ))}
        <div className={cn("relative flex flex-1 flex-col border px-4 py-6 sm:px-9 sm:py-7 print:px-7 print:py-5", accent === "gold" ? "border-[#d59b2c]" : "border-[#1f6e3d]")}>
          {voidedLabel && (
            <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center text-7xl font-bold tracking-widest text-red-600/20 uppercase">
              {voidedLabel}
            </span>
          )}
          {children}
        </div>
      </div>
    </article>
  )
}

export function SheetLogo() {
  return <BrandLogo className="mx-auto w-28 dark:rounded-none dark:bg-transparent dark:p-0 print:w-24" />
}

/** "Label: value ........" An empty value leaves a dotted line to fill in by hand. */
export function SheetRow({ label, children }: { label: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="shrink-0">{label}:</dt>
      <dd className="min-h-6 min-w-0 flex-1 border-b-2 border-dotted border-[#4a260b]/45 font-medium">{children}</dd>
    </div>
  )
}

export function SheetSignatures({ people }: { people: { title: string; name?: string | null }[] }) {
  return (
    <footer className="mt-6 grid grid-cols-2 gap-6 text-center sm:gap-10">
      {people.map((person) => (
        <div key={person.title}>
          <p className="font-semibold">{person.title}</p>
          <p className="text-xs italic">(Ký, ghi rõ họ tên)</p>
          <p className="mt-14 min-h-6 border-b-2 border-dotted border-[#4a260b]/45 print:mt-10">{person.name}</p>
        </div>
      ))}
    </footer>
  )
}
