import { encodeFlac } from '../parts/flac'

const deep = (x: Float32Array) =>
  Int32Array.from(x, (v) => Math.max(-8388608, Math.min(8388607, Math.round(v * 8388608))))
self.onmessage = ({ data }: MessageEvent<{ left: Float32Array; right: Float32Array; rate: number; mono: boolean }>) => {
  const left = deep(data.left)
  const bytes = encodeFlac(left, data.mono ? left : deep(data.right), data.rate, 24)
  self.postMessage(bytes, { transfer: [bytes.buffer as ArrayBuffer] })
}
