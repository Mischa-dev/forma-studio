import { home, request } from '../home'
import { deviceReview } from '../suite/storage'
import { change, subject, requestSchema, type Action, type Page } from './model'
export const me = () => (home.hosted ? home.user : 'You')
export async function review(id: string, input: Action) {
  const parsed = requestSchema.safeParse(input)
  if (!parsed.success) throw Error('Check the message or simplify your drawing.')
  const action = parsed.data
  if (home.hosted) return (await request('review', { id, ...action })) as Page
  let error: unknown
  const page = await deviceReview<Page>(id, (rows) => {
    const last = Math.max(0, ...rows.map((n) => n.stamp))
    if (action.action === 'list')
      return { result: { stamp: last, ...(last === action.since ? {} : { rows }) } }
    const stamp = Math.max(last + 1, Date.now())
    const newest = Math.max(0, ...rows.map((n) => n.seq))
    // By time, so that notes written on two devices never share a number.
    const seq = Math.max(newest + 1, Date.now())
    try {
      const next = change(
        rows.find((r) => r.seq === subject(action)),
        action,
        me(),
        seq,
        stamp,
        rows.filter((r) => !r.removed).length,
      )
      const all = next.seq === seq ? [...rows, next] : rows.map((n) => (next.seq === n.seq ? next : n))
      const keep = new Set(all.filter((n) => !n.removed).map((r) => r.parent))
      const active = all.filter(
        (n) => !n.removed || keep.has(n.seq) || n.stamp === stamp || n.seq === newest,
      )
      return { rows: active, result: { stamp, rows: active, focus: next.parent || next.seq } }
    } catch (e) {
      error = e
      return { result: { stamp: last } }
    }
  })
  if (error) throw error
  return page
}
