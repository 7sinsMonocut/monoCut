// A small PDF writer: one JPEG per page with a line of text above it.
export interface PdfPage {
  jpeg: Uint8Array
  w: number
  h: number
  title: string
}
export function pdf(pages: PdfPage[]) {
  const enc = new TextEncoder(),
    parts: Uint8Array[] = [],
    at: number[] = []
  let size = 0
  const put = (x: string | Uint8Array) => {
    const b = typeof x === 'string' ? enc.encode(x) : x
    parts.push(b)
    size += b.length
  }
  const object = (id: number, head: string, body?: Uint8Array) => {
    at[id] = size
    put(`${id} 0 obj\n${head}\n`)
    if (body) (put('stream\n'), put(body), put('\nendstream\n'))
    put('endobj\n')
  }
  // Built-in PDF fonts only cover basic Latin; other titles are drawn into the picture anyway.
  const latin = (s: string) => s.replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, '\\$&')
  put('%PDF-1.4\n')
  object(1, '<< /Type /Catalog /Pages 2 0 R >>')
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`)
  object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  pages.forEach((p, i) => {
    const id = 4 + i * 3,
      W = 612,
      H = Math.min(14000, Math.round((W * p.h) / p.w) + 24)
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F 3 0 R >> /XObject << /I ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`)
    const body = enc.encode(`BT /F 11 Tf 8 ${H - 16} Td (${latin(p.title)}) Tj ET q ${W} 0 0 ${H - 24} 0 0 cm /I Do Q`)
    object(id + 1, `<< /Length ${body.length} >>`, body)
    object(id + 2, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg)
  })
  const start = size,
    count = at.length
  put(`xref\n0 ${count}\n0000000000 65535 f \n`)
  for (let i = 1; i < count; i++) put(String(at[i]).padStart(10, '0') + ' 00000 n \n')
  put(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`)
  return new Blob(parts as BlobPart[], { type: 'application/pdf' })
}
