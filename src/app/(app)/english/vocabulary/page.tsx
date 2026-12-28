import { ArchiveIcon, BookAIcon, PencilIcon, PlusIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { PageHeader } from "@/components/layout/page-header"
import { ConfirmActionButton } from "@/components/shared/confirm-action-button"
import { EmptyState } from "@/components/shared/empty-state"
import { ListFilters } from "@/components/shared/list-filters"
import { Pagination } from "@/components/shared/pagination"
import { SimpleTable } from "@/components/shared/simple-table"
import { TabNav } from "@/components/shared/tab-nav"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { routes, wordEditPath, wordSetPath } from "@/config/routes"
import { setWordStatusAction } from "@/features/english/actions"
import { ContentMediaUpload, SpeakButton } from "@/features/english/components/media"
import { SetDialog } from "@/features/english/components/set-editor"
import { WordImportDialog } from "@/features/english/components/word-import-dialog"
import { listSets, listTopics, listWords, withWordMedia } from "@/features/english/server/vocabulary-service"
import { PART_OF_SPEECH_LABELS, PARTS_OF_SPEECH, STATUS_LABELS } from "@/features/english/skills"
import { CEFR_LABELS, CEFR_LEVELS } from "@/features/tests/questions"
import { can } from "@/lib/auth/permissions"
import { requireRouteAccess } from "@/lib/auth/session"
import { enumParam, firstParam, withParams } from "@/lib/search-params"
import { createClient } from "@/lib/supabase/server"
import { getT } from "@/i18n/server"

const WORDS_PER_PAGE = 50

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return { title: t("Vocabulary") }
}

export default async function VocabularyPage({ searchParams }: PageProps<"/english/vocabulary">) {
  const t = await getT()
  const user = await requireRouteAccess(routes.vocabulary)
  const params = await searchParams
  const view = enumParam(params, "view", ["sets", "words"] as const) ?? "sets"
  const canWrite = can(user.permissions, "english.write")
  const db = await createClient()

  return (
    <>
      <PageHeader
        title={t("Vocabulary")}
        description={t("Word sets to practise, and the word bank behind them.")}
        actions={
          canWrite && (
            <>
              <WordImportDialog />
              <SetDialog />
              <Button asChild>
                <Link href={routes.wordNew}>
                  <PlusIcon aria-hidden /> {t("New word")}
                </Link>
              </Button>
            </>
          )
        }
      />
      <TabNav
        label={t("Vocabulary sections")}
        active={view}
        tabs={[
          { value: "sets", label: "Word sets", href: routes.vocabulary },
          { value: "words", label: "Word bank", href: `${routes.vocabulary}?view=words` },
        ]}
      />
      {view === "sets" ? <Sets db={db} canWrite={canWrite} /> : <Words db={db} params={params} canWrite={canWrite} userId={user.id} writeAll={can(user.permissions, "english.write", ["all"])} />}
    </>
  )
}

async function Sets({ db, canWrite }: { db: Awaited<ReturnType<typeof createClient>>; canWrite: boolean }) {
  const t = await getT()
  const sets = await listSets(db)
  if (sets.length === 0) return <EmptyState icon={BookAIcon} title={t("No word sets yet")} />
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {sets.map((s) => (
        <Card key={s.id}>
          <CardHeader>
            <CardTitle>
              <Link href={wordSetPath(s.id)} className="hover:underline">
                {s.title}
              </Link>
            </CardTitle>
            <CardDescription>{s.description}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2 text-sm">
            <span className="tabular-nums">{t("{wordCount} words", { wordCount: s.wordCount })}</span>
            {s.cefr_level && <Badge variant="secondary">{t(CEFR_LABELS[s.cefr_level])}</Badge>}
            {s.topic && <Badge variant="outline">{s.topic}</Badge>}
            {canWrite && s.status !== "published" && <Badge variant="outline">{t(STATUS_LABELS[s.status])}</Badge>}
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

async function Words({
  db,
  params,
  canWrite,
  userId,
  writeAll,
}: {
  db: Awaited<ReturnType<typeof createClient>>
  params: Record<string, string | string[] | undefined>
  canWrite: boolean
  userId: string
  writeAll: boolean
}) {
  const tr = await getT()
  const filters = {
    q: firstParam(params, "q"),
    topic: firstParam(params, "topic"),
    cefr: enumParam(params, "cefr", CEFR_LEVELS),
    pos: enumParam(params, "pos", PARTS_OF_SPEECH),
    status: canWrite ? enumParam(params, "status", ["draft", "archived"] as const) : undefined,
  }
  const [words, topics] = await Promise.all([listWords(db, filters), listTopics(db)])
  const page = Math.min(Math.max(1, Number.parseInt(firstParam(params, "page") ?? "1", 10) || 1), Math.max(1, Math.ceil(words.length / WORDS_PER_PAGE)))
  const rows = await withWordMedia(db, words.slice((page - 1) * WORDS_PER_PAGE, page * WORDS_PER_PAGE))

  return (
    <>
      <ListFilters
        basePath={routes.vocabulary}
        preserve={{ view: "words" }}
        values={{ q: filters.q, topic: filters.topic, cefr: filters.cefr, pos: filters.pos, status: filters.status }}
        searchPlaceholder={tr("Search words or meanings")}
        filters={[
          { param: "topic", allLabel: "All topics", options: topics.map((t) => ({ value: t, label: t })) },
          { param: "cefr", allLabel: "All levels", options: CEFR_LEVELS.map((l) => ({ value: l, label: CEFR_LABELS[l] })) },
          { param: "pos", allLabel: "All parts of speech", options: PARTS_OF_SPEECH.map((p) => ({ value: p, label: PART_OF_SPEECH_LABELS[p] })) },
          ...(canWrite ? [{ param: "status", allLabel: "Published", options: [{ value: "draft", label: "Drafts" }, { value: "archived", label: "Archived" }] }] : []),
        ]}
      />
      <SimpleTable
        rows={rows}
        rowKey={(w) => w.id}
        empty={<EmptyState icon={BookAIcon} title={tr("No words match")} />}
        footer={
          words.length > 0 && (
            <Pagination page={page} pageSize={WORDS_PER_PAGE} total={words.length} hrefForPage={(p) => withParams(routes.vocabulary, { view: "words", ...filters, page: p > 1 ? String(p) : undefined })} />
          )
        }
        columns={[
          {
            header: "Word",
            cell: (w) => (
              <div className="flex items-start gap-2">
                <SpeakButton text={w.word} audioUrl={w.audioUrl} size="icon" />
                <div className="grid">
                  <span className="font-medium">{w.word}</span>
                  <span className="text-muted-foreground text-xs">
                    {w.ipa} <span className="italic">{tr(PART_OF_SPEECH_LABELS[w.part_of_speech])}</span>
                  </span>
                </div>
              </div>
            ),
          },
          { header: "Meaning", cell: (w) => <span className="whitespace-normal">{w.meaning_vi}</span> },
          {
            header: "Definition and example",
            cell: (w) => (
              <div className="grid max-w-md gap-1 whitespace-normal">
                {w.definition_en && <span>{w.definition_en}</span>}
                {w.example && <span className="text-muted-foreground italic">“{w.example}”</span>}
                {(w.synonyms.length > 0 || w.antonyms.length > 0 || w.collocations.length > 0) && (
                  <span className="text-muted-foreground text-xs">
                    {w.collocations.length > 0 && tr("Collocations: {collocations}. ", { collocations: w.collocations.join(", ") })}
                    {w.synonyms.length > 0 && tr("Synonyms: {synonyms}. ", { synonyms: w.synonyms.join(", ") })}
                    {w.antonyms.length > 0 && tr("Opposites: {antonyms}.", { antonyms: w.antonyms.join(", ") })}
                  </span>
                )}
              </div>
            ),
          },
          {
            header: "Level · topic",
            cell: (w) => (
              <span className="text-sm">
                {w.cefr_level ? CEFR_LABELS[w.cefr_level] : "—"} · {w.topic ?? "—"}
              </span>
            ),
          },
          {
            header: "Picture",
            cell: (w) =>
              w.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={w.imageUrl} alt={w.word} className="h-10 w-10 rounded object-cover" />
              ) : (
                "—"
              ),
          },
          ...(canWrite
            ? [
                {
                  header: "",
                  key: "manage",
                  cell: (w: (typeof rows)[number]) =>
                    writeAll || w.created_by === userId ? (
                      <div className="flex flex-wrap gap-1">
                        <Button variant="ghost" size="icon" asChild aria-label={tr("Edit {word}", { word: w.word })}>
                          <Link href={wordEditPath(w.id)}>
                            <PencilIcon />
                          </Link>
                        </Button>
                        <ContentMediaUpload target={{ kind: "word", wordId: w.id, field: "audio" }} accept=".mp3,.m4a,.wav,.webm" label={tr("Audio")} />
                        <ContentMediaUpload target={{ kind: "word", wordId: w.id, field: "image" }} accept=".png,.jpg,.jpeg,.webp" label={tr("Picture")} />
                        {w.status !== "archived" && (
                          <ConfirmActionButton
                            variant="ghost"
                            size="icon"
                            aria-label={tr("Archive {word}", { word: w.word })}
                            title={tr("Archive \"{word}\"?", { word: w.word })}
                            description={tr("It disappears from students' lists and new sets; sets and practice history keep it.")}
                            confirmLabel={tr("Archive")}
                            successMessage={tr("Word archived.")}
                            action={setWordStatusAction.bind(null, { wordId: w.id, status: "archived" })}
                          >
                            <ArchiveIcon />
                          </ConfirmActionButton>
                        )}
                      </div>
                    ) : null,
                },
              ]
            : []),
        ]}
      />
    </>
  )
}
