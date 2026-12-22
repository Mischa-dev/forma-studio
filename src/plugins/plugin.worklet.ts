import type { Piece } from './feed'
declare const currentFrame: number
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void

// Plays each piece of a plugin's sound at the frame it was made for, and keeps
// the plugin's feed told what the time is.
class PluginSound extends AudioWorkletProcessor {
  private pieces: Piece[] = []
  private feed?: MessagePort
  private done = false
  private last = [0, 0]
  private heard = 0
  constructor() {
    super()
    this.port.onmessage = ({ data }: MessageEvent<MessagePort | null>) => {
      if (!data) {
        this.done = true
        this.feed?.close()
        this.port.close()
        return
      }
      this.feed?.close()
      this.pieces = []
      this.feed = data
      data.onmessage = ({ data: piece }: MessageEvent<Piece | null>) => {
        if (piece) this.pieces.push(piece)
        else this.pieces = []
      }
    }
  }
  process(_inputs: Float32Array[][], outputs: Float32Array[][]) {
    if (this.done) return false
    const [left, right] = outputs[0]
    const size = left.length,
      end = currentFrame + size
    let filled = currentFrame
    while (this.pieces.length && filled < end) {
      const piece = this.pieces[0],
        stop = piece.at + piece.left.length
      if (stop <= filled) {
        this.pieces.shift()
        continue
      }
      if (piece.at >= end) break
      if (piece.at > filled) this.fade(left, right, filled - currentFrame, piece.at - currentFrame)
      const from = Math.max(filled, piece.at),
        to = Math.min(end, stop)
      left.set(piece.left.subarray(from - piece.at, to - piece.at), from - currentFrame)
      right.set(piece.right.subarray(from - piece.at, to - piece.at), from - currentFrame)
      filled = to
      this.last[0] = left[to - 1 - currentFrame]
      this.last[1] = right[to - 1 - currentFrame]
      this.heard = currentFrame
    }
    if (filled < end) this.fade(left, right, filled - currentFrame, size)
    // Tell the time often while there is sound, and now and then otherwise.
    const every = currentFrame - this.heard < 48000 ? 256 : 2048
    if (Math.floor(currentFrame / every) !== Math.floor(end / every)) this.feed?.postMessage(end)
    return true
  }
  // A gap would click. Let the last value die away over a few milliseconds.
  private fade(left: Float32Array, right: Float32Array, from: number, to: number) {
    for (let i = from; i < to; i++) {
      left[i] = this.last[0] *= 0.97
      right[i] = this.last[1] *= 0.97
      if (Math.abs(this.last[0]) + Math.abs(this.last[1]) < 1e-7) this.last[0] = this.last[1] = 0
    }
  }
}
registerProcessor('forma-plugin', PluginSound)
