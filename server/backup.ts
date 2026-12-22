import { backup, DatabaseSync } from 'node:sqlite'
import { constants } from 'node:fs'
import { access, copyFile, link, mkdir, readdir, rename, rm, stat, statfs } from 'node:fs/promises'
import { join, resolve } from 'node:path'

// A copy of everything on the server, made each day while it runs.
//
//   backups/2026-12-22/forma.sqlite   one whole database for each day kept
//   backups/media/                    every uploaded file those days need
//
// Uploaded files never change, so days share them. On the same disk they are
// links that take no extra space.
const day = 86400000
const dayName = /^\d{4}-\d{2}-\d{2}$/
export const backupPlace = (dir: string) => resolve(process.env.FORMA_BACKUP || join(dir, 'backups'))
const exists = (path: string) => access(path, constants.F_OK).then(
  () => true,
  () => false,
)
let status = { at: 0, error: '' }
export const backupStatus = () => status

/** One a day for a week, then one a week for two months. Newest first. */
export function keepDays(days: string[]) {
  const weeks = new Set<number>()
  return [...days]
    .sort()
    .reverse()
    .filter((name, i) => {
      if (i < 7) return true
      const week = Math.floor(Date.parse(name) / day / 7)
      return !weeks.has(week) && weeks.add(week).size <= 8
    })
}
const days = async (place: string) => (await readdir(place).catch(() => [])).filter((n) => dayName.test(n))
const mediaOf = (file: string) => {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    return db
      .prepare('SELECT id FROM media')
      .all()
      .map((r) => String(r.id))
  } finally {
    db.close()
  }
}
async function share(from: string, to: string) {
  const temporary = to + '.part'
  await rm(temporary, { force: true })
  await link(from, temporary).catch(() => copyFile(from, temporary))
  await rename(temporary, to)
}
export async function makeBackup(db: DatabaseSync, dir: string, now = new Date()) {
  const place = backupPlace(dir)
  const media = join(place, 'media')
  await mkdir(media, { recursive: true, mode: 0o700 })
  const disk = await statfs(place)
  const size = (await stat(join(dir, 'forma.sqlite'))).size
  if (disk.bavail * disk.bsize < size * 2 + 500 * 1024 * 1024) throw Error('There is too little free disk space.')
  const name = now.toISOString().slice(0, 10)
  const unfinished = join(place, name + '.part')
  await rm(unfinished, { recursive: true, force: true })
  await mkdir(unfinished, { mode: 0o700 })
  const file = join(unfinished, 'forma.sqlite')
  await backup(db, file)
  const check = new DatabaseSync(file)
  try {
    // One plain file, with no companions to lose.
    check.exec('PRAGMA journal_mode=DELETE')
    const result = check.prepare('PRAGMA quick_check').get()
    if (Object.values(result ?? {})[0] !== 'ok') throw Error('The copy didn’t pass its check.')
  } finally {
    check.close()
  }
  const held = new Set(await readdir(media))
  for (const id of mediaOf(file)) {
    if (held.has(id)) continue
    // An upload removed since the copy was made is no loss.
    await share(join(dir, 'media', id), join(media, id)).catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })
  }
  const target = join(place, name)
  await rm(target, { recursive: true, force: true })
  await rename(unfinished, target)
  // Only once the new day is complete, let go of old ones.
  const all = await days(place)
  const kept = keepDays(all)
  for (const old of all) if (!kept.includes(old)) await rm(join(place, old), { recursive: true, force: true })
  const needed = new Set(kept.flatMap((d) => mediaOf(join(place, d, 'forma.sqlite'))))
  for (const id of await readdir(media)) if (!needed.has(id)) await rm(join(media, id), { force: true })
  return name
}
/** Make a backup soon after starting and then each day. */
export function keepBackups(db: DatabaseSync, dir: string) {
  if (process.env.FORMA_BACKUP === 'off') return
  let busy = false
  async function check() {
    if (busy) return
    busy = true
    try {
      const place = backupPlace(dir)
      const latest = (await days(place)).sort().at(-1)
      const made = latest ? (await stat(join(place, latest, 'forma.sqlite'))).mtimeMs : 0
      status = { at: made, error: '' }
      if (Date.now() - made < day - 3600000) return
      await makeBackup(db, dir)
      status = { at: Date.now(), error: '' }
    } catch (e) {
      status = { ...status, error: (e as Error).message }
      console.error('Backup failed:', (e as Error).message)
    } finally {
      busy = false
    }
  }
  setTimeout(check, Number(process.env.FORMA_BACKUP_DELAY) || 60000).unref()
  setInterval(check, 3600000).unref()
}

/** Put a day back. What was there is set aside, not deleted. */
export async function restoreBackup(dir: string, name?: string) {
  const place = backupPlace(dir)
  const list = (await days(place)).sort()
  if (!name || !list.includes(name))
    throw Error(
      (name ? 'There is no backup named ' + name + '. ' : 'Say which day to restore. ') +
        (list.length ? 'Available: ' + list.join(', ') : 'No backups found in ' + place),
    )
  const live = join(dir, 'forma.sqlite')
  if (await exists(live)) {
    // A running server holds the database open. Taking it over here would lose its last edits.
    const db = new DatabaseSync(live)
    try {
      db.exec('PRAGMA busy_timeout=0; PRAGMA locking_mode=EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT; PRAGMA journal_mode=DELETE')
      if (Object.values(db.prepare('PRAGMA journal_mode').get() ?? {})[0] !== 'delete') throw Error()
    } catch {
      throw Error('Stop the studio first, then restore.')
    } finally {
      db.close()
    }
    const aside = join(dir, 'before-restore-' + new Date().toISOString().replace(/[:.]/g, '-'))
    await mkdir(aside, { mode: 0o700 })
    await rename(live, join(aside, 'forma.sqlite'))
    console.log('The previous database is in ' + aside)
  }
  await mkdir(join(dir, 'media'), { recursive: true, mode: 0o700 })
  const source = join(place, name, 'forma.sqlite')
  let missing = 0
  for (const id of mediaOf(source)) {
    const to = join(dir, 'media', id)
    if (await exists(to)) continue
    await share(join(place, 'media', id), to).catch(() => missing++)
  }
  // Last, so that a restore cut short can simply be run again.
  await copyFile(source, live + '.part')
  await rename(live + '.part', live)
  console.log('Restored ' + name + (missing ? '. ' + missing + ' uploaded files were missing from the backup.' : '.'))
}
