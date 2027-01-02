// Run after Vite, as part of `npm run build:demo`. Turns the build into a folder
// of plain files that any web host can serve, and locks it to its own address.
import { createHash } from 'node:crypto'
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { headers, policy } from './demo-policy.mjs'

const root = resolve(process.argv[2] || 'dist-demo')
const read = (file) => readFileSync(join(root, file), 'utf8')

// Only for the download that people run on their own computer.
rmSync(join(root, 'forma-offline.js'), { force: true })
cpSync('demo', join(root, 'demo'), { recursive: true })

const hashes = ['index.html', 'models/split.html', 'models/room.html'].flatMap((file) =>
  [...read(file).matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    ([, code]) => "'sha256-" + createHash('sha256').update(code).digest('base64') + "'",
  ),
)
const rules = policy(hashes)
const page = read('index.html')
const locked = page
  .replace('<meta charset="utf-8" />', (tag) => tag + '\n    <meta http-equiv="Content-Security-Policy" content="' + rules + '" />')
  .replace('<title>Forma — Creative Suite</title>', '<title>Forma demo</title>')
if (!locked.includes('Content-Security-Policy') || !locked.includes('<title>Forma demo</title>'))
  throw Error('index.html changed shape. The demo needs its security policy.')
writeFileSync(join(root, 'index.html'), locked)

// Several web hosts read this file. The policy has to be sent with the files too,
// because background workers don't follow the one written in the page.
writeFileSync(
  join(root, '_headers'),
  Object.entries(headers(rules))
    .map(([path, list]) => path + '\n' + Object.entries(list).map(([name, value]) => '  ' + name + ': ' + value + '\n').join(''))
    .join('\n'),
)
console.log('Demo ready in ' + root + '. Try it with npm run demo.')
