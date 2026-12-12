import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { joinStudio, localCount } from '../server/members'

test('Home members join once, without claiming existing or reserved names', () => {
  const db = new DatabaseSync(':memory:')
  db.exec(
    "CREATE TABLE users(name TEXT PRIMARY KEY,salt TEXT,hash BLOB); INSERT INTO users VALUES('taken','old',x'01')",
  )
  const member = (subject: string, suggested: string) =>
    joinStudio(db, 'private', subject, suggested, new Set(['reserved']))
  const name = member('one', 'taken')
  assert.notEqual(name, 'taken')
  assert.equal(member('one', 'new-name'), name)
  assert.notEqual(member('two', 'reserved'), 'reserved')
  assert.equal(member('three', 'member3'), 'member3')
  assert.notEqual(member('four', 'member3'), 'member3')
  assert.equal(db.prepare("SELECT salt FROM users WHERE name='taken'").get()?.salt, 'old')
  assert.equal(db.prepare('SELECT count(*) AS n FROM users').get()?.n, 5)
  assert.equal(db.prepare(`SELECT ${localCount} AS n`).get()?.n,1)
  db.close()
})
