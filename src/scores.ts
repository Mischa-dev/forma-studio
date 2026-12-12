import { clamp, uid, type Note } from './model'
import { suites, type Suite } from './scoreBook'
export { suites }

export const parts = [
  ['Leads', 'lead', 'Hook', 'melody topline lead'],
  ['Drums', 'drums', 'Groove', 'beat drums kick groove kit'],
  ['Bass', 'bass', 'Bassline', 'bass riff low'],
  ['Chords', 'piano', 'Comp', 'chords progression keys electric piano'],
  ['Guitar', 'guitar', 'Strum', 'guitar rhythm strumming'],
  ['Arps', 'pluck', 'Arpeggio', 'arp synth sequence arpeggio'],
  ['Keys', 'piano', 'Reply', 'keys melody piano counterpoint'],
  ['Drums', 'drums', 'Break', 'drums beat break fill kit'],
  ['Bass', 'bass', 'Turnaround', 'bass fill alternate riff'],
  ['Pads', 'pad', 'Swell', 'pad chords texture sustained ambient'],
  ['Guitar', 'guitar', 'Fingerstyle', 'fingerpicked guitar picking arp'],
  ['Drums', 'drums', 'Tops', 'percussion hats shaker top loop'],
] as const

function scaleOf(key: string) {
  const tonic = /^([A-G])([#b♯♭]?)/i.exec(key.trim())
  const root = 'C D EF G A B'.indexOf(tonic?.[1].toUpperCase() || 'C')
  const accidental = tonic?.[2] || ''
  const pc = (12 + root + (/[#♯]/.test(accidental) ? 1 : /[b♭]/.test(accidental) ? -1 : 0)) % 12
  const intervals = /min|m$/i.test(key) ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]
  const center = 60 + (pc > 5 ? pc - 12 : pc)
  return (degree: number) => center + intervals[((degree % 7) + 7) % 7] + 12 * Math.floor(degree / 7)
}

const voicings = {
  triad: [0, 2, 4],
  open: [0, 4, 7, 9],
  ninth: [0, 2, 6, 8],
  power: [0, 4, 7],
  sixth: [0, 2, 4, 5],
  suspended: [0, 1, 4, 7],
}
const offset: Record<string, number> = { a: 10, b: -1, c: -2, p: -3 }
const backbeat: Record<string, number> = { s: 38, r: 37, p: 39, h: 40 }
const inRegister = (p: number, min: number, max: number) => {
  while (p < min) p += 12
  while (p > max) p -= 12
  return p
}

// The phrase is scored in sixteenths. Positive swing delays eighth-note
// offbeats, negative values give sixteenths a shuffle. Scale the whole time
// map to the project meter so the next downbeat always lands exactly.
export function perform(suite: Suite, part: number, key: string, beats: number): Note[] {
  const notes: Note[] = []
  const scale = scaleOf(key)
  const { swing, chords } = suite
  const rhythm = (tick: number) => {
    const delay = swing < 0 ? (tick % 2 ? -swing / 100 : 0) : ([0, 1, 2, 1][tick % 4] * swing) / 100
    return ((tick + delay) * beats) / 16
  }
  const root = (bar: number) => {
    const d = Number(chords[bar % chords.length]) - 1
    return d > 3 ? d - 7 : d
  }
  const motif = {
    Hook: suite.hook,
    Bassline: suite.low,
    Comp: suite.keys,
    Strum: suite.guitar,
    Arpeggio: suite.arp,
    Reply: suite.answer,
    Turnaround: suite.high,
    Swell: suite.pad,
    Fingerstyle: suite.pick,
    Groove: '',
    Break: '',
    Tops: '',
  }[parts[part][2]].split('/')
  for (let bar = 0; bar < chords.length; bar++) {
    const degree = root(bar),
      next = root(bar + 1)
    const answer = bar % 2 === 1,
      turn = bar % 4 === 3,
      bridge = bar >= 4
    const add = (pitch: number, tick: number, span: number, vel: number, gate: number, lag = 0) => {
      const time = bar * beats + rhythm(tick) + (lag * beats) / 4
      const end = bar * beats + rhythm(tick + span)
      if (end - time <= 0) return
      notes.push({
        id: uid(),
        pitch,
        start: time,
        duration: (end - time) * gate,
        velocity: clamp(vel, 0.06, 0.98),
      })
    }
    if (part === 1 || part === 7 || part === 11) {
      const top = part === 11
      const [kick, snare, hats, fill] = part === 7 ? suite.alt : suite.beat
      const play = (s: string, fn: (i: number, j: number) => void) =>
        Array.from(s).forEach((d, j) => fn(parseInt(d, 16), j))
      if (!top) {
        play(kick, (i, j) => add(36, i, 1, (i === 0 ? 0.94 : i % 4 ? 0.74 : 0.85) + (j % 2 ? 0.03 : 0), 0.91))
        play(snare.slice(1), (i, j) =>
          add(
            backbeat[snare[0]],
            i,
            1,
            (i % 4 ? 0.62 : 0.83) + (j % 2 ? 0.03 : 0),
            0.79,
            i % 4 && swing ? 0.009 : 0,
          ),
        )
        if (answer)
          play(fill, (i, j) => {
            if (!turn && j % 2) return
            const tone = turn && i >= 10 ? [48, 47, 45, 41][j % 4] : 37
            add(tone, i, 1, turn ? 0.53 + 0.045 * (j % 4) : 0.28, 0.65, 0.007)
          })
        if (bridge && bar % 4 === 0) add(49, 0, 2, 0.55, 0.89)
      } else {
        play(suite.perc[1], (i, j) =>
          add(j % 2 ? 56 : 37, i, 1, 0.48 + (i % 4 === 0 ? 0.11 : 0), 0.51, 0.011),
        )
        play(suite.perc[2], (i, j) => add([45, 48, 41, 47][(j + bar) % 4], i, 1, answer ? 0.54 : 0.37, 0.85))
      }
      play(top ? suite.perc[0] : hats, (i, j) => {
        const accent = i % 4 === 0
        const open =
          (i % 4 === 2 || i === 15) && ((answer && i >= 12) || (part === 7 && i === 6) || (top && i === 2))
        const pitch = open ? 46 : top && i % 2 ? 44 : 42
        const dyn = (accent ? 0.56 : i % 2 ? 0.28 : 0.4) + (j % 3) * 0.033 + (open ? 0.08 : 0)
        add(pitch, i, 1, top ? dyn + 0.05 : dyn, open ? 0.95 : 0.47)
      })
      continue
    }

    const line = motif[bar % motif.length]
    const accentAt = (i: number) => (i % 8 === 0 ? 0.08 : i % 4 === 0 ? 0.04 : i % 2 ? -0.07 : 0)
    const register = inRegister(scale(degree), 28, 39) - scale(degree)
    for (let i = 0; i < line.length; i++) {
      const token = line[i]
      if (token === '-' || token === '.') continue
      let length = 1
      while (line[i + length] === '-') length++
      const accent = accentAt(i) + ((bar % 3) - 0.9) * 0.018
      if (part === 3 || part === 4 || part === 9) {
        const strum = part === 4,
          pad = part === 9,
          mute = token === 'x'
        const backwards = token === '1'
        const motion = pad ? [0, 4, 9] : voicings[suite.voicing]
        const shape = pad && suite.voicing === 'ninth' ? [0, 2, 6, 8] : motion
        // Invert the upper voices independently of the bass. Stagger guitar
        // attacks in opposing directions to produce alternating pick strokes.
        const guitarRoot = inRegister(scale(degree), 42, 53)
        let stack = shape.map((v) =>
          strum ? guitarRoot + scale(degree + v) - scale(degree) : inRegister(scale(degree + v), 51, 77),
        )
        if (!strum && !pad) stack = [inRegister(scale(degree) - 12, 39, 50), ...stack]
        if (token === '2' || (pad && turn)) stack[stack.length - 1] = inRegister(scale(next + 4), 60, 75)
        if (backwards) stack = stack.slice(1).reverse()
        if (mute) stack = stack.slice(0, 2)
        const gain = pad ? 0.62 : strum ? 0.59 : 0.55
        ;[...new Set(stack)].forEach((p, j) => {
          const lag = strum ? (backwards ? 0.011 : 0.017) * j : pad ? 0.022 * j : 0.005 * j
          add(
            p,
            i,
            length,
            (gain + accent - (j % 3) * 0.033) * (mute ? 0.56 : 1),
            mute ? 0.34 : pad ? 0.985 : strum ? 0.88 : 0.78,
            lag,
          )
        })
        continue
      }
      const bass = part === 2 || part === 8
      const hook = part === 0
      const arp = part === 5
      const guitar = part === 10
      let interval = offset[token] ?? Number(token)
      // A short answer on bar two, a leading tone or dominant pickup on
      // bar four and upper-register embellishments in eight-bar bridges.
      if (token === 'n') interval = next - degree
      else if (turn && i >= 13) interval = next - degree + (bass ? 0 : 4)
      else if (answer && i >= 10 && !bass && !hook) interval += interval >= 4 ? -2 : 2
      else if (bridge && i % 8 === 0 && !bass) interval += 2
      if (part === 8 && answer && i === 0) interval += 7
      const p = scale(degree + interval)
      const pitch = bass
        ? inRegister(p + register, 26, 52)
        : guitar
          ? inRegister(p - 12, 42, 74)
          : hook
            ? inRegister(p + 12, 61, 88)
            : arp
              ? inRegister(p, 56, 84)
              : inRegister(p, 51, 78)
      const velocity =
        (bass ? 0.74 : hook ? 0.74 : guitar ? 0.66 : arp ? 0.56 : 0.68) + accent + (i % 3) * 0.013
      add(pitch, i, length, velocity, bass ? 0.91 : hook ? 0.86 : arp ? 0.71 : guitar ? 0.96 : 0.82)
    }
  }
  return notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch)
}
