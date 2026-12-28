import { describe, expect, it } from "vitest"

import { parseWordList, wordKey } from "./word-list"

describe("word list import", () => {
  it("reads Vietnamese headers, quotes and labels", () => {
    const { rows, errors } = parseWordList('\uFEFFTừ,Phiên âm,Từ loại,Nghĩa tiếng Việt,Ví dụ,Từ đồng nghĩa,Trình độ,Chủ đề\r\nbreak up,/breɪk ʌp/,cụm động từ,"chia tay, tan vỡ","He said ""no"", then\nleft.",split; part,b1,Tình bạn\r\n')
    expect(errors).toEqual([])
    expect(rows).toEqual([
      { word: "break up", ipa: "/breɪk ʌp/", partOfSpeech: "phrasal_verb", meaningVi: "chia tay, tan vỡ", example: 'He said "no", then\nleft.', synonyms: ["split", "part"], cefrLevel: "b1", topic: "Tình bạn" },
    ])
  })

  it("reads semicolon files with English headers and optional columns missing", () => {
    expect(parseWordList("word;part of speech;meaning\ncat;noun;con mèo").rows).toMatchObject([{ word: "cat", partOfSpeech: "noun", meaningVi: "con mèo", cefrLevel: null, topic: "" }])
  })

  it("names the line that is wrong", () => {
    const { rows, errors } = parseWordList("word,part of speech,meaning,level\ncat,noun,con mèo,B1\n\ndog,thing,con chó,B1\n,noun,x,\nox,noun,bò,B9")
    expect(rows).toHaveLength(1)
    expect(errors.map((e) => e.line)).toEqual([4, 5, 6])
    expect(parseWordList("a,b\n1,2").errors[0].line).toBe(1)
    expect(parseWordList("word,part of speech,meaning").errors).toHaveLength(1)
  })

  it("treats the same word and part of speech as one entry", () => {
    expect(wordKey(" Book ", "noun")).toBe(wordKey("book", "noun"))
    expect(wordKey("book", "noun")).not.toBe(wordKey("book", "verb"))
  })
})
