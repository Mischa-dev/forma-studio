import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { DatabaseSync } from 'node:sqlite'
import { agenda, agendaTables, indexPlan } from '../server/agenda'
import { blank, docSchema, item, nano, type Doc } from '../src/suite/model'
import { mergeDoc } from '../src/suite/merge'
import { rows, lines, fields, toggleJob } from '../src/board/planner/jobs'
import {
  work,
  schedule,
  insert,
  change,
  template,
  complete,
  remove,
  blankTask,
} from '../src/board/planner/work'
import { calendar, spreadsheet } from '../src/board/planner/export'
import { cells, month, plus } from '../src/board/planner/calendar'
import { csv } from '../src/suite/shotPlan'

const center = { x: 200, y: 350 }
const sample = (): Doc => ({
  ...blank('board'),
  items: [
    item('tasks', 'Production', { text: 'Cut 1\nCut 2\nCut 3', checks: [true, false, false] }),
    item('frame', 'Tracking', { shot: { location: 'River', direction: 'Track left', take: 'B' } }),
  ],
})
test('Legacy checklists keep their assignments when inserting, renaming, removing, and checking rows', () => {
  const base = sample()
  const q = work(base)
  assert.deepEqual(
    q.map((w) => w.stage),
    ['Done', 'To do', 'To do', 'To do'],
  )
  const next = change(base, q[1], { due: '2032-02-29', owner: 'Alex', priority: 'High' })
  const card = next.items[0]
  const reflow = { ...card, ...lines(card, 'New\nCut 1\nCut 2\nCut 3', nano) }
  const final = { ...reflow, ...lines(reflow, 'New\nCut 1\nRetouch\nCut 3', nano) }
  const moved = rows(final)[2]
  assert.deepEqual(
    [moved.id, moved.owner, moved.name, moved.priority, moved.due],
    [q[1].id, 'Alex', 'Retouch', 'High', '2032-02-29'],
  )
  assert.equal(toggleJob(final, 2).jobs[2].stage, 'Done')
  assert.equal(final.checks?.[1], true)
  const result = remove({ ...base, items: [final] }, q[1])
  assert.equal(result.items[0].text, 'New\nCut 1\nCut 3')
  assert.equal(schedule(result).length, 0)
  assert.ok(docSchema.safeParse(result).success)
})
test('Shot stages keep camera details, locked cards refuse changes, hidden tasks stay out of the schedule', () => {
  const d = sample()
  const last = work(d).at(-1)!
  const filmed = change(d, last, { stage: 'Review', due: '2027-12-08', owner: 'A', priority: 'High' })
  assert.equal(filmed.items[1].shot?.status, 'Filmed')
  assert.equal(filmed.items[1].shot?.direction, 'Track left')
  assert.equal(work(filmed).at(-1)?.location, 'River')
  assert.ok(csv(filmed).includes('"2027-12-08","High"'))
  assert.equal(schedule(filmed).length, 1)
  assert.throws(() => change(filmed, last, complete(last)), /changed/)
  const current = work(filmed).at(-1)!
  const accepted = change(filmed, current, complete(current))
  assert.equal(accepted.items[1].shot?.status, 'Approved')
  assert.equal(accepted.items[1].shot?.take, 'B')
  assert.equal(schedule(accepted).length, 0)
  filmed.items[1].locked = true
  assert.throws(() => change(filmed, last, { stage: 'Review' }), /Unlock/)
  filmed.items[1].hidden = true
  assert.equal(schedule(filmed).length, 0)
  assert.equal(work(filmed).length, 3)
})
test('Concurrent checklist and shot edits merge at row and field granularity', () => {
  const d = sample()
  const [, a, b, shot] = work(d)
  const group = change(d, a, { due: '2032-02-29', owner: 'Red' })
  const mine = change(change(group, b, { stage: 'Review' }), shot, { owner: 'Pat' })
  const theirs = change(change(d, a, { stage: 'Done' }), shot, { status: 'Ready', location: 'Hill' })
  const combined = mergeDoc(d, mine, theirs)
  const r = work(combined)
  assert.deepEqual(
    [r[1].owner, r[1].stage, r[2].stage, r[3].owner, r[3].status, r[3].location],
    ['Red', 'Done', 'Review', 'Pat', 'Ready', 'Hill'],
  )
  assert.throws(() => change(combined, a, { owner: 'Blue' }), /changed/)
  assert.equal(work(change(combined, a, { owner: 'Blue' }, true))[1].due, '2032-02-29')
  assert.ok(docSchema.safeParse(combined).success)
  const one = insert(d, [{ ...blankTask(), name: 'One' }], a.card, '', center).doc
  const two = insert(d, [{ ...blankTask(), name: 'Two' }], a.card, '', center).doc
  const both = work(mergeDoc(d, one, two))
  assert.deepEqual(
    both
      .filter((w) => w.kind === 'Task')
      .map((w) => w.name)
      .sort(),
    ['Cut 1', 'Cut 2', 'Cut 3', 'One', 'Two'],
  )
})
test('A new plan gets its own card, keeps original cards in place and uses valid all-day dates', () => {
  const d = sample()
  const p = insert(d, template('Release a single', '2028-02-25', 'Taylor'), '', 'First record', center)
  assert.equal(work(p.doc).length, 11)
  assert.equal(work(p.doc)[7].due, '2028-03-01')
  assert.ok(docSchema.safeParse(p.doc).success)
  assert.equal(p.doc.items[0], d.items[0])
  const card = p.doc.items[2]
  assert.ok(card.x !== center.x || card.y !== center.y)
  const dates = cells('2028-02-20')
  assert.equal(dates[0], '2028-01-31')
  assert.equal(dates.length, 42)
  assert.equal(month('2024-01-31', 1), '2024-02-01')
  assert.equal(plus('2027-03-14', 1), '2027-03-15')
  assert.throws(() => change(d, work(d)[0], { due: '2023-02-29' }))
})
test('Calendar export folds UTF-8, escapes text, excludes finished work and hides project IDs', async () => {
  const d = sample(),
    id = nano(),
    clock = new Date('2028-01-31T16:00:00Z')
  const q = {
    ...work(d)[1],
    board: 'On, air; vol. 1',
    name: '=π🎶'.repeat(55),
    notes: 'Line 1\nLine 2\\\nBEGIN:VEVENT',
    due: '2028-02-29',
    boardId: id,
  }
  const ics = await calendar([q, { ...q, stage: 'Done', name: 'REMOVE' }], clock)
  const plain = ics.replaceAll('\r\n ', '')
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'))
  assert.equal(plain.match(/\r\nBEGIN:VEVENT/g)?.length, 1)
  assert.ok(!ics.includes(id) && !ics.includes('REMOVE') && !ics.includes('\ufffd'))
  assert.ok(plain.includes('SUMMARY:' + q.name))
  assert.ok(plain.includes('DTSTAMP:20280131T160000Z'))
  assert.ok(plain.includes('DTEND;VALUE=DATE:20280301'))
  assert.ok(plain.includes('On\\, air\\; vol. 1'))
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75)
  assert.equal(
    (await calendar([{ ...q, due: '2028-03-03' }])).match(/UID:(.*)/)?.[1],
    ics.match(/UID:(.*)/)?.[1],
  )
  assert.ok(spreadsheet([q]).startsWith('\uFEFF"Item"'))
  assert.ok(spreadsheet([q]).includes('"\'=π'))
})
test('Agenda indexes only what is needed and checks current access on every page', () => {
  const db = new DatabaseSync(':memory:')
  try {
    agendaTables(db)
    const a = nano(),
      b = nano(),
      can = (id: string, user: string) => user === 'one' || id === b
    const big = sample()
    big.items = [0, 1].map((k) =>
      item('tasks', 'Series ' + k, {
        ...fields(
          Array.from({ length: 600 }, (_, i) => ({
            ...blankTask('To do', '2028-02-29'),
            name: 'Step ' + i,
            notes: 'private long notes',
            owner: 'Alex',
          })),
        ),
      }),
    )
    indexPlan(db, a, big)
    const small = sample()
    indexPlan(db, b, change(small, work(small)[1], { owner: 'One' }))
    const ids = [a, b]
    const first = agenda(db, 'one', can, { ids })!
    assert.equal(first.entries.flatMap((e) => e.rows).length, 1000)
    assert.ok(first.next && !JSON.stringify(first).includes('private long notes'))
    const next = { start: first.next.start, part: Number(first.next.part) }
    const second = agenda(db, 'one', can, { ids, ...next })!
    assert.equal(second.entries.flatMap((e) => e.rows).length, 201)
    const restricted = agenda(db, 'two', can, { ids, ...next })!
    assert.deepEqual(
      restricted.entries.map((e) => e.id),
      [b],
    )
    indexPlan(db, a, sample())
    assert.deepEqual(
      agenda(db, 'one', can, { ids })!.entries.map((e) => e.id),
      [b],
    )
  } finally {
    db.close()
  }
})
