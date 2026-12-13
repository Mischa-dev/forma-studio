// Run in a source checkout with node --import tsx scripts/forma-playground.mjs
// or beside the release SDK with node forma-playground.mjs
import { mkdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
const sdk = await import(
  existsSync(new URL('./sdk.mjs', import.meta.url)) ? './sdk.mjs' : '../src/sdk/index.ts'
)
const dir = resolve(process.argv[2] || 'Tidal Glass')
await mkdir(dir, { recursive: true })
const write = async (name, blob) =>
  writeFile(resolve(dir, name), new Uint8Array(await blob.arrayBuffer()), { flag: 'wx' })
const song = { ...sdk.createMusic(), bpm: 148, key: 'A minor', name: 'Tidal Glass', loopEnd: 32 }
song.tracks[0].name = 'Frost'
const chords = [
  [57, 60, 64, 71],
  [53, 57, 60, 67],
  [48, 55, 59, 64],
  [55, 59, 62, 69],
]
const bass = [],
  drums = [],
  chimes = [],
  pad = []
for (let bar = 0; bar < 8; bar++) {
  const chord = chords[bar % 4],
    start = bar * 4
  for (const p of chord) pad.push([p, start, 3.86, 0.45])
  const pattern = bar % 2 ? [2, 3, 1, 2, 0, 1] : [1, 0, 2, 3, 1, 2]
  pattern.forEach((index, n) =>
    chimes.push([
      chord[index] + 12 + (bar === 7 && n > 3 ? 12 : 0),
      start + [0, 0.75, 1.5, 2.25, 2.75, 3.5][n],
      n === 2 ? 0.51 : 0.21,
      0.58 + 0.16 * Math.cos(n),
    ]),
  )
  for (const beat of [0, 1.75, 2.5]) bass.push([chord[0] - 12, start + beat, beat === 0 ? 1.3 : 0.54, 0.72])
  for (const beat of bar % 2 ? [0, 1.75, 2.5, 3.75] : [0, 1.5, 2.5])
    drums.push([36, start + beat, 0.22, 0.86])
  for (const beat of [1, 3]) drums.push([38, start + beat, 0.15, 0.7], [39, start + beat + 0.022, 0.13, 0.38])
  for (let j = 0; j < 8; j++)
    drums.push([
      j === 7 && bar % 2 ? 46 : 42,
      start + j * 0.5 + (j % 2 ? 0.026 : 0),
      0.1,
      j % 2 ? 0.32 : 0.49,
    ])
}
const result = sdk.execute(
  {
    actions: [
      { addClip: true, track: 1, bar: 1, name: 'Glass', bars: 8, notes: chimes },
      {
        synth: {
          name: 'Frost',
          a: { harmonics: [1, 0.25, 0.08, 0.13, 0.06] },
          b: { shape: 'Glass', fine: 6 },
          amp: { attack: 0.004, release: 0.45 },
          routes: [
            ['Velocity', 'Cutoff', 0.27],
            ['LFO 1', 'Morph', 0.16],
          ],
        },
      },
      { instrument: 'pad', name: 'Undertow', bars: 8, notes: pad },
      { transform: 'Strum', amount: 0.8 },
      { instrument: 'bass', name: 'Sub', bars: 8, notes: bass },
      { instrument: 'drums', name: 'Tide kit', bars: 8, notes: drums },
      { kit: 'Fluid TR-808' },
      { sendTracks: [1, 2], effect: 'plate', level: 0.16 },
      { groupTracks: [1, 2], name: 'Glass bus' },
    ],
  },
  song,
  { trackId: song.tracks[0].id },
  0,
  'SDK',
)
const music = sdk.writeProject(result.project)
assert.equal(sdk.readProject(await music.text()).tracks.length, 4)
await write('Tidal Glass.forma', music)
const midi = sdk.exportMidi(result.project)
assert.ok((await sdk.importMidi(midi)).tracks.length >= 4)
await write('Tidal Glass.mid', midi)
const color = '#adffe4',
  title = 'TIDAL GLASS'
for (const kind of ['photo', 'video', 'board']) {
  const base = sdk.createVisual(kind)
  const actions =
    kind === 'board'
      ? [
          {
            op: 'asset',
            id: 'arrangement',
            title,
            color,
            tempo: song.bpm,
            subtitle: 'Start with glass bells',
          },
        ]
      : [
          { op: 'background', color: '#0b1830' },
          { op: 'asset', id: kind === 'photo' ? 'helix' : 'orbit', color: '#3669b2' },
          { op: 'asset', id: 'signal', title, subtitle: 'A MINOR     /     148 BPM', color },
          ...(kind === 'photo'
            ? [{ op: 'artboard', name: 'Cover', x: 0, y: 0, w: base.width, h: base.height }]
            : []),
        ]
  const { doc } = sdk.planChanges({ ...base, name: 'Tidal Glass' }, [], 0, { answer: 'First pass', actions })
  const archive = await sdk.packVisual(doc)
  const reopened = await sdk.unpackVisual(archive)
  assert.equal(reopened.doc.items.length, doc.items.length)
  await write('Tidal Glass ' + kind + '.forma.zip', archive)
}
console.log('Reopened Music, MIDI, Photo, Video and Boards files in', dir)
