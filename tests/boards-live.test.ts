import test from 'node:test'
import assert from 'node:assert/strict'
import { publicAddress, publicURL, readPage, previewLink, type Page } from '../server/linkPreview'
import { projectAt, readText, spread, linkCard } from '../src/board/drop'
import { footageIn, shapeOf } from '../src/board/roughCut'
import { glide, slidesOf } from '../src/board/slides'
import { collect } from '../src/suite/mood'
import { arrangeStory } from '../src/video/transfer'
import { item, blank, type Doc, type Source } from '../src/suite/model'

const source = (id: string, mime: string, more: Partial<Source> = {}): Source => ({
  id,
  name: id,
  mime,
  size: 10,
  width: 640,
  height: 360,
  duration: 8,
  ...more,
})
const board = (items: Doc['items'], sources: Source[] = []): Doc => ({ ...blank('board'), items, sources })
const frame = (name: string, x: number, duration = 3) =>
  item('frame', name, { x, y: 0, w: 1600, h: 900, order: x, duration })

test('link previews refuse addresses inside a network', async () => {
  for (const ip of [
    '127.0.0.1',
    '10.1.2.3',
    '192.168.0.4',
    '169.254.169.254',
    '172.20.0.1',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    'fd00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '64:ff9b::7f00:1',
  ])
    assert.equal(publicAddress(ip), false, ip)
  for (const ip of ['1.1.1.1', '93.184.216.34', '2606:4700::1111']) assert.equal(publicAddress(ip), true, ip)
  for (const url of [
    'file:///etc/passwd',
    'http://localhost/',
    'http://127.0.0.1/',
    'http://[::1]/',
    'http://2130706433/',
    'http://example.com:22/',
    'http://a:b@example.com/',
  ])
    assert.throws(() => publicURL(url), undefined, url)
  const seen: string[] = []
  await assert.rejects(
    previewLink('https://example.com/', async (url) => {
      seen.push(url.href)
      return {
        url: url.href,
        status: 302,
        type: '',
        body: Buffer.alloc(0),
        next: 'http://169.254.169.254/latest',
      } as Page & { next: string }
    }),
  )
  assert.deepEqual(seen, ['https://example.com/'], 'A redirect inside the network must never be requested')
})
test('page details come from its tags and are plain text', () => {
  const info = readPage(
    `<html><head><title>Fallback</title><meta content='Tom &amp; &quot;Jerry&quot;' property="og:title"><meta name=description content="A &#x1F431; story"><meta property="og:image" content="/a.jpg?x=1&amp;y=2"></head>`,
  )
  assert.equal(info.title, 'Tom & "Jerry"')
  assert.match(info.text, /^A 🐱 story$/u)
  assert.match(info.picture!, /a\.jpg\?x=1&y=2$/)
  assert.equal(readPage('<title>Only a title</title>').title, 'Only a title')
})
test('pasted text becomes links, colors or a note', () => {
  assert.deepEqual(readText('https://a.example/x\nhttps://b.example'), {
    kind: 'links',
    links: ['https://a.example/x', 'https://b.example'],
  })
  assert.deepEqual(readText('#ff0000, #0F0 rgb(0, 0, 255)'), {
    kind: 'colors',
    colors: ['#ff0000', '#00ff00', '#0000ff'],
  })
  assert.equal(readText('See https://a.example for more')?.kind, 'note')
  assert.equal(readText('#1 idea')?.kind, 'note')
  assert.equal(readText(' \n '), undefined)
  const id = 'a1'.repeat(16)
  assert.deepEqual(projectAt('https://forma.test/#photo=' + id, 'https://forma.test'), { id, kind: 'photo' })
  assert.equal(projectAt('https://elsewhere.test/#photo=' + id, 'https://forma.test'), undefined)
  const cards = [linkCard('https://a.example'), linkCard('https://b.example')]
  const placed = spread(cards, { x: 0, y: 0 }, [linkCard('https://c.example')])
  assert.ok(
    placed.every((c) => c.y - c.h / 2 >= 100),
    'New cards must not cover what is there',
  )
})
test('a shot uses its video only when the shot is about it', () => {
  const f = frame('One', 0)
  const full = item('video', 'Clip', { source: 'v', x: 0, y: 0, w: 1600, h: 900, duration: 5 }),
    small = { ...full, id: 'small', w: 300, h: 170 },
    title = item('note', 'Title', { x: 0, y: 0, w: 200, h: 100 })
  const d = board([f, full, title], [source('v', 'video/webm')])
  const found = footageIn(d, f, 1920, 1080)!
  assert.equal(found.covers, true)
  assert.deepEqual(found.above, [title.id])
  assert.deepEqual([found.place.x, found.place.y, found.place.w, found.place.h], [960, 540, 1920, 1080])
  // With nothing else in the frame, the clip fills the movie.
  assert.equal(footageIn(board([f, { ...full, w: 1300, h: 731 }]), f, 1920, 1080)!.place.w, 1920)
  assert.equal(footageIn(board([f, { ...full, w: 1300, h: 731 }, title]), f, 1920, 1080)!.place.w, 1560)
  assert.equal(footageIn(board([f, small]), f, 1920, 1080), undefined)
  assert.equal(footageIn(board([f, { ...full, hidden: true }]), f, 1920, 1080), undefined)
  // A shifted clip keeps its place in a movie of another shape, so drawings still line up.
  const shifted = footageIn(board([f, { ...full, x: 400 }, title]), f, 1080, 1080)!.place
  assert.deepEqual([shifted.x, shifted.w, shifted.h], [810, 1080, 607.5])
  assert.equal(shapeOf([f]), 'Landscape')
  assert.equal(shapeOf([{ ...f, w: 900, h: 1600 }]), 'Vertical')
})
test('layered shots stay in time and reuse one file', () => {
  const v = source('v', 'video/webm'),
    over = source('o', 'image/png', { width: 1920, height: 1080, duration: 0 })
  const video = blank('video')
  video.sources = [v, over]
  video.items = [
    item('video', 'v', { source: 'v', duration: 8, lane: video.lanes[2].id }),
    item('image', 'o', { source: 'o', lane: video.lanes[2].id }),
  ]
  const cut = arrangeStory(
    video,
    {
      size: [1920, 1080],
      animate: false,
      subtitles: false,
      frames: [
        {
          name: 'A',
          shot: undefined,
          duration: 2,
          layers: [
            { file: 0, from: 0, duration: 2 },
            { file: 1, lane: 'over', from: 0, duration: 2 },
          ],
        },
        {
          name: 'B',
          shot: undefined,
          duration: 3,
          layers: [{ file: 0, from: 0, duration: 3, props: { offset: 4 } }],
        },
      ],
    },
    30,
  )
  const clips = cut.items.filter((i) => i.source === 'v').sort((a, b) => a.start - b.start)
  assert.deepEqual(
    clips.map((c) => [c.start, c.duration, c.offset]),
    [
      [0, 2, 0],
      [2, 3, 4],
    ],
  )
  const top = cut.items.find((i) => i.source === 'o')!
  assert.deepEqual([top.start, top.duration, top.w, top.h], [0, 2, 1920, 1080])
  assert.notEqual(top.lane, clips[0].lane)
})
test('slides follow the frames, or the groups of cards without any', () => {
  const two = frame('Two', 2000),
    one = frame('One', 0)
  assert.deepEqual(
    slidesOf(board([two, one])).map((s) => s.name),
    ['One', 'Two'],
  )
  const a = item('note', 'Left', { x: 0, y: 0, w: 200, h: 200 }),
    b = item('note', 'Beside', { x: 160, y: 0, w: 100, h: 100 }),
    c = item('note', 'Far', { x: 2000, y: 0, w: 200, h: 200 })
  assert.deepEqual(
    slidesOf(board([c, a, b]))
      .slice(1)
      .map((s) => s.name),
    ['Left', 'Far'],
  )
  assert.equal(slidesOf(board([])).length, 0)
  const from = { x: 0, y: 0, zoom: 1 },
    to = { x: -900, y: 40, zoom: 2 }
  for (const [t, v] of [
    [0, from],
    [1, to],
  ] as const) {
    const got = glide(from, to, t, 1000, 600)
    for (const k of ['x', 'y', 'zoom'] as const) assert.ok(Math.abs(got[k] - v[k]) < 0.001)
  }
})
test('a moodboard offers what is on it once', () => {
  const pic = item('image', 'Pic', { source: 'p' })
  const kit = collect(
    board(
      [
        pic,
        { ...pic, id: 'again' },
        item('palette', 'Colors', { colors: ['#112233'] }),
        item('note', 'Lora', { font: 'Lora', specimen: true }),
        item('note', 'Plain', { font: 'Lora' }),
        item('link', 'Bad', { url: 'javascript:alert(1)' }),
        item('link', 'Good', { url: 'https://a.example' }),
      ],
      [source('p', 'image/png'), source('unused', 'image/png')],
    ),
  )
  assert.equal(kit.pictures.length, 1)
  assert.equal(kit.palettes.length, 1)
  assert.equal(kit.fonts.length, 1)
  assert.deepEqual(
    kit.links.map((l) => l.name),
    ['Good'],
  )
})
