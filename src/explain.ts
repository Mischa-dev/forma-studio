import { demo } from './demo/flag'

// Browsers and libraries fail with messages written for programmers. Say what
// happened and what to do next. Messages Forma writes itself pass through.
let report: ((e: unknown) => void) | undefined
/** Keep the original error for a problem report when its text is replaced. */
export function onFault(fn: (e: unknown) => void) {
  report = fn
}
const generic =
  'Something went wrong inside Forma. Try again. If it keeps happening, ' +
  (demo ? 'download a copy of your project and reload the page.' : 'use Report a problem.')

function translate(e: Error): string | undefined {
  const { name, message } = e
  if (/dynamically imported module|Importing a module script failed|error loading dynamically/i.test(message))
    return 'Part of Forma didn’t load. Check your connection, then reload the page.'
  if (/^(Failed to fetch|Load failed|NetworkError\b.*|fetch failed)$/i.test(message))
    return 'Forma couldn’t reach the server. Check your connection, then try again.'
  if (/^Invalid project data|^Invalid loop range$/.test(message))
    return 'Part of this song is damaged, or it was made by a newer version of Forma. Try another copy of the file or an earlier version.'
  switch (name) {
    case 'ZodError':
    case '$ZodError':
      return 'Part of this project is damaged, or it was made by a newer version of Forma. Try another copy of the file or an earlier version.'
    case 'SyntaxError':
      return 'This file is damaged or incomplete. Try another copy of it.'
    case 'QuotaExceededError':
      return /space|storage/i.test(message) && !/quota/i.test(message)
        ? message
        : 'This device is out of space. Delete something you no longer need, then try again.'
    case 'NotAllowedError':
      return 'The browser blocked this. Allow it in the site settings beside the web address, then try again.'
    case 'NotFoundError':
      return /device/i.test(message)
        ? 'No microphone was found. Plug one in or choose one in your computer’s sound settings, then try again.'
        : 'That file has moved or was deleted. Choose it again.'
    case 'NotReadableError':
      return /source|device|audio|video/i.test(message)
        ? 'Another app may be using the microphone or camera. Close it, then try again.'
        : 'The browser couldn’t read that file. If it’s in cloud storage, download it to this device first.'
    case 'EncodingError':
      return 'This file couldn’t be read. Try saving it as a PNG, JPEG, WAV, MP3 or MP4.'
    case 'RangeError':
      if (/array|buffer|allocation|memory/i.test(message))
        return 'This needs more memory than the browser has free. Close other tabs or use a smaller file, then try again.'
      return generic
    case 'TypeError':
    case 'ReferenceError':
    case 'InvalidStateError':
      return generic
  }
  if (!message.trim()) return generic
}
export function errorText(e: unknown, fallback = generic) {
  if (!(e instanceof Error || e instanceof DOMException)) return typeof e === 'string' && e ? e : fallback
  const text = translate(e)
  if (text && text !== e.message) report?.(e)
  return text || e.message
}
/** Longer messages stay up long enough to read. */
export const readingTime = (message: string) => Math.min(10000, Math.max(3400, 1200 + message.length * 62))
