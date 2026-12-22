// Make and change Forma projects with code, from a terminal or an AI coding tool.
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { isDoc, type Work } from '../src/code'
import { guide } from '../src/code/guide'
import { readCode, runCode } from '../src/code/remote'
import { nodeFiles } from '../server/codeFiles'
import { readProject, writeProject } from '../src/media'
import { blank as blankSong } from '../src/music'
import { packVisual, unpackVisual } from '../src/sdk/portable'
import { blank as blankDoc, type Workspace } from '../src/suite/model'

const help = `Make and change Forma projects with code. The result opens in Forma as normal, editable work.

  guide music|photo|video|board              Everything the code can do. Read this first.
  new music|photo|video|board code.js out    Make a project from code.
  print project                              Write a project out as code.
  run project code.js out                    Put changed code of the whole project back.
  add project code.js out [name]             Run code that adds to a project, kept in it as a script.
  check project                              Read a song back in words, or list the layers.

Projects are .forma files. In Forma, use File, then Download project, and open the result with File, Open project.
An existing file is never replaced, so give out a new name.`

const kinds: Record<string, Workspace> = { music: 'studio', studio: 'studio', photo: 'photo', video: 'video', board: 'board', boards: 'board' }
type Open = { work: Work; files: Map<string, Blob> }
const kindOf = (word = '') => {
  const kind = kinds[word.toLowerCase()]
  if (!kind) throw Error('Say which workspace: music, photo, video or board.')
  return kind
}
async function open(path: string): Promise<Open> {
  if (!path) throw Error('Name a project file.')
  const bytes = await readFile(path)
  // A song is one JSON document. The others are archives.
  if (bytes[0] !== 0x50) return { work: readProject(bytes.toString('utf8')), files: new Map() }
  const { doc, files } = await unpackVisual(new Blob([bytes]))
  return { work: doc, files }
}
async function change({ work, files }: Open, codePath: string, out: string, script?: string) {
  if (!codePath || !out) throw Error('Name the code file and the file to make.')
  if (existsSync(out)) throw Error(out + ' is there already. Choose a new name.')
  const { result, report } = await runCode(work, { source: await readFile(codePath, 'utf8'), script }, nodeFiles)
  if (!result) throw Error(report)
  for (const { source, bytes } of result.files) files.set(source.id, new Blob([bytes as BlobPart], { type: source.mime }))
  const blob = isDoc(result.project) ? await packVisual(result.project, files) : writeProject(result.project)
  await writeFile(out, new Uint8Array(await blob.arrayBuffer()), { flag: 'wx' })
  console.log(report + '\n\nSaved ' + out)
}
const code = (w: Work) => {
  let text = '',
    line: number | undefined = 1
  while (line) {
    const part: ReturnType<typeof readCode> = readCode(w, line)
    text += part.code + '\n'
    line = part.next
  }
  return text
}
const [command, a, b, c, d] = process.argv.slice(2)
try {
  if (command === 'guide') console.log(guide(kindOf(a)))
  else if (command === 'new') {
    const kind = kindOf(a)
    await change({ work: kind === 'studio' ? blankSong() : blankDoc(kind), files: new Map() }, b, c, basename(b || 'Script').replace(/\.\w+$/, ''))
  } else if (command === 'print') console.log(code((await open(a)).work))
  else if (command === 'run') await change(await open(a), b, c)
  else if (command === 'add') await change(await open(a), b, c, d || basename(b || 'Script').replace(/\.\w+$/, ''))
  else if (command === 'check') {
    const { work } = await open(a)
    if (isDoc(work)) for (const [i, x] of work.items.entries()) console.log(i + 1 + '. ' + (x.name || x.type) + ' (' + x.type + ')')
    else console.log((await import('../src/code/check')).readThrough(work))
  } else {
    console.log(help)
    if (command && command !== 'help') process.exitCode = 1
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 1
}
