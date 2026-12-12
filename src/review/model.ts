import { z } from 'zod'

const id = z.int().positive()
const key = z.string().min(1).max(128)
const coordinate = z.number().min(-1e7).max(1e7)
const point = z.object({ x: coordinate, y: coordinate })
const time = z.number().min(0).max(1e6)
const size = z.number().positive().max(2e7)
export const inkTools = ['Pin', 'Pen', 'Arrow', 'Box', 'Ellipse'] as const
const line = z.object({
  kind: z.enum(['Pen', 'Arrow', 'Box', 'Ellipse']),
  color: z.string().regex(/^#[a-fA-F0-9]{6}$/),
  points: z.array(point).min(2).max(768),
})
// Drawing coordinates are in project space. Store original dimensions so
// the same annotations align on another display, zoom level or resolution.
export const anchorSchema = z
  .object({
    kind: z.enum(['studio', 'photo', 'video', 'board']),
    label: z.string().max(160),
    at: time.optional(),
    until: time.optional(),
    item: key.optional(),
    track: key.optional(),
    name: z.string().max(256).optional(),
    offset: time.optional(),
    clock: time.optional(),
    source: key.optional(),
    w: size.optional(),
    h: size.optional(),
    pose: z
      .object({
        x: coordinate,
        y: coordinate,
        angle: coordinate,
        w: size,
        h: size,
        flipX: z.boolean(),
        flipY: z.boolean(),
      })
      .optional(),
    pin: point.optional(),
    drawing: z.array(line).max(24).optional(),
  })
  .refine(
    (a) =>
      (a.drawing?.reduce((n, l) => n + l.points.length, 0) || 0) <= 900 &&
      (a.until === undefined || (a.at !== undefined && a.until >= a.at)),
  )
export type Anchor = z.infer<typeof anchorSchema>
export type Line = z.infer<typeof line>
export type InkTool = (typeof inkTools)[number]
export type Point = { x: number; y: number }
export type Note = {
  seq: number
  message: string
  author: string
  created: number
  parent?: number
  anchor?: Anchor
  edited?: number
  resolvedBy?: string
  stamp: number
  actor: string
  removed?: boolean
}
export type Thread = Note & { replies: Note[]; latest: number }
const message = z.string().trim().min(1).max(500)
export const requestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list'), since: z.int().nonnegative().optional() }),
  z.object({ action: z.literal('post'), message, anchor: anchorSchema.optional(), parent: id.optional() }),
  z.object({ action: z.literal('edit'), seq: id, message, stamp: id }),
  z.object({ action: z.literal('resolve'), seq: id, resolved: z.boolean() }),
  z.object({ action: z.literal('remove'), seq: id }),
])
export type Action = z.infer<typeof requestSchema>
export type Mutation = Exclude<Action, { action: 'list' }>
export type Page = { stamp: number; rows?: Note[]; focus?: number }
export function subject(action: Mutation) {
  return action.action === 'post' ? action.parent : action.seq
}
export function change(
  n: Note | undefined,
  action: Mutation,
  user: string,
  seq: number,
  stamp: number,
  count: number,
): Note {
  if (!n && subject(action)) throw Error('That note no longer exists.')
  if (action.action === 'post') {
    if (count >= 1500)
      throw Error('This project has reached the 1,500 note limit. Remove some older messages first.')
    if (n && (n.parent || n.resolvedBy)) throw Error('Reopen this thread before replying.')
    return {
      seq,
      stamp,
      actor: user,
      author: user,
      message: action.message,
      created: stamp,
      ...(n ? { parent: n.seq } : action.anchor ? { anchor: action.anchor } : {}),
    }
  }
  if (!n) throw Error('Note unavailable.')
  const next = { ...n, stamp, actor: user }
  if (action.action === 'resolve') {
    if (n.parent) throw Error('Select a conversation first.')
    if (action.resolved) next.resolvedBy = user
    else delete next.resolvedBy
    return next
  }
  if (n.author !== user || n.removed) throw Error('You can only change your own messages.')
  if (action.action === 'edit') {
    if (n.stamp !== action.stamp)
      throw Error('The note changed. Close the edit and check the latest message.')
    return { ...next, edited: stamp, message: action.message }
  }
  delete next.anchor
  delete next.edited
  return { ...next, removed: true, message: '' }
}
export function threads(rows: Note[]) {
  const children = new Map<number, Note[]>()
  for (const note of rows) {
    if (!note.parent || note.removed) continue
    const replies = children.get(note.parent) || []
    replies.push(note)
    children.set(note.parent, replies)
  }
  return rows
    .flatMap((row): Thread[] => {
      if (row.parent) return []
      const replies = (children.get(row.seq) || []).sort((a, b) => a.created - b.created)
      if (row.removed && !replies.length) return []
      return [{ ...row, replies, latest: Math.max(row.stamp, ...replies.map((x) => x.stamp)) }]
    })
    .sort((a, b) => b.latest - a.latest)
}
