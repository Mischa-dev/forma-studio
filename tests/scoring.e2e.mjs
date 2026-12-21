import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { runHosted } from './hostedHarness.mjs'
import { blank, item, nano } from '../src/suite/model.ts'
await runHosted(
  36617,
  async ({ client, post, btn, click, text, label, home, library, shot, dimensions, saved, url }) => {
    const a = await client('iris'),
      b = await client('luna')
    const id = nano(),
      doc = blank('video', 640, 360)
    doc.fps = 12
    doc.name = 'In the garden'
    doc.items.push(
      item('shape', 'Rectangle', {
        x: 320,
        y: 180,
        w: 320,
        h: 240,
        color: '#8de09c',
        duration: 2,
        lane: doc.lanes[1].id,
      }),
    )
    doc.markers.push({ name: 'Birds singing', id: nano(), color: '#fe8ede', at: 1.5 })
    async function save(revision) {
      const result = await post(a, 'docs', { action: 'save', id, revision, doc })
      assert.equal(result.status(), 200)
      assert.equal((await result.json()).revision, revision + 1)
    }
    async function grant(id, text) {
      const result = await post(a, 'library', { action: 'shareSong', id, text })
      assert.ok(result.ok(), await result.text())
    }
    async function read(p) {
      const [dl] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+Shift+s')])
      const buf = await readFile(await dl.path(), 'utf-8')
      assert.ok(!buf.includes(id), 'Portable song cannot include a private Video ID')
      return JSON.parse(buf)
    }
    const live = async (p, seconds) => {
      await p.waitForFunction(
        (n) => {
          const video = document.querySelector('video[aria-label="Scoring reference"]')
          return video && video.readyState >= 2 && Math.abs(video.duration - n) < 0.11
        },
        seconds,
        { timeout: 30000 },
      )
    }
    await save(0)
    await click(a, 'Open Music')
    await click(a, 'Explore an example')
    await text(a, '1 live').waitFor()
    const song = (await library(a)).songs.find((q) => q.kind === 'studio')
    const music = a.url()
    await a.keyboard.press('Control+k')
    await click(a, 'Link Video project to score')
    await shot(a, 'score-picker')
    await click(a, 'Link video')
    await live(a, 2)
    const original = await read(a)
    assert.ok(!original.markers?.some((m) => m.name === 'Birds singing'))
    await click(a, 'Move picture later')
    await grant(song.id, 'luna')
    await b.goto(music)
    await text(b, '2 live').waitFor()
    await click(b, 'Picture monitor')
    await click(b, 'Linked Video project')
    await b.getByText(/The original video is unavailable/).waitFor()
    assert.equal(await text(b, doc.name).count(), 0)
    await grant(id, 'luna')
    await click(b, 'Check for updates')
    await btn(b, 'Build on this device').waitFor()
    await shot(b, 'score-build')
    await click(b, 'Build on this device')
    await live(b, 2)
    const linked = await read(b)
    assert.equal(linked.picture.id, original.picture.id)
    assert.ok(Math.abs(linked.picture.start - 1 / 12) < 1e-6)
    doc.items[0].duration = 3
    doc.items[0].color = '#fcee92'
    await save(1)
    await click(a, 'Linked Video project')
    await btn(a, 'Update picture').waitFor()
    await a.setViewportSize({ width: 360, height: 760 })
    await a.getByLabel(/Copy video cue/).check()
    await shot(a, 'score-mobile')
    assert.ok(await dimensions(a))
    await click(a, 'Update picture')
    await live(a, 3)
    await a.setViewportSize({ width: 1440, height: 900 })
    const changed = await read(a)
    assert.notEqual(changed.picture.id, original.picture.id)
    assert.ok(Math.abs(changed.picture.start - 1 / 12) < 1e-6)
    const cue = changed.markers.find((m) => m.name === 'Birds singing')
    assert.ok(Math.abs(cue.beat - ((1.5 + 1 / 12) * changed.bpm) / 60) < 1e-4)
    await text(b, 'Link your copy of the reference on this device.').waitFor()
    await click(b, 'Linked Video project')
    await b.getByLabel(/Copy video cue/).check()
    await click(b, 'Build on this device')
    await live(b, 3)
    const final = await read(b)
    assert.equal(final.picture.id, changed.picture.id)
    assert.equal(final.markers.filter((m) => m.name === 'Birds singing').length, 1)
    console.log(
      'PASS · Two-device scoring, private access, monitor rebuild, picture update, offset and opt-in cues, portable privacy.',
    )
  },
)
