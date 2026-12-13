import { archive, unarchive } from '../suite/storage'
import { type Doc, type Source, docSchema, nano } from '../suite/model'
export { item, lane, type Item, type Source } from '../suite/model'

// Keep media outside document JSON. Use Forma's own import and export limits.
export function addMedia(
  doc: Doc,
  files: Map<string, Blob>,
  blob: Blob,
  metadata: Pick<Source, 'name' | 'width' | 'height' | 'duration' | 'hasAudio' | 'credit'>,
) {
  const src: Source = { ...metadata, id: nano(), bytes: blob.size, mime: blob.type }
  const next = docSchema.parse({ ...doc, sources: [...doc.sources, src] })
  files.set(src.id, blob)
  return { doc: next, source: src }
}
export async function packVisual(doc: Doc, files: ReadonlyMap<string, Blob> = new Map()) {
  return archive(docSchema.parse(doc), {
    async blob(src) {
      const data = files.get(src.id)
      if (!data || data.size !== src.bytes || data.type !== src.mime)
        throw Error('Missing or mismatched media: ' + src.name)
      return data
    },
  })
}
export async function unpackVisual(blob: Blob) {
  const files = new Map<string, Blob>()
  const doc = await unarchive(new File([blob], 'project.forma.zip'), {
    add(src, data) {
      files.set(src.id, data)
    },
  })
  return { doc, files }
}
