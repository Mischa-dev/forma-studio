import { table } from '../../suite/table'
import { plus } from './calendar'
import type { AgendaRow, Work } from './work'

type Entry = AgendaRow & {
  boardId: string
  board: string
  notes?: string
  location?: string
  status?: string
}
export function spreadsheet(rows: Work[]) {
  return table([
    ['Item', 'Type', 'Source', 'Status', 'Stage', 'Assigned to', 'Due date', 'Priority', 'Location', 'Notes'],
    ...rows.map((w) => [
      w.name,
      w.label,
      w.source,
      w.status || w.stage,
      w.stage,
      w.owner,
      w.due,
      w.priority || 'Normal',
      w.location,
      w.notes,
    ]),
  ])
}
const encoder = new TextEncoder()
function text(s: string) {
  return s
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .replace(/[\\,;]/g, '\\$&')
    .replace(/\r\n?|\n/g, '\\n')
}
function fold(line: string) {
  // RFC 5545 uses octets. Do not break a multi-byte character or count the
  // CRLF as part of the 75-byte limit. Include the continuation space.
  let out = '',
    size = 0
  for (const c of line) {
    const n = encoder.encode(c).length
    if (n + size > 75) {
      out += '\r\n '
      size = 1
    }
    out += c
    size += n
  }
  return out
}
export async function calendar(items: Entry[], now = new Date()) {
  const rows = items.filter((w) => w.due && w.stage !== 'Done')
  if (!rows.length) throw Error('Set a due date on an open item to create a calendar.')
  if (!crypto.subtle) throw Error('Calendar files require HTTPS or localhost. You can still export CSV.')
  const stamp = now.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Forma//Production planner//EN',
    'CALSCALE:GREGORIAN',
  ]
  const events = await Promise.all(
    rows.map(async (w) => {
      // Repeat exports identify the same all-day event. Do not distribute deep
      // links or the original project identifier to third-party calendar tools.
      const raw = await crypto.subtle.digest('SHA-256', encoder.encode('forma:' + w.boardId + ':' + w.key))
      const id = Array.from(new Uint8Array(raw).slice(0, 16), (v) => v.toString(16).padStart(2, '0')).join('')
      return [
        'BEGIN:VEVENT',
        'UID:' + id + '@planner.forma.local',
        'DTSTAMP:' + stamp,
        'DTSTART;VALUE=DATE:' + w.due!.replaceAll('-', ''),
        'DTEND;VALUE=DATE:' + plus(w.due!, 1).replaceAll('-', ''),
        'SUMMARY:' + text(w.name),
        'TRANSP:TRANSPARENT',
        'PRIORITY:' + { High: 1, Normal: 5, Low: 9 }[w.priority || 'Normal'],
        'DESCRIPTION:' +
          text(
            [w.board, w.kind + ' · ' + (w.status || w.stage), w.owner && 'Assigned to ' + w.owner, w.notes]
              .filter(Boolean)
              .join('\n'),
          ),
        ...(w.location ? ['LOCATION:' + text(w.location)] : []),
        'END:VEVENT',
      ]
    }),
  )
  return [...lines, ...events.flat(), 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n'
}
