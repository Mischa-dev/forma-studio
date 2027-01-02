// Follow the pitch of one voice. Each moment offers several possible pitches;
// the smoothest believable path through them wins, which avoids most octave slips.
export type Voiced = {
  hop: number
  /** Semitones, as MIDI numbers with fractions. 0 where nobody sings. */
  pitch: Float32Array
  /** How plainly one pitch stands out, 0 to 1. */
  clear: Float32Array
  /** Loudness in dB. */
  level: Float32Array
  /** How suddenly the sound changes, in dB. */
  change: Float32Array
  floor: number
  seconds: number
}
const hop = 0.01
const lowest = 65,
  highest = 3200
const tries = 6
/** A wave also repeats after two or three turns, so of two that fit alike the higher is better. */
const worth = (fit: number, pitch: number) => fit + 0.0035 * pitch

export function followVoice(sound: Float32Array, rate: number): Voiced {
  const stride = Math.max(1, Math.round(rate / 16000)),
    slow = rate / stride
  const size = Math.round(0.044 * slow),
    longest = Math.ceil(slow / lowest),
    shortest = Math.max(2, Math.floor(slow / highest))
  const x = new Float32Array(Math.floor(sound.length / stride))
  // Take the rumble out below the lowest voice while slowing down.
  const keep = Math.exp((-2 * Math.PI * 55) / slow)
  let was = 0,
    out = 0,
    out2 = 0,
    was2 = 0
  for (let i = 0; i < x.length; i++) {
    let sum = 0
    for (let k = 0; k < stride; k++) sum += sound[i * stride + k]
    sum /= stride
    out = keep * (out + sum - was)
    was = sum
    out2 = keep * (out2 + out - was2)
    was2 = out
    x[i] = out2
  }
  const count = Math.floor(x.length / (hop * slow))
  const pitch = new Float32Array(count),
    clear = new Float32Array(count),
    level = new Float32Array(count),
    change = new Float32Array(count)
  const at = (f: number) => Math.round((f + 0.5) * hop * slow)
  // Loudness over a short window, so quick dips between notes show.
  const near = Math.round(0.011 * slow)
  for (let f = 0; f < count; f++) {
    let sum = 0
    for (let i = -near; i < near; i++) sum += (x[at(f) + i] ?? 0) ** 2
    level[f] = 10 * Math.log10(sum / (2 * near) + 1e-10)
  }
  const ranked = [...level].sort((a, b) => a - b)
  const quiet = ranked[Math.floor(count * 0.05)] ?? -100,
    loud = ranked[Math.floor(count * 0.9)] ?? -100
  // Without a pause there is no telling the room from the voice.
  const floor = Math.max(-78, loud - 38, Math.min(quiet + 5, loud - 14))

  const lag = new Float32Array(count * tries),
    fit = new Float32Array(count * tries)
  const score = new Float32Array(longest + 2),
    win = new Float32Array(size)
  for (let f = 0; f < count; f++) {
    if (level[f] < floor) continue
    const from = at(f) - (size >> 1)
    let energy = 0,
      mean = 0
    for (let i = 0; i < size; i++) mean += win[i] = x[from + i] ?? 0
    mean /= size
    for (let i = 0; i < size; i++) energy += (win[i] -= mean) ** 2
    let norm = 2 * energy
    for (let n = 1; n <= longest + 1; n++) {
      norm -= win[n - 1] ** 2 + win[size - n] ** 2
      if (n < shortest - 1) continue
      let xy = 0
      for (let i = 0; i < size - n; i++) xy += win[i] * win[i + n]
      score[n] = (2 * xy) / (norm + 1e-12)
    }
    let found = 0
    for (let n = shortest; n <= longest; n++) {
      const a = score[n - 1],
        b = score[n],
        c = score[n + 1]
      if (b < 0.35 || a > b || b <= c) continue
      // Near its top the match is a cosine. Reading it as one keeps the high notes of a whistle, only a
      // few samples long, from losing to their own echoes an octave or two down.
      const turn = Math.acos(Math.max(-1, Math.min(1, (a + c) / (2 * b)))),
        part = turn > 1e-4 ? Math.atan((c - a) / (2 * b * Math.sin(turn))) / turn : 0
      const value = Math.min(1, b / Math.cos(part * turn))
      const heard = 69 + 12 * Math.log2(slow / (n + part) / 440)
      let slot = found
      if (found === tries) {
        // A high note fits at a dozen lags at once, so its own, the shortest, must not be the one to go.
        slot = f * tries
        for (let k = slot; k < (f + 1) * tries; k++)
          if (worth(fit[k], lag[k]) < worth(fit[slot], lag[slot])) slot = k
        if (worth(fit[slot], lag[slot]) >= worth(value, heard)) continue
        slot -= f * tries
      } else found++
      lag[f * tries + slot] = heard
      fit[f * tries + slot] = value
    }
  }
  // Viterbi over the offers, plus one state for no voice.
  const states = tries + 1
  let cost = new Float64Array(states).fill(1e9)
  cost[tries] = 0
  const back = new Uint8Array(count * states)
  for (let f = 0; f < count; f++) {
    const next = new Float64Array(states)
    for (let s = 0; s < states; s++) {
      const p = s < tries ? lag[f * tries + s] : 0
      if (s < tries && !p) {
        next[s] = 1e9
        continue
      }
      const own = s === tries ? (level[f] < floor ? 0 : 0.33) : 1.294 - worth(fit[f * tries + s], p)
      let best = Infinity
      for (let r = 0; r < states; r++) {
        if (cost[r] >= 1e9) continue
        let move = 0
        if ((r === tries) !== (s === tries)) move = 0.35
        else if (s < tries) {
          const leap = Math.abs(p - lag[(f - 1) * tries + r])
          move = Math.min(1.1, leap < 1 ? 0.12 * leap : 0.12 + 0.25 * (leap - 1))
        }
        if (cost[r] + move < best) {
          best = cost[r] + move
          back[f * states + s] = r
        }
      }
      next[s] = best + own
    }
    cost = next
  }
  let s = cost.indexOf(Math.min(...cost))
  for (let f = count - 1; f >= 0; f--) {
    if (s < tries) {
      pitch[f] = lag[f * tries + s]
      clear[f] = fit[f * tries + s]
    }
    s = back[f * states + s]
  }
  // Compare the colour of the sound before and after each moment in a few bands.
  const bands = [150, 300, 600, 1200, 2400, 4800].map((hz) => 1 - Math.exp((-2 * Math.PI * hz) / slow))
  const low = new Float64Array(bands.length),
    sums = bands.map(() => new Float32Array(count))
  for (let i = 0; i < x.length; i++) {
    const f = Math.floor(i / (hop * slow))
    if (f >= count) break
    for (let b = 0; b < bands.length; b++) {
      low[b] += bands[b] * (x[i] - low[b])
      const v = b ? low[b] - low[b - 1] : low[0]
      sums[b][f] += v * v
    }
  }
  const base = 10 ** (floor / 10) * hop * slow * 0.3
  for (const band of sums) for (let f = 0; f < count; f++) band[f] = 10 * Math.log10(band[f] + base)
  for (let f = 2; f < count - 2; f++) {
    let sum = 0
    for (const b of sums) sum += Math.max(0, (b[f] + b[f + 1]) / 2 - (b[f - 1] + b[f - 2]) / 2)
    change[f] = sum / bands.length
  }
  return {
    hop,
    pitch,
    clear,
    level,
    change,
    floor,
    seconds: sound.length / rate,
  }
}
