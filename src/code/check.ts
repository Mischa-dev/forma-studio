// What a listener would notice about a song, in words and numbers. A model that
// can't hear uses it to check its own work.
import { timing, meter } from '../conductor'
import { notesSharp, tones } from '../chords'
import { unroll } from '../regionLoops'
import { drums as drumNames } from '../rhythm'
import type { Project, Track } from '../model'

const steps = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] }
const name = (pitch: number) => notesSharp[((Math.round(pitch) % 12) + 12) % 12] + (Math.floor(Math.round(pitch) / 12) - 1)
const n1 = (v: number) => String(Math.round(v * 10) / 10)
const bars = (list: number[]) => {
  const out: string[] = []
  for (let i = 0; i < list.length; i++) {
    let j = i
    while (list[j + 1] === list[j] + 1) j++
    out.push(list[i] === list[j] ? String(list[i]) : list[i] + '-' + list[j])
    i = j
  }
  return (list.length > 1 ? 'bars ' : 'bar ') + out.join(', ')
}
const isDrums = (t: Track) => t.instrument === 'drums' && !t.sampler && t.program === undefined && !t.orbit

/** Read the notes: length, what plays in each bar, ranges, wrong notes and gaps. */
export function readThrough(p: Project): string {
  const grid = meter(p),
    time = timing(p)
  const parts = p.tracks.map((t) => ({ t, clips: t.clips.filter((c) => !c.muted).flatMap((c) => unroll(c, p.bpm)) }))
  const end = Math.max(0, ...parts.flatMap(({ clips }) => clips.map((c) => c.start + c.duration)))
  if (!end) return 'The song is empty.'
  const count = Math.max(1, grid.bar(end - 1e-6) + 1)
  const lines = [p.name + ': ' + count + (count === 1 ? ' bar, ' : ' bars, ') + n1(time.seconds(end)) + ' seconds, ' + p.bpm + ' BPM, ' + p.key + '.']
  const root = /^([A-G][#b]?) (major|minor)/.exec(p.key)
  const tonic = root ? (({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 })[root[1][0] as 'C'] + (root[1][1] === '#' ? 1 : root[1][1] === 'b' ? 11 : 0)) % 12 : 0
  const inKey = new Set(root ? steps[root[2] as 'major'].map((s) => (s + tonic) % 12) : [])
  const any = new Set<number>()
  for (const { t, clips } of parts) {
    const played = new Set<number>()
    const notes = clips.flatMap((c) =>
      c.notes
        .filter((n) => n.start < c.duration)
        .map((n) => ({ pitch: n.pitch + (c.pitch || 0), at: c.start + n.start, length: Math.min(n.duration, c.duration - n.start), level: n.velocity })),
    )
    for (const c of clips) if (c.audio) for (let b = grid.bar(c.start); b <= grid.bar(c.start + c.duration - 1e-6); b++) played.add(b + 1)
    for (const n of notes) played.add(grid.bar(n.at) + 1)
    for (const b of played) any.add(b)
    const bits = [isDrums(t) ? (t.kitName || 'drum kit') : t.instrument === 'audio' ? 'recording' : t.instrument]
    if (!played.size) bits.push('plays nothing')
    else bits.push('plays in ' + bars([...played].sort((a, b) => a - b)))
    if (notes.length) {
      const pitches = notes.map((n) => n.pitch),
        levels = notes.map((n) => n.level)
      bits.push(notes.length + ' notes, about ' + n1(notes.length / played.size) + ' a bar')
      if (isDrums(t)) bits.push('uses ' + [...new Set(pitches)].map((x) => (drumNames as Record<number, string>)[x] || name(x)).slice(0, 12).join(', '))
      else {
        bits.push('from ' + name(Math.min(...pitches)) + ' to ' + name(Math.max(...pitches)))
        const out = inKey.size
          ? notes.filter((n) => {
              const tone = ((Math.round(n.pitch) % 12) + 12) % 12
              if (inKey.has(tone)) return false
              const c = p.chords?.find((c) => c.beat <= n.at + 1e-3 && n.at < c.beat + c.duration)
              return !c || !tones(c).some((x) => ((x % 12) + 12) % 12 === tone)
            })
          : []
        if (out.length) bits.push(Math.round((out.length / notes.length) * 100) + '% of notes are outside ' + p.key + (p.chords?.length ? ' and its chords' : '') + ' (' + [...new Set(out.map((n) => name(n.pitch).replace(/-?\d+$/, '')))].join(', ') + ')')
      }
      const low = Math.min(...levels),
        high = Math.max(...levels)
      bits.push(high - low < 0.04 && notes.length > 8 ? 'every note is equally loud' : 'loudness ' + low.toFixed(2) + ' to ' + high.toFixed(2))
    }
    if (t.mute) bits.push('muted')
    lines.push('- ' + t.name + ': ' + bits.join('; ') + '.')
  }
  const quiet = Array.from({ length: count }, (_, i) => i + 1).filter((b) => !any.has(b))
  if (quiet.length) lines.push('Nothing plays in ' + bars(quiet) + '.')
  if (p.markers?.length) lines.push('Sections: ' + [...p.markers].sort((a, b) => a.beat - b.beat).map((m) => m.name + ' at bar ' + (grid.bar(m.beat) + 1)).join(', ') + '.')
  return lines.join('\n')
}

const db = (v: number) => (v > 1e-6 ? (20 * Math.log10(v)).toFixed(1) : '-inf')
/** Energy below 150 Hz, up to 2 kHz, up to 6 kHz and above, in parts of the whole. */
function balance(x: Float32Array, rate: number) {
  const low = [150, 2000, 6000].map((hz) => ({ a: 1 - Math.exp((-2 * Math.PI * hz) / rate), y: 0, z: 0 }))
  const power = [0, 0, 0, 0]
  for (let i = 0; i < x.length; i++) {
    const v = low.map((f) => ((f.y += f.a * (x[i] - f.y)), (f.z += f.a * (f.y - f.z))))
    power[0] += v[0] ** 2
    power[1] += (v[1] - v[0]) ** 2
    power[2] += (v[2] - v[1]) ** 2
    power[3] += (x[i] - v[2]) ** 2
  }
  const sum = power.reduce((a, b) => a + b, 0) || 1
  return power.map((v) => Math.round((v / sum) * 100))
}
function levels(wav: ArrayBuffer) {
  const head = new DataView(wav),
    rate = head.getUint32(24, true),
    channels = head.getUint16(22, true)
  const pcm = new Int16Array(wav, 44),
    n = Math.floor(pcm.length / channels)
  const mono = new Float32Array(n)
  let peak = 0
  for (let i = 0; i < n; i++) {
    let sum = 0
    for (let c = 0; c < channels; c++) {
      const v = pcm[i * channels + c] / 32768
      sum += v
      peak = Math.max(peak, Math.abs(v))
    }
    mono[i] = sum / channels
  }
  return { mono, rate, peak }
}
const rms = (x: Float32Array) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / (x.length || 1))

/** Play the song without speakers and measure what comes out. */
export async function measure(p: Project, signal?: AbortSignal): Promise<string> {
  const { engine, auditionClip } = await import('../audio')
  const grid = meter(p),
    time = timing(p)
  const last = Math.max(0, ...p.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)))
  if (!last) return ''
  const to = Math.min(last, time.advance(0, 240))
  const render = async (song: Project, from: number, end: number) => {
    const tracks = song.tracks.map((t) => ({
      ...t,
      clips: t.clips
        .flatMap((c) => unroll(c, song.bpm))
        .filter((c) => c.start < end && c.start + c.duration > from)
        .map((c) => auditionClip(c, from, end, song)),
    }))
    const wav = await engine.render({ ...song, tracks }, { audition: { from, to: end, most: 241 }, bits: 16, rate: 44100, signal })
    return levels(await wav.arrayBuffer())
  }
  const mix = await render(p, 0, to)
  const lines = ['Whole mix: peak ' + db(mix.peak) + ' dB, average ' + db(rms(mix.mono)) + ' dB.' + (mix.peak > 0.985 ? ' It touches the ceiling, so turn tracks down.' : '')]
  const b = balance(mix.mono, mix.rate)
  lines.push('Energy: ' + b[0] + '% below 150 Hz, ' + b[1] + '% up to 2 kHz, ' + b[2] + '% up to 6 kHz, ' + b[3] + '% above.')
  const count = grid.bar(to - 1e-6) + 1,
    group = Math.max(1, Math.ceil(count / 16))
  const curve: string[] = []
  for (let i = 0; i < count; i += group) {
    const from = time.seconds(grid.start(i)),
      end = time.seconds(Math.min(to, grid.start(Math.min(count, i + group))))
    curve.push('bar ' + (i + 1) + ': ' + db(rms(mix.mono.subarray(from * mix.rate, end * mix.rate))))
  }
  lines.push('Average level over time: ' + curve.join(', ') + '.')
  // Each track alone, in the four bars where it is busiest.
  const busy = p.tracks.filter((t) => !t.mute && t.clips.some((c) => !c.muted)).slice(0, 16)
  for (const t of busy) {
    signal?.throwIfAborted()
    const weight = new Map<number, number>()
    for (const c of t.clips.flatMap((c) => unroll(c, p.bpm))) {
      if (c.audio || !c.notes.length) weight.set(grid.bar(c.start), (weight.get(grid.bar(c.start)) || 0) + 4)
      for (const n of c.notes) weight.set(grid.bar(c.start + n.start), (weight.get(grid.bar(c.start + n.start)) || 0) + 1)
    }
    const bar = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0
    const from = grid.start(bar),
      end = Math.min(last, grid.start(bar + 2))
    if (end <= from) continue
    const alone = await render({ ...p, tracks: p.tracks.map((x) => ({ ...x, mute: x.id !== t.id, solo: x.id === t.id })) }, from, end)
    const parts = balance(alone.mono, alone.rate)
    lines.push('- ' + t.name + ' alone: peak ' + db(alone.peak) + ' dB, average ' + db(rms(alone.mono)) + ' dB' + (alone.peak < 0.002 ? ', which can’t be heard' : ', mostly ' + ['lows', 'middle', 'upper middle', 'highs'][parts.indexOf(Math.max(...parts))]) + '.')
  }
  return lines.join('\n')
}
