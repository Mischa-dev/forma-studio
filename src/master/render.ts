import { engine } from '../audio'
import { dynamicsReady, prepareDynamics } from '../dynamics'
import { fxLatency, type Fx } from '../fx'
import { InsertChain } from '../fxGraph'
import { analyze, type Signal } from '../mastering'
import { studioFinish } from '../mixer'
import type { Project } from '../model'
import { headroom, limiting, shaping, unmastered, type Choice, type Levels } from './chain'

const rate = 44100
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** The loudest sample in each hundredth of a second, and in each bar of a drawing. */
async function outline(sound: Signal) {
  const hop = Math.round(sound.sampleRate / 100)
  const tops = new Float32Array(Math.ceil(sound.length / hop))
  for (let ch = 0; ch < sound.numberOfChannels; ch++) {
    const x = sound.getChannelData(ch)
    let time = performance.now()
    for (let i = 0; i < tops.length; i++) {
      let top = tops[i]
      for (let k = i * hop, end = Math.min(x.length, k + hop); k < end; k++) {
        const v = Math.abs(x[k])
        if (v > top) top = v
      }
      tops[i] = top
      if (!(i % 500) && performance.now() - time > 24) {
        await pause()
        time = performance.now()
      }
    }
  }
  return tops
}
/** The level that all but one in two hundred of the sounding moments stay under. */
export function usualPeak(tops: Float32Array) {
  const top = tops.reduce((a, b) => Math.max(a, b), 0)
  const loud = tops.filter((v) => v > top / 30).sort()
  return 20 * Math.log10(loud[Math.floor((loud.length - 1) * 0.995)] || 1e-9)
}
/** Where the loudest ten seconds begin. */
export function loudest(tops: Float32Array) {
  const span = Math.min(tops.length, 1000)
  let sum = 0,
    most = 0,
    at = 0
  for (let i = 0; i < tops.length; i++) {
    sum += tops[i] ** 2 - (i >= span ? tops[i - span] ** 2 : 0)
    if (i >= span && sum > most * 1.02) {
      most = sum
      at = i - span
    }
  }
  return at / 100
}

type Sound = Signal & { buffer: AudioBuffer; late: number }

/** Run finished sound through effects, exactly as the Master rack would. */
async function through(sound: Sound, fx: Fx[], signal: AbortSignal) {
  return pass(sound, fxLatency(fx, rate), signal, async (ctx, source) => {
    await prepareDynamics(ctx)
    if (!dynamicsReady(ctx)) throw Error('Mastering can’t run in this browser.')
    const chain = new InsertChain(ctx, '@mastering')
    chain.set(fx)
    source.connect(chain.input)
    chain.output.connect(ctx.destination)
  })
}
/** Run finished sound through what Studio mode adds, without playing the whole song again. */
const studioSound = (sound: Sound, master: number, signal: AbortSignal) =>
  pass(sound, Math.floor(rate * 0.006), signal, (ctx, source) => {
    const fader = ctx.createGain()
    fader.gain.value = master
    const { input, output } = studioFinish(ctx, fader)
    source.connect(input)
    output.connect(ctx.destination)
  })
async function pass(
  sound: Sound,
  late: number,
  signal: AbortSignal,
  join: (ctx: OfflineAudioContext, source: AudioNode) => void | Promise<void>,
): Promise<Sound> {
  const ctx = new OfflineAudioContext(2, sound.length + late, rate)
  const buffer = ctx.createBuffer(2, sound.length, rate)
  for (const ch of [0, 1]) buffer.copyToChannel(sound.getChannelData(ch) as Float32Array<ArrayBuffer>, ch)
  const source = ctx.createBufferSource()
  source.buffer = buffer
  await join(ctx, source)
  signal.throwIfAborted()
  source.start()
  const out = await ctx.startRendering()
  signal.throwIfAborted()
  return {
    sampleRate: rate,
    length: sound.length,
    numberOfChannels: 2,
    buffer: out,
    late,
    getChannelData: (ch) => out.getChannelData(ch).subarray(late),
  }
}

export type Heard = {
  sound: Sound
  tops: Float32Array
  lufs: number
  peakDb: number
  /** What the sound still has to be multiplied by to be this loud. */
  scale: number
}
async function hear(sound: Sound, tops?: Float32Array): Promise<Heard> {
  const { loudness, peakDb } = await analyze(sound)
  return { sound, tops: tops ?? (await outline(sound)), lufs: loudness(), peakDb, scale: 1 }
}

export type Mix = { before: Heard; clean: Sound; levels: Levels }
/** The song as it sounds without mastering, and what goes into the mastering. */
export async function listen(project: Project, signal: AbortSignal, say: (done: number) => void): Promise<Mix> {
  const own = { ...project, ...unmastered(project) }
  const studio = own.masterMode !== 'clean'
  const clean = await engine.mix(
    { ...own, masterMode: 'clean', master: 1 },
    { rate, signal, onProgress: say },
  )
  signal.throwIfAborted()
  // Studio mode's own compressor colors the song, so hear that version too.
  const now = studio ? await studioSound(clean, own.master, signal) : clean
  const tops = await outline(clean)
  const before = await hear(now, studio ? undefined : tops)
  if (!Number.isFinite(before.lufs)) throw Error('This song is silent, or too quiet to master. Turn up the tracks and try again.')
  const lufs = studio ? (await analyze(clean, false)).loudness() : before.lufs
  signal.throwIfAborted()
  if (!Number.isFinite(lufs)) throw Error('This song is silent, or too quiet to master. Turn up the tracks and try again.')
  if (!studio) {
    // The fader only sets how loud this version is.
    const fader = 20 * Math.log10(own.master || 1e-4)
    before.lufs += fader
    before.peakDb += fader
    before.scale = own.master
  }
  return { before, clean, levels: { lufs, peaks: usualPeak(tops) } }
}

export type Master = { heard: Heard; chain: Fx[]; /** Why it stopped short of the loudness asked for, if it did. */ short?: 'peaks' | 'quiet' }
/** Master the mix, and turn it up until it measures what was asked for. */
export async function master(mix: Mix, choice: Choice, signal: AbortSignal): Promise<Master> {
  const shape = shaping(choice, mix.levels)
  const shaped = await through(mix.clean, shape, signal)
  const start = (await analyze(shaped, false)).loudness()
  const room = headroom(choice.strength, usualPeak(await outline(shaped))),
    most = Math.min(20, room)
  signal.throwIfAborted()
  let input = Math.max(0, Math.min(most, choice.target - start))
  for (let pass = 0; ; pass++) {
    const limit = limiting(input)
    const sound = await through(shaped, [limit], signal)
    const got = (await analyze(sound, false)).loudness()
    signal.throwIfAborted()
    const off = choice.target - got
    const next = Math.max(0, Math.min(most, input + off * 1.15))
    if (Math.abs(off) < 0.1 || Math.abs(next - input) < 0.05 || pass === 3)
      return { heard: await hear(sound), chain: [...shape, limit], short: off > 0.3 ? (room > 20 ? 'quiet' : 'peaks') : undefined }
    input = next
  }
}
