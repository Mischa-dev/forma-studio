// Optional model mirror. Run from the distribution folder, after building.
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { manifest, sizes, verified, type Size } from '../src/speech/models'
const picked = process.argv.slice(2)
if (!picked.length || picked.some((q) => !sizes.includes(q as Size)))
  throw Error('Choose tiny, base, or both. Example: npm run speech -- tiny base')
const location = join(process.cwd(), 'dist', 'speech')
await mkdir(location, { recursive: true })
for (const size of picked as Size[])
  for (const asset of manifest(size)) {
    const path = join(location, asset.sha + '.bin')
    const prior = await readFile(path).catch(() => undefined)
    if (prior && (await verified(Uint8Array.from(prior).buffer, asset))) continue
    console.log('Fetching Whisper ' + size + ' ' + asset.name + ' from onnx-community on Hugging Face')
    const response = await fetch(asset.url)
    if (!response.ok) throw Error('Download failed, HTTP ' + response.status)
    const data = await response.arrayBuffer()
    if (!(await verified(data, asset))) throw Error('Wrong speech file size or checksum.')
    await writeFile(path, new Uint8Array(data))
  }
console.log('Models verified in dist/speech. Choose “This server only” in Lyrics & captions.')
