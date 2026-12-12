// Floating all-day dates. Never convert a deadline through the viewer's UTC
// offset, including across DST changes or midnight on the other side of Earth.
export function localDay(d = new Date()) {
  return (
    String(d.getFullYear()).padStart(4, '0') +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  )
}
export function date(day: string) {
  return new Date(day + 'T12:00:00.000Z')
}
export function plus(day: string, delta: number) {
  const d = date(day)
  d.setUTCDate(d.getUTCDate() + delta)
  return d.toISOString().slice(0, 10)
}
export function month(day: string, shift = 0) {
  const d = date(day)
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + shift)
  return d.toISOString().slice(0, 10)
}
export function cells(day: string) {
  const start = month(day)
  const first = plus(start, -((date(start).getUTCDay() + 6) % 7))
  return Array.from({ length: 42 }, (_, j) => plus(first, j))
}
export function format(
  day: string,
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' },
) {
  return date(day).toLocaleDateString(undefined, { timeZone: 'UTC', ...options })
}
export function relative(day: string, today = localDay()) {
  if (day === today) return 'Today'
  if (day === plus(today, 1)) return 'Tomorrow'
  if (day === plus(today, -1)) return 'Yesterday'
  return format(day, {
    day: 'numeric',
    month: 'short',
    year: day.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
  })
}
export function safeDate(day: string) {
  return day >= '1900-01-01' && day <= '9998-12-31'
}
