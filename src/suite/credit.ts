import { z } from 'zod'

// Public attribution, never retrieval URLs, access tokens or local media paths.
const line = (n: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(n)
    .regex(/^[^\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+$/u)
const link = line(480).refine((s) => {
  if (s === '/instruments/LICENSE.txt') return true
  try {
    const u = new URL(s)
    return (
      /^https:\/\//.test(s) &&
      !u.username &&
      !u.password &&
      !u.hash &&
      (!u.search || (u.hostname === 'commons.wikimedia.org' && /^\?curid=\d+$/.test(u.search)))
    )
  } catch {
    return false
  }
})
// Commons may include a language or referral suffix in a license deed.
// Keep the official public path only, independently from the source page.
export function commonsLicense(value: string) {
  const root = value.split(/[?#]/, 1)[0].replace(/^http:/, 'https:')
  return /^https:\/\/creativecommons\.org\//.test(root) && link.safeParse(root).success ? root : undefined
}
export const creditSchema = z
  .object({
    title: line(256),
    creator: line(300),
    license: line(80),
    source: link.optional(),
    licenseUrl: link.optional(),
    changes: line(300).optional(),
  })
  .strict()
export type Credit = z.infer<typeof creditSchema>
const credits = new WeakMap<Blob, Credit>()
export function attachCredit<T extends Blob>(file: T, credit?: Credit) {
  if (credit) credits.set(file, creditSchema.parse(credit))
  return file
}
export const creditOf = (file: Blob) => credits.get(file)
export function creditText(c: Credit) {
  return [c.title, c.creator, c.license, c.source, c.licenseUrl, c.changes && 'Edits: ' + c.changes]
    .filter(Boolean)
    .join(' · ')
}
export function originOf(file: Blob) {
  const credit = creditOf(file)
  return credit ? { origin: creditText(credit) } : {}
}
export function creditsFile(sources: { name: string; credit?: Credit }[]) {
  return sources
    .flatMap((s) => (s.credit ? [s.name.replace(/[\r\n]+/g, ' ') + '\n' + creditText(s.credit)] : []))
    .join('\n\n')
}
