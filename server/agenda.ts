import type { DatabaseSync } from 'node:sqlite'
import { schedule, type AgendaRow } from '../src/board/planner/work'
import type { Doc } from '../src/suite/model'
import { validID } from '../src/suite/model'

// Materialized per-board summaries. The library stays light, and opening a
// schedule never transfers project bodies, production notes or reference media.
const page = 250
export function agendaTables(db: DatabaseSync) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS board_schedule(doc TEXT,part INTEGER,summary TEXT,PRIMARY KEY(doc,part));',
  )
}
export function indexPlan(db: DatabaseSync, id: string, doc: Doc) {
  if (doc.kind !== 'board') return
  const rows = schedule(doc)
  db.prepare('DELETE FROM board_schedule WHERE doc=?').run(id)
  const insert = db.prepare('INSERT INTO board_schedule(doc,part,summary) VALUES(?,?,?)')
  for (let n = 0; n < Math.max(rows.length, 1); n += page)
    insert.run(id, n / page, JSON.stringify(rows.slice(n, n + page)))
}
type Query = { ids?: unknown; start?: number; part?: number }
export function agenda(
  db: DatabaseSync,
  user: string,
  can: (id: string, user: string) => boolean,
  input: Query,
) {
  const { ids, start = 0, part = 0 } = input
  if (
    !Array.isArray(ids) ||
    !ids.every(validID) ||
    ids.length > 64 ||
    !Number.isSafeInteger(start) ||
    start < 0 ||
    start > ids.length ||
    !Number.isSafeInteger(part) ||
    part < 0
  )
    return
  const query = db.prepare(
    'SELECT part,summary FROM board_schedule WHERE doc=? AND part>=? ORDER BY part LIMIT 5',
  )
  const entries: { id: string; rows: AgendaRow[] }[] = []
  let pages = 0
  for (let i = start; i < ids.length; i++) {
    const id = ids[i]
    if (!can(id, user)) continue
    const first = i === start ? part : 0
    let chunks = query.all(id, first)
    if (!chunks.length && !first) {
      // Boards created before the planner have no index. Fill it once, only
      // after checking the requesting account's current access to that project.
      const old = db.prepare("SELECT spec FROM documents WHERE id=? AND kind='board'").get(id)
      if (!old) continue
      indexPlan(db, id, JSON.parse(String(old.spec)))
      chunks = query.all(id, 0)
    }
    for (const chunk of chunks) {
      if (pages >= 4) return { entries, next: { start: i, part: chunk.part } }
      const rows = JSON.parse(String(chunk.summary))
      if (!rows.length) continue
      pages++
      entries.push({ id, rows })
    }
  }
  return { entries }
}
