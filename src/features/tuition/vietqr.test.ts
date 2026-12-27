import { describe, expect, it } from "vitest"

import { crc16, transferContent, vietQrPayload } from "@/features/tuition/vietqr"

describe("VietQR", () => {
  const payload = vietQrPayload({ bin: "970403", account: "0011012345678", amount: 180000, content: "HD2026-00012" })

  it("carries bank, account, amount and content", () => {
    expect(payload.startsWith("00020101021238570010A00000072701270006970403011300110123456780208QRIBFTTA53037045406180000")).toBe(true)
    expect(payload).toContain("5802VN6216" + "0812HD2026 00012" + "6304")
  })

  it("ends with the CRC of everything before it", () => {
    expect(payload.slice(-4)).toBe(crc16(payload.slice(0, -4)))
  })

  it("computes the checksum of a known VietQR code", () => {
    const sample = "00020101021238570010A00000072701270006970403011300110123456780208QRIBFTTA530370454061800005802VN62340107NPS68690819thanh toan don hang6304"
    expect(crc16(sample)).toBe("2E2E")
  })

  it("strips what banks do not accept", () => {
    expect(transferContent("Học phí HĐ-01: Đỗ Ánh")).toBe("Hoc phi HD 01 Do Anh")
    expect(transferContent("x".repeat(40))).toHaveLength(25)
  })
})
