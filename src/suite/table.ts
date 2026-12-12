// UTF-8 BOM for Windows spreadsheet readers. Quoting alone doesn't stop a
// spreadsheet from executing user-entered formulas.
export function table(rows: (string | number | undefined)[][]) {
  return (
    '\uFEFF' +
    rows
      .map((row) =>
        row
          .map((value) => {
            const s = String(value ?? '')
            const guard = /^[\s\uFEFF]*[=+\-@]/.test(s) ? "'" : ''
            return '"' + guard + s.replaceAll('"', '""') + '"'
          })
          .join(','),
      )
      .join('\r\n') +
    '\r\n'
  )
}
