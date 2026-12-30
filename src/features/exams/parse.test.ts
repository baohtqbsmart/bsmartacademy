import { strToU8, zipSync } from "fflate"
import { describe, expect, it } from "vitest"

import { readDocx } from "@/features/exams/docx"
import { gapCount, problemOf, toDatabase, withPoints } from "@/features/exams/exam"
import { parseExam, readTruthValues } from "@/features/exams/parse"
import { dropRunningLines, layoutPage, type PdfPiece } from "@/features/exams/pdf"
import { append, BOLD, ITALIC, rich, UNDERLINE, type Block } from "@/features/exams/rich"

// All texts below were written for these tests.

const lines = (text: string): Block[] =>
  text
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => ({ kind: "line", line: rich(l.trim()) }))
const parse = (text: string) => parseExam(lines(text))
const questions = (exam: ReturnType<typeof parseExam>) => exam.sections.flatMap((s) => s.questions)

// --- A Word file built by hand ---------------------------------------------

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;")
const run = (text: string, props = "") => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`
const p = (...runs: string[]) => `<w:p>${runs.join("")}</w:p>`
const numbered = (id: number, ...runs: string[]) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr></w:pPr>${runs.join("")}</w:p>`
const table = (rows: string[][]) => `<w:tbl>${rows.map((r) => `<w:tr>${r.map((c) => `<w:tc>${p(run(c))}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`
const U = '<w:u w:val="single"/>'
const RED = '<w:color w:val="FF0000"/>'
const B = "<w:b/>"

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
function docx(body: string, numbering = "") {
  return zipSync({
    "word/document.xml": strToU8(`<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>`),
    "word/numbering.xml": strToU8(`<w:numbering>${numbering}</w:numbering>`),
    "word/_rels/document.xml.rels": strToU8('<Relationships><Relationship Id="r1" Target="media/a.png"/><Relationship Id="r2" Target="media/b.wmf"/></Relationships>'),
    "word/media/a.png": PNG,
    "word/media/b.wmf": new Uint8Array([1, 2, 3]),
  })
}
const list = (id: number, format: string, text: string) =>
  `<w:abstractNum w:abstractNumId="${id}"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/></w:lvl></w:abstractNum><w:num w:numId="${id}"><w:abstractNumId w:val="${id}"/></w:num>`

describe("Word files", () => {
  it("keeps underlined letters, automatic numbers and the answers marked in the file", () => {
    const file = readDocx(
      docx(
        p(run("ĐỀ KIỂM TRA 45 PHÚT")) +
          p(run("Mark the letter A, B, C or D to indicate the word whose underlined part differs from the other three in pronunciation.", B)) +
          numbered(1) +
          p(run("A. "), run("h"), run("ea", U), run("d"), run("\tB. br"), run("ea", U), run("d"), run("\tC. m"), run("ea", U), run("t", RED), run("\tD. d"), run("ea", U), run("th")) +
          numbered(1, run("Choose the odd one.")) +
          numbered(2, run("cat")) +
          numbered(2, run("dog", RED)) +
          numbered(2, run("table")),
        list(1, "decimal", "Câu %1.") + list(2, "upperLetter", "%1.")
      )
    )
    const exam = parseExam(file.blocks)
    expect(exam.title).toBe("ĐỀ KIỂM TRA 45 PHÚT")
    expect(exam.minutes).toBe(45)
    const [first, second] = questions(exam)
    expect(first.options).toEqual(["h<u>ea</u>d", "br<u>ea</u>d", "m<u>ea</u>t", "d<u>ea</u>th"])
    expect(first.area).toBe("pronunciation")
    expect(second).toMatchObject({ prompt: "Choose the odd one.", options: ["cat", "dog", "table"], correct: [1] })
  })

  it("reads the underlined letter of the right option, tables, formulas and pictures", () => {
    const math = "<m:oMath><m:f><m:num><m:r><m:t>x+1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f><m:sSup><m:e><m:r><m:t>y</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:oMath>"
    const file = readDocx(
      docx(
        p(run("Câu 1. Tính "), math, '<w:r><w:drawing><a:blip r:embed="r1"/></w:drawing></w:r>') +
          p(run("A", U), run(". 1   B. 2   C. 3   D. 4")) +
          p(run("Câu 2. H"), run("2", '<w:vertAlign w:val="subscript"/>'), run("O là gì?"), '<w:r><w:object><v:imagedata r:id="r2"/></w:object></w:r>') +
          p(run("A. Nước  B. Muối  C. Đường")) +
          table([["Câu", "1", "2"], ["Đáp án", "A", "A"]])
      )
    )
    expect(file.notes).toEqual(["unreadable_images"])
    const [first, second] = questions(parseExam(file.blocks))
    expect(first).toMatchObject({ prompt: "Tính (x+1)/2y²", correct: [0], image: 0, options: ["1", "2", "3", "4"] })
    expect(second).toMatchObject({ prompt: "H₂O là gì?", correct: [0] })
  })
})

describe("exam papers", () => {
  const paper = parse(`
SỞ GIÁO DỤC VÀ ĐÀO TẠO
ĐỀ THI THỬ TIẾNG ANH
Thời gian làm bài: 50 phút
Mark the letter A, B, C, or D on your answer sheet to indicate the word that differs from the other three in the position of primary stress in each of the following questions.
Question 1. A. happy   B. begin   C. listen   D. open
Question 2: A. teacher
B. doctor
C. police
D. farmer
Mark the letter A, B, C, or D to indicate the correct answer to each of the following questions.
Question 3. She ______ to school every day.
A. go   B. goes   C. going   D. gone
Mark the letter A, B, C, or D to indicate the word OPPOSITE in meaning to the underlined word in the following question.
Question 4. The room is very quiet.
A. noisy   B. calm   C. clean   D. small
Read the following passage and mark the letter A, B, C, or D to indicate the correct answer to each of the questions from 5 to 6.
Minh lives in a small village near the sea. Every morning he helps his mother feed the chickens and then rides his old bicycle to school. After class he often swims with his friends until the sun goes down behind the hills.
Question 5. Where does Minh live?
A. in a city   B. near the sea   C. on a hill   D. at school
Question 6. How does he go to school?
A. by bus   B. on foot   C. by bicycle   D. by boat
----- THE END -----
ĐÁP ÁN
1.B 2.C 3.B 4.A 5.B 6.C
`)

  it("splits parts, finds the key and names what each question tests", () => {
    expect(paper).toMatchObject({ title: "ĐỀ THI THỬ TIẾNG ANH", minutes: 50 })
    expect(paper.sections.map((s) => s.questions.length)).toEqual([2, 1, 1, 2])
    const all = questions(paper)
    expect(all.map((q) => q.correct)).toEqual([[1], [2], [1], [0], [1], [2]])
    expect(all.map((q) => q.area)).toEqual(["stress", "stress", "vocabulary_grammar", "antonym", "reading", "reading"])
    expect(all[2].prompt).toBe("She ___ to school every day.")
    expect(paper.sections[3].passage).toMatch(/^Minh lives/)
    expect(all.every((q) => problemOf(q) === null)).toBe(true)
  })

  it("a passage with numbered gaps gets its questions", () => {
    const exam = parse(`
Read the passage and choose the word that best fits each of the numbered blanks.
Lan is a student. She (1) ______ in Hue with her parents. Every summer she goes (2) ______ the beach with her cousins and they build castles in the sand all day long.
Question 1. A. live   B. lives   C. lived   D. living
Question 2. A. to   B. at   C. in   D. on
Fill in each blank with ONE suitable word.
My brother likes football. He plays (3) _____ his friends every Sunday and (4) _____ is very happy when his team wins the match.
KEY
1. B  2. A
3. with
4. he
`)
    expect(exam.sections).toHaveLength(2)
    expect(exam.sections[0].passage).toContain("(1) ___ in Hue")
    expect(exam.sections[0].questions[0]).toMatchObject({ prompt: "(1) ___", correct: [1], area: "cloze" })
    expect(exam.sections[1].questions).toMatchObject([
      { type: "fill_blank", number: 3, accepted: [["with"]] },
      { type: "fill_blank", number: 4, accepted: [["he"]] },
    ])
  })

  it("the three-part MOET format: numbers start again in every part", () => {
    const exam = parse(`
PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn. Thí sinh trả lời từ câu 1 đến câu 2. Mỗi câu hỏi thí sinh chỉ chọn một phương án.
Câu 1. Giá trị của 2 + 3 là
A. 4.   B. 5.   C. 6.   D. 7.
Câu 2. Số nào là số nguyên tố?
A. 4.   B. 6.   C. 7.   D. 9.
PHẦN II. Câu trắc nghiệm đúng sai. Trong mỗi ý a), b), c), d) ở mỗi câu, thí sinh chọn đúng hoặc sai.
Câu 1. Cho số 12.
a) 12 chia hết cho 2.
b) 12 chia hết cho 5.
c) 12 lớn hơn 10.
d) 12 là số lẻ.
PHẦN III. Câu trắc nghiệm trả lời ngắn. Thí sinh trả lời từ câu 1 đến câu 1.
Câu 1. Tính 3 : 2.
HƯỚNG DẪN GIẢI
PHẦN I
1.B 2.C
PHẦN II
Câu 1: a) Đúng b) Sai c) Đúng d) Sai
PHẦN III
Câu 1: 1,5
`)
    const all = questions(exam)
    expect(all.map((q) => q.type)).toEqual(["multiple_choice", "multiple_choice", "true_false", "short_answer"])
    expect(all[0].correct).toEqual([1])
    expect(all[2]).toMatchObject({ prompt: "Cho số 12.", values: [true, false, true, false] })
    expect(all[2].statements).toHaveLength(4)
    expect(all[3].accepted).toEqual([["1,5"]])
    expect(toDatabase(all[2], "moet").content).toMatchObject({ scale: "moet" })
    expect(toDatabase(all[2], "cambridge").content).not.toHaveProperty("scale")
    expect(questions(withPoints(exam, "moet", "b1", true)).map((q) => q.points)).toEqual([0.25, 0.25, 1, 0.5])
    expect(questions(withPoints(exam, "cambridge", "b1", false)).map((q) => q.points)).toEqual([1, 1, 4, 1])
  })

  it("answers under each question, with explanations", () => {
    const [q] = questions(
      parse(`
Câu 1: Thủ đô của Việt Nam là
A. Huế
B. Hà Nội
C. Đà Nẵng
Đáp án: B
Giải thích: Hà Nội là thủ đô.
Câu 2: 1 + 1 = ?
A. 1
B. 2
Lời giải: Ta có 1 + 1 = 2.
Chọn B.
`)
    )
    expect(q).toMatchObject({ options: ["Huế", "Hà Nội", "Đà Nẵng"], correct: [1], explanation: "Hà Nội là thủ đô." })
  })

  it("rewriting, word forms, true/false, listening and writing parts", () => {
    const exam = parse(`
PART 1. LISTENING
Listen to the talk and decide whether the statements are True or False.
1. The museum opens at nine.
2. Tickets are free for children.
PART 2. GRAMMAR
Give the correct form of the words in brackets.
3. She is a very ________ girl. (help)
PART 3. WRITING
A. Rewrite the following sentences so that the meaning stays the same.
4. I last saw him in May.
→ I haven't ______________________
B. Write a paragraph of 80-100 words about your best friend.
ANSWER KEY
1. T
2. F
3. helpful
4. I haven't seen him since May.
`)
    const all = questions(exam)
    expect(all.map((q) => q.type)).toEqual(["true_false", "true_false", "fill_blank", "sentence_transformation", "essay"])
    expect(all.map((q) => q.area)).toEqual(["listening", "listening", "word_form", "rewriting", "writing"])
    expect(exam.sections[0].needsAudio).toBe(true)
    expect(all[0].values).toEqual([true])
    expect(all[2].accepted).toEqual([["helpful"]])
    expect(all[3]).toMatchObject({ sourceText: "I last saw him in May.", prompt: "I haven't …" })
    expect(toDatabase(all[3], "moet").answer).toEqual({ accepted: ["I haven't seen him since May.", "seen him since May."], strict: true })
    expect(all[4]).toMatchObject({ minWords: 80, maxWords: 100 })
  })

  it("says what is missing instead of guessing", () => {
    const [choice, gap] = questions(parse("Câu 1. Chọn số lớn nhất.\nA. 1   B. 2   C. 3\nCâu 2. She ____ tall."))
    expect(problemOf(choice)).toBe("no_answer")
    expect(gapCount(gap.prompt)).toBe(1)
    expect(problemOf(gap)).toBe("no_answer")
  })
})

describe("answer lists", () => {
  it.each([
    ["Đ S Đ S", [true, false, true, false]],
    ["ĐSSĐ", [true, false, false, true]],
    ["a) Đúng, b) Sai", [true, false]],
    ["a-T b-F c-T", [true, false, true]],
    ["B", []],
  ])("%s", (text, expected) => expect(readTruthValues(text)).toEqual(expected))

  it("key tables: numbers above letters, or side by side", () => {
    const cell = (s: string) => rich(s)
    const base = lines("Câu 1. a?\nA. x  B. y\nCâu 2. b?\nA. x  B. y")
    const wide = parseExam([...base, { kind: "table", rows: [["1", "2"].map(cell), ["B", "A"].map(cell)] }])
    const tall = parseExam([...base, ...lines("ĐÁP ÁN"), { kind: "table", rows: [["1", "B"].map(cell), ["2", "A"].map(cell)] }])
    for (const exam of [wide, tall]) expect(questions(exam).map((q) => q.correct)).toEqual([[1], [0]])
  })
})

describe("reading texts", () => {
  const exam = (): Block[] => {
    const title = rich("A QUIET TOWN", BOLD)
    const first = rich("Few people live here. ")
    append(first, rich("They walk to work.", BOLD))
    append(first, rich(" It is "))
    append(first, rich("tiny", UNDERLINE))
    append(first, rich("."))
    const last = rich("Visitors like it, too.", ITALIC)
    append(last, rich(" They come by boat in spring, stay for a week and buy bread, honey and small wooden toys from the two shops near the harbour."))
    return [
      ...lines("Read the following passage and choose the best answer to each question."),
      ...[title, first, last].map((line): Block => ({ kind: "line", line })),
      ...lines(`Question 1. What is the town like?
A. big
B. small
C. noisy
D. Listening to songs is popular there.
Question 2. Who likes it?
A. visitors
B. nobody
C. cats
D. dogs
------ THE END ------`),
    ]
  }

  it("keep their paragraphs, bold, italics and underlining", () => {
    const parsed = parseExam(exam())
    expect(parsed.sections).toHaveLength(1)
    expect(parsed.sections[0].passage).toBe("<b>A QUIET TOWN</b>\nFew people live here. <b>They walk to work.</b> It is <u>tiny</u>.\n<i>Visitors like it, too.</i> They come by boat in spring, stay for a week and buy bread, honey and small wooden toys from the two shops near the harbour.")
  })

  it("an option that starts like a heading stays an option, and THE END is no answer", () => {
    const all = questions(parseExam(exam()))
    expect(all.map((q) => q.options.length)).toEqual([4, 4])
    expect(all[0].options[3]).toBe("Listening to songs is popular there.")
    expect(all[1].options[3]).toBe("dogs")
  })
})

describe("PDF pages", () => {
  const piece = (text: string, x: number, y: number, width = text.length * 5): PdfPiece => ({ text, x, y, width, height: 10, bold: false })

  it("puts pieces back into lines, with gaps between options", () => {
    const page = layoutPage([piece("B. two", 200, 680), piece("Câu 1. ", 50, 700), piece("How many?", 85, 700), piece("A. one", 50, 680)], 600)
    expect(page.map((l) => l.text)).toEqual(["Câu 1. How many?", "A. one   B. two"])
  })

  it("reads two columns one after the other", () => {
    const page = layoutPage([piece("Câu 1. a", 50, 700), piece("Câu 3. c", 320, 700), piece("Câu 2. b", 50, 650), piece("Câu 4. d", 320, 650)], 600)
    expect(page.map((l) => l.text)).toEqual(["Câu 1. a", "Câu 2. b", "Câu 3. c", "Câu 4. d"])
  })

  it("drops page numbers and running heads, never options", () => {
    const pages = [1, 2, 3].map((n) => [rich("Trường THCS A"), rich(`Câu ${n}. x`), rich("A. 1   B. 2"), rich(`Trang ${n}/3`)])
    expect(dropRunningLines(pages).map((l) => l.text)).toEqual(["Câu 1. x", "A. 1   B. 2", "Câu 2. x", "A. 1   B. 2", "Câu 3. x", "A. 1   B. 2"])
  })
})
