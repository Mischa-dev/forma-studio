import test from 'node:test'
import assert from 'node:assert/strict'
import { apply, codeOf, type Files, type Work } from '../src/code'
import { release } from '../src/code/held'
import { run } from '../src/code/run'
import { blank } from '../src/music'
import { blank as blankDoc, docSchema, type Doc } from '../src/suite/model'
import { projectSchema } from '../src/validate'
import { bundledKit } from '../src/percussion'
import { everyDoc, everySong } from './code-everything'

const files: Files = {
  kit: async (n) => bundledKit(n),
  sound: async (n) => {
    throw Error('There is no sound called “' + n + '”.')
  },
}
/** Ids are made fresh, and code holds four decimals. */
function bare(v: unknown, key = ''): unknown {
  if (typeof v === 'number') return Math.round(v * 1000) / 1000
  if (Array.isArray(v)) return v.map((x) => bare(x, key))
  if (v === null || typeof v !== 'object') return v
  return Object.fromEntries(
    Object.entries(v)
      .filter(([k, x]) => x !== undefined && (k !== 'id' || key === 'pads'))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => [k, bare(x, k)]),
  )
}
/** Every setting must survive being written as code and read into an empty project. */
async function survives(p: Work, into: Work) {
  const { code, held } = codeOf(p)
  const { tree } = await run({ kind: 'items' in p ? p.kind : 'studio', source: code })
  assert.ok(release(tree, held, []))
  const same = await apply(p, { source: code, before: code }, files)
  assert.equal(same.project, p, 'running unchanged code must not touch the project')
  // Fields are read from scratch, so nothing can lean on the project that was printed.
  const copy = { ...into, name: 'Copy' } as Work
  codeOf(copy).held.values.clear()
  for (const [k, v] of held.values) codeOf(copy).held.values.set(k, v)
  const { project } = await apply(copy, { source: code }, files)
  return project
}

test('every setting of a song can be reached from code', async () => {
  const p = everySong()
  const ok = projectSchema.safeParse(p)
  assert.ok(ok.success, JSON.stringify(ok.error?.issues.slice(0, 4)))
  const made = await survives(p, blank())
  // References are ids, so compare what they point to.
  const points = (x: any) => {
    const by = new Map([...x.tracks, ...x.buses, ...x.folders, ...x.scenes, ...x.tracks.flatMap((t: any) => t.clips)].map((r: any) => [r.id, r.name]))
    return JSON.parse(JSON.stringify(x), (k, v) => (['output', 'folder', 'bus', 'source', 'target', 'clip'].includes(k) && by.has(v) ? by.get(v) : v))
  }
  const a: any = bare(points(p)), b: any = bare(points(made))
  for (const t of [...a.tracks, ...b.tracks]) for (const c of t.clips) if (c.player) c.notes = []
  assert.deepEqual(b, a)
})

for (const kind of ['photo', 'video', 'board'] as const)
  test('every setting of a ' + kind + ' project can be reached from code', async () => {
    const p = everyDoc(kind)
    const ok = docSchema.safeParse(p)
    assert.ok(ok.success, JSON.stringify(ok.error?.issues.slice(0, 4)))
    const made = (await survives(p, { ...blankDoc(kind), sources: p.sources, lanes: [] } as Doc)) as Doc
    const points = (x: any) => {
      const by = new Map([...x.items, ...x.lanes].map((r: any) => [r.id, r.name]))
      return JSON.parse(JSON.stringify(x), (k, v) => (['lane', 'from', 'to', 'frame', 'item', 'duckBy'].includes(k) && by.has(v) ? by.get(v) : ['group', 'component'].includes(k) ? !!v : k === 'smooth' ? undefined : v))
    }
    assert.deepEqual(bare(points(made)), bare(points(p)))
  })

const song = `
const energy = knob('Energy', 0.6)
song({ name: 'Night', bpm: 96, key: 'F minor' })
bus('Hall', { kind: 'aux', fx: [fx('reverb')] })
track('Keys', { sound: 'Studio Grand', sends: [send('Hall', 0.3)] }, [clip('Verse', 0, [['F3', 0, 1, energy], ['C4', 1, 1, energy]])])
track('Drums', { kit: 'Dusty Tape' }, [clip('Beat', 0, drums({ kick: 'x...x...' }))])
track('Bass', { sound: 'Fingered Bass' }, [clip('Line', 0, mini('f1 ~ c2 ~'))])
`
test('changes made by hand survive running the code again', async () => {
  const first = await apply(blank(), { source: song, script: { name: 'Night' } }, files)
  const p = structuredClone(first.project)
  assert.deepEqual(p.tracks.map((t) => t.name), ['Keys', 'Drums', 'Bass'])
  assert.equal(p.scripts?.length, 1)
  p.tracks[0].volume = 0.33
  p.tracks[0].clips[0].notes.push({ id: 'mine', pitch: 90, start: 2, duration: 1, velocity: 1 })
  p.tracks[0].clips[0].start = 4
  p.tracks.splice(1, 1)
  p.tracks.push({ ...structuredClone(p.tracks[0]), id: 'own', name: 'My own' })
  const script = p.scripts![0]
  const again = await apply(p, { source: song.replace("'Bass'", "'Low'"), knobs: { Energy: 0.9 }, script }, files)
  const [keys, low, own] = again.project.tracks
  assert.equal(again.project.tracks.length, 3, 'the deleted drums stay deleted')
  assert.equal(keys.volume, 0.33)
  assert.equal(keys.clips[0].start, 4)
  assert.deepEqual(keys.clips[0].notes.map((n) => [n.pitch, n.velocity]), [[53, 0.9], [60, 0.9], [90, 1]])
  assert.equal(low.name, 'Low')
  assert.equal(low.id, p.tracks[1].id, 'a renamed track is still the same track')
  assert.equal(own, p.tracks[2])
  // The rename is remembered, so the track is found again after going back.
  const back = await apply(again.project, { source: song, knobs: { Energy: 0.9 }, script: again.script }, files)
  assert.equal(back.project.tracks[1].id, p.tracks[1].id)
  assert.equal(back.project.tracks[1].name, 'Bass')
})

test('the code of a whole project can be edited while people keep working', async () => {
  const { project: from } = await apply(blank(), { source: song }, files)
  const before = codeOf(from).code
  const now = structuredClone(from)
  now.tracks[2].pan = -0.5
  now.markers = [{ id: 'm', beat: 0, name: 'Start', color: '#ffffff' }]
  const { project, changes } = await apply(now, { source: before.replace('bpm: 96', 'bpm: 120').replace('track("Bass", {', 'track("Bass", { volume: 0.5,'), before, from }, files)
  assert.equal(project.bpm, 120)
  assert.equal(project.tracks[2].volume, 0.5)
  assert.equal(project.tracks[2].pan, -0.5)
  assert.equal(project.markers, now.markers)
  assert.equal(project.tracks[0], now.tracks[0], 'what did not change keeps its identity')
  assert.deepEqual(changes.map((c) => c.what), ['track “Bass”: volume', 'bpm to 120'])
})

test('mistakes are named where they are', async () => {
  const fails = async (source: string, message: RegExp) =>
    assert.rejects(apply(blank(), { source }, files), (e: Error) => (assert.match(e.message, message), true))
  await fails("track('A', { volum: 1 })", /“A” There is no setting called "volum" here\. Did you mean "volume"\?/)
  await fails("track('A', { volume: 7 })", /“A” › volume is 7, but can be at most 1/)
  await fails("track('A', { fx: [fx('rverb')] })", /Did you mean "reverb"/)
  await fails("track('A', { output: 'Drms' }); bus('Drums')", /Did you mean "Drums"/)
  await fails('\n\nfoo()', /foo/)
  await fails("track('A', { sound: 'zzqx' })", /doesn’t have/)
  const doc = blankDoc('photo')
  await assert.rejects(apply(doc, { source: "image('A', 'nope.png')" }, files), /isn’t in this project/)
  await assert.rejects(apply(doc, { source: "rect('A', { blend: 'multipy' })" }, files), /Did you mean "multiply"/)
})

test('drawings land where the code puts them, as editable layers', async () => {
  const doc = blankDoc('photo', 1000, 1000)
  const source = `
    group('Icon', () => path('Tri', 'M100 100L300 100L200 300Z', { fill: '#f00' }))
    svg('Badge', '<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="blue"/></svg>', { x: 500, y: 500, w: 200 })
    image('Noise', pixels('grain', 8, 8, (x, y) => [x, y, 0]), { w: 100 })
    path('Star', 'M0 0L24 0L24 24Z', { x: 800, y: 800, w: 240, view: [24, 24], h: 240 })`
  const { project: p, files: drawn } = await apply(doc, { source, script: { name: 'Art' } }, files)
  const [tri, badge, noise, star] = p.items
  assert.ok(Math.abs(tri.x - 200) < 1 && Math.abs(tri.y - 200) < 1 && Math.abs(tri.w - 200) < 4)
  assert.equal(tri.groupName, 'Icon')
  assert.equal(tri.color, '#ff0000')
  assert.ok(Math.abs(badge.x - 500) < 1 && Math.abs(badge.w - 200) < 4)
  assert.deepEqual([noise.w, noise.h], [100, 100])
  assert.equal(drawn.length, 1)
  assert.deepEqual([...drawn[0].bytes.slice(1, 4)], [80, 78, 71])
  assert.deepEqual([star.contours![0].nodes[1].x, star.contours![0].nodes[1].y], [240, 0])
  // A picture that the code no longer draws goes, unless something else shows it.
  const s = p.scripts![0]
  const gone = await apply(p, { source: source.replace(/image.*/, ''), script: s }, files)
  assert.equal(gone.project.sources.length, 0)
  const used = { ...p, items: [...p.items, { ...noise, id: 'mine' }] }
  assert.equal((await apply(used, { source: source.replace(/image.*/, ''), script: s }, files)).project.sources.length, 1)
})

test('video clips find their tracks and board cards find room', async () => {
  const video = await apply(blankDoc('video'), { source: `text('Title', 'Hi', { keys: animate({ 0: { opacity: 0 }, 1: { opacity: 1 } }) }); sound('Beep', wave('beep', 1, t => Math.sin(t * 3000)), { start: 2 }); caption('Hello there', 1, 2)` }, files)
  const lane = (id?: string) => video.project.lanes.find((l) => l.id === id)?.name
  assert.deepEqual(video.project.items.map((i) => [lane(i.lane), i.start, i.duration]), [['Graphics', 0, 4], ['Audio', 2, 1], ['Graphics', 1, 2]])
  assert.equal(video.project.items[0].keys?.length, 2)
  const board = await apply(blankDoc('board'), { source: `const a = note('One', 'First'), b = note('Two', 'Second'); connect(a, b); tasks('Jobs', ['A', { name: 'B', stage: 'Done' }])` }, files)
  const [a, b, link, jobs] = board.project.items
  assert.ok(b.x - b.w / 2 > a.x + a.w / 2)
  assert.deepEqual([link.type, link.from, link.to, link.arrow], ['path', a.id, b.id, true])
  assert.deepEqual([jobs.text, jobs.checks], ['A\nB', [false, true]])
})

test('what a new script makes goes after what is there, in front of the picture', async () => {
  const doc = { ...blankDoc('photo') } as Doc
  const first = await apply(doc, { source: "rect('Card', {})", script: { name: 'One' } }, files)
  const second = await apply(first.project, { source: "rect('Sticker', {}); rect('Pin', {})", script: { name: 'Two' } }, files)
  const names = (p: Work) => (p as Doc).items.map((i) => i.name)
  assert.deepEqual(names(second.project).slice(-3), ['Card', 'Sticker', 'Pin'])
  const id = second.script!.id
  const third = await apply(second.project, { source: "rect('Back', {}); rect('Sticker', {}); rect('Pin', {})", script: { id, name: 'Two' } }, files)
  assert.deepEqual(names(third.project).slice(-4), ['Card', 'Back', 'Sticker', 'Pin'])
})
