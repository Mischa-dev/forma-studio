import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { keepDays, makeBackup } from '../server/backup'
import { listTables, shareLists } from '../server/lists'

const studio = () => {
  const dir = mkdtempSync(join(tmpdir(), 'forma-backup-'))
  mkdirSync(join(dir, 'media'))
  const db = new DatabaseSync(join(dir, 'forma.sqlite'))
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE media(id TEXT PRIMARY KEY); CREATE TABLE songs(id TEXT, name TEXT)')
  const add = (id: string) => {
    db.prepare('INSERT INTO media VALUES(?)').run(id)
    writeFileSync(join(dir, 'media', id), 'file ' + id)
  }
  return { dir, db, add }
}
const restore = (dir: string, day = '') =>
  spawnSync(process.execPath, ['--import', 'tsx', 'server/index.ts', 'restore', day], {
    env: { ...process.env, FORMA_DATA: dir, FORMA_INVITE_CODE: undefined },
    encoding: 'utf8',
  })

test('a week of days and two months of weeks are kept', () => {
  const list = Array.from({ length: 200 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10))
  const kept = keepDays(list)
  assert.deepEqual(kept.slice(0, 7), list.slice(-7).reverse())
  assert.equal(kept.length, 15)
  assert.ok(Date.parse(kept[0]) - Date.parse(kept.at(-1)!) > 50 * 86400000)
})

test('a running studio is copied, and a day can be put back after a loss', async () => {
  const { dir, db, add } = studio()
  add('a')
  db.exec("INSERT INTO songs VALUES('1','First')")
  await makeBackup(db, dir, new Date('2026-12-20T03:00:00Z'))
  add('b')
  db.exec("UPDATE songs SET name='Second'")
  await makeBackup(db, dir, new Date('2026-12-21T03:00:00Z'))
  // The first day still holds what it held.
  assert.deepEqual(readdirSync(join(dir, 'backups', 'media')).sort(), ['a', 'b'])
  const busy = restore(dir, '2026-12-20')
  assert.notEqual(busy.status, 0)
  assert.match(busy.stderr, /Stop the studio first/)
  assert.equal(db.prepare('SELECT name FROM songs').get()!.name, 'Second')
  db.close()
  assert.match(restore(dir).stderr, /Available: 2026-12-20, 2026-12-21/)
  rmSync(join(dir, 'media'), { recursive: true })
  const done = restore(dir, '2026-12-20')
  assert.equal(done.status, 0, done.stderr)
  const back = new DatabaseSync(join(dir, 'forma.sqlite'))
  assert.equal(back.prepare('SELECT name FROM songs').get()!.name, 'First')
  back.close()
  assert.equal(readFileSync(join(dir, 'media', 'a'), 'utf8'), 'file a')
  const aside = readdirSync(dir).find((n) => n.startsWith('before-restore-'))!
  const old = new DatabaseSync(join(dir, aside, 'forma.sqlite'))
  assert.equal(old.prepare('SELECT name FROM songs').get()!.name, 'Second')
  old.close()
})

test('files go once no kept day needs them', async () => {
  const { dir, db, add } = studio()
  add('a')
  await makeBackup(db, dir, new Date('2026-01-01T03:00:00Z'))
  db.exec("DELETE FROM media WHERE id='a'")
  for (let i = 0; i < 80; i++) await makeBackup(db, dir, new Date(Date.UTC(2026, 0, 2 + i)))
  assert.deepEqual(readdirSync(join(dir, 'backups', 'media')), [])
  db.close()
})

test('lists follow an account and the latest change wins', () => {
  const db = new DatabaseSync(':memory:')
  listTables(db)
  shareLists(db, 'ann', { items: { 'heart/a': [5, 'a'], 'brush/x': [5, { id: 'x' }] } })
  shareLists(db, 'ann', { items: { 'heart/a': [6, null], 'brush/x': [4, { id: 'old' }] } })
  shareLists(db, 'bea', { items: { 'heart/b': [1, 'b'] } })
  assert.deepEqual(shareLists(db, 'ann', { items: {} }).items, { 'heart/a': [6, null], 'brush/x': [5, { id: 'x' }] })
  assert.throws(() => shareLists(db, 'ann', { items: { 'other/a': [1, 1] } }))
})
