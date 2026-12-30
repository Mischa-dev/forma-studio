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
// Where a player puts zero in a file. Sound encoders add a few milliseconds of
// padding stamped before zero, which players skip, so it isn't the start. Files
// cut from a longer recording can start well after zero.
export async function fileStart(input: Input) {
  return Math.max(0, await input.getFirstTimestamp())
}
// WebM and some MP4 files round each picture's moment, by up to about a
// millisecond. Looking slightly late finds the picture that belongs there.
export const frameSlack = 0.001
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
