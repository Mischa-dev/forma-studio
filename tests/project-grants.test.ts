import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { projectGrants, digest } from '../server/grants'

test('A saved connection outlives a restart but not revocation, project ownership or its original expiry', (t) => {
  const file = join(tmpdir(), randomUUID() + '.sqlite')
  let db = new DatabaseSync(file)
  t.after(() => db.close())
  db.exec(
    "CREATE TABLE access(id TEXT,owner TEXT); INSERT INTO access VALUES('a','first'),('b','first'),('c','second')",
  )
  let grants = projectGrants(db)
  function manage(action: string, project = 'a', user = 'first', id?: string) {
    let reply: any
    grants.manage(user, { action, project, ...(id ? { id } : {}) }, (r) => {
      reply = r
    })
    return reply
  }
  assert.equal(manage('create', 'c').available, false)
  const { token, grant } = manage('create')
  assert.ok(manage('create').error)
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM project_grants').all()).includes(token))
  db.close()
  db = new DatabaseSync(file)
  grants = projectGrants(db)
  assert.deepEqual(manage('status'), { available: true, grant })
  const arm = (project = 'a', user = 'first', close = () => {}) =>
    grants.listen(user, { project, id: grant.id }, close)
  assert.ok(!arm('c', 'second'))
  assert.ok(!arm('a', 'second'))
  assert.ok(!arm('b'))
  let closed = false
  const first = arm('a', 'first', () => {
    closed = true
  })
  assert.equal(first?.key, 'saved:' + digest(token))
  assert.ok(!arm())
  db.exec("UPDATE access SET owner='other' WHERE id='a'")
  assert.ok(!first?.current())
  db.exec("UPDATE access SET owner='first' WHERE id='a'")
  assert.ok(!manage('revoke', 'a', 'second', grant.id).available)
  assert.ok(first?.current())
  assert.deepEqual(manage('revoke', 'a', 'first', grant.id), { available: true })
  assert.ok(closed)
  assert.ok(!first?.current())
  first?.release()
  assert.ok(!arm())
  const next = manage('create').grant
  assert.notEqual(next.id, grant.id)
  assert.ok(manage('revoke', 'a', 'first', grant.id).error)
  const session = grants.listen('first', { project: 'a', id: next.id }, () => {})
  assert.ok(session?.current())
  db.exec('UPDATE project_grants SET expires=1')
  assert.ok(!session?.current())
  session?.release()
  assert.ok(!grants.listen('first', { project: 'a', id: next.id }, () => {}))
})
