import Image from "next/image"

import { cn } from "@/lib/utils"

/** The academy's dragon, cut out of the supplied artwork. Decorative: the text beside it says everything. */
export function MascotCheer({ className, priority }: { className?: string; priority?: boolean }) {
  return <Image src="/brand/mascot-cheer.webp" alt="" width={790} height={775} sizes="320px" className={cn("h-auto", className)} priority={priority} />
}

/** The dragon with its books, for the home page. */
export function MascotStudy({ className, alt = "" }: { className?: string; alt?: string }) {
  return <Image src="/brand/mascot-study.webp" alt={alt} width={1040} height={970} sizes="(min-width: 1024px) 560px, 92vw" className={cn("h-auto", className)} priority />
}

/** Cream welcome banner with the mascot standing on its lower edge. */
export function MascotBanner({ title, children }: { title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section className="brand-surface border-gold/60 relative isolate overflow-hidden rounded-2xl border-2 bg-[linear-gradient(105deg,#fdf6e8_40%,#f3dfb8)] shadow-sm">
      <div aria-hidden className="absolute -top-24 -right-20 -z-10 size-60 rounded-full bg-[#d9b47c]/60 sm:top-auto sm:-right-10 sm:-bottom-40 sm:size-[26rem]" />
      <div className="grid content-center gap-4 p-5 sm:min-h-64 sm:p-8 sm:pr-72 lg:pr-96">
        <h1 className="text-primary flex min-h-24 items-center pr-24 text-2xl leading-tight font-bold sm:block sm:min-h-0 sm:pr-0 sm:text-3xl lg:text-4xl">{title}</h1>
        {children}
      </div>
      <MascotCheer priority className="pointer-events-none absolute right-2 bottom-0 w-24 max-sm:top-3 max-sm:bottom-auto sm:right-6 sm:w-60 lg:right-12 lg:w-64" />
    </section>
  )
}
