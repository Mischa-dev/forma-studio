import { homeLogin } from './oidc'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync } from 'node:fs'
import { randomBytes, scryptSync, scrypt, timingSafeEqual } from 'node:crypto'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { encodePacket, decodePacket } from '../src/syncPacket'
import { applyDelta, type Delta } from '../src/delta'
import type { Project } from '../src/model'
import { models, generate } from './models'

const dir = process.env.FORMA_DATA
const code = process.env.FORMA_INVITE_CODE
if (code !== undefined && (!dir || !/^\d{5}$/.test(code)))
  throw Error('A studio code requires FORMA_DATA and exactly five digits')
function database(folder: string) {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(folder, 'forma.sqlite'))
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=4000;
 CREATE TABLE IF NOT EXISTS failed_codes(at INTEGER);
 CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY,salt TEXT,hash BLOB);
 CREATE TABLE IF NOT EXISTS songs(id TEXT PRIMARY KEY,name TEXT,updated INTEGER,base TEXT);
 CREATE TABLE IF NOT EXISTS edits(seq INTEGER PRIMARY KEY,song TEXT,change TEXT);
 CREATE INDEX IF NOT EXISTS changes ON edits(song,seq);`)
  return db
}
const db = dir ? database(dir) : null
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
export function restore(id: string) {
  const row = db?.prepare('SELECT base FROM songs WHERE id=?').get(id)
  if (!row || !db) return
  let p: Project = decodePacket(String(row.base))
  for (const event of db.prepare('SELECT change FROM edits WHERE song=? ORDER BY seq').iterate(id))
    p = applyDelta(p, decodePacket(String(event.change)))
  return p
}
export function save(id: string, p: Project, delta?: Delta) {
  if (!db) return
  db.exec('BEGIN IMMEDIATE')
  try {
    if (delta && Number(db.prepare('SELECT count(*) AS n FROM edits WHERE song=?').get(id)?.n) < 199) {
      db.prepare('INSERT INTO edits(song,change) VALUES(?,?)').run(id, encodePacket(delta))
      db.prepare('UPDATE songs SET name=?,updated=? WHERE id=?').run(p.name, Date.now(), id)
    } else {
      db.prepare('INSERT OR REPLACE INTO songs VALUES(?,?,?,?)').run(id, p.name, Date.now(), encodePacket(p))
      db.prepare('DELETE FROM edits WHERE song=?').run(id)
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
async function body(req: IncomingMessage) {
  let s = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    s += chunk
    if (s.length > 64000) throw Error()
  }
  return JSON.parse(s)
}
const home = db && homeLogin(process.env.FORMA_HOME_CONFIG)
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
    if (req.method !== 'GET' && (req.method !== 'POST' || req.headers['x-forma'] !== 'studio'))
      return reply({}, 403)
    const canJoin = () => !!code && Number(db?.prepare('SELECT count(*) AS n FROM users').get()?.n) < 2
    if (path === '/api/home')
      return reply({
        hosted: !!db,
        ...(home ? { homeSignIn: true } : {}),
        gated: !!code,
        signup: canJoin(),
        user,
        models: db && user ? models() : [],
      })
    if (!db) return reply({}, 404)
    if (home && (path === '/auth/oidc/start' || path === '/auth/oidc/callback')) {
      return home(
        req,
        res,
        (name) => {
          if (!db.prepare('SELECT 1 FROM users WHERE name=?').get(name)) return false
          signIn(res, name)
          return true
        },
        '/?studio',
      )
    }
    const joining = path === '/api/signup'
    if ((joining || path === '/api/login') && req.method === 'POST') {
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
          .prepare('INSERT OR IGNORE INTO users SELECT ?,?,? WHERE (SELECT count(*) FROM users)<2')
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
      return reply({})
    }
    if (path === '/api/projects')
      return reply(db.prepare('SELECT id,name,updated FROM songs ORDER BY updated DESC').all())
    if (path === '/api/compose' && req.method === 'POST') return reply(await generate(user, await body(req)))
    reply({}, 404)
  } catch {
    reply({ error: 'Request failed. Check the provider settings and try again.' }, 400)
  }
}
