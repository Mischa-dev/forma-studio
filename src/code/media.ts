// Turns sound and pictures that code drew into ordinary files.
import { zlibSync } from 'fflate'
import { getPeaks } from '../peaks'

export function wavFile(pcm: Uint8Array, rate: number, channels: number) {
  const out = new Uint8Array(44 + pcm.length)
  const v = new DataView(out.buffer)
  const text = (at: number, s: string) => [...s].forEach((c, i) => (out[at + i] = c.charCodeAt(0)))
  text(0, 'RIFF')
  v.setUint32(4, 36 + pcm.length, true)
  text(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, channels, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * channels * 2, true)
  v.setUint16(32, channels * 2, true)
  v.setUint16(34, 16, true)
  text(36, 'data')
  v.setUint32(40, pcm.length, true)
  out.set(pcm, 44)
  return out
}
export function wavPeaks(pcm: Uint8Array, rate: number, channels: number) {
  const samples = new Int16Array(pcm.slice().buffer)
  const length = Math.floor(samples.length / channels)
  return getPeaks({
    length,
    duration: length / rate,
    numberOfChannels: channels,
    getChannelData: (ch) => {
      const data = new Float32Array(length)
      for (let i = 0; i < length; i++) data[i] = samples[i * channels + ch] / 32768
      return data
    },
  })
}
export function base64(bytes: Uint8Array) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(text)
}
let table: Uint32Array | undefined
function crc(bytes: Uint8Array) {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
    return n >>> 0
  })
  let c = 0xffffffff
  for (const b of bytes) c = table[(c ^ b) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
/** The browser's own encoder gives different bytes on each computer, and none in Node. */
export function pngFile(rgba: Uint8Array, width: number, height: number) {
  const line = width * 4,
    rows = new Uint8Array((line + 1) * height)
  // Each row stores the difference from the one above, which packs smooth pictures well.
  for (let y = 0; y < height; y++) {
    const to = y * (line + 1)
    rows[to] = y ? 2 : 0
    for (let x = 0; x < line; x++) {
      const at = y * line + x
      rows[to + 1 + x] = y ? rgba[at] - rgba[at - line] : rgba[at]
    }
  }
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length),
      v = new DataView(out.buffer)
    v.setUint32(0, data.length)
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
    out.set(data, 8)
    v.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)))
    return out
  }
  const head = new Uint8Array(13),
    v = new DataView(head.buffer)
  v.setUint32(0, width)
  v.setUint32(4, height)
  head.set([8, 6, 0, 0, 0], 8)
  const parts = [
    Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
    chunk('IHDR', head),
    chunk('IDAT', zlibSync(rows, { level: 6 })),
    chunk('IEND', new Uint8Array()),
  ]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
