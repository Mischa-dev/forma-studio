import type { ServerResponse } from 'node:http'
// One range at a time is enough for HTML media seeks. The caller has already
// checked project access before looking up any user file length.
export function rangeFor(res: ServerResponse, size: number, range?: string) {
  let start = 0,
    end = size - 1
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
    if (match?.[1]) {
      start = Number(match[1])
      if (match[2]) end = Math.min(end, Number(match[2]))
    } else if (match?.[2]) start = Math.max(0, size - Number(match[2]))
    else start = size
    if (!Number.isSafeInteger(start) || start > end) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
      return
    }
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
  }
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('Content-Length', end - start + 1)
  return { start, end }
}
