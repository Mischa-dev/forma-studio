import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { blank, clipEffects, docSchema, item, nano, transitions, type Doc } from '../src/suite/model'
import { kindOf } from '../src/video/transitions'
import { end } from '../src/video/timeline'
import { sourceEnd } from '../src/video/speed'

const bundle = await build({
  stdin: {
    contents: `
      export { movieFrame } from './src/video/composite'
      export { Painter } from './src/suite/render'
      export { Resources } from './src/suite/media'
      export { blank, item } from './src/suite/model'`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'Forma',
  logLevel: 'error',
})
type Tools = typeof import('../src/video/composite') &
  typeof import('../src/suite/render') &
  typeof import('../src/suite/media') &
  typeof import('../src/suite/model')
declare const Forma: Tools

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1440, height: 980 } })
await page.addInitScript('globalThis.__name = (f) => f')
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(12000)
const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => button(name).click()
const field = (s: string) => page.getByLabel(s, { exact: true }).first()
const clip = (s: string) => page.locator('.vt-clip').filter({ hasText: s }).first()
async function download(name: string) {
  const [f] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), click(name)])
  return { name: f.suggestedFilename(), data: await readFile(await f.path()) }
}
async function doc(): Promise<Doc> {
  await click('File menu')
  const { data } = await download('Download project')
  return docSchema.parse(JSON.parse(strFromU8(unzipSync(data)['project.json'])))
}
const pick = (d: Doc, name: string) => d.items.find((i) => i.name === name)!
/** A steady tone, so a change of speed can be measured as a change of pitch. */
function tone(seconds: number, hz: number) {
  const rate = 48000,
    n = seconds * rate,
    b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n * 2, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 2, 40)
  for (let k = 0; k < n; k++)
    b.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * hz * k) / rate)), 44 + k * 2)
  return b
}
/** How many pixels of an animated title show in a picture with no timeline, and in a movie. */
async function still() {
  const plain = await browser.newPage()
  await plain.goto('about:blank')
  await plain.addScriptTag({ content: 'var __name = (f) => f' })
  await plain.addScriptTag({ content: bundle.outputFiles[0].text })
  const counts = await plain.evaluate(() => {
    const solid = (c: HTMLCanvasElement) =>
      c
        .getContext('2d')!
        .getImageData(0, 0, 160, 90)
        .data.filter((v, k) => k % 4 === 3 && v > 128).length
    const title = { x: 80, y: 45, w: 160, h: 60, size: 40, text: 'HELLO', titleReveal: 'Rise' as const }
    const photo = Forma.blank('photo', 160, 90)
    photo.background = 'transparent'
    photo.items = [Forma.item('text', 'Title', title)]
    const painter = new Forma.Painter(new Forma.Resources({} as never))
    const film = Forma.blank('video', 160, 90)
    film.background = 'transparent'
    film.items = [Forma.item('text', 'Title', { ...title, lane: film.lanes[0].id, duration: 5, shadow: 4 })]
    // One painter for every frame, as in an export.
    const at = (t: number) => {
      const c = document.createElement('canvas')
      c.width = 160
      c.height = 90
      Forma.movieFrame(painter, film, t, new Map(), c)
      return solid(c)
    }
    return { photo: solid(painter.render(photo)), start: at(0), later: at(3) }
  })
  await plain.close()
  return counts
}
/** Coverage left at the middle of a half see-through clip, for every effect and cut transition. */
async function coverage(looks: readonly string[], cutsOnly: readonly string[]) {
  const plain = await browser.newPage()
  await plain.goto('about:blank')
  await plain.addScriptTag({ content: 'var __name = (f) => f' })
  await plain.addScriptTag({ content: bundle.outputFiles[0].text })
  const wrong = await plain.evaluate(
    ({ looks, cutsOnly }) => {
      const veil = document.createElement('canvas')
      veil.width = veil.height = 40
      const v = veil.getContext('2d')!
      v.fillStyle = 'rgb(120 160 200 / 50%)'
      v.fillRect(0, 0, 40, 40)
      const d = Forma.blank('video', 160, 90)
      d.background = 'transparent'
      const painter = new Forma.Painter(new Forma.Resources({} as never))
      const base = { x: 80, y: 45, w: 640, h: 640, duration: 5, lane: d.lanes[2].id }
      const changes: [string, object][] = [
        ...looks.map((type): [string, object] => [type, { looks: [{ type, amount: 0.8 }] }]),
        ...cutsOnly.map((name): [string, object] => [name, { transitionOut: name, fadeOut: 2 }]),
      ]
      return changes.flatMap(([name, change]) => {
        const clip = Forma.item('image', 'Veil', { ...base, ...change })
        return [0.1, 1.3, 2.35, 3.6, 4.2, 4.5].flatMap((t) => {
          const c = document.createElement('canvas')
          c.width = 160
          c.height = 90
          Forma.movieFrame(painter, { ...d, items: [clip] }, t, new Map([[clip.id, veil]]), c)
          const { data } = c.getContext('2d')!.getImageData(0, 0, 160, 90)
          const alphas = data.filter((_, k) => k % 4 === 3).toSorted()
          const middle = alphas[alphas.length / 2]
          return Math.abs(middle - 128) > 6 ? [name + ' at ' + t + ': ' + middle] : []
        })
      })
    },
    { looks, cutsOnly },
  )
  await plain.close()
  return wrong
}
/** How much of the left and right half of a picture an adjustment changes, and how light the right half ends up. */
async function reach(change: { veil?: boolean; [key: string]: unknown }, flat = false) {
  const plain = await browser.newPage()
  await plain.goto('about:blank')
  await plain.addScriptTag({ content: 'var __name = (f) => f' })
  await plain.addScriptTag({ content: bundle.outputFiles[0].text })
  const result = await plain.evaluate(
    ({ change, flat }) => {
      const picture = document.createElement('canvas')
      picture.width = 160
      picture.height = 90
      const g = picture.getContext('2d')!
      for (let x = 0; x < 160; x += 4)
        for (let y = 0; y < 90; y += 4) {
          g.fillStyle = flat ? '#808080' : 'hsl(' + ((x * 37 + y * 91) % 360) + ' 80% 50%)'
          g.fillRect(x, y, 4, 4)
        }
      const d = Forma.blank('video', 160, 90)
      const film = Forma.item('image', 'Film', {
        lane: d.lanes[2].id,
        x: 80,
        y: 45,
        w: 160,
        h: 90,
        duration: 5,
      })
      const over = Forma.item('adjust', 'Adjustment', {
        lane: d.lanes[0].id,
        x: 80,
        y: 45,
        w: 160,
        h: 90,
        duration: 5,
        looks: [{ type: 'pixelate', amount: 0.6 }],
        ...change,
      })
      const painter = new Forma.Painter(new Forma.Resources({} as never))
      const veil = document.createElement('canvas')
      veil.width = veil.height = 40
      const v = veil.getContext('2d')!
      v.fillStyle = 'rgb(255 255 255 / 50%)'
      v.fillRect(0, 0, 40, 40)
      const pixels = (items: (typeof film)[]) => {
        const c = document.createElement('canvas')
        c.width = 160
        c.height = 90
        Forma.movieFrame(
          painter,
          { ...d, items },
          1,
          new Map([
            [film.id, picture],
            [over.id, change.veil ? veil : picture],
          ]),
          c,
        )
        return c.getContext('2d')!.getImageData(0, 0, 160, 90).data
      }
      const before = pixels([film]),
        after = pixels([film, over])
      const half = [0, 0]
      for (let k = 0; k < before.length; k += 4)
        if ([0, 1, 2].some((c) => Math.abs(before[k + c] - after[k + c]) > 8))
          half[(k / 4) % 160 < 80 ? 0 : 1]++
      return [...half.map((n) => n / (80 * 90)), after[(45 * 160 + 120) * 4]]
    },
    { change, flat },
  )
  await plain.close()
  return result
}
try {
  const everywhere = await reach({})
  assert.ok(everywhere[0] > 0.4 && everywhere[1] > 0.4, 'an adjustment covers the frame: ' + everywhere)
  const right = await reach({ x: 120, w: 80 })
  assert.ok(right[0] < 0.02 && right[1] > 0.4, 'its effects stay in its rectangle: ' + right)
  const graded = await reach({ x: 120, w: 80, grade: { exposure: 0.4 } })
  assert.ok(graded[0] < 0.02 && graded[1] > 0.4, 'also with a grade: ' + graded)
  const masked = await reach({
    strokes: [
      {
        mode: 'hide',
        color: '#000000',
        size: 90,
        opacity: 1,
        softness: 0,
        points: [
          { x: 20, y: 0 },
          { x: 20, y: 90 },
        ],
      },
    ],
  })
  assert.ok(masked[0] < 0.25 && masked[1] > 0.4, 'its effects follow its mask: ' + masked)

  const clipped = await reach({ type: 'image', clipBelow: true })
  assert.ok(clipped[0] > 0.4 && clipped[1] > 0.4, 'a layer clipped to another keeps its effects: ' + clipped)
  // Mirroring flat gray changes nothing, so any difference is the blend mode, applied once.
  const grade = { exposure: 0.001 }
  const blend = { x: 120, w: 80, blend: 'multiply', grade }
  const once = await reach({ ...blend, looks: [] }, true),
    mirrored = await reach({ ...blend, looks: [{ type: 'mirror', amount: 1 }] }, true)
  assert.ok(once[2] < 100, 'multiply darkens gray: ' + once)
  assert.ok(Math.abs(once[2] - mirrored[2]) < 3, 'an effect blends only once: ' + [once, mirrored])
  // Splitting the colors of a see-through picture leaves it as see-through.
  const veil = { type: 'image', w: 400, h: 400, veil: true }
  const clear = await reach({ ...veil, looks: [] }, true),
    parted = await reach({ ...veil, looks: [{ type: 'color-split', amount: 1 }] }, true)
  assert.ok(clear[2] > 170 && clear[2] < 210, 'half white over gray: ' + clear)
  assert.ok(Math.abs(clear[2] - parted[2]) < 5, 'color split keeps it see-through: ' + [clear, parted])
  const cutsOnly = transitions.filter((n) => n !== 'none' && kindOf(n) === 'cut')
  assert.deepEqual(await coverage(clipEffects, cutsOnly), [])
  // The same goes for a mask that lets half of an adjustment through.
  const half = {
    grade: { exposure: 1 },
    strokes: [
      { mode: 'hide', color: '#000000', size: 400, opacity: 0.5, softness: 0, points: [{ x: 80, y: 45 }] },
    ],
  }
  const soft = await reach({ ...half, looks: [] }, true),
    softer = await reach({ ...half, looks: [{ type: 'mirror', amount: 1 }] }, true)
  assert.ok(soft[2] > 140, 'half a grade lightens gray: ' + soft)
  assert.ok(Math.abs(soft[2] - softer[2]) < 3, 'an effect masks only once: ' + [soft, softer])
  const title = await still()
  assert.ok(title.photo > 50, 'an animated title shows in full without a timeline')
  assert.ok(title.start < 5 && title.later > 50, 'a title with a shadow appears: ' + JSON.stringify(title))

  const d = blank('video', 320, 180)
  d.name = 'Looks'
  d.fps = 24
  const film = nano(),
    sound = nano(),
    media = await readFile('public/art/drift.webm'),
    wav = tone(6, 400)
  d.sources = [
    {
      id: film,
      name: 'Walk.webm',
      mime: 'video/webm',
      bytes: media.length,
      width: 1280,
      height: 720,
      duration: 160 / 24,
      hasAudio: false,
    },
    {
      id: sound,
      name: 'Tone.wav',
      mime: 'audio/wav',
      bytes: wav.length,
      width: 0,
      height: 0,
      duration: 6,
      hasAudio: true,
    },
  ]
  const shot = { source: film, lane: d.lanes[2].id, w: 320, h: 180, x: 160, y: 90, duration: 2 }
  d.items = [
    item('video', 'First', { ...shot, offset: 1 }),
    item('video', 'Second', { ...shot, start: 2, offset: 3 }),
    item('audio', 'Tone', { source: sound, lane: d.lanes[3].id, start: 0, duration: 4, offset: 1 }),
  ]
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:34678') + '/?video&new')
  await click('Create project')
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Looks.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(
      zipSync(
        { 'project.json': strToU8(JSON.stringify(d)), ['media/' + film]: media, ['media/' + sound]: wav },
        { level: 0 },
      ),
    ),
  })
  await clip('First').waitFor()

  // A ramp keeps the footage, carries the joined clip along and undoes in one step.
  await clip('First').click()
  await click('Hero')
  await field('Speed over the clip').waitFor()
  let now = await doc()
  const first = pick(now, 'First')
  assert.equal(first.ramp?.length, 6)
  assert.ok(Math.abs(sourceEnd(first) - 3) < 1e-4)
  assert.ok(Math.abs(pick(now, 'Second').start - end(first)) < 1e-4)
  const dot = page.locator('.vr-graph circle').nth(2)
  const at = (await dot.boundingBox())!
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
  await page.mouse.down()
  await page.mouse.move(at.x + at.width / 2, at.y - 25, { steps: 5 })
  await page.mouse.up()
  now = await doc()
  const faster = pick(now, 'First')
    .ramp!.slice()
    .sort((a, b) => a.at - b.at)[2].speed
  assert.ok(faster > 0.5, 'dragging up makes it faster: ' + faster)
  assert.ok(Math.abs(pick(now, 'Second').start - end(pick(now, 'First'))) < 1e-4)
  await click('Undo Speed ramp')
  assert.deepEqual(pick(await doc(), 'First').ramp, first.ramp)
  await page.screenshot({ path: '/tmp/video-ramp.png' })
  await click('Remove ramp')
  now = await doc()
  assert.ok(Math.abs(pick(now, 'First').duration - 2) < 1e-4)

  // The button on the cut opens the gallery, and one choice covers both clips.
  await clip('First').hover()
  await click('Transition from First to Second')
  await page.locator('.vx-gallery').waitFor()
  await click('Dissolve')
  now = await doc()
  assert.equal(pick(now, 'Second').transitionIn, 'fade')
  assert.ok(end(pick(now, 'First')) > pick(now, 'Second').start + 0.4)
  await click('Whip left')
  now = await doc()
  assert.equal(pick(now, 'First').transitionOut, 'whip-left')
  assert.equal(pick(now, 'Second').transitionIn, 'whip-left')
  assert.ok(Math.abs(pick(now, 'Second').start - end(pick(now, 'First'))) < 1e-4)
  await page.screenshot({ path: '/tmp/video-transitions.png' })

  await click('Effects')
  await click('Film')
  await field('Film amount').waitFor()
  assert.deepEqual(pick(await doc(), 'Second').looks, [{ type: 'film', amount: 0.5 }])

  await page.keyboard.press('Home')
  await page.locator('.vb-bin').getByRole('button', { name: 'Graphics', exact: true }).click()
  await click('Add title Lower third')
  now = await doc()
  assert.equal(now.items.filter((i) => i.groupName === 'Lower third').length, 3)
  await page.screenshot({ path: '/tmp/video-titles.png' })

  // Slow the tone to half speed with a jump in the middle. It keeps its pitch, without a click.
  await clip('Tone').click()
  await page.locator('.vi').getByRole('button', { name: 'Clip', exact: true }).click()
  await click('Speed up')
  for (const [n, speed] of [
    [0, '0.5'],
    [1, '2'],
  ] as const) {
    await page.locator('.vr-graph circle').nth(n).focus()
    await field('Speed here').fill(speed)
    await field('Speed here').press('Enter')
  }
  await click('Leave them')
  const toned = pick(await doc(), 'Tone')
  await click('Save or share')
  await click('WAV')
  const mix = await download('Export WAV')
  const pitch = await page.evaluate(
    async ({ data, length }) => {
      const c = new OfflineAudioContext(1, 1, 48000)
      const b = await c.decodeAudioData(Uint8Array.from(atob(data), (v) => v.charCodeAt(0)).buffer)
      const s = b.getChannelData(0)
      const around = (t: number) => {
        let n = 0
        const from = Math.round(t * 48000)
        for (let k = from; k < from + 2400; k++) if (s[k - 1] < 0 && s[k] >= 0) n++
        return n * 20
      }
      let jump = 0
      for (let k = 480; k < length * 48000 - 480; k++) jump = Math.max(jump, Math.abs(s[k] - s[k - 1]))
      return { start: around(0.1), end: around(length - 0.15), jump }
    },
    { data: mix.data.toString('base64'), length: toned.duration },
  )
  assert.ok(pitch.start >= 380 && pitch.start <= 420, 'half speed: ' + pitch.start)
  assert.ok(pitch.end >= 380 && pitch.end <= 420, 'double speed: ' + pitch.end)
  assert.ok(pitch.jump < 0.06, 'no clicks: ' + pitch.jump)

  // An app's export has its own shape, and a GIF really moves.
  await click('Save or share')
  await click('TikTok')
  await page.screenshot({ path: '/tmp/video-export.png' })
  const tall = await download('Export for TikTok')
  assert.match(tall.name, /TikTok\.(mp4|webm)$/)
  const frame = await page.evaluate(
    async ({ data, mime }) => {
      const v = document.createElement('video')
      v.muted = true
      v.src = 'data:' + mime + ';base64,' + data
      await new Promise((ok, no) => ((v.onloadeddata = ok), (v.onerror = no)))
      v.currentTime = 1
      await new Promise((ok) => (v.onseeked = ok))
      const c = document.createElement('canvas')
      c.width = 9
      c.height = 16
      const x = c.getContext('2d')!
      x.drawImage(v, 0, 0, 9, 16)
      const at = (y: number) => [...x.getImageData(4, y, 1, 1).data.slice(0, 3)].reduce((a, b) => a + b)
      return { w: v.videoWidth, h: v.videoHeight, top: at(1), middle: at(8) }
    },
    { data: tall.data.toString('base64'), mime: tall.name.endsWith('mp4') ? 'video/mp4' : 'video/webm' },
  )
  assert.deepEqual([frame.w, frame.h], [1080, 1920])
  assert.ok(frame.top > 3 && frame.middle > 30, JSON.stringify(frame))
  await click('Save or share')
  await click('Animated GIF')
  const gif = await download('Export GIF')
  const moving = await page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (v) => v.charCodeAt(0))
    const decoder = new ImageDecoder({ data: bytes, type: 'image/gif' })
    await decoder.tracks.ready
    await decoder.completed
    const look = async (frameIndex: number) => {
      const { image } = await decoder.decode({ frameIndex })
      const c = new OffscreenCanvas(image.displayWidth, image.displayHeight),
        x = c.getContext('2d')!
      x.drawImage(image, 0, 0)
      return x.getImageData(0, 0, c.width, c.height)
    }
    const count = decoder.tracks.selectedTrack!.frameCount
    const a = await look(0),
      b = await look(count - 4)
    let differ = 0
    for (let k = 0; k < a.data.length; k += 4) if (Math.abs(a.data[k] - b.data[k]) > 24) differ++
    return { count, w: a.width, h: a.height, differ, loops: decoder.tracks.selectedTrack!.repetitionCount }
  }, gif.data.toString('base64'))
  assert.equal(moving.w, 320)
  assert.equal(moving.h, 180)
  assert.ok(moving.count >= 40, String(moving.count))
  assert.ok(moving.differ > 500, String(moving.differ))
  assert.equal(moving.loops, Infinity)
  assert.deepEqual(errors, [])
  console.log('PASS · speed ramps in picture and sound, cut transitions, effects, titles, app sizes and GIF')
} catch (e) {
  await page.screenshot({ path: '/tmp/video-looks.png' })
  console.log((await page.locator('body').innerText()).slice(-1200), errors)
  throw e
} finally {
  await browser.close()
}
