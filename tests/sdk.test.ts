import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMusic, createVisual, summary, execute, planChanges, docSchema } from '../src/sdk'
import { content, capabilities } from '../server/attachments'
import { generate } from '../server/models'

test('Score drafts preserve note identities and reject invalid batches atomically', () => {
  const song = createMusic()
  const selection = { trackId: song.tracks[0].id }
  const first = execute(
    {
      actions: [
        {
          instrument: 'bass',
          program: 35,
          notes: [
            [42, 0, 1],
            [44, 1, 1, 0.5],
          ],
        },
      ],
    },
    song,
    selection,
    0,
    'test',
  )
  const original = first.project!
  const clip = original.tracks[1].clips[0]
  const apply = (actions: unknown[]) => execute({ actions }, original, first.selection!, 0, 'test')
  const result = apply([{ editNotes: [{ number: 2, pitch: 45 }] }, { repeat: 2, transpose: 5, gap: 1 }])
  const clips = result.project!.tracks[1].clips
  assert.equal(clip.notes[1].pitch, 44)
  assert.equal(clips[0].notes[1].id, clip.notes[1].id)
  assert.equal(clips[0].notes[1].pitch, 45)
  assert.equal(clips[1].start, 17)
  assert.notEqual(clips[1].notes[1].id, clip.notes[1].id)
  assert.equal(summary(result.project!, result.selection!, 0).notes![1][0], 50)
  assert.throws(() => apply([{ repeat: 1 }, { editNotes: [{ number: 4, pitch: 45 }] }]))
  assert.throws(() => apply([{ repeat: 25 }]))
  assert.equal(original.tracks[1].clips.length, 1)
})
test('Offline visual SDK creates editable objects', () => {
  for (const kind of ['photo', 'board', 'video'] as const) {
    const source = createVisual(kind)
    const { doc } = planChanges(source, [], 0, {
      answer: '',
      actions: [{ op: 'add', type: 'text', props: { text: 'Test' } }],
    })
    assert.equal(docSchema.parse(doc).items.at(-1)?.text, 'Test')
    assert.equal(source.items.length, 0)
  }
})
test('Provider contracts keep metadata as default and validate audio capability', async (t) => {
  const data = Buffer.from('RIFF0000WAVE').toString('base64')
  const media = [{ kind: 'audio', data, label: 'Mix' }]
  const claude = { provider: 'Anthropic', model: 'claude-sonnet-4-6', id: 'Anthropic / claude-sonnet-4-6' }
  assert.equal(content(claude, 'outline', undefined), 'outline')
  assert.throws(() => content(claude, 'outline', media))
  assert.throws(() => content(claude, 'outline', [{ ...media[0], kind: 'image' }]))
  const values = {
    OPENAI_MODELS: 'gpt-audio',
    OPENAI_API_KEY: 'test',
    FORMA_AUDIO_MODELS: 'Compatible / demo',
  }
  for (const [key, value] of Object.entries(values)) {
    const prior = process.env[key]
    process.env[key] = value
    t.after(() => {
      if (prior === undefined) delete process.env[key]
      else process.env[key] = prior
    })
  }
  assert.equal(capabilities({ provider: 'Compatible', model: 'demo', id: 'Compatible / demo' }).audio, true)
  let payload: any
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    payload = JSON.parse(init.body)
    return Response.json({ choices: [{ message: { content: '{"answer":"ok","actions":[]}' } }] })
  })
  await generate('music', { model: 'OpenAI / gpt-audio', prompt: 'Check the bass', media })
  assert.equal(payload.response_format, undefined)
  assert.deepEqual(payload.messages.at(-1).content.at(-1), {
    type: 'input_audio',
    input_audio: { format: 'wav', data },
  })
})

import { addMedia, packVisual, unpackVisual, item, contextFor } from '../src/sdk'
test('Portable SDK keeps source bytes attached across remapped visual IDs', async () => {
  const files = new Map<string, Blob>()
  const { doc, source } = addMedia(
    createVisual('photo'),
    files,
    new Blob(['sample'], { type: 'image/png' }),
    { name: 'source', width: 1, height: 1, duration: 0 },
  )
  doc.items.push(item('image', 'sample', { source: source.id }))
  await assert.rejects(packVisual(doc), /Missing/)
  const copy = await unpackVisual(await packVisual(doc, files))
  const id = copy.doc.items[0].source!
  assert.notEqual(id, source.id)
  assert.equal(await copy.files.get(id)?.text(), 'sample')
})
test('Playhead and selected items stay visible on dense timelines, explicit pages keep stable numbering', () => {
  const d = createVisual('video')
  d.items = Array.from({ length: 109 }, (_, i) =>
    item('text', 'Private', { start: i, duration: 1, text: 'Private', lane: d.lanes[0].id }),
  )
  const outline = contextFor(d, [d.items[3].id], 1.3)
  assert.deepEqual(
    outline.items.slice(0, 2).map((i) => i.number),
    [4, 2],
  )
  const pages = [1, 49, 97].flatMap((n) => contextFor(d, [], 0, false, n).items)
  assert.deepEqual(
    pages.map((i) => i.number),
    d.items.map((_, i) => i + 1),
  )
  assert.ok(!JSON.stringify(pages).includes('Private'))
})

test('Catalog and insert tools preserve unrelated settings and master order', async () => {
  const { catalog, searchLibrary, fxTypes, drumPrograms } = await import('../src/sdk')
  assert.equal(searchLibrary('effect').total, fxTypes.length)
  assert.equal(searchLibrary('instrument').total, catalog.length)
  assert.equal(searchLibrary('kit').total, drumPrograms.length)
  const p = createMusic(),
    sel = { trackId: p.tracks[0].id }
  const result = execute(
    {
      actions: [
        { library: 'instrument', soundId: '25' },
        { track: 0, effect: 'diode' },
        { track: 0, effect: 'rotary' },
        { track: 0, slot: 2, to: 1, wet: 0.4 },
        { track: 0, slot: 2, bypass: true },
      ],
    },
    p,
    sel,
    0,
    'test',
  ).project!
  assert.equal(result.tracks[0].program, 25)
  assert.equal(result.fx![0].type, 'rotary')
  assert.equal(result.fx![0].mix, 0.4)
  assert.equal(result.fx![1].bypass, true)
  assert.throws(() =>
    execute({ actions: [{ track: 0, slot: 1, params: { fake: 1 } }] }, result, sel, 0, 'test'),
  )
  assert.equal(
    execute({ actions: [{ track: 0, slot: 1, remove: true }] }, result, sel, 0, 'test').project!.fx![0].id,
    result.fx![1].id,
  )
  assert.equal(result.fx!.length, 2)
})

test('Bundled kits play from fixed asset references and survive a project roundtrip', async () => {
  const { searchLibrary, validateProject } = await import('../src/sdk')
  const { writeProject, readProject } = await import('../src/media')
  const song = createMusic()
  const id = searchLibrary('sample', 'Fluid Standard open').items[0].id
  const p = execute(
    {
      actions: [
        { instrument: 'drums', notes: [[46, 0, 1]] },
        { kit: 'Fluid Power' },
        { pad: 46, sampleId: id },
      ],
    },
    song,
    { trackId: song.tracks[0].id },
    0,
    'SDK',
  ).project!
  const portable = await writeProject(p).text()
  assert.ok(portable.length < 32000)
  const track = readProject(portable).tracks.at(-1)!
  assert.equal(track.pads?.length, 22)
  assert.equal(track.pads!.find((x) => x.id === '46')!.sample!.audio, '/sounds/' + id + '.mp3')
  p.tracks.at(-1)!.pads![0].sample!.audio = '/sounds/unknown.mp3'
  assert.throws(() => validateProject(p))
})
