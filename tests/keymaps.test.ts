import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assigned, bindKey, commands, defaults, keyIndex, layouts, chord } from '../src/keymap'
import { createMusic, execute } from '../src/sdk'
import { noteTools, transformNotes } from '../src/noteTransforms'

test('All presets have unique bindings and reassign without changing another profile', () => {
  for (const layout of layouts) {
    const prefs = { ...defaults, layout }
    const index = keyIndex(prefs)
    for (const { id } of commands) if (assigned(prefs, id)) assert.equal(index.get(assigned(prefs, id)), id)
    const custom = bindKey(prefs, 'record', 'Space')
    assert.equal(assigned(custom, 'play'), '')
    assert.equal(assigned(custom, 'record'), 'Space')
    assert.equal(assigned({ ...custom, layout: layout === 'Forma' ? 'Logic Pro' : 'Forma' }, 'play'), 'Space')
  }
  assert.equal(
    chord({ key: '!', code: 'Digit1', shiftKey: true, altKey: false, ctrlKey: false, metaKey: false }),
    'Shift+1',
  )
})
test('Editable harmonic instrument and note tools preserve unselected notes', () => {
  const p = createMusic()
  const r = execute(
    {
      actions: [
        {
          instrument: 'lead',
          notes: [
            [60, 0, 2],
            [65, 0, 2],
            [67, 3, 1],
          ],
        },
        { synth: { name: 'Tide', a: { harmonics: [1, 0.5, 0.25] }, routes: [['Velocity', 'Cutoff', 0.2]] } },
      ],
    },
    p,
    { trackId: p.tracks[0].id },
    0,
    'test',
  )
  const t = r.project!.tracks[1],
    clip = t.clips[0]
  assert.equal(t.orbit?.name, 'Tide')
  assert.equal(t.orbit?.a.cycle?.length, 128)
  assert.throws(() =>
    execute({ actions: [{ synth: { a: { harmonics: [0] } } }] }, r.project!, r.selection!, 0, 'test'),
  )
  const result = execute(
    { actions: [{ transform: 'Chop', step: 0.25, numbers: [1] }] },
    r.project!,
    r.selection!,
    0,
    'test',
  )
  assert.equal(result.project!.tracks[1].clips[0].notes.length, 10)
  for (const tool of noteTools) {
    const edited = transformNotes(
      clip,
      clip.notes.slice(0, 2).map((n) => n.id),
      tool,
      0.25,
      0.9,
    )
    assert.equal(
      edited.notes.find((n) => n.id === clip.notes[2].id),
      clip.notes[2],
    )
    assert.equal(new Set(edited.notes.map((n) => n.id)).size, edited.notes.length)
    assert.ok(
      edited.notes.every(
        (n) => n.start >= 0 && n.duration > 0 && n.duration + n.start <= clip.duration + 1e-8,
      ),
    )
  }
})
import { profile } from '../src/keymap'
import { grainLoop } from '../src/grains'
import { defaultMap } from '../src/samplerVoice'
test('Settings export is portable, rejects duplicate keys and discards unrelated fields', () => {
  const settings = bindKey(defaults, 'record', 'Space')
  assert.deepEqual(profile({ ...settings, name: 'x' }).custom.Forma, settings.custom.Forma)
  assert.ok(!('name' in profile({ ...settings, name: 'x' })))
  assert.throws(() => profile({ ...defaults, custom: { Forma: { record: 'Space' } } }))
  assert.throws(() => profile({ ...defaults, zoom: -99 }))
})
test('Grain overlap is deterministic, respects trim and preserves DC gain', () => {
  const input = new Float32Array(8192).fill(0.6, 2048, 6144)
  const settings = { ...defaultMap(), from: 0.25, to: 0.75, scan: -0.4, scatter: 0.7 }
  const a = grainLoop(input, 8000, settings)
  assert.ok(a.every((x) => Math.abs(x - 0.6) < 1e-5))
  for (let i = 0; i < input.length; i++) input[i] = Math.sin(i * 0.12)
  assert.deepEqual(grainLoop(input, 8000, settings), grainLoop(input, 8000, settings))
  assert.notDeepEqual(grainLoop(input, 8000, settings), grainLoop(input, 8000, { ...settings, scan: 0 }))
})
test('Group outputs and shared sends are editable and one-based', () => {
  const song = createMusic()
  const selected = { trackId: song.tracks[0].id }
  const mix = execute(
    {
      actions: [
        { groupTracks: [1], name: 'Voices' },
        { sendTracks: [1], effect: 'plate', level: 0.2 },
      ],
    },
    song,
    selected,
    0,
    'test',
  ).project!
  assert.equal(mix.tracks[0].output, mix.buses![0].id)
  assert.equal(mix.tracks[0].sends![0].id, mix.buses![1].id)
  assert.equal(mix.tracks[0].sends![0].level, 0.2)
  assert.throws(() => execute({ actions: [{ groupTracks: [404] }] }, song, selected, 0, 'test'))
})
import { reference } from '../src/sdk/reference'
test('SDK reference offers focused music schemas and valid visual operations', () => {
  const catalog = reference() as { operations: string[] }
  assert.ok(catalog.operations.includes('score.synth'))
  assert.ok(catalog.operations.includes('artboard'))
  for (const name of catalog.operations) assert.ok(JSON.stringify(reference(name)).includes('schema'), name)
  assert.throws(() => reference('unknown'))
})
test('Invalid Music batches point to the operation and missing field', () => {
  const p = createMusic()
  assert.throws(
    () =>
      execute(
        { actions: [{ addClip: true, track: 1, bars: 1, notes: [[60, 0, 1]] }] },
        p,
        { trackId: p.tracks[0].id },
        0,
        'test',
      ),
    /Invalid action 1.*bar in score.addClip/,
  )
})
import { drumKey, drumLayouts, drumPitch } from '../src/keymap'
import { primary } from '../src/kits'
test('Drum keys follow the pads on screen and leave Record free on the default layout', () => {
  for (const [layout, keys] of [
    ['right', '7890uiopjkl;m,./'],
    ['left', '1234qwerasdfzxcv'],
  ] as const)
    assert.deepEqual(
      [...keys].map((k) => drumPitch(layout, k)),
      primary,
    )
  for (const key of ['R', 'B', 'Q', 'Z', 'Space']) assert.equal(drumPitch('right', key), undefined)
  // Logic's Musical Typing plays C1 upward: kick, side stick, snare, clap, then the closed hat on T.
  assert.deepEqual(
    [...'awset'].map((k) => drumPitch('logic', k)),
    [36, 37, 38, 39, 42],
  )
  assert.equal(drumKey('right', 36), 'M')
  assert.equal(profile({ ...defaults, layout: 'Logic Pro', drumKeys: undefined }).drumKeys, 'logic')
  assert.throws(() => profile({ ...defaults, drumKeys: 'upside down' }))
  assert.equal(drumLayouts.length, 3)
})
