import { projectGrants } from './grants'
import { reviewTables, review } from './review'
import { folderReview } from './folderReview'
import { covers, coverTable, cloneCover } from './covers'
import { shelfTables, shelfAction, shelfListing } from './shelf'
import { visualTables, documents, media, isVisual, copyVisual } from './visual'
import { joinStudio, localCount, memberTable } from './members'
import { homeLogin } from './oidc'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync } from 'node:fs'
import { randomBytes, scryptSync, scrypt, timingSafeEqual } from 'node:crypto'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { encodePacket, decodePacket } from '../src/syncPacket'
import { applyDelta, type Delta } from '../src/delta'
import type { Project } from '../src/model'
import { models, generate, mediaModels } from './models'
import { code as writeCode } from './coder'
import {remaining,usageTables} from './usage'
import { reports, reportProject } from './reports'
import { listLimit, listTables, shareLists } from './lists'
import { backupStatus, keepBackups, restoreBackup } from './backup'

const dir = process.env.FORMA_DATA
const code = process.env.FORMA_INVITE_CODE
if (code !== undefined && (!dir || !/^\d{5}$/.test(code)))
  throw Error('A studio code requires FORMA_DATA and exactly five digits')
function database(folder: string) {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(folder, 'forma.sqlite'))
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=4000;
 CREATE TABLE IF NOT EXISTS folders(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT UNIQUE COLLATE NOCASE);
 CREATE TABLE IF NOT EXISTS details(song TEXT PRIMARY KEY,folder INTEGER DEFAULT 0,editor TEXT,bpm INTEGER,scale TEXT,tracks INTEGER);
 CREATE TABLE IF NOT EXISTS notes(seq INTEGER PRIMARY KEY,song TEXT,author TEXT,message TEXT,created INTEGER);
 CREATE INDEX IF NOT EXISTS notes_by_song ON notes(song,seq);
 CREATE TABLE IF NOT EXISTS pins(owner TEXT,song TEXT,PRIMARY KEY(owner,song));
 CREATE TABLE IF NOT EXISTS failed_codes(at INTEGER);
 CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY,salt TEXT,hash BLOB);
 CREATE TABLE IF NOT EXISTS songs(id TEXT PRIMARY KEY,name TEXT,updated INTEGER,base TEXT);
 CREATE TABLE IF NOT EXISTS edits(seq INTEGER PRIMARY KEY,song TEXT,change TEXT);
 CREATE INDEX IF NOT EXISTS changes ON edits(song,seq);`)
  reviewTables(db)
  memberTable(db)
  visualTables(db, folder)
  // Existing installations have no reliable ownership records. Retain their
  // collaborative library, without assigning ownership to the last editor.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('folders') WHERE name='owner'").get()) {
    db.exec(`BEGIN IMMEDIATE;
      ALTER TABLE folders RENAME TO old_folders;
      CREATE TABLE folders(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT COLLATE NOCASE,owner TEXT,guest TEXT, UNIQUE(owner,title));
      INSERT INTO folders(id,title) SELECT id,title FROM old_folders;
      DROP TABLE old_folders;
      ALTER TABLE details ADD COLUMN owner TEXT;
      ALTER TABLE details ADD COLUMN guest TEXT;
      COMMIT;`)
  }
  shelfTables(db)
  coverTable(db)
  listTables(db)
  db.exec(`CREATE TEMP VIEW access AS
    SELECT s.id,s.name,s.updated,s.kind,s.dimensions,d.editor,d.bpm,d.scale,d.tracks,d.owner,d.guest,
      f.id AS folder,f.owner AS folderOwner,f.guest AS folderGuest
    FROM (SELECT id,name,updated,'studio' AS kind,NULL AS dimensions FROM songs UNION ALL
    SELECT id,name,updated,kind,dimensions FROM documents) s LEFT JOIN details d ON d.song=s.id LEFT JOIN folders f ON f.id=d.folder`)
  return db
}
// Before anything opens the database: put an earlier one back.
if (process.argv[2] === 'restore') {
  if (!dir) throw Error('Set FORMA_DATA to the folder you want to restore')
  await restoreBackup(dir, process.argv[3]).catch((e) => {
    console.error((e as Error).message)
    process.exit(1)
  })
  process.exit()
}
const db = dir ? database(dir) : null
if(db)usageTables(db)
export const grants = db ? projectGrants(db) : undefined
if (process.argv[2] === 'account') {
  const name = process.argv[3]
  if (!db || !name || !/^[a-zA-Z0-9_-]{1,32}$/.test(name))
    throw Error('Set FORMA_DATA and supply an account name')
  const password = readFileSync(0, 'utf8').trimEnd()
  if (password.length < 10 || password.length > 256) throw Error('Use 10–256 characters')
  const salt = randomBytes(24).toString('hex')
  db.prepare('INSERT OR REPLACE INTO users VALUES(?,?,?)').run(name, salt, scryptSync(password, salt, 64))
  console.log('Saved local account', name)
  process.exit()
}
if (db && dir) keepBackups(db, dir)
const visible = '(owner IS NULL OR owner=$user OR guest=$user OR folderOwner=$user OR folderGuest=$user)'
export function canOpen(id: string, user: string) {
  return !db || (!!user && !!db.prepare(`SELECT 1 FROM access WHERE id=$id AND ${visible}`).get({ id, user }))
}
export function visualID(id: string) {
  return !!db && isVisual(db, id)
}
export function exists(id: string) {
  return !!db?.prepare('SELECT 1 FROM songs WHERE id=?').get(id)
}
let accessChanged = () => {}
export function onAccessChange(fn: () => void) {
  accessChanged = fn
}
export function restore(id: string) {
  const row = db?.prepare('SELECT base FROM songs WHERE id=?').get(id)
  if (!row || !db) return
  let p: Project = decodePacket(String(row.base))
  for (const event of db.prepare('SELECT change FROM edits WHERE song=? ORDER BY seq').iterate(id))
    p = applyDelta(p, decodePacket(String(event.change)))
  return p
}
export function save(id: string, p: Project, editor: string, delta?: Delta, folder?: number) {
  if (!db) return
  db.exec('BEGIN IMMEDIATE')
  try {
    if (!delta && (exists(id) || visualID(id))) throw Error('Project already exists')
    if (delta && Number(db.prepare('SELECT count(*) AS n FROM edits WHERE song=?').get(id)?.n) < 199) {
      db.prepare('INSERT INTO edits(song,change) VALUES(?,?)').run(id, encodePacket(delta))
      db.prepare('UPDATE songs SET name=?,updated=? WHERE id=?').run(p.name, Date.now(), id)
    } else {
      db.prepare('INSERT OR REPLACE INTO songs VALUES(?,?,?,?)').run(id, p.name, Date.now(), encodePacket(p))
      db.prepare('DELETE FROM edits WHERE song=?').run(id)
    }
    db.prepare(
      `INSERT INTO details(song,editor,bpm,scale,tracks) VALUES(?,?,?,?,?)
      ON CONFLICT(song) DO UPDATE SET editor=excluded.editor,bpm=excluded.bpm,scale=excluded.scale,tracks=excluded.tracks`,
    ).run(id, editor, p.bpm, p.key, p.tracks.length)
    if (!delta) {
      db.prepare('UPDATE details SET owner=? WHERE song=?').run(editor, id)
      if (folder && Number.isSafeInteger(folder))
        db.prepare(
          'UPDATE details SET folder=? WHERE song=? AND EXISTS(SELECT 1 FROM folders WHERE id=? AND (owner=? OR guest=?))',
        ).run(folder, id, folder, editor, editor)
    }
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
type Login = { name: string; expires: number }
const sessions = new Map<string, Login>()
const sid = (req: IncomingMessage) =>
  req.headers.cookie?.match(/(?:^|;\s*)forma=([a-f0-9]{64})(?:;|$)/)?.[1] || ''
export function identity(req: IncomingMessage) {
  if (!db) return 'Guest'
  if (
    process.env.FORMA_MCP_TOKEN &&
    process.env.FORMA_MCP_TOKEN.length >= 32 &&
    req.url === '/api/session' &&
    req.headers.authorization === 'Bearer ' + process.env.FORMA_MCP_TOKEN
  )
    return 'Forma MCP'
  const entry = sessions.get(sid(req))
  return entry && entry.expires > Date.now() ? entry.name : ''
}
setInterval(() => {
  for (const [id, user] of sessions) if (user.expires < Date.now()) sessions.delete(id)
}, 60000).unref()
let recent: number[] = []
async function body(req: IncomingMessage,limit=64000) {
  let s = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    s += chunk
    if (s.length > limit) throw Error()
  }
  return JSON.parse(s)
}
const oidc = db && homeLogin(process.env.FORMA_OIDC_CONFIG ?? process.env.FORMA_HOME_CONFIG)
const oidcOnly = process.env.FORMA_OIDC_ONLY === '1'
if (oidcOnly && !oidc) throw Error('OIDC-only mode requires FORMA_DATA and FORMA_OIDC_CONFIG')
const providerName = process.env.FORMA_OIDC_NAME?.trim().slice(0, 60) || 'single sign-on'
function signIn(res: ServerResponse, name: string) {
  const id = randomBytes(32).toString('hex')
  sessions.set(id, { name, expires: Date.now() + 86400000 })
  res.setHeader(
    'Set-Cookie',
    'forma=' +
      id +
      '; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400' +
      (process.env.PUBLIC_ORIGIN?.startsWith('https://') ? '; Secure' : ''),
  )
}

export async function api(req: IncomingMessage, res: ServerResponse, path: string) {
  const reply = (v: unknown, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(v))
  }
  try {
    const user = identity(req)
    if (
      req.method !== 'GET' &&
      !(req.method === 'HEAD' && path.startsWith('/api/files/')) &&
      (req.method !== 'POST' || req.headers['x-forma'] !== 'studio')
    )
      return reply({}, 403)
    const canJoin = () => !!code && Number(db?.prepare(`SELECT ${localCount} AS n`).get()?.n) < 2
    if (path === '/api/home')
      return reply({
        hosted: !!db,
        ...(reportProject && user ? { reportProject } : {}),
        ...(oidc ? { homeSignIn: true, providerName, oidcOnly } : {}),
        gated: !!code,
        signup: !oidcOnly && canJoin(),
        user,
        ...(db && user ? { backup: backupStatus() } : {}),
        models: db && user ? models() : [],
        ...(db && user && models().length ? {mediaModels:mediaModels(),assistantUsage:remaining(user,db)} : {}),
      })
    if (path === '/api/reports')
      return user ? await reports(req, user, reply) : reply({ error: 'Sign in again.' }, 401)
    if (!db) return reply({}, 404)
    if (oidc && (path === '/auth/oidc/start' || path === '/auth/oidc/callback')) {
      return oidc(
        req,
        res,
        (name) => {
          if (!db.prepare('SELECT 1 FROM users WHERE name=?').get(name)) return false
          signIn(res, name)
          return true
        },
        '/?fromHome',
        (issuer, subject, name, reserved) => joinStudio(db, issuer, subject, name, reserved),
      )
    }
    const joining = path === '/api/signup'
    if ((joining || path === '/api/login') && req.method === 'POST') {
      if (oidcOnly) return reply({ error: 'Use single sign-on to open the studio.' }, 403)
      recent = recent.filter((t) => Date.now() - t < 60000)
      if (recent.length >= 15) return reply({ error: 'Try again in a minute.' }, 429)
      recent.push(Date.now())
      const { name, password, invite } = await body(req)
      if (joining && !canJoin()) return reply({ error: 'Registration is closed.' }, 403)
      if (code) {
        db.prepare('DELETE FROM failed_codes WHERE at <= ?').run(Date.now() - 900000)
        if (Number(db.prepare('SELECT count(*) AS n FROM failed_codes').get()?.n) >= 5)
          return reply({ error: 'Studio locked after five missed codes. Try again in 15 minutes.' }, 429)
        if (
          typeof invite !== 'string' ||
          !/^\d{5}$/.test(invite) ||
          !timingSafeEqual(Buffer.from(invite), Buffer.from(code))
        ) {
          db.prepare('INSERT INTO failed_codes VALUES(?)').run(Date.now())
          return reply({ error: 'Check the studio code.' }, 403)
        }
      }
      if (
        typeof name !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,32}$/.test(name) ||
        typeof password !== 'string' ||
        password.length > 256 ||
        (joining && password.length < 10)
      )
        return reply(
          { error: 'Use a short username with letters, numbers, _ or - and a 10–256 character password.' },
          400,
        )
      const row = db.prepare('SELECT salt,hash FROM users WHERE name=?').get(name)
      const salt = joining ? randomBytes(24).toString('hex') : String(row?.salt || 'missing')
      const hash = await new Promise<Buffer>((resolve, reject) =>
        scrypt(password, salt, 64, (err, b) => (err ? reject(err) : resolve(b))),
      )
      if (joining) {
        const added = db
          .prepare(`INSERT OR IGNORE INTO users SELECT ?,?,? WHERE ${localCount}<2`)
          .run(name, salt, hash)
        if (!added.changes) return reply({ error: 'Name taken or studio full. Try signing in.' }, 409)
      } else if (!row || !timingSafeEqual(hash, row.hash as Uint8Array))
        return reply({ error: 'Check the account name and password.' }, 401)
      signIn(res, name)
      return reply({ user: name })
    }
    if (!user) return reply({ error: 'Sign in again.' }, 401)
    if (path === '/api/logout' && req.method === 'POST') {
      sessions.delete(sid(req))
      accessChanged()
      return reply({})
    }
    if (path.startsWith('/api/covers/')) return await covers(db, req, res, path.slice(12), user, canOpen)
    if (path === '/api/lists' && req.method === 'POST') {
      try {
        return reply(shareLists(db, user, await body(req, listLimit)))
      } catch {
        return reply({ error: 'Your favorites and saved looks couldn’t be shared with your other devices.' }, 400)
      }
    }
    if (path === '/api/shelf') {
      if (req.method === 'POST') return shelfAction(db, dir!, user, await body(req), reply)
      return reply(shelfListing(db, user))
    }
    if (path === '/api/song' && req.method === 'POST') {
      const { id } = await body(req)
      if (typeof id !== 'string' || !canOpen(id, user)) return reply({ error: 'Song unavailable.' }, 403)
      const meta = db.prepare('SELECT updated FROM songs WHERE id=?').get(id)
      const music = meta && restore(id)
      if (!meta || !music) return reply({ error: 'Song unavailable.' }, 404)
      const json = encodePacket({ updated: meta.updated, music })
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' })
      res.end(json)
      return
    }
    if (path === '/api/grants' && req.method === 'POST' && grants)
      return grants.manage(user, await body(req, 1024), reply)
    if (path === '/api/docs') return await documents(db, dir!, req, res, user, canOpen)
    if (path.startsWith('/api/files/')) return await media(db, dir!, req, res, user, canOpen, path)
    if (path === '/api/library') {
      if (req.method === 'POST') {
        const { action, id, folder, text, version, peer } = await body(req)
        const title = typeof text === 'string' ? text.trim() : ''
        const invalid = () => reply({ error: 'Check the folder or project and try again.' }, 400)
        const denied = () =>
          reply({ error: 'This item is unavailable or only its owner can change it.' }, 403)
        const target = Number.isSafeInteger(folder)
          ? db.prepare('SELECT * FROM folders WHERE id=?').get(folder)
          : undefined
        if (action === 'create' || action === 'rename') {
          if (!title || title.length > 56) return invalid()
          if (action === 'rename' && target?.owner !== user) return denied()
          const result =
            action === 'create'
              ? db.prepare('INSERT OR IGNORE INTO folders(title,owner) VALUES(?,?)').run(title, user)
              : db.prepare('UPDATE OR IGNORE folders SET title=? WHERE id=?').run(title, folder)
          if (!result.changes) return reply({ error: 'Choose a different folder name.' }, 409)
        } else if (action === 'remove') {
          if (target?.owner !== user) return denied()
          if (
            !db
              .prepare(
                'DELETE FROM folders WHERE id=? AND NOT EXISTS(SELECT 1 FROM details WHERE folder=?) AND NOT EXISTS(SELECT 1 FROM shelf WHERE folder=?)',
              )
              .run(folder, folder, folder).changes
          )
            return reply({ error: 'Move projects and shelf media out before removing this folder.' }, 409)
        } else if (action === 'shareFolder' || action === 'reviewFolder' || action === 'shareSong') {
          if (
            typeof text !== 'string' ||
            (title && (title === user || !db.prepare('SELECT 1 FROM users WHERE name=?').get(title)))
          )
            return invalid()
          if (action === 'shareFolder' || action === 'reviewFolder') {
            if (target?.owner !== user) return denied()
            const changed = () => reply({ error: 'Folder contents or access changed. Review the folder again before sharing.' }, 409)
            if (action === 'reviewFolder') {
              if (!title) return invalid()
              const result = folderReview(db, folder, user, title)
              return result ? reply(result) : changed()
            }
            // On revocation, return contributions to the departing creator.
            db.exec('BEGIN IMMEDIATE')
            try {
              if (title) {
                const reviewed = folderReview(db, folder, user, title)
                if (!reviewed || reviewed.version !== version) {
                  db.exec('ROLLBACK')
                  return changed()
                }
              }
              db.prepare('UPDATE details SET folder=0 WHERE folder=? AND owner<>? AND owner<>?').run(
                folder,
                user,
                title,
              )
              db.prepare('UPDATE shelf SET folder=0 WHERE folder=? AND owner<>? AND owner<>?').run(
                folder,
                user,
                title,
              )
              db.prepare('UPDATE folders SET guest=? WHERE id=?').run(title || null, folder)
              db.exec('COMMIT')
            } catch (e) {
              db.exec('ROLLBACK')
              throw e
            }
          } else if (
            typeof id !== 'string' ||
            !db.prepare('UPDATE details SET guest=? WHERE song=? AND owner=?').run(title || null, id, user)
              .changes
          )
            return denied()
          accessChanged()
        } else {
          if (typeof id !== 'string' || !canOpen(id, user)) return denied()
          if (action === 'copy') {
            if (isVisual(db, id)) {
              const copy = copyVisual(db, user, id)
              cloneCover(db, id, copy.id)
              return reply(copy)
            }
            const original = restore(id)
            if (!original) return invalid()
            const copy = randomBytes(16).toString('hex')
            save(copy, { ...original, name: original.name.slice(0, 236) + ' (private copy)' }, user)
            cloneCover(db, id, copy)
            return reply({ id: copy })
          } else if (action === 'move') {
            if (folder !== 0 && target?.owner !== user && target?.guest !== user) return denied()
            const partner = target?.owner === user ? target.guest : target?.owner
            if ((partner ?? null) !== (peer ?? null))
              return reply({ error: 'Folder access changed. Refresh and confirm the destination before moving this project.' }, 409)
            if (
              !db.prepare('UPDATE details SET folder=? WHERE song=? AND owner=?').run(folder, id, user)
                .changes
            )
              return denied()
            accessChanged()
          } else if (action === 'note') {
            if (!title || title.length > 500) return invalid()
            review(db, id, user, { action: 'post', message: title })
          } else if (action === 'pin') db.prepare('INSERT OR IGNORE INTO pins VALUES(?,?)').run(user, id)
          else if (action === 'unpin') db.prepare('DELETE FROM pins WHERE owner=? AND song=?').run(user, id)
          else return invalid()
        }
      }
      return reply({
        members: db
          .prepare('SELECT name FROM users WHERE name<>? ORDER BY name')
          .all(user)
          .map((row) => row.name),
        folders: db
          .prepare(
            'SELECT folders.*,(SELECT count(*) FROM shelf WHERE folder=folders.id) AS mediaCount FROM folders WHERE owner IS NULL OR owner=? OR guest=? ORDER BY title',
          )
          .all(user, user),
        songs: db
          .prepare(
            `SELECT id,name,updated,kind,dimensions,editor,bpm,scale,tracks,owner,
          CASE WHEN owner=$user THEN guest END AS guest,
          CASE WHEN folderOwner IS NULL OR folderOwner=$user OR folderGuest=$user THEN coalesce(folder,0) ELSE 0 END AS folder,
          EXISTS(SELECT 1 FROM pins WHERE owner=$user AND song=a.id) AS pinned,
          (SELECT revision FROM documents WHERE id=a.id) AS revision,
          (SELECT stamp FROM covers WHERE id=a.id) AS cover,
          (SELECT custom FROM covers WHERE id=a.id) AS customCover,
          (SELECT count(*) FROM notes WHERE song=a.id AND removed=0) AS comments,
          (SELECT count(*) FROM notes WHERE song=a.id AND removed=0 AND actor<>$user AND stamp>coalesce((SELECT stamp FROM review_seen WHERE owner=$user AND song=a.id),0)) AS unread
          FROM access a WHERE ${visible} ORDER BY updated DESC`,
          )
          .all({ user }),
      })
    }
    if (path === '/api/review' && req.method === 'POST') {
      const data = await body(req),
        id = data?.id
      if (typeof id !== 'string' || !canOpen(id, user)) return reply({ error: 'Project unavailable.' }, 403)
      try {
        return reply(review(db, id, user, data))
      } catch (e) {
        return reply({ error: e instanceof Error ? e.message : 'Unable to update notes.' }, 400)
      }
    }
    if (path === '/api/notes' && req.method === 'POST') {
      const { id } = await body(req)
      if (typeof id !== 'string' || !canOpen(id, user)) return reply({ error: 'Project unavailable.' }, 403)
      return reply(
        db
          .prepare(
            'SELECT seq,song,author,message,created FROM notes WHERE song=? AND removed=0 ORDER BY seq DESC LIMIT 100',
          )
          .all(id),
      )
    }
    if (path === '/api/projects')
      return reply(
        db
          .prepare(
            `SELECT id,name,updated FROM access WHERE kind='studio' AND ${visible} ORDER BY updated DESC`,
          )
          .all({ user }),
      )
    if(path==='/api/coder'&&req.method==='POST'){
      await writeCode(user,await body(req,40000000),res,db)
      return
    }
    if(path==='/api/compose'&&req.method==='POST'){
      const abort=new AbortController()
      const stop=()=>{if(!res.writableEnded)abort.abort()}
      res.once('close',stop)
      try{
        const input=await body(req,4800000)
        if(res.destroyed)return
        const plan=await generate(user,input,{db,signal:abort.signal,meter:value=>{
          if(!res.destroyed&&!res.headersSent)res.setHeader('X-Forma-Usage',JSON.stringify(value))
        }})
        if(!res.destroyed)reply(plan)
        return
      }catch(err){
        if(abort.signal.aborted||res.destroyed)return
        throw err
      }finally{res.off('close',stop)}
    }
    reply({}, 404)
  } catch {
    reply({ error: 'Request failed. Check the provider settings and try again.' }, 400)
  }
}
