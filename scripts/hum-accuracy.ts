// How well Forma writes down a hummed tune.
//
//   npx tsx scripts/hum-accuracy.ts made
//   npx tsx scripts/hum-accuracy.ts sung path/to/vocadito [noise in dB below the voice]
//
// "made" uses voices built by tests/hum-voices.ts, where every note is known.
// "sung" uses Vocadito (Bittner and others, CC BY 4.0, https://zenodo.org/records/5557945):
// 40 recordings of untrained and trained singers, each written down by two people. The sounds aren't
// part of Forma. Singers with an odd number were used to choose the settings. Those with an even
// number were not, so their row is the honest one.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { followVoice } from '../src/hum/follow'
import { readNotes, type Hummed } from '../src/hum/notes'
import { analyzePitch, tuningPlan } from '../src/tuning'
import { pair, score } from '../tests/hum-score'
import { cases, hum, random, rate, tunes, type Sung } from '../tests/hum-voices'

const row = () => ({
  right: 0,
  loose: 0,
  whole: 0,
  heard: 0,
  real: 0,
  wrong: 0,
  caught: 0,
  marked: 0,
})
type Row = ReturnType<typeof row>
const count = (by: number[]) => by.filter((i) => i >= 0).length
function tally(r: Row, real: Sung[][], heard: Sung[], notes?: Hummed[]) {
  for (const one of real) {
    r.right += count(pair(one, heard))
    r.loose += count(pair(one, heard, false, 0.1))
    r.whole += count(pair(one, heard, true))
    r.heard += heard.length
    r.real += one.length
  }
  if (!notes) return
  // A note is right if either listener wrote it, and wrong if it also hides another.
  const good = new Set(real.flatMap((one) => pair(one, heard, false, 0.07)))
  heard.forEach((n, i) => {
    const hides = real.every((one) => one.some((q) => q.start > n.start + 0.09 && q.start < n.end - 0.07))
    const wrong = !good.has(i) || hides
    r.wrong += +wrong
    r.marked += +!!notes[i].doubt
    r.caught += +(wrong && !!notes[i].doubt)
  })
}
const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) + '%' : '–').padStart(5)
function print(name: string, r: Row, marks = true) {
  const f = (n: number) => pct(score(n, r.heard, r.real), 1)
  console.log(
    name.padEnd(36) +
      f(r.right) +
      f(r.loose) +
      f(r.whole) +
      (marks
        ? '   marked ' + pct(r.marked, notesIn(r)) + ', catching ' + r.caught + ' of ' + r.wrong + ' wrong'
        : ''),
  )
}
const per = new Map<Row, number>()
const notesIn = (r: Row) => per.get(r) ?? r.heard
const before = (sound: Float32Array, hz: number) =>
  tuningPlan(analyzePitch(sound, hz), {
    enabled: true,
    root: 0,
    scale: 'chromatic',
    strength: 1,
    speed: 0,
  }).notes.map((n) => ({ pitch: n.pitch, start: n.start, end: n.end }))
console.log(' '.repeat(36) + 'notes  ±0.1s  +ends')
const [kind, folder, quiet] = process.argv.slice(2)
if (kind === 'made') {
  const all = row()
  for (const [name, voice] of Object.entries(cases)) {
    const r = row()
    let n = 0
    Object.values(tunes).forEach((tune, i) => {
      // Other seeds than the ones used while choosing the settings.
      const { sound, sung } = hum(tune, [50, 57, 62][i % 3], [84, 100, 120][i % 3], {
        ...voice,
        seed: 900 + i,
      })
      const notes = readNotes(followVoice(sound, rate))
      // A flat singer may land a semitone lower throughout. That is the same tune.
      const shifted = [0, -1, 1].map((by) => notes.map((x) => ({ ...x, pitch: x.pitch + by })))
      const best = shifted.reduce((a, b) => (count(pair(sung, b)) > count(pair(sung, a)) ? b : a))
      tally(r, [sung], best, notes)
      n += notes.length
    })
    per.set(r, n)
    print(name, r)
    for (const k of Object.keys(all) as (keyof Row)[]) all[k] += r[k]
  }
  print('Everything', all)
} else if (kind === 'sung' && folder) {
  const singers = new Map(
    readFileSync(join(folder, 'vocadito_metadata.csv'), 'utf8')
      .trim()
      .split('\n')
      .slice(1)
      .map((l) => l.split(','))
      .map(([id, singer]) => [Number(id), Number(singer.slice(1))]),
  )
  const rows = { seen: row(), fresh: row(), keys: row(), before: row(), people: row(), rounded: row() }
  const heard = { seen: 0, fresh: 0, keys: 0 }
  for (const [id, singer] of singers) {
    const file = readFileSync(join(folder, `Audio/vocadito_${id}.wav`))
    let at = 12
    while (file.toString('latin1', at, at + 4) !== 'data') at += 8 + file.readUInt32LE(at + 4)
    const size = file.readUInt32LE(at + 4) >> 1,
      hz = file.readUInt32LE(24)
    const sound = Float32Array.from({ length: size }, (_, i) => file.readInt16LE(at + 8 + i * 2) / 32768)
    if (quiet) {
      const next = random(id)
      let power = 0,
        other = 0,
        a = 0
      const bed = sound.map(() => (a = 0.97 * a + next() - 0.5))
      for (let i = 0; i < size; i++) {
        power += sound[i] ** 2
        other += bed[i] ** 2
      }
      const gain = Math.sqrt(power / other) * 10 ** (-Number(quiet) / 20)
      for (let i = 0; i < size; i++) sound[i] += gain * bed[i]
    }
    const real = ['A1', 'A2'].map((who): Sung[] =>
      readFileSync(join(folder, `Annotations/Notes/vocadito_${id}_notes${who}.csv`), 'utf8')
        .trim()
        .split('\n')
        .map((l) => l.split(',').map(Number))
        .map(([start, f, long]) => ({
          start,
          pitch: 69 + 12 * Math.log2(f / 440),
          end: start + long,
        })),
    )
    const notes = readNotes(followVoice(sound, hz))
    const which = singer % 2 ? 'seen' : 'fresh'
    // People wrote the pitch they heard, between the piano keys too, so compare that.
    tally(
      rows[which],
      real,
      notes.map((n) => ({ ...n, pitch: n.heard })),
      notes,
    )
    heard[which] += notes.length
    if (which === 'fresh') {
      // What lands in the song is the nearest key, which is further from a voice that sits between two.
      tally(rows.keys, real, notes)
      heard.keys += notes.length
      if (!process.env.QUICK) tally(rows.before, real, before(sound, hz))
      tally(rows.people, [real[0]], real[1])
      tally(
        rows.rounded,
        [real[0]],
        real[1].map((n) => ({ ...n, pitch: Math.round(n.pitch) })),
      )
    }
  }
  per.set(rows.seen, heard.seen)
  per.set(rows.fresh, heard.fresh)
  per.set(rows.keys, heard.keys)
  print('Singers never used (even)', rows.fresh)
  print('The same, as the keys written down', rows.keys, false)
  print('Singers used for settings (odd)', rows.seen)
  print('Two people against each other', rows.people, false)
  print('The same, one rounded to keys', rows.rounded, false)
  if (!process.env.QUICK) print('Forma’s pitch editor before this', rows.before, false)
} else throw Error('Say "made", or "sung" and the Vocadito folder.')
