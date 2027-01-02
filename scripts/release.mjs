// Run after npm run build. Optional arguments select a test dist directory and output ZIP.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { notices } from './notices.ts'
import { createHash } from 'node:crypto'
import { releaseInputs, browserFile, guides } from './distribution.mjs'
import { sourcePackages } from './upstream.mjs'
import { dirname, join, resolve } from 'node:path'
import { isBuiltin } from 'node:module'
import { build } from 'esbuild'
import { zipSync } from 'fflate'

const root = resolve(import.meta.dirname, '..')
const dist = resolve(process.argv[2] || join(root, 'dist'))
const output = resolve(process.argv[3] || join(root, 'Forma-Studio.zip'))
const allowed = releaseInputs(root)
const text = (file) => readFileSync(join(root, file), 'utf8')
if (!existsSync(join(dist, 'index.html'))) throw new Error('Run npm run build before making the release.')

const start = `FORMA STUDIO 4
============

For a hosted website on Red Hat, follow RED-HAT.md first.

Open your workspace
-------------------

1. Extract the entire ZIP. Keep the dist folder beside studio.mjs.
2. On the host computer, install Node.js 24 LTS from https://nodejs.org/en/download
   if you do not already have it. The guest only needs a browser.
3. Run node verify-release.mjs in this folder to check the extracted files.
   Double-click Start Forma.command on Mac or Start Forma.cmd on Windows.
   Leave the terminal window open while you work.
4. In Chrome or Edge, open http://localhost:3000 and pick a workspace.
   Music opens the DAW. Photo edits images and Video edits movies. Boards
   keeps shot lists, references and tasks. SUITE.md walks through making a
   release kit across all four. Use desktop Chrome for the widest support.

You can also start the studio in Terminal or PowerShell. Type cd followed by
a space, drag the unpacked Forma Studio folder into the terminal, then press
Enter. Run this command in that folder.

    node studio.mjs

If your system blocks the launcher, use that terminal command. No package
installation or build is needed. To stop the studio, save your work and
press Ctrl+C in its terminal.

Start with an arrangement
-------------------------

Open the project menu next to Forma, then New project. Under Start with,
choose Candy Circuit for hyperpop or Front Porch for acoustic. STUDIO.md
has a walkthrough. Examples contains both songs as editable .forma files
and WAVs. Seven Rooms compares the seven Fluid drum kits. Press B to browse 3,035 sounds or open Assistant to try an edit.

Try a duet
----------

On a trusted home network you can collaborate for free. Choose Share, then
Start session. Wait for Live. Choose Local network as the invite address.
Send the whole invite link privately. If the
link starts with localhost, replace localhost with the host computer's local
IPv4 address for your guest. Keep the port and everything after it.

Both people can edit the song. Try different tracks and play A, S and D.
Use headphones for mic recording. For MIDI and microphone permissions on
a second device, use HTTPS. HOSTING.md covers setup, privacy, limits and a
hosted HTTPS option. Keep your invites private and save a project copy
before you stop. This mode keeps music rooms in memory and visual drafts
in the browser. For persistent projects and shared folders use RED-HAT.md.

Ask the assistant
-----------------

Select a clip and try "Transpose this up 3 semitones onto a new track".
The built-in assistant runs locally without an API key. ASSISTANT.md has
more examples and explains optional models. See SDK.md for sdk.mjs and mcp.mjs.
Try Ctrl+J in Photo, Video or Boards to preview a change.
Only enable Ollama on a trusted network.

Browse sounds
-------------

Open Sounds for bundled loops, samples and instruments. They work offline.
SOUNDS.md and INSTRUMENTS.md explain the libraries and credits. The host
can optionally connect Freesound for non-commercial online searches.

The editable source, tests and build instructions are in Source/Forma-source.zip.
The server serves only the files inside dist and the studio API.
`

const mac = `#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Please install Node.js 24 LTS from https://nodejs.org/en/download and try again."
  printf "Press Return to close."
  read -r answer
  exit 1
fi
node studio.mjs
`
const windows = `@echo off
setlocal
cd /d "%~dp0" || exit /b 1
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 24 LTS from https://nodejs.org/en/download and try again.
  pause
  exit /b 1
)
node studio.mjs
if errorlevel 1 pause
`.replaceAll('\n', '\r\n')

const files = {}
const source = {}
function put(zip, path, content, mode = 0o100644) {
  const bytes = typeof content === 'string' ? Buffer.from(content) : content
  const compressed = /\.(?:zip|mp3|ogg|flac|m4a|opus|woff2?|png|jpe?g|webp|avif|gz|br)$/i.test(path)
  zip[path] = [bytes, { os: 3, attrs: mode << 16, level: compressed ? 0 : 6 }]
}
function add(path, data, mode) {
  put(files, 'Forma Studio/' + path, data, mode)
}
function tree(zip, folder, path) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || (path === 'Forma Studio/dist' && entry.name === 'speech')) continue
    const file = join(folder, entry.name)
    const target = path + '/' + entry.name
    if (entry.isDirectory()) tree(zip, file, target)
    else if (entry.isFile()) {
      if (target.startsWith('Forma-source/') && !allowed.has(target.slice('Forma-source/'.length))) continue
      if (target.startsWith('public/') && !allowed.has(target))
        throw Error('Only publish indexed public assets: ' + target)
      if (
        target.startsWith('Forma Studio/dist/') &&
        !browserFile(target.slice('Forma Studio/dist/'.length), allowed)
      )
        throw Error('Unexpected file in the built client. Rebuild from a clean checkout: ' + target)
      put(zip, target, readFileSync(file))
    }
  }
}

// Browser dependencies are collected in notices.ts. Include packages from
// all three bundled Node entry points plus build runtime helpers.
const packages = new Set(['esbuild', 'vite', 'rolldown'].map((name) => 'node_modules/' + name))
const lock = JSON.parse(text('package-lock.json')).packages
async function bundle(entry, filename, studio = false) {
  // Remove the development-only Vite import at build time. Resolve bundled
  // CommonJS uses of Node built-ins from ESM with createRequire.
  const contents = text(entry).replace(/const vite\s*=\s*dev\s*\?/, 'const vite = false ?')
  const banner =
    `import { createRequire as createNodeRequire } from "node:module";
const require = createNodeRequire(import.meta.url);
if (Number(process.versions.node.split('.')[0]) < 24) {
  console.error("Forma requires Node.js 24 or later. Get it from https://nodejs.org/en/download");
  process.exit(1);
}` +
    (studio
      ? `
process.chdir(import.meta.dirname);`
      : '')
  const built = await build({
    absWorkingDir: root,
    stdin: { contents, sourcefile: entry, resolveDir: dirname(join(root, entry)), loader: 'ts' },
    banner: { js: banner },
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node24',
    define: { 'process.env.WS_NO_BUFFER_UTIL': '"1"', 'process.env.WS_NO_UTF_8_VALIDATE': '"1"' },
    minifySyntax: true,
    write: false,
    metafile: true,
    external: ['vite', 'bufferutil', 'utf-8-validate'],
  })
  for (const item of Object.values(built.metafile.outputs)) {
    for (const { path } of item.imports) if (!isBuiltin(path)) throw new Error('Unbundled dependency ' + path)
    for (const path of Object.keys(item.inputs)) {
      if (!path.startsWith('node_modules/')) continue
      let pkg = path
      while (pkg && !lock[pkg]) pkg = pkg.slice(0, Math.max(0, pkg.lastIndexOf('/')))
      if (!pkg) throw new Error('Unrecognized module ' + path)
      packages.add(pkg)
    }
  }
  add(filename, built.outputFiles[0].contents)
}

add('forma-host.sh', text('scripts/forma-host.sh'), 0o100755)
await bundle('server/index.ts', 'studio.mjs', true)
await bundle('server/mcp.ts', 'mcp.mjs')
await bundle('src/sdk/index.ts', 'sdk.mjs')
await bundle('scripts/speech-cache.ts', 'speech-cache.mjs')
await bundle('scripts/forma-code.ts', 'forma-code.mjs')
add('Start Forma.command', mac, 0o100755)
add('Start Forma.cmd', windows)
tree(files, dist, 'Forma Studio/dist')

const credits = notices(root, packages)
add('THIRD-PARTY-LICENSES.txt', credits)
put(source, 'Forma-source/THIRD-PARTY-LICENSES.txt', credits)
await sourcePackages(lock, add)
for (const pkg of ['mediabunny', '@mediabunny/aac-encoder', '@mediabunny/mp3-encoder']) {
  const folder = 'node_modules/' + pkg
  const file = 'Forma Studio/Source/Upstream/' + pkg.split('/').at(-1)
  tree(files, join(root, folder, 'src'), file + '/src')
  for (const name of ['README.md', 'LICENSE', 'package.json'])
    put(files, file + '/' + name, text(folder + '/' + name))
}
for (const name of ['aac-encoder', 'mp3-encoder'])
  tree(
    files,
    join(root, 'node_modules/@mediabunny', name, 'licenses'),
    'Forma Studio/Source/Upstream/' + name + '/licenses',
  )
add('Source/Upstream/README.txt', text('third-party/SOURCES.txt'))

// Keep the development instructions intact in the source archive. The copies
// beside the launchers refer to the bundled production entry points.
const hosting = text('HOSTING.md').replace(
  /Install \[Node\.js[^]*?with `npm start`\./,
  'Follow START-HERE.txt or run `node studio.mjs` in the unpacked Forma Studio folder.',
)
const assistant = text('ASSISTANT.md')
  .replace('npm run build\n', '')
  .replace('npm start', 'node studio.mjs')
  .replace(
    'Node.js and the Forma dependencies must be installed on the machine running the client.',
    'Install Node.js 24 on the machine running the client and point it to the included mcp.mjs.',
  )
  .replace('"command": "npm"', '"command": "node"')
  .replace(
    '["--prefix", "/absolute/path/to/forma", "run", "--silent", "mcp"]',
    '["/absolute/path/to/Forma Studio/mcp.mjs"]',
  )
for (const song of ['Candy-Circuit', 'Front-Porch', 'Seven-Rooms']) {
  for (const ext of ['wav', 'forma']) {
    const name = song + '.' + ext
    const path = join(root, name)
    if (allowed.has(name) && existsSync(path)) add('Examples/' + name, readFileSync(path))
  }
}
add('forma-playground.mjs', text('scripts/forma-playground.mjs'))
add('skills/forma/SKILL.md', text('skills/forma/SKILL.md'))
put(source, 'Forma-source/skills/forma/SKILL.md', text('skills/forma/SKILL.md'))
add('HOSTING.md', hosting)
add('ASSISTANT.md', assistant)
const docs = [
  ...guides,
  ...[...allowed].filter((name) => /^(?:licen[sc]e|notice|credits)(?:\.(?:md|txt))?$/i.test(name)),
]
put(source, 'Forma-source/release-inputs.json', JSON.stringify([...allowed].sort(), null, 2))
for (const doc of docs) {
  if (!['HOSTING.md', 'ASSISTANT.md'].includes(doc)) add(doc, text(doc))
}

for (const name of ['src', 'server', 'tests', 'scripts', 'third-party']) {
  tree(source, join(root, name), 'Forma-source/' + name)
}
for (const file of [
  '.gitignore',
  'package.json',
  'package-lock.json',
  'index.html',
  'tsconfig.json',
  'vite.config.ts',
  ...docs,
]) {
  if (existsSync(join(root, file))) put(source, 'Forma-source/' + file, readFileSync(join(root, file)))
}

// Vite copies the public tree verbatim. Store its audio just once in large
// releases. Verify each asset against the build before making it the only copy.
const assets = {}
tree(assets, join(root, 'public'), 'public')
const size = (zip) => Object.values(zip).reduce((sum, [bytes]) => sum + bytes.length, 0)
const shared = size(files) + size(assets) > 125_000_000
const restore = []
for (const [path, [bytes]] of Object.entries(assets)) {
  const filename = path.slice('public/'.length)
  const built = files['Forma Studio/dist/' + filename]?.[0]
  if (!built || !bytes.equals(built)) throw new Error('Rebuild before packaging. Stale asset ' + filename)
  const credit = /\.(?:txt|md)$/i.test(filename) || /(?:^|\/)(?:licen[sc]e|notice|credits)$/i.test(filename)
  if (credit) add('Licenses/' + filename, bytes)
  if (shared && !credit) restore.push(filename)
  else put(source, 'Forma-source/' + path, bytes)
}
const howToRestore = `The studio is ready to run. These steps apply only to source builds.

1. Extract Source/Forma-source.zip inside the unpacked Source folder.
2. Open a terminal in Forma-source, beside package.json.
3. Run node restore-public.mjs once before following README.md.

This restores the public assets from the accompanying dist folder without
downloading anything. Existing files are left alone. If you extracted the
source elsewhere, supply the path to the original release's dist folder.

    node restore-public.mjs "/path/to/Forma Studio/dist"
`
if (restore.length) {
  add('Source/RESTORE-PUBLIC.txt', howToRestore)
  put(source, 'Forma-source/RESTORE-PUBLIC.txt', howToRestore)
  put(
    source,
    'Forma-source/restore-public.mjs',
    `import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const assets = ${JSON.stringify(restore, null, 2)}
const root = import.meta.dirname
const choices = process.argv[2]
  ? [resolve(process.argv[2])]
  : ['..', '../..', '../../..', '../../../..'].map(up => resolve(root, up, 'dist'))
const from = choices.find(dir => assets.every(file => existsSync(join(dir, file))))
if (!from) throw new Error('Locate the dist folder from the same release. See RESTORE-PUBLIC.txt.')
let count = 0
for (const file of assets) {
  const target = join(root, 'public', file)
  if (existsSync(target)) continue
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(join(from, file), target)
  count++
}
console.log('Restored ' + count + ' assets from ' + from)
`,
  )
}
add(
  'START-HERE.txt',
  start + (restore.length ? 'For source builds, read Source/RESTORE-PUBLIC.txt first.\n' : ''),
)
add('Source/Forma-source.zip', zipSync(source))
add('verify-release.mjs', text('scripts/verify-release.mjs'))
const checksums = Object.fromEntries(
  Object.entries(files).map(([path, [content]]) => [
    path.slice('Forma Studio/'.length),
    createHash('sha256').update(content).digest('hex'),
  ]),
)
add('release-checksums.json', JSON.stringify(checksums, null, 2))
const bytes = zipSync(files)
writeFileSync(output, bytes)
console.log('Created ' + output + ' (' + (bytes.length / 1048576).toFixed(1) + ' MiB)')
