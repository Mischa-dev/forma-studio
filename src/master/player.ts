import type { Heard } from './render'

/** Plays two versions of one song together and lets through the one being listened to. */
export class Player {
  private ctx?: AudioContext
  private live: { source: AudioBufferSourceNode; gain: GainNode }[] = []
  private from = 0
  private began = 0
  private seconds = 0
  constructor(private ended: () => void) {}
  get playing() {
    return this.live.length > 0
  }
  get at() {
    if (!this.playing || !this.ctx) return this.from
    return Math.min(this.seconds, this.from + Math.max(0, this.ctx.currentTime - this.began))
  }
  play(versions: Heard[], levels: number[], at: number) {
    const ctx = (this.ctx ??= new AudioContext())
    void ctx.resume()
    this.halt()
    this.seconds = versions[0].sound.length / versions[0].sound.sampleRate
    this.from = at >= this.seconds - 0.05 ? 0 : at
    this.began = ctx.currentTime + 0.03
    this.live = versions.map(({ sound }, i) => {
      const source = ctx.createBufferSource(),
        gain = ctx.createGain()
      source.buffer = sound.buffer
      gain.gain.setValueAtTime(0, ctx.currentTime)
      gain.gain.setTargetAtTime(levels[i], this.began, 0.006)
      source.connect(gain).connect(ctx.destination)
      source.start(this.began, sound.late / sound.sampleRate + this.from)
      return { source, gain }
    })
    this.live[0].source.onended = () => {
      this.halt()
      this.from = 0
      this.ended()
    }
  }
  /** Change what's heard without a gap. */
  level(levels: number[]) {
    this.live.forEach(({ gain }, i) => gain.gain.setTargetAtTime(levels[i], this.ctx!.currentTime, 0.008))
  }
  seek(at: number) {
    this.from = at
  }
  stop() {
    this.from = this.at
    this.halt()
  }
  private halt() {
    for (const { source, gain } of this.live) {
      source.onended = null
      gain.gain.setTargetAtTime(0, this.ctx!.currentTime, 0.006)
      source.stop(this.ctx!.currentTime + 0.05)
    }
    this.live = []
  }
  close() {
    this.halt()
    void this.ctx?.close()
  }
}
