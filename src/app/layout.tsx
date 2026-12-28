import type { Metadata } from "next"
import { Be_Vietnam_Pro, Geist_Mono, Inter } from "next/font/google"

import { Providers } from "@/components/providers"
import { siteConfig } from "@/config/site"
import { getLocale, getT } from "@/i18n/server"
import { getPublicEnv } from "@/lib/env"

import "./globals.css"

const inter = Inter({
  variable: "--font-inter",
  // Vietnamese names and content need the vietnamese subset (ạ, ế, ữ, …).
  subsets: ["latin", "latin-ext", "vietnamese"],
})

// Headings: drawn for Vietnamese, and close to the logo's wordmark. Inter carries body text and UI.
const beVietnam = Be_Vietnam_Pro({
  variable: "--font-be-vietnam",
  weight: ["600", "700", "800"],
  subsets: ["latin", "latin-ext", "vietnamese"],
})

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
})

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return {
    // Absolute URLs for Open Graph images and canonical links.
    metadataBase: new URL(getPublicEnv().NEXT_PUBLIC_SITE_URL),
    title: { default: siteConfig.name, template: `%s | ${siteConfig.name}` },
    description: t(siteConfig.description),
    // A private school system: keep every page out of search engines.
    robots: { index: false, follow: false, nocache: true },
  }
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await getLocale()
  return (
    <html
      lang={locale}
      suppressHydrationWarning
      className={`${inter.variable} ${beVietnam.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full">
        <Providers locale={locale}>{children}</Providers>
      </body>
    </html>
  )
}
