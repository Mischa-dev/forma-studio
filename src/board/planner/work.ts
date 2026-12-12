import { type Doc, type Item, type Point, type Shot, shotStatus, item, nano } from '../../suite/model'
import { story, shotName, shotNo } from '../../suite/shotPlan'
import { type Job, type Stage, jobSchema } from './schema'
import { rows, updated } from './jobs'
import { plus } from './calendar'

type ShotState = (typeof shotStatus)[number]
const frameStages: Record<ShotState, Stage> = {
  Planned: 'To do',
  Ready: 'In progress',
  Filmed: 'Review',
  Approved: 'Done',
  Reshoot: 'In progress',
}
const frameState: Record<Stage, ShotState> = {
  'To do': 'Planned',
  'In progress': 'Ready',
  Review: 'Filmed',
  Done: 'Approved',
}
export type Work = Job & {
  key: string
  card: string
  source: string
  kind: 'Task' | 'Shot'
  locked: boolean
  status?: ShotState
  location?: string
  label: string
  color: string
}
export type Edit = Partial<
  Pick<Work, 'name' | 'notes' | 'owner' | 'stage' | 'due' | 'priority' | 'status' | 'location'>
>
export const keyOf = (card: string, id: string) => card + '.' + id
export function work(d: Doc): Work[] {
  if (d.kind !== 'board') return []
  const out: Work[] = []
  for (const i of d.items)
    if (i.type === 'tasks' && !i.hidden) {
      const jobs = rows(i)
      jobs.forEach((j, k) => {
        if (!j.name.trim()) return
        out.push({
          ...j,
          card: i.id,
          source: i.name,
          key: keyOf(i.id, j.id),
          kind: 'Task',
          locked: i.locked,
          label: 'Task ' + (k + 1),
          color: i.color,
        })
      })
    }
  story(d).forEach((i, k) => {
    const a = i.shot || {},
      status = a.status || 'Planned'
    out.push({
      key: keyOf(i.id, 'shot'),
      id: 'shot',
      card: i.id,
      name: shotName(i, k),
      kind: 'Shot',
      label: 'Shot ' + shotNo(k),
      source: a.framing || 'Storyboard',
      locked: i.locked,
      stage: frameStages[status],
      status,
      due: a.due,
      notes: a.direction,
      owner: a.owner,
      priority: a.priority,
      color: i.color,
      location: a.location,
    })
  })
  return out
}
export const editKeys = ['name', 'notes', 'owner', 'stage', 'due', 'priority', 'status', 'location'] as const
export const changed = (a: Edit, b: Edit): Edit =>
  Object.fromEntries(editKeys.filter((k) => a[k] !== b[k]).map((k) => [k, b[k]]))
export function propose(w: Work, p: Edit): Work {
  const row = { ...w, ...p }
  if (w.kind === 'Shot') {
    if (p.status !== undefined) row.stage = frameStages[p.status]
    else if (p.stage !== undefined && p.stage !== w.stage) row.status = frameState[p.stage]
  }
  return row
}
export function change(d: Doc, job: Work, patch: Edit, force = false) {
  const current = work(d).find((j) => j.key === job.key)
  if (!current) throw Error('This item was moved or removed. Close it and choose a different item.')
  if (current.locked) throw Error('Unlock this card on the canvas before editing it.')
  const next = propose(current, patch)
  const conflict = editKeys.some((k) => k in patch && current[k] !== job[k] && next[k] !== current[k])
  if (conflict && !force)
    throw Error('This field changed while you were editing. Check the latest version or use your changes.')
  if (
    !next.name.trim() ||
    !jobSchema.safeParse(next).success ||
    (next.kind === 'Shot' && next.name.length > 256)
  )
    throw Error('Check the title and due date.')
  const items = d.items.map((i) => {
    if (i.id !== job.card) return i
    if (job.kind === 'Shot') {
      // Preserve omitted fields exactly. Synthesizing an implicit "Planned"
      // value during an unrelated edit can overwrite a concurrent status change.
      const shot: Shot = { ...i.shot }
      if ('owner' in patch) shot.owner = next.owner
      if ('due' in patch) shot.due = next.due
      if ('priority' in patch) shot.priority = next.priority
      if ('notes' in patch) shot.direction = next.notes
      if ('location' in patch) shot.location = next.location
      if ('status' in patch || 'stage' in patch) shot.status = next.status
      return { ...i, name: 'name' in patch ? next.name : i.name, shot }
    }
    const jobs = rows(i).map((j) => (j.id === current.id ? jobSchema.parse(next) : j))
    const delta = updated(i, jobs)
    if (delta.text.length > 32000)
      throw Error('This checklist is full. Shorten a task or move it to a new list.')
    return { ...i, ...delta }
  })
  return { ...d, items }
}
export function complete(job: Work): Edit {
  return { stage: job.stage === 'Done' ? (job.kind === 'Shot' ? 'Review' : 'To do') : 'Done' }
}
export function remove(d: Doc, job: Work) {
  const card = d.items.find((i) => i.id === job.card)
  if (!card || card.type !== 'tasks' || card.locked) throw Error('Choose an unlocked checklist to change.')
  const jobs = rows(card).filter((j) => j.id !== job.id)
  return { ...d, items: d.items.map((i) => (i === card ? { ...i, ...updated(i, jobs) } : i)) }
}
export function blankTask(stage: Stage = 'To do', due?: string): Job {
  return { id: nano(), name: '', stage, due }
}
export function insert(d: Doc, steps: Job[], card: string, title: string, center: Point) {
  if (!steps.length || steps.some((q) => !q.name.trim())) throw Error('Give each task a name.')
  const jobs = steps.map((q) => jobSchema.parse(q))
  if (card) {
    const i = d.items.find((q) => q.id === card)
    if (!i || i.locked || i.type !== 'tasks')
      throw Error('This checklist is unavailable. Choose a different list.')
    const list = [...rows(i).filter((q) => q.name.trim()), ...jobs]
    const delta = updated(i, list)
    if (list.length > 1000 || delta.text.length > 32000)
      throw Error('This checklist is full. Create a new one instead.')
    return { card, doc: { ...d, items: d.items.map((q) => (q === i ? { ...q, ...delta } : q)) } }
  }
  if (!title.trim()) throw Error('Give your new checklist a name.')
  if (d.items.length >= 3000) throw Error('This board is full. Add to an existing checklist instead.')
  const width = 493,
    first = item('tasks', title.slice(0, 160), {
      x: center.x,
      y: center.y,
      w: width,
      h: 213,
      size: 23,
      color: '#32353e',
    })
  const layer: Item = { ...first, ...updated(first, jobs) }
  // Search for a free space close to the current view. Leave the current
  // storyboard frames and other reference cards untouched.
  const occupied = (x: number, y: number) =>
    d.items.some(
      (i) =>
        !i.hidden &&
        !i.from &&
        Math.abs(i.x - x) < (i.w * i.scale + layer.w) / 2 + 38 &&
        Math.abs(i.y - y) < (i.h * i.scale + layer.h) / 2 + 38,
    )
  let found = false
  for (let r = 0; r < 10 && !found; r++) {
    for (let dy = -r; dy <= r && !found; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
        const x = center.x + dx * (layer.w + 64),
          y = center.y + dy * (layer.h + 64)
        if (!occupied(x, y)) {
          layer.x = Math.round(x)
          layer.y = Math.round(y)
          found = true
          break
        }
      }
  }
  if (!found) layer.x = Math.max(0, ...d.items.map((i) => i.x + (i.w * i.scale) / 2)) + width
  return { card: layer.id, doc: { ...d, items: [...d.items, layer] } }
}
export const plans = {
  'Release a single': [
    ['Pick the final take', 0],
    ['Balance the mix on headphones and speakers', 1],
    ['Master and check the exported WAV', 3],
    ['Finish cover art and credits', 4],
    ['Cut a vertical teaser', 5],
    ['Review the package together', 6],
    ['Release day', 7],
  ],
  'Shoot a video': [
    ['Agree on the storyboard', 0],
    ['Confirm locations and permission', 1],
    ['Check equipment and call times', 2],
    ['Record the shots and room tone', 3],
    ['Back up footage in two places', 3],
    ['Make a rough cut', 4],
    ['Add sound, color and captions', 6],
    ['Review the final export', 7],
  ],
  'Design cover art': [
    ['Collect references and choose a palette', 0],
    ['Set a type direction', 1],
    ['Prepare artwork and credits', 2],
    ['Review at thumbnail size', 3],
    ['Export square and vertical versions', 4],
  ],
  'Record a song': [
    ['Set the key, tempo and guide track', 0],
    ['Record the rhythm section', 1],
    ['Choose vocal takes and harmonies', 2],
    ['Check timing and tuning', 3],
    ['Listen for noise and clicks', 3],
    ['Print stems and a safety copy', 4],
  ],
} as const
export function template(name: keyof typeof plans, day: string, owner: string) {
  return plans[name].map(([name, n]) => ({
    ...blankTask('To do', day ? plus(day, n) : undefined),
    name,
    owner: owner || undefined,
  }))
}
export type AgendaRow = Pick<Work, 'key' | 'name' | 'kind' | 'stage' | 'due' | 'priority' | 'owner'>
export function schedule(d: Doc): AgendaRow[] {
  return work(d)
    .filter((w) => w.stage !== 'Done' && (w.owner || w.due))
    .map(({ key, name, kind, stage, due, priority, owner }) => ({
      key,
      name: name.slice(0, 256),
      kind,
      stage,
      due,
      priority,
      owner,
    }))
}
export function order<T extends Pick<Work, 'due' | 'priority' | 'stage'>>(a: T, b: T) {
  const p = { High: 1, Normal: 2, Low: 3 }
  return (
    Number(a.stage === 'Done') - Number(b.stage === 'Done') ||
    (a.due || 'z').localeCompare(b.due || 'z') ||
    p[a.priority || 'Normal'] - p[b.priority || 'Normal']
  )
}
