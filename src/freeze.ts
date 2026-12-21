import { timing } from './conductor'
import type { CurveParam, Project, Track } from './model'
import { gridLane } from './scenes'

// A frozen track plays a recording of itself, made after its instrument and
// effects but before the mixer, so level, pan, sends and ducking stay live.
// Only the switch is saved with a song. The recording is made on this device
// and made again whenever something it contains changes.

/** One stretch of sound, with the silence around it left out. */
export type Piece = { at: number; buffer: AudioBuffer }
export type Ice = { project: Project; track: Track; pieces: Piece[]; bytes: number }

const mixer = new Set<string>([
  'name',
  'color',
  'volume',
  'pan',
  'mute',
  'solo',
  'output',
  'sends',
  'duck',
  'reverb',
  'delay',
  'frozen',
])
const liveCurves: CurveParam[] = ['pan', 'reverb', 'delay']
/** Whether a control still works while its track is frozen. */
export const staysLive = (key: string) => liveCurves.includes(key as CurveParam)

/** Whether two versions of a track would freeze to the same recording. */
export function sameSound(a: Track, b: Track) {
  if (a === b) return true
  const left = a as unknown as Record<string, unknown>,
    right = b as unknown as Record<string, unknown>
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
    if (key !== 'curves' && !mixer.has(key) && left[key] !== right[key]) return false
  const curves = new Set([...Object.keys(a.curves ?? {}), ...Object.keys(b.curves ?? {})] as CurveParam[])
  for (const key of curves) if (!staysLive(key) && a.curves?.[key] !== b.curves?.[key]) return false
  return true
}
export const canFreeze = (t: Track) => !!t.clips.length && !gridLane(t)
export const fits = (ice: Ice | undefined, p: Project, t: Track) =>
  !!ice &&
  !!t.frozen &&
  canFreeze(t) &&
  ice.project.bpm === p.bpm &&
  timing(ice.project) === timing(p) &&
  sameSound(ice.track, t)

/** The track alone, as the freezer renders it. */
export function toFreeze(p: Project, t: Track): Project {
  const { pan: _pan, reverb: _reverb, delay: _delay, ...curves } = t.curves ?? {}
  return {
    ...p,
    tracks: [
      {
        ...t,
        frozen: undefined,
        mute: false,
        solo: false,
        output: undefined,
        sends: undefined,
        duck: undefined,
        reverb: 0,
        delay: 0,
        curves,
      },
    ],
    buses: [],
    fx: undefined,
    eq: undefined,
    masterMode: 'clean',
  }
}

// Well below the noise floor of a 16-bit file.
const silence = 1e-5
/** Keep the parts of a recording that hold sound, in mono where they are mono. */
export function chip(source: AudioBuffer, copy: (channels: Float32Array[]) => AudioBuffer): Piece[] {
  const rate = source.sampleRate,
    block = Math.round(rate / 4)
  const left = source.getChannelData(0),
    right = source.getChannelData(1)
  const pieces: Piece[] = []
  let from = -1,
    last = -1
  const close = () => {
    if (from < 0) return
    const start = Math.max(0, from * block),
      end = Math.min(left.length, (last + 1) * block)
    const l = left.subarray(start, end),
      r = right.subarray(start, end)
    pieces.push({ at: start / rate, buffer: copy(l.every((v, i) => v === r[i]) ? [l] : [l, r]) })
    from = -1
  }
  for (let i = 0; i * block < left.length; i++) {
    let loud = false
    for (let n = i * block, end = Math.min(left.length, n + block); n < end && !loud; n++)
      loud = Math.abs(left[n]) > silence || Math.abs(right[n]) > silence
    if (loud) {
      if (from < 0) from = i
      last = i
    } else if (from >= 0 && i - last > 4) close()
  }
  close()
  return pieces
}
export const weigh = (pieces: Piece[]) =>
  pieces.reduce((sum, { buffer }) => sum + buffer.length * buffer.numberOfChannels * 4, 0)
