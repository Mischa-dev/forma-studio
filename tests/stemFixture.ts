// A made-up song as separate stems, the way another studio exports them: every
// file starts at the beginning of the song, with silence until the part enters.
export const songBpm = 92
const rate = 44100

function wav(left: Float32Array, right: Float32Array) {
  const b = Buffer.alloc(44 + left.length * 4)
  b.write('RIFF')
  b.writeUInt32LE(b.length - 8, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(2, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 4, 28)
  b.writeUInt16LE(4, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(left.length * 4, 40)
  for (let i = 0; i < left.length; i++) {
    b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(left[i] * 32767))), 44 + i * 4)
    b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(right[i] * 32767))), 46 + i * 4)
  }
  return b
}
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12)

/** `grain` is the quiet noise every real recording has, which takes space. */
export function makeStems(bars: number, grain = 0) {
  const beat = 60 / songBpm,
    length = Math.round((bars * 4 * beat + 2) * rate)
  const part = () => new Float32Array(length)
  let seed = 7
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
  const play = (out: Float32Array, at: number, seconds: number, sound: (t: number) => number) => {
    const from = Math.round(at * beat * rate)
    for (let i = 0; i < seconds * rate && from + i < length; i++) out[from + i] += 0.75 * Math.min(1, i / 200) * sound(i / rate)
  }
  const drums = part(),
    bass = part(),
    keys = part(),
    guitar = part(),
    lead = part(),
    harmony = part()
  // F minor: Fm Db Ab Eb
  const chords = [
    [53, 56, 60],
    [49, 53, 56],
    [56, 60, 63],
    [51, 55, 58],
  ]
  for (let bar = 0; bar < bars; bar++) {
    const chord = chords[bar % 4],
      b = bar * 4
    for (const n of chord)
      play(keys, b, beat * 3.9, (t) => 0.07 * Math.exp(-t * 0.9) * (Math.sin(2 * Math.PI * hz(n) * t) + 0.4 * Math.sin(4 * Math.PI * hz(n) * t)))
    if (bar >= 2) {
      for (let k = 0; k < 4; k++) {
        if (k % 2 === 0)
          play(drums, b + k, 0.3, (t) => 0.5 * Math.exp(-t * 16) * Math.sin(2 * Math.PI * (48 * t + 9 * (1 - Math.exp(-t * 30)))))
        else play(drums, b + k, 0.2, (t) => 0.24 * Math.exp(-t * 22) * (noise() + Math.sin(2 * Math.PI * 190 * t)))
      }
      for (let k = 0; k < 8; k++) play(drums, b + k / 2, 0.06, (t) => 0.07 * Math.exp(-t * 70) * noise())
      for (const k of [0, 1.5, 2, 3.5])
        play(bass, b + k, 0.4, (t) => 0.3 * Math.exp(-t * 4) * Math.sin(2 * Math.PI * hz(chord[0] - 24) * t + 0.6 * Math.sin(2 * Math.PI * hz(chord[0] - 24) * t)))
    }
    if (bar >= 4) {
      for (let k = 0; k < 8; k++)
        play(guitar, b + k / 2, 0.5, (t) => 0.08 * Math.exp(-t * 7) * Math.sin(2 * Math.PI * hz(chord[k % 3] + 12) * t))
      const tune = [72, 75, 72, 70][bar % 4]
      for (const [out, up, level] of [[lead, 0, 0.16], [harmony, -4, 0.06]] as const)
        play(out, b + 0.5, beat * 2.8, (t) => {
          const f = 2 * Math.PI * hz(tune + up) * t + 0.3 * Math.sin(2 * Math.PI * 5.2 * t)
          return level * Math.min(1, t * 12, Math.max(0, beat * 2.8 - t) * 12) * (Math.sin(f) + 0.5 * Math.sin(2 * f) + 0.3 * Math.sin(3 * f))
        })
    }
  }
  const place = (x: Float32Array, pan: number): [Float32Array, Float32Array] => [
    x.map((v) => v * Math.min(1, 1 - pan)),
    x.map((v) => v * Math.min(1, 1 + pan)),
  ]
  const sides = {
    'Drums': place(drums, 0),
    '808 Bass': place(bass, 0),
    'Keys': place(keys, -0.2),
    'Guitar': place(guitar, 0.5),
    'Lead Vocal': place(lead, 0),
    'Harmony Vocal': place(harmony, -0.4),
  }
  if (grain)
    for (const pair of Object.values(sides)) for (const side of pair) for (let i = 0; i < length; i++) side[i] += grain * noise()
  const mix: [Float32Array, Float32Array] = [part(), part()]
  for (const s of Object.values(sides)) for (const k of [0, 1] as const) for (let i = 0; i < length; i++) mix[k][i] += s[k][i]
  return {
    seconds: length / rate,
    files: Object.entries(sides).map(([name, [l, r]], i) => ({ name: 'Paper Moons - ' + name + '.wav', order: i, data: wav(l, r) })),
    mix: wav(...mix),
    empty: wav(part(), part()),
  }
}
