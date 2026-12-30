import {
  gapCount,
  splitAlternatives,
  type AreaCode,
  type ExamDraft,
  type ExamQuestion,
  type ExamSection,
  type ExamType,
} from "@/features/exams/exam"
import { BOLD, COLOUR, FORMATS, isMarked, ITALIC, join, plainText, slice, takeImages, toMarkup, trim, UNDERLINE, unmark, type Block, type Rich } from "@/features/exams/rich"

/**
 * Splits an exam file into parts and questions, and finds the answers: in an
 * answer key at the end (list or table), under each question ("Đáp án: B"),
 * or marked on the options (underlined, coloured, highlighted or bold).
 * Plain rules, no AI: the teacher checks the result before it is used.
 */

// --- Recognising lines -----------------------------------------------------

const NOT_LETTER = "(?![\\p{L}\\p{N}])"
const PREFIXED = /^(?:câu(?:\s+hỏi)?|question|q)\s*\.?\s*(\d{1,3})(?!\d)\s*(?:[([][^)\]]{1,40}[)\]])?\s*[.:)\-–]?\s*/iu
const PLAIN = /^(\d{1,3})(?:\s*[.)]\s+|\s*[.)](?=[\p{L}"'“(<_…])|\s*:\s+)/u
const CLOZE = /^\((\d{1,3})\)\s*[.:]?\s*(?=[A-D]\s*[.)])/
const RANGE = /^(?:câu(?:\s+hỏi)?|questions?)\s*\d{1,3}\s*(?:-|–|to|đến|and|và)\s*(?:câu\s*)?\d{1,3}/iu

const SKILL_WORDS = /(phonetic|pronunciation|listening|reading|writing|vocabulary|grammar|speaking|use of english|ngữ âm|nghe|đọc|viết|từ vựng|ngữ pháp|trắc nghiệm|tự luận|lexic)/iu
const NAMED_PART = new RegExp(`^(?:phần|part|section|exercise|task|paper|bài tập)\\s+(?:[IVX]+|\\d+|[A-H]|một|hai|ba|bốn)${NOT_LETTER}`, "iu")
const ROMAN = /^(?:I{1,3}|IV|VI{0,3}|IX|X)\s*[.):\-–/]\s*\S/
const INSTRUCTION =
  /^(?:mark the letter|read the|read and|choose the|choose one|listen|you (?:will|are going to) (?:hear|listen)|rewrite|complete the|complete each|fill in|fill each|put the|supply|give the correct|use the|find the|find one|find and|there (?:is|are) .{0,20}mistake|write (?:an?|the|about|your|\d)|reorder|re-?arrange|match|decide|answer the|circle|combine|make (?:questions|sentences)|finish|each of the|đọc (?:đoạn|bài|văn|các|kĩ|kỹ|thông)|nghe (?:và|đoạn|bài|một)|chọn (?:từ|đáp án|phương án|câu|một)|viết (?:lại|đoạn|bài|một|thư)|điền|tìm (?:từ|lỗi)|sửa lỗi|hoàn thành|nối |sắp xếp|em hãy viết|trả lời (?:các|câu)|khoanh|thí sinh trả lời|cho dạng đúng)/iu
const KEY_HEADING = /^[-–*_=\s]*(?:bảng\s+|phần\s+)?(?:đáp án|hướng dẫn (?:chấm|giải)|answer keys?|answers|keys?|lời giải(?: chi tiết)?)(?![\p{L}])(?!\s*[:.]?\s*[A-H](?![\p{L}])).{0,70}$/iu
const INLINE_KEY = /^(?:đáp án(?:\s+đúng)?|answer|key|correct answer|đ\/a|đa)\s*(?:là\s*)?[:.\-–]\s*(.+)$/iu
const EXPLANATION = /^(?:lời giải(?: chi tiết)?|giải thích|hướng dẫn giải|giải|explanation|tạm dịch|dịch nghĩa)\s*[:.]\s*(.*)$/iu
const CHOSEN = /(?:^|[^\p{L}])(?:chọn|đáp án(?: đúng)?(?: là)?|answer is)\s*:?\s*([A-H])(?![\p{L}\p{N}])/iu

const THE_END = /^[-–—_*=.\s]*(?:the end|hết)[-–—_*=.\s]*$/iu

const GAP = /_{2,}|\.{4,}|…{2,}|(?:\.\s){4,}|…\.+/g
const NUMBERED_GAP = /\((\d{1,3})\)\s*(?:_{2,}|\.{3,}|…+)(?:[_.…\s]*[_.…])?/g

const TF_SECTION = /true.{0,12}false|đúng\s*(?:hoặc|hay|\/|,|-)?\s*sai|\(T\/F\)/iu
const NOT_GIVEN = /not given|no information|không có thông tin/iu
const REWRITE = /rewrite|viết lại|same meaning|means? (?:exactly )?the same|similar meaning|combine the|kết hợp (?:các )?câu|finish (?:each|the) (?:of the )?(?:following )?sentence|make sentences|cues|using the words? (?:given|in)/iu
const ESSAY = /write (?:an? |about |your )|viết (?:một )?(?:đoạn|bài|thư|email|luận)|essay|paragraph of|tự luận/iu
const CORRECTION = /mistake|error|tìm (?:và sửa )?lỗi|sửa lỗi|needs? correct/iu

// --- Options ---------------------------------------------------------------

type Chain = { start: number; parts: { label: Rich; body: Rich; starred: boolean }[] }

/** Finds "A. … B. … C. …" (or a) b) c)) anywhere in a question, on one line or several. */
export function findChain(text: Rich, lower = false): Chain | null {
  const label = lower ? /(^|\s)(\*?)([a-h])\s*[.)]\s*/g : /(^|\s)(\*?)([A-H])\s*[.)]\s*/g
  const found = [...text.text.matchAll(label)].map((m) => ({
    at: m.index + m[1].length,
    letterAt: m.index + m[1].length + m[2].length,
    end: m.index + m[0].length,
    index: m[3].toLowerCase().charCodeAt(0) - 97,
    starred: m[2] !== "",
  }))
  let best: typeof found = []
  found.forEach((first, i) => {
    if (first.index !== 0) return
    const chain = [first]
    for (const next of found.slice(i + 1)) {
      if (next.index === chain.length) chain.push(next)
      // A second "A." starts a new list.
      else if (next.index === 0) break
    }
    if (chain.length > best.length) best = chain
  })
  if (best.length < 2) return null
  return {
    start: best[0].at,
    parts: best.map((p, i) => ({
      label: slice(text, p.letterAt, p.letterAt + 1),
      body: trim(slice(text, p.end, best[i + 1]?.at ?? text.text.length)),
      starred: p.starred,
    })),
  }
}

/** The options a teacher marked as right: only when the marking singles some out. */
function markedOptions(parts: Chain["parts"], single: boolean): number[] {
  const tests: ((p: Chain["parts"][number]) => boolean)[] = [
    (p) => p.starred,
    (p) => Boolean(p.label.marks[0] & UNDERLINE),
    (p) => Boolean(p.label.marks[0] & COLOUR) || isMarked(p.body, COLOUR),
    (p) => isMarked(p.body, UNDERLINE),
    (p) => isMarked(p.body, BOLD),
    (p) => Boolean(p.label.marks[0] & BOLD),
  ]
  for (const test of tests) {
    const hits = parts.flatMap((p, i) => (test(p) ? [i] : []))
    if (hits.length > 0 && hits.length < parts.length && (!single || hits.length === 1)) return hits
  }
  return []
}

// --- Answer keys -----------------------------------------------------------

type KeyGroup = Map<number, string>

const cellNumber = (cell: Rich) => {
  const m = /^(?:câu|question)?\s*(\d{1,3})\s*[.:)]?$/iu.exec(cell.text.trim())
  return m ? Number(m[1]) : null
}

class KeyReader {
  readonly groups: KeyGroup[] = [new Map()]
  private last: number | null = null
  /** A line of bare numbers: the letters are on the next line (tables in a PDF). */
  private row: number[] | null = null

  private set(number: number, answer: string) {
    let group = this.groups[this.groups.length - 1]
    if (group.has(number)) {
      group = new Map()
      this.groups.push(group)
    }
    group.set(number, answer.trim())
    this.last = number
  }

  private newGroup() {
    if (this.groups[this.groups.length - 1].size > 0) this.groups.push(new Map())
    this.last = null
  }

  line(text: string) {
    const value = text.trim()
    if (!value) return
    const tokens = value.replace(/^(?:câu|question|đáp án|đ\/?a|answer)\s+(?=\S)/iu, "").split(/\s+/)
    const row = this.row
    this.row = null
    if (row && row.length === tokens.length && tokens.every((x) => /^[A-HĐST]$/u.test(x))) {
      row.forEach((n, i) => this.set(n, tokens[i]))
      return
    }
    if (tokens.length >= 2 && tokens.every((x) => /^\d{1,3}$/.test(x))) {
      this.row = tokens.map(Number)
      return
    }
    // "1.A 2.B 3.C" or "1-A, 2-B"
    const pairs = [...value.matchAll(/(?<![\p{L}\p{N}])(?:câu\s*)?(\d{1,3})\s*[.\-:)–]?\s*([A-H])(?![\p{L}\p{N}'’])/giu)].filter((m) => m[2] === m[2].toUpperCase())
    const covered = pairs.reduce((sum, m) => sum + m[0].replace(/\s/g, "").length, 0)
    if (pairs.length > 0 && covered >= value.replace(/[\s,;|]/g, "").length * 0.8) {
      for (const m of pairs) this.set(Number(m[1]), m[2])
      return
    }
    const numbered = PREFIXED.exec(value) ?? PLAIN.exec(value) ?? /^(\d{1,3})\s*[-–]\s*(?=\S)/.exec(value)
    if (!numbered) {
      if (NAMED_PART.test(value) || ROMAN.test(value) || /^bài\s+\d+/iu.test(value)) this.newGroup()
      else if (this.last !== null) this.append(value)
      return
    }
    // Several numbered answers on one line: "1. went   2. gone"
    let number = Number(numbered[1])
    let rest = value.slice(numbered[0].length)
    for (;;) {
      const next = new RegExp(`\\s(?:câu\\s*)?${number + 1}\\s*[.:)]\\s*(?=\\S)`, "iu").exec(rest)
      this.set(number, next ? rest.slice(0, next.index) : rest)
      if (!next) break
      rest = rest.slice(next.index + next[0].length)
      number++
    }
  }

  /** Text under an answer is its explanation, or the solution that names the letter. */
  private append(value: string) {
    const group = this.groups[this.groups.length - 1]
    if (this.last === null) return
    group.set(this.last, `${group.get(this.last) ?? ""}\n${value}`)
  }

  table(rows: Rich[][]) {
    let numbers: (number | null)[] | null = null
    let answers: string[][] = []
    const flush = () => {
      numbers?.forEach((n, i) => {
        const value = answers.map((r) => r[i]?.trim() ?? "").filter(Boolean).join(" ")
        if (n !== null && value) this.set(n, value)
      })
      numbers = null
      answers = []
    }
    for (const row of rows) {
      const cells = row.map(cellNumber)
      const count = cells.filter((c) => c !== null).length
      if (count >= 2 && count >= row.length - 1) {
        flush()
        numbers = cells
      } else if (numbers) {
        answers.push(row.map((c) => c.text))
      } else if (count >= 1 && row.length % 2 === 0 && row.every((c, i) => i % 2 === 1 || cells[i] !== null || !c.text.trim())) {
        // number | answer | number | answer
        for (let i = 0; i < row.length; i += 2) if (cells[i] !== null && row[i + 1].text.trim()) this.set(cells[i]!, row[i + 1].text)
      } else if (cells[0] !== null) {
        this.set(cells[0], row.slice(1).map((c) => c.text.trim()).filter(Boolean).join(" "))
      } else {
        for (const cell of row) this.line(cell.text)
      }
    }
    flush()
  }

  get size() {
    return this.groups.reduce((sum, g) => sum + g.size, 0)
  }
}

/** Is this table an answer key? (Numbers with letters or Đ/S.) */
function isKeyTable(rows: Rich[][]) {
  const cells = rows.flat().map((c) => c.text.trim()).filter(Boolean)
  const hits = cells.filter((c) => /^(?:câu\s*)?\d{1,3}\s*[.\-:)]?\s*[A-H]?$/iu.test(c) || /^[A-HĐST]$/u.test(c) || /^(?:câu|đáp án|đ\/?a|answer)$/iu.test(c))
  return cells.length >= 4 && hits.length / cells.length > 0.9 && cells.some((c) => /\d/.test(c)) && cells.some((c) => /[A-HĐST]$/u.test(c))
}

const TRUE_WORDS = /^(?:đúng|đ|true|t)$/iu
/** "Đ S Đ S", "ĐSĐS", "a) Đúng b) Sai": a list of true/false values. */
export function readTruthValues(value: string): boolean[] {
  const compact = value.replace(/[\s,;.\-–|]/g, "")
  if (/^[ĐSTF]{2,8}$/iu.test(compact)) return [...compact].map((c) => TRUE_WORDS.test(c))
  const tokens = [...value.matchAll(/(?<![\p{L}])(đúng|sai|true|false|đ|s|t|f)(?![\p{L}])/giu)].map((m) => m[1])
  return tokens.map((t) => TRUE_WORDS.test(t))
}

function letters(value: string): number[] {
  const chosen = CHOSEN.exec(value)
  const first = value.trim().split("\n")[0]
  const list = /^\(?([A-H](?:\s*(?:,|;|và|and|&)\s*[A-H])*)\)?(?![\p{L}\p{N}])/u.exec(first)
  const found = list ? list[1].match(/[A-H]/g)! : chosen ? [chosen[1].toUpperCase()] : []
  return [...new Set(found.map((l) => l.charCodeAt(0) - 65))]
}

// --- Areas -----------------------------------------------------------------

function areaOf(section: string, stem: string, type: ExamType, hasPassage: boolean): AreaCode | null {
  const pick = (text: string): AreaCode | null => {
    if (/prono?unc|phát âm/iu.test(text)) return "pronunciation"
    if (/stress|trọng âm/iu.test(text)) return "stress"
    if (/opposite|antonym|trái nghĩa/iu.test(text)) return "antonym"
    if (/sentence.{0,60}(?:closest|combines|same meaning)|closest.{0,40}(?:sentence|question)|combines/iu.test(text)) return "rewriting"
    if (/closest|synonym|(?:đồng|gần) nghĩa/iu.test(text)) return "synonym"
    if (CORRECTION.test(text)) return "error"
    if (/exchange|giao tiếp|suitable response|best response|tình huống/iu.test(text)) return "communication"
    if (/re-?arrange|reorder|correct order|sắp xếp|arrangement/iu.test(text)) return "ordering"
    if (/form of (?:the |each )?(?:given )?words?|word forms?|words? in (?:brackets|capitals)|dạng đúng của từ/iu.test(text)) return "word_form"
    return null
  }
  if (type === "essay") return "writing"
  if (/listen|recording|(?:^|[^\p{L}])nghe(?![\p{L}])|you will hear/iu.test(section)) return "listening"
  if (type === "sentence_transformation") return "rewriting"
  if (type === "error_correction") return "error"
  if (hasPassage) {
    const gapOnly = plainText(stem).replace(/[\s()_\d.]/g, "") === ""
    return gapOnly || /numbered blank|điền|fill in/iu.test(section) ? "cloze" : "reading"
  }
  const known = pick(section) ?? pick(stem)
  if (known) return known
  if (/read(?:ing)? |đọc hiểu/iu.test(section)) return "reading"
  // Other subjects: left open, results then group by question type.
  return /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/iu.test(stem) || !/[a-z]{3,}/i.test(stem) ? null : "vocabulary_grammar"
}

// --- Parts and questions ---------------------------------------------------

type RawQuestion = { number: number; group: number; lines: Rich[] }
type RawSection = { heading: Rich[]; body: Rich[]; questions: RawQuestion[] }

let counter = 0
const newId = () => `x${++counter}`

const isLetterHeading = (text: string) => /^[A-H]\s*[.):]\s+\S/.test(text) && SKILL_WORDS.test(text) && text.length < 80 && text === text.toUpperCase()

function splitSections(lines: Rich[]): { header: Rich[]; sections: RawSection[] } {
  const prefixed = lines.filter((l) => PREFIXED.test(l.text) && !RANGE.test(l.text)).length
  const plain = lines.filter((l) => PLAIN.test(l.text)).length
  const exercisesAreQuestions = prefixed + plain === 0
  const header: Rich[] = []
  const sections: RawSection[] = []
  // An object, so that open() can change what the loop below reads.
  const at: { section: RawSection | null; question: RawQuestion | null } = { section: null, question: null }
  let group = 0
  let lastNumber = 0
  // Within one part, "Câu 1" lines and "1." lines are not mixed.
  let style: "prefixed" | "plain" | null = null

  const open = (): RawSection => {
    const section: RawSection = { heading: [], body: [], questions: [] }
    sections.push(section)
    at.section = section
    at.question = null
    style = null
    return section
  }
  const optionsSeen = () => (at.question ? findChain(join(at.question.lines, "\n"))?.parts.length ?? 0 : 0)

  /** "B. Write a paragraph…" opens a part, unless it can be the next option of the question above. */
  const isLetterPart = (text: string) => {
    const m = /^([A-H])\s*[.):]\s+/.exec(text)
    if (!m || !INSTRUCTION.test(text.slice(m[0].length))) return false
    const { section, question } = at
    if (!question) return true
    const seen = optionsSeen()
    const others = section?.questions.filter((q) => q !== question) ?? []
    // "D. Listening to songs…" after A, B and C is an option, unless every question here has three.
    if (seen === m[1].charCodeAt(0) - 65) {
      const sizes = others.map((q) => findChain(join(q.lines, "\n"))?.parts.length ?? 0)
      if (sizes.length < 2 || sizes.some((n) => n !== seen)) return false
    }
    if (seen >= 3) return true
    if (m[1] !== "A") return !question.lines.some((l) => /(?:^|\s)A\s*[.)]/.test(l.text))
    return others.length > 0 && others.every((q) => !findChain(join(q.lines, "\n")))
  }

  for (const line of lines) {
    const text = line.text
    const strong: boolean = isLetterPart(text) || NAMED_PART.test(text) || (ROMAN.test(text) && !/^I\s/.test(text)) || isLetterHeading(text) || (/^bài\s+\d+\s*[.:]/iu.test(text) && !exercisesAreQuestions)
    const soft: boolean = !strong && (INSTRUCTION.test(text) || RANGE.test(text))
    const current = at.section
    const question = at.question

    if (strong || (soft && (!question || optionsSeen() >= 2 || text.length > 60))) {
      const fresh: boolean = current !== null && current.questions.length === 0 && (current.body.length === 0 || soft)
      const target = fresh ? current! : open()
      target.heading.push(line)
      continue
    }

    const match = RANGE.test(text)
      ? null
      : PREFIXED.exec(text) ?? CLOZE.exec(text) ?? (exercisesAreQuestions ? /^bài\s+(\d{1,3})\s*[.:]?\s*/iu.exec(text) : style === "prefixed" || (prefixed >= 3 && prefixed > plain && !current?.heading.length) ? null : PLAIN.exec(text))
    if (match) {
      const number = Number(match[1])
      const isPlain = !PREFIXED.test(text) && !CLOZE.test(text)
      // "1." inside a question that is already numbered "Câu 5" belongs to it.
      if (!(isPlain && style === "prefixed")) {
        style ??= isPlain ? "plain" : "prefixed"
        if (number <= lastNumber) group++
        lastNumber = number
        const owner = current ?? open()
        at.question = { number, group, lines: [slice(line, match[0].length)] }
        owner.questions.push(at.question)
        continue
      }
    }

    if (question) {
      const done = optionsSeen() >= 3
      // A long text after a finished question is the next passage.
      if (done && text.length > 160 && !/^[A-H]\s*[.)]/.test(text) && !INLINE_KEY.test(text) && !EXPLANATION.test(text) && !question.lines.some((l) => EXPLANATION.test(l.text))) {
        open().body.push(line)
      } else question.lines.push(line)
    } else if (current) current.body.push(line)
    else header.push(line)
  }
  return { header, sections }
}

/** Bold and italics in a question ("the word **they**"), unless the whole question is printed that way. */
function questionMarkup(r: Rich): string {
  let keep = UNDERLINE
  for (const mark of [BOLD, ITALIC]) if (!isMarked(r, mark)) keep |= mark
  return toMarkup(unmark(unmark(r, NUMBERED_GAP), GAP), keep)
}

const gaps = (text: string) => text.replace(NUMBERED_GAP, "($1) ___").replace(GAP, "___").replace(/___(?:\s*___)+/g, "___")

/** A reading text with its lines and formatting; formatting that covers all of it says nothing. */
function passageMarkup(r: Rich): string {
  let keep = FORMATS
  for (const mark of [BOLD, ITALIC, UNDERLINE]) if (isMarked(r, mark)) keep &= ~mark
  return gaps(toMarkup(unmark(unmark(r, NUMBERED_GAP), GAP), keep))
}

function wordLimits(text: string): [number | null, number | null] {
  const range = /(\d{2,3})\s*(?:-|–|to|đến)\s*(\d{2,3})\s*(?:words|từ)/iu.exec(text)
  if (range) return [Number(range[1]), Number(range[2])]
  const least = /(?:at least|minimum of|no (?:less|fewer) than|ít nhất|tối thiểu)\s*(\d{2,3})\s*(?:words|từ)/iu.exec(text)
  return [least ? Number(least[1]) : null, null]
}

function blankQuestion(number: number | null): ExamQuestion {
  return {
    id: newId(),
    number,
    type: "short_answer",
    prompt: "",
    options: [],
    correct: [],
    statements: [],
    values: [],
    accepted: [],
    sourceText: "",
    minWords: null,
    maxWords: null,
    explanation: "",
    area: null,
    points: 1,
    image: null,
  }
}

type SectionInfo = { text: string; passage: string; shared: string[] }

function buildQuestion(raw: RawQuestion, info: SectionInfo, keyText: string | undefined): ExamQuestion {
  const q = blankQuestion(raw.number)
  const explanation: string[] = []
  let answer = keyText
  let explaining = false
  const kept: Rich[] = []
  const images: number[] = []

  for (const original of raw.lines) {
    const { text: line, images: found } = takeImages(original)
    images.push(...found)
    const key = INLINE_KEY.exec(line.text)
    const reason = EXPLANATION.exec(line.text)
    if (key && !explaining) {
      answer = key[1]
      continue
    }
    if (reason) explaining = true
    if (explaining) {
      const text = reason ? reason[1] : line.text
      if (text) explanation.push(text)
      if (!answer && CHOSEN.test(line.text)) answer = CHOSEN.exec(line.text)![1]
      continue
    }
    if (line.text.trim()) kept.push(line)
  }
  q.image = images[0] ?? null

  // In an answer key, further lines explain the first one.
  if (answer?.includes("\n")) {
    const [first, ...more] = answer.split("\n")
    if (letters(first).length > 0 || !CHOSEN.test(answer)) {
      answer = first
      explanation.push(...more)
    } else {
      explanation.push(answer)
    }
  }
  q.explanation = explanation.join("\n").trim().slice(0, 5000)

  const body = join(kept, "\n")
  const truth = answer ? readTruthValues(answer) : []
  const isTruthSection = TF_SECTION.test(info.text)
  const statements = findChain(body, true)
  const upper = findChain(body)

  // Groups of statements a) b) c) d), each true or false.
  if (statements && statements.parts.length >= 2 && !upper && (isTruthSection || truth.length === statements.parts.length)) {
    q.type = "true_false"
    q.prompt = toMarkup(slice(body, 0, statements.start)) || `(${raw.number})`
    const marked = markedOptions(statements.parts, false)
    q.values = statements.parts.map((p, i) => {
      if (truth.length === statements.parts.length) return truth[i]
      const own = /[\s([–-]*(đúng|sai|true|false|[ĐS])[\s)\].]*$/u.exec(p.body.text)
      if (own && own[0] !== p.body.text) return TRUE_WORDS.test(own[1])
      return marked.length > 0 ? marked.includes(i) : null
    })
    q.statements = statements.parts.map((p) => toMarkup(p.body).replace(/[\s([–-]+(?:Đúng|Sai|True|False|Đ|S)[\s)\].]*$/u, ""))
    return q
  }

  const lowerIsChoice = !upper && statements && statements.parts.length >= 3 && (/choose|chọn|circle|khoanh/iu.test(info.text) || /^[a-h]$/i.test(answer?.trim() ?? ""))
  const chain = upper ?? (lowerIsChoice ? statements : null)
  if (chain) {
    q.type = "multiple_choice"
    q.prompt = gaps(questionMarkup(slice(body, 0, chain.start))) || (info.passage ? `(${raw.number}) ___` : info.text ? "" : `(${raw.number})`)
    q.options = chain.parts.map((p) => toMarkup(p.body))
    const fromKey = answer ? letters(lowerIsChoice ? answer.toUpperCase() : answer).filter((i) => i < q.options.length) : []
    q.correct = fromKey.length > 0 ? fromKey : markedOptions(chain.parts, true)
    if (q.correct.length > 1) q.type = "multiple_response"
    // The answer's own underlining must not give it away.
    if (chain.parts.some((p) => isMarked(p.body, UNDERLINE)) && !/prono?unc|phát âm|underlin|gạch chân/iu.test(info.text)) q.options = q.options.map(plainText)
    return q
  }

  const text = toMarkup(body)
  const key = answer?.trim() ?? ""
  if (info.shared.length > 0) {
    q.type = "multiple_choice"
    q.prompt = gaps(text) || `(${raw.number}) ___`
    q.options = info.shared
    q.correct = letters(key).filter((i) => i < info.shared.length).slice(0, 1)
    return q
  }
  if (isTruthSection || (truth.length === 1 && /^(?:true|false|đúng|sai|t|f|đ|s)[\s.]*$/iu.test(key))) {
    q.prompt = text.replace(/\s*(?:\(?\s*T\s*\/\s*F\s*\)?|_{2,}|…+|\.{4,})[\s_….]*$/u, "") || text
    if (NOT_GIVEN.test(info.text)) {
      q.type = "multiple_choice"
      q.options = ["True", "False", "Not given"]
      q.correct = /^(?:ng|not|no info|n)/iu.test(key) ? [2] : truth.length > 0 ? [truth[0] ? 0 : 1] : []
    } else {
      q.type = "true_false"
      q.statements = []
      q.values = [truth[0] ?? null]
    }
    return q
  }
  if (REWRITE.test(info.text)) {
    q.type = "sentence_transformation"
    const lines = text.split("\n").filter((l) => /[\p{L}\p{N}]/u.test(l))
    const clean = (l: string) => l.replace(/^[-=>→⇒\s]+/, "").replace(/[_…]+|\.{3,}/g, "").trim()
    q.sourceText = lines[0] ?? ""
    q.prompt = lines.slice(1).map(clean).filter(Boolean).join("\n")
    q.prompt = q.prompt ? `${q.prompt} …` : "…"
    q.accepted = key ? [splitAlternatives(key)] : []
    return q
  }
  const [min, max] = wordLimits(`${text} ${info.text}`)
  if (ESSAY.test(text) || (ESSAY.test(info.text) && !key)) {
    q.type = "essay"
    q.prompt = text
    q.minWords = min
    q.maxWords = max
    return q
  }
  q.prompt = gaps(text)
  const count = gapCount(q.prompt)
  if (count > 0) {
    q.type = "fill_blank"
    const parts = count > 1 ? key.split(/\s*(?:;|,|…|\.{3,}|\s[-–]\s|\|)\s*/).filter(Boolean) : [key]
    const pieces = count > 1 && parts.length !== count ? key.split(/\s*\/\s*/) : parts
    q.accepted = Array.from({ length: count }, (_, i) => (pieces.length === count && pieces[i] ? splitAlternatives(pieces[i]) : []))
    return q
  }
  if (CORRECTION.test(info.text)) {
    q.type = "error_correction"
    q.sourceText = q.prompt
    q.prompt = "…"
  }
  q.accepted = key ? [splitAlternatives(key)] : []
  return q
}

/** Reading "Câu 5" in part II needs the key's second list when numbers start again. */
function lookUp(keys: KeyReader, raw: RawQuestion, groups: number): string | undefined {
  const lists = keys.groups.filter((g) => g.size > 0)
  if (lists.length === groups && lists[raw.group]?.has(raw.number)) return lists[raw.group].get(raw.number)
  const hits = lists.filter((g) => g.has(raw.number))
  return hits.length === 1 && (groups === 1 || lists.length === 1) ? hits[0].get(raw.number) : groups === 1 ? hits[0]?.get(raw.number) : undefined
}

export function parseExam(blocks: Block[]): ExamDraft {
  // 1. Separate the answer key from the questions.
  const lines: Rich[] = []
  const keys = new KeyReader()
  let inKey = false
  let questions = 0
  for (const block of blocks) {
    if (block.kind === "table") {
      if (inKey || (questions > 0 && isKeyTable(block.rows))) keys.table(block.rows)
      else for (const row of block.rows) lines.push(trim(join(row.filter((c) => c.text), "   ")))
      continue
    }
    const { text } = block.line
    if (!inKey && questions > 0 && KEY_HEADING.test(text)) {
      inKey = true
      continue
    }
    if (inKey) keys.line(takeImages(block.line).text.text)
    else {
      if (PREFIXED.test(text) || PLAIN.test(text)) questions++
      if (text.trim() && !THE_END.test(text)) lines.push(block.line)
    }
  }

  // 2. Parts, questions and their answers.
  const { header, sections: raw } = splitSections(lines)
  const groups = new Set(raw.flatMap((s) => s.questions.map((q) => q.group))).size
  const sections: ExamSection[] = []

  for (const part of raw) {
    const images: number[] = []
    const clean = (list: Rich[]) =>
      list.flatMap((l) => {
        const taken = takeImages(l)
        images.push(...taken.images)
        return taken.text.text.trim() ? [taken.text] : []
      })
    const heading = clean(part.heading)
    const body = clean(part.body)
    const [first = "", ...rest] = heading.map((l) => toMarkup(l))
    const splitAt = first.length > 140 ? first.search(/[.:]\s/) : -1
    let title = splitAt > 0 && splitAt < 140 ? first.slice(0, splitAt + 1) : first.length > 140 ? "" : first
    const instructions = [...(title === first ? [] : [first.slice(title.length).trim()]), ...rest]

    const bodyRich = join(body, "\n")
    const sharedChain = part.questions.length > 0 && !part.questions.some((q) => findChain(join(q.lines, "\n"))) ? findChain(bodyRich) : null
    const shared = sharedChain && sharedChain.parts.length >= 3 && sharedChain.parts.every((p) => p.body.text) ? sharedChain.parts.map((p) => toMarkup(p.body)) : []
    const bodyOnly = shared.length > 0 ? slice(bodyRich, 0, sharedChain!.start) : bodyRich
    const bodyText = toMarkup(bodyOnly)
    const headingText = plainText([title, ...instructions].join(" "))
    const isPassage = bodyText.length > 160 || bodyText.search(NUMBERED_GAP) >= 0
    if (!isPassage && bodyText) instructions.push(bodyText)
    const info: SectionInfo = { text: isPassage ? headingText : `${headingText} ${plainText(bodyText)}`, passage: isPassage ? passageMarkup(bodyOnly) : "", shared }

    let list = part.questions.map((q) => buildQuestion(q, info, lookUp(keys, q, groups)))
    if (list.length === 0) {
      const numbered = [...bodyText.matchAll(NUMBERED_GAP)].map((m) => Number(m[1]))
      if (numbered.length > 0) {
        // Gaps inside a text, with no question lines of their own.
        list = [...new Set(numbered)].map((n) => {
          const q = blankQuestion(n)
          q.type = "fill_blank"
          q.prompt = `(${n}) ___`
          const key = keys.groups.map((g) => g.get(n)).find(Boolean)?.split("\n")[0].trim()
          q.accepted = [key ? splitAlternatives(key) : []]
          return q
        })
      } else if (ESSAY.test(info.text) || ESSAY.test(bodyText)) {
        const q = blankQuestion(null)
        q.type = "essay"
        q.prompt = [...instructions, ...(isPassage ? [bodyText] : [])].join("\n").trim()
        if (!q.prompt) {
          q.prompt = title.replace(/^(?:[A-H]|[IVX]+|\d+)\s*[.):]\s+/, "")
          title = ""
        }
        ;[q.minWords, q.maxWords] = wordLimits(`${headingText} ${bodyText}`)
        list = [q]
        instructions.length = 0
        info.passage = ""
      }
    }
    if (list.length === 0) continue
    for (const q of list) {
      q.area = areaOf(info.text, plainText(q.prompt), q.type, Boolean(info.passage))
      // "Choose the word whose underlined part…" questions have only options.
      if (!q.prompt) q.prompt = instructions.at(-1)?.slice(0, 300) || title || `(${q.number})`
      if (q.prompt === "…" && q.type === "error_correction") q.prompt = instructions.at(-1)?.slice(0, 300) || title || "…"
    }
    sections.push({
      id: newId(),
      title: plainText(title),
      instructions: instructions.join("\n").slice(0, 5000),
      passage: info.passage.length > 30000 ? plainText(info.passage).slice(0, 30000) : info.passage,
      needsAudio: list.some((q) => q.area === "listening"),
      image: images[0] ?? null,
      questions: list,
    })
  }

  // 3. The heading of the paper.
  const top = header.map((l) => plainText(toMarkup(l))).filter(Boolean)
  const title = top.find((l) => /đề|kiểm tra|bài tập|test|exam|unit/iu.test(l) && l.length <= 150) ?? top.find((l) => l.length <= 150) ?? ""
  const minutes = /(\d{2,3})\s*(?:phút|minutes|mins)/iu.exec(top.join(" "))
  return { title: title.replace(/\s+/g, " ").trim(), minutes: minutes ? Number(minutes[1]) : null, sections }
}
