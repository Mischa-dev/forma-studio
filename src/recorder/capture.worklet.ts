declare const currentFrame: number
declare const registerProcessor: (name: string, kind: unknown) => void
declare class AudioWorkletProcessor {
  port: MessagePort
}
const size = 2048

/** Copies an input exactly, and says on which frame of the song's own clock each piece began. */
class Capture extends AudioWorkletProcessor {
  private left = new Float32Array(size)
  private right = new Float32Array(size)
  private used = 0
  private from = 0
  private open = true
  constructor() {
    super()
    this.port.onmessage = () => (this.open = false)
  }
  process(inputs: Float32Array[][]) {
    const [l, r = l] = inputs[0] ?? []
    if (!this.used) this.from = currentFrame
    // An input that has nothing yet still takes up time.
    if (l) {
      this.left.set(l, this.used)
      this.right.set(r, this.used)
    } else {
      this.left.fill(0, this.used, this.used + 128)
      this.right.fill(0, this.used, this.used + 128)
    }
    this.used += l?.length ?? 128
    if (this.used >= size) {
      const { left, right, from } = this
      this.port.postMessage({ from, left, right }, [left.buffer, right.buffer])
      this.left = new Float32Array(size)
      this.right = new Float32Array(size)
      this.used = 0
    }
    return this.open
  }
}
registerProcessor('forma-capture', Capture)
