/**
 * VietQR transfer code (NAPAS, EMVCo merchant-presented QR): the family scans
 * it in any Vietnamese banking app and account, amount and content are filled
 * in. The payload is built here, so no account detail leaves the site.
 */
export type TransferDetails = { bin: string; account: string; amount: number; content: string }

const field = (id: string, value: string) => `${id}${String(value.length).padStart(2, "0")}${value}`

/** CRC-16/CCITT-FALSE over the payload, as the EMVCo specification asks. */
export function crc16(text: string) {
  let crc = 0xffff
  for (const char of text) {
    crc ^= char.charCodeAt(0) << 8
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc.toString(16).toUpperCase().padStart(4, "0")
}

/** Banks accept plain letters, digits and spaces: "Học phí HĐ-01" -> "Hoc phi HD 01". */
export function transferContent(text: string, max = 25) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim()
}

export function vietQrPayload({ bin, account, amount, content }: TransferDetails) {
  const beneficiary = field("00", bin) + field("01", account)
  const body = [
    field("00", "01"),
    field("01", "12"),
    field("38", field("00", "A000000727") + field("01", beneficiary) + field("02", "QRIBFTTA")),
    field("53", "704"),
    field("54", String(Math.round(amount))),
    field("58", "VN"),
    field("62", field("08", transferContent(content))),
    "6304",
  ].join("")
  return body + crc16(body)
}
