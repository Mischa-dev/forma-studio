// Optional model mirror. Run from the distribution folder, after building.
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { manifest, sizes, verified, type Size } from '../src/speech/models'
import { pictureModel } from '../src/search/models'
import { listener } from '../src/lyrics/model'
const picked = process.argv.slice(2)
if (!picked.length || picked.some((q) => q !== 'pictures' && q !== 'lyrics' && !sizes.includes(q as Size)))
  throw Error('Choose tiny, base, pictures or lyrics, or several. Example: npm run speech -- base pictures lyrics')
const location = join(process.cwd(), 'dist', 'speech')
await mkdir(location, { recursive: true })
for (const name of picked)
  for (const asset of name === 'pictures' ? pictureModel : name === 'lyrics' ? listener : manifest(name as Size)) {
    const path = join(location, asset.sha + '.bin')
    const prior = await readFile(path).catch(() => undefined)
    if (prior && (await verified(Uint8Array.from(prior).buffer, asset))) continue
    console.log('Fetching ' + name + ' ' + asset.name + ' from Hugging Face')
    const response = await fetch(asset.url)
    if (!response.ok) throw Error('Download failed, HTTP ' + response.status)
    const data = await response.arrayBuffer()
    if (!(await verified(data, asset))) throw Error('Wrong file size or checksum.')
    await writeFile(path, new Uint8Array(data))
  }
console.log('Models verified in dist/speech. Captions, footage search and lyric films now use them.')
