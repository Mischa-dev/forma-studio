// Each page is a single, color-managed-by-the-browser JPEG. All shot names,
// user text and artwork are pixels. No external fonts, URLs or PDF actions.
export function contactBook(jpegs: Blob[], w: number, h: number) {
  const parts: BlobPart[] = [],
    offsets: number[] = [0]
  let bytes = 0
  function write(s: string | Blob) {
    parts.push(s)
    bytes += typeof s === 'string' ? s.length : s.size
  }
  function object(i: number) {
    offsets[i] = bytes
    write(i + ' 0 obj\n')
  }
  write('%PDF-1.4\n')
  object(1)
  write('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')
  object(2)
  write(
    '<< /Type /Pages /Count ' +
      jpegs.length +
      ' /Kids [' +
      jpegs.map((_, n) => 3 + 3 * n + ' 0 R').join(' ') +
      '] >>\nendobj\n',
  )
  for (const [n, file] of jpegs.entries()) {
    const k = 3 + 3 * n
    object(k)
    write(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Shot ' +
        (k + 1) +
        ' 0 R >> >> /Contents ' +
        (k + 2) +
        ' 0 R >>\nendobj\n',
    )
    object(k + 1)
    write(
      '<< /Type /XObject /Subtype /Image /Width ' +
        w +
        ' /Height ' +
        h +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' +
        file.size +
        ' >>\nstream\n',
    )
    write(file)
    write('\nendstream\nendobj\n')
    const commands = 'q\n595 0 0 842 0 0 cm\n/Shot Do\nQ\n'
    object(k + 2)
    write('<< /Length ' + commands.length + ' >>\nstream\n' + commands + 'endstream\nendobj\n')
  }
  const pos = bytes
  write('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n')
  for (const n of offsets.slice(1)) write(String(n).padStart(10, '0') + ' 00000 n \n')
  write('trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + pos + '\n%%EOF\n')
  return new Blob(parts, { type: 'application/pdf' })
}
