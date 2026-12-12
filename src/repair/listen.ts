export type Compare = 'Original' | 'Repaired' | 'Difference'
export class Listen {
  private context?: AudioContext
  private levels?: [GainNode, GainNode]
  private when = 0
  private offset = 0
  private length = 0
  private loop = false
  private mark = 0
  get now() {
    const elapsed = Math.max(0, (this.context?.currentTime ?? 0) - this.when)
    return this.offset + (this.loop && this.length ? elapsed % this.length : Math.min(elapsed, this.length))
  }
  stop() {
    this.mark++
    this.levels = undefined
    const c = this.context
    this.context = undefined
    if (c) void c.close()
  }
  compare(mode: Compare, instant = false) {
    if (!this.context || !this.levels) return
    const gains = mode === 'Difference' ? [1, -1] : mode === 'Repaired' ? [0, 1] : [1, 0]
    this.levels.forEach((stage, k) => {
      if (instant) stage.gain.value = gains[k]
      else stage.gain.setTargetAtTime(gains[k], this.context!.currentTime, 0.009)
    })
  }
  async start(
    dry: AudioBuffer,
    wet: AudioBuffer,
    from: number,
    to: number,
    loop: boolean,
    mode: Compare,
    onStop: () => void,
  ) {
    this.stop()
    const id = this.mark
    const ctx = new AudioContext()
    this.context = ctx
    await ctx.resume()
    if (id !== this.mark) return
    this.when = ctx.currentTime + 0.019
    this.offset = from
    this.length = to - from
    this.loop = loop
    this.levels = [ctx.createGain(), ctx.createGain()]
    this.compare(mode, true)
    const master = ctx.createGain()
    master.gain.setValueAtTime(0, this.when)
    master.gain.linearRampToValueAtTime(0.75, this.when + Math.min(0.005, this.length * 0.2))
    if (!loop) {
      master.gain.setValueAtTime(0.75, this.when + this.length - Math.min(0.007, this.length * 0.15))
      master.gain.linearRampToValueAtTime(0, this.when + this.length)
    }
    master.connect(ctx.destination)
    for (const [k, b] of [dry, wet].entries()) {
      const node = ctx.createBufferSource()
      node.buffer = b
      node.loop = loop
      node.loopStart = from
      node.loopEnd = to
      node.connect(this.levels[k]).connect(master)
      node.start(this.when, from)
      if (!loop) node.stop(this.when + this.length)
      if (!k)
        node.onended = () => {
          if (this.mark === id) {
            this.stop()
            onStop()
          }
        }
    }
  }
}
