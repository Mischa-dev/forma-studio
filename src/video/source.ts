import { Input, BlobSource, UrlSource, ALL_FORMATS } from 'mediabunny'
import type { Files } from '../suite/storage'
import type { Source } from '../suite/model'
import type { InputFile } from './proxyData'

// The only URL inputs are same-origin application file routes. A hosted file
// can be range-read directly by the demuxer, including inside a worker. A local
// Blob is passed by reference and never uploaded just to build a proxy.
export async function videoFile(files: Files, src: Source): Promise<InputFile> {
  const path = await files.url(src)
  if (path.startsWith('/api/files/')) return new URL(path, location.origin).href
  return files.blob(src)
}
export function inputFile(file: InputFile) {
  if (typeof file === 'string') {
    const path = new URL(file)
    if (path.origin !== location.origin || !path.pathname.startsWith('/api/files/'))
      throw Error('This is not a project file.')
    return new Input({
      formats: ALL_FORMATS,
      source: new UrlSource(path, {
        maxCacheSize: 12 * 1024 ** 2,
        parallelism: 2,
        getRetryDelay: (attempt) => (attempt < 2 ? 0.35 : null),
      }),
    })
  }
  return new Input({ formats: ALL_FORMATS, source: new BlobSource(file) })
}
