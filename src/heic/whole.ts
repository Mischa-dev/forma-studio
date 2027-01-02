export const incomplete = 'This HEIC photo is damaged or incomplete. Try another copy of it.'

/** Whether all of a HEIC file is here. One that stopped downloading still opens, with the rest of the picture blank. */
export async function whole(file: Blob) {
  for (let at = 0; at + 8 <= file.size;) {
    const v = new DataView(await file.slice(at, at + 16).arrayBuffer())
    const type = String.fromCharCode(...new Uint8Array(v.buffer, 4, 4))
    let size = v.getUint32(0)
    // A size of 1 means the real one follows, and 0 means the rest of the file.
    if (size === 1 && v.byteLength === 16) size = Number(v.getBigUint64(8))
    // Some phones add notes of their own after the photo, which don't follow these rules.
    if (size < 8) return true
    if (at + size > file.size) return !['ftyp', 'meta', 'mdat'].includes(type)
    at += size
  }
  return true
}
