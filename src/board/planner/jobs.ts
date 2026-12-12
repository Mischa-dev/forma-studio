import type { Item } from '../../suite/model'
import type { Job } from './schema'

export function rows(i: Item): Job[] {
  if (i.jobs) return i.jobs
  // Pre-planner checklists use line number IDs until first edited. Every
  // collaborator must independently derive the same IDs from an old file.
  return (i.text || '')
    .split('\n')
    .slice(0, 1000)
    .map((name, k) => ({
      name,
      id: 'row_' + k,
      stage: i.checks?.[k] ? 'Done' : 'To do',
    }))
}
export const fields = (jobs: Job[]) => ({
  jobs,
  text: jobs.map((j) => j.name).join('\n'),
  checks: jobs.map((j) => j.stage === 'Done'),
})
export function taskY(i: Item, index: number) {
  const size = i.size || 24
  return (
    Math.min(28, i.w * 0.071, i.h * 0.15) + Math.min(26, size * 1.04) * 1.74 + size * (1.65 + 2.12 * index)
  )
}
export function updated(i: Item, jobs: Job[]) {
  return { ...fields(jobs), h: Math.max(i.h, taskY(i, jobs.length - 1) + (i.size || 24) * 1.6) }
}
export function toggleJob(i: Item, n: number) {
  return fields(rows(i).map((j, k) => (n === k ? { ...j, stage: j.stage === 'Done' ? 'To do' : 'Done' } : j)))
}
export function lines(i: Item, text: string, makeId: () => string) {
  const before = rows(i),
    next = text.split('\n').slice(0, 1000)
  const match = new Map<string, number[]>()
  before.forEach((j, index) => {
    const arr = match.get(j.name) || []
    arr.push(index)
    match.set(j.name, arr)
  })
  // Keep stable IDs for unchanged lines before trying to match renames.
  // Thus inserting at line 1 doesn't move Alice's due date onto a new task.
  const exact = next.map((name) => match.get(name)?.shift())
  const unused = new Set(before.map((_, k) => k))
  for (const k of exact) if (k !== undefined) unused.delete(k)
  const jobs = next.map((name, index): Job => {
    const found = exact[index]
    if (found !== undefined) return before[found]
    if (unused.has(index)) {
      unused.delete(index)
      return { ...before[index], name }
    }
    return { id: makeId(), name, stage: 'To do' }
  })
  return updated(i, jobs)
}
