import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// Do not infer publication intent from an extension, e.g. a private
// DEPLOY-HANDOFF.md beside README.md. The same inputs drive both archives.
export const guides = [
  'ASSISTANT.md',
  'DEMO.md',
  'FLEX.md',
  'FX.md',
  'HOSTING.md',
  'INSTRUMENTS.md',
  'KEY-COMMANDS.md',
  'MASTERING.md',
  'MIDI-TOOLS.md',
  'MOTION.md',
  'OFFLINE.md',
  'PACKS.md',
  'README.md',
  'RED-HAT.md',
  'SDK.md',
  'SOUNDS.md',
  'SOURCES.md',
  'STUDIO.md',
  'SUITE.md',
  'TAKES.md',
  'TUNING.md',
  'VIDEO-EDITING.md',
]
const folders = /^(?:src|server|tests|scripts|third-party|public|demo)\//
const rootFiles = new Set([
  ...guides,
  '.gitignore',
  'package.json',
  'package-lock.json',
  'index.html',
  'tsconfig.json',
  'vite.config.ts',
  'skills/forma/SKILL.md',
])
export function publicationList(paths) {
  const included = new Set()
  for (const path of paths) {
    if (
      typeof path !== 'string' ||
      !path ||
      path.includes('\\') ||
      path.split('/').some((p) => !p || p === '..' || p === '.')
    )
      continue
    if (/(?:^|\/)DEPLOY-HANDOFF/i.test(path)) continue
    if (
      rootFiles.has(path) ||
      /^(?:licen[sc]e|notice|credits)(?:\.(?:md|txt))?$/i.test(path) ||
      /^(?:Candy-Circuit|Front-Porch|Seven-Rooms)\.(?:forma|wav)$/.test(path) ||
      folders.test(path)
    )
      included.add(path)
  }
  return included
}

export function releaseInputs(root) {
  const inventory = join(root, 'release-inputs.json')
  let names
  if (existsSync(join(root, '.git'))) {
    names = execFileSync('git', ['ls-files', '--cached', '-z'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    }).split('\0')
  } else if (existsSync(inventory)) {
    names = JSON.parse(readFileSync(inventory, 'utf8'))
  } else
    throw Error(
      'Make a release from a Git checkout or the extracted Forma source package. The editor builds without Git.',
    )
  const allowed = publicationList(names)
  for (const required of rootFiles)
    if (!allowed.has(required) || !existsSync(join(root, required)))
      throw Error('Missing release input: ' + required)
  return allowed
}

// Vite outputs content-addressed chunks beside explicitly published public assets.
export function browserFile(relative, allowed) {
  return (
    relative === 'index.html' ||
    relative === 'credits.txt' ||
    relative === 'forma-pack.json' ||
    /^assets\/[\w.-]+-[\w-]{8}\.(?:css|js|wasm|woff2?)$/.test(relative) ||
    allowed.has('public/' + relative)
  )
}
