import type { CefrLevel } from "@/features/tests/questions"
import { CEFR_LEVELS } from "@/features/tests/questions"
import { PARTS_OF_SPEECH, type PartOfSpeech } from "@/features/english/skills"
import { normalizeSearch } from "@/lib/search"

/*
 * Word lists prepared in Excel or Google Sheets and saved as CSV. Parsed in the
 * browser, so staff see which line is wrong; the server validates the rows again.
 */

export const MAX_IMPORT_WORDS = 3000

export type WordListRow = {
  word: string
  ipa: string
  partOfSpeech: PartOfSpeech
  meaningVi: string
  example: string
  synonyms: string[]
  cefrLevel: CefrLevel | null
  topic: string
}
export type WordListError = { line: number; message: string }

/** Column headers in Vietnamese or English, compared without accents. */
const HEADERS: Record<string, keyof WordListRow> = {
  tu: "word",
  "tu tieng anh": "word",
  word: "word",
  "phien am": "ipa",
  "phien am ipa": "ipa",
  ipa: "ipa",
  "tu loai": "partOfSpeech",
  "part of speech": "partOfSpeech",
  nghia: "meaningVi",
  "nghia tieng viet": "meaningVi",
  meaning: "meaningVi",
  "vi du": "example",
  example: "example",
  "tu dong nghia": "synonyms",
  synonyms: "synonyms",
  "trinh do": "cefrLevel",
  level: "cefrLevel",
  "chu de": "topic",
  topic: "topic",
}

const PARTS: Record<string, PartOfSpeech> = {
  ...Object.fromEntries(PARTS_OF_SPEECH.map((p) => [p.replace("_", " "), p])),
  "danh tu": "noun",
  "dong tu": "verb",
  "tinh tu": "adjective",
  "trang tu": "adverb",
  "dai tu": "pronoun",
  "gioi tu": "preposition",
  "lien tu": "conjunction",
  "tu han dinh": "determiner",
  "than tu": "interjection",
  "cum dong tu": "phrasal_verb",
  "cum tu": "phrase",
  "thanh ngu": "idiom",
}

/** RFC 4180 fields; the separator (comma, semicolon or tab) is taken from the header line. */
export function parseCsv(text: string): { line: number; cells: string[] }[] {
  const input = text.replace(/^\uFEFF/, "")
  const header = input.split(/\r?\n/, 1)[0]
  const separator = [",", ";", "\t"].sort((a, b) => header.split(b).length - header.split(a).length)[0]
  const rows: { line: number; cells: string[] }[] = []
  let cells: string[] = []
  let cell = ""
  let quoted = false
  let line = 1
  let start = 1
  const endRow = () => {
    cells.push(cell)
    if (cells.some((c) => c.trim())) rows.push({ line: start, cells: cells.map((c) => c.trim()) })
    cells = []
    cell = ""
  }
  for (let i = 0; i < input.length; i++) {
    const char = input[i]
    if (char === "\n") line++
    if (quoted) {
      if (char !== '"') cell += char
      else if (input[i + 1] === '"') cell += input[++i]
      else quoted = false
    } else if (char === '"' && cell === "") quoted = true
    else if (char === separator) {
      cells.push(cell)
      cell = ""
    } else if (char === "\n") {
      endRow()
      start = line
    } else if (char !== "\r") cell += char
  }
  endRow()
  return rows
}

export function parseWordList(text: string): { rows: WordListRow[]; errors: WordListError[] } {
  const [header, ...body] = parseCsv(text)
  const columns = (header?.cells ?? []).map((name) => HEADERS[normalizeSearch(name)])
  if (!columns.includes("word") || !columns.includes("partOfSpeech") || !columns.includes("meaningVi")) {
    return { rows: [], errors: [{ line: 1, message: "The first line must name the columns: word, part of speech and meaning are required." }] }
  }
  const rows: WordListRow[] = []
  const errors: WordListError[] = []
  for (const { line, cells } of body) {
    const value = (key: keyof WordListRow) => cells[columns.indexOf(key)] ?? ""
    const partOfSpeech = PARTS[normalizeSearch(value("partOfSpeech").replace("_", " "))]
    const level = value("cefrLevel").toUpperCase()
    const cefrLevel = CEFR_LEVELS.find((l) => l.toUpperCase() === level) ?? null
    if (!value("word")) errors.push({ line, message: "Enter the word." })
    else if (!value("meaningVi")) errors.push({ line, message: "Enter the Vietnamese meaning." })
    else if (!partOfSpeech) errors.push({ line, message: "Unknown part of speech." })
    else if (level && !cefrLevel) errors.push({ line, message: "Unknown level." })
    else {
      rows.push({
        word: value("word"),
        ipa: value("ipa"),
        partOfSpeech,
        meaningVi: value("meaningVi"),
        example: value("example"),
        synonyms: value("synonyms").split(";").map((s) => s.trim()).filter(Boolean),
        cefrLevel,
        topic: value("topic"),
      })
    }
  }
  if (rows.length === 0 && errors.length === 0) errors.push({ line: 1, message: "The file has no words." })
  if (rows.length > MAX_IMPORT_WORDS) errors.push({ line: MAX_IMPORT_WORDS + 2, message: "Import at most 3,000 words at a time." })
  return { rows, errors }
}

/** One entry per word and part of speech, as in the database index. */
export const wordKey = (word: string, partOfSpeech: string) => `${word.trim().toLowerCase()}|${partOfSpeech}`
