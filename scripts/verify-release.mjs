// Portable, dependency-free copy check. This is not a publisher signature.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export function verify(folder) {
  const files = JSON.parse(readFileSync(join(folder, 'release-checksums.json'), 'utf8'))
  for (const required of ['studio.mjs', 'sdk.mjs', 'mcp.mjs', 'dist/index.html', 'Source/Forma-source.zip'])
    if (!Object.hasOwn(files, required)) throw Error('Incomplete release list: ' + required)
  for (const [name, digest] of Object.entries(files)) {
    if (
      name.includes('\\') ||
      name.includes(':') ||
      name.split('/').some((p) => !p || p === '.' || p === '..') ||
      typeof digest !== 'string' ||
      !/^[a-f0-9]{64}$/.test(digest)
    )
      throw Error('Invalid release list')
    const actual = createHash('sha256')
      .update(readFileSync(join(folder, name)))
      .digest('hex')
    if (actual !== digest)
      throw Error('Not the packaged file: ' + name + '. Extract a fresh copy before upgrading.')
  }
  return Object.keys(files).length
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(
    'Verified ' + verify(import.meta.dirname) + ' packaged files. No account or project data was checked.',
  )
}
