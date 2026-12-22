// Run after Vite. Ship an integrity-pinned list of only the public editor,
// demo artwork and built-in sound assets. No user or server data.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
const root = resolve(process.argv[2] || 'dist')
const files = []
for (const path of readdirSync(root, { recursive: true }).sort()) {
  const relative = path.replaceAll('\\', '/')
  if (
    !/^(?:(assets|instruments|loops|art|sounds|models)\/[\w./-]+|index\.html|logo\.svg|manifest\.json|credits\.txt)$/.test(
      relative,
    )
  )
    continue
  const source = join(root, path)
  if (!statSync(source).isFile()) continue
  const data = readFileSync(source)
  files.push([
    '/' + relative,
    data.byteLength,
    'sha256-' + createHash('sha256').update(data).digest('base64'),
  ])
}
for (const name of ['/index.html', '/manifest.json', '/logo.svg', '/credits.txt'])
  if (!files.some(([url]) => url === name)) throw Error('No asset: ' + name)
const pack = {
  version: createHash('sha256').update(JSON.stringify(files)).digest('hex'),
  bytes: files.reduce((sum, [, bytes]) => sum + bytes, 0),
  files,
}
writeFileSync(join(root, 'forma-pack.json'), JSON.stringify(pack))
console.log(
  'Offline library · ' + files.length + ' public files, ' + (pack.bytes / 1048576).toFixed(1) + ' MiB',
)
