import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { unzipSync } from 'fflate'
import { asGuide } from '../src/groove'
import { midiMarkers } from '../src/videoCues'
import { instrument, sample } from './performanceFixture'
import { zoneFrom, zoneFor, processNote, neutral, printedPart } from '../src/performanceMap'
import { applyDelta, projectDelta } from '../src/delta'
import { validateProject } from '../src/validate'
import { readProject, writeProject } from '../src/media'
import { decodePacket, encodePacket } from '../src/syncPacket'

test('MIDI processors and velocity zones honor boundaries, articulation, bypass, priority and dry notes', () => {
  const p = instrument(),
    t = p.tracks[0],
    z = t.zones![0]
  z.low = 48
  z.high = 66
  assert.equal(zoneFor(t, 48, 79 / 127), undefined)
  assert.equal(zoneFor(t, 48, 80 / 127), z)
  t.zones!.push(zoneFrom(sample(660), t))
  assert.equal(zoneFor(t, 66, 1), z)
  assert.equal(zoneFor(t, 67, 1), t.zones![1])
  z.articulation = 'Bowed'
  t.articulation = 'Bowed'
  assert.equal(zoneFor(t, 67, 1), undefined)
  t.midiFx = { ...neutral, enabled: true, transpose: 12, curve: 2 }
  assert.equal(processNote(t, { pitch: 116, velocity: 1 }), undefined)
  assert.deepEqual(processNote(t, { pitch: 48, velocity: 0.5 }), { pitch: 60, velocity: 0.25 })
  assert.equal(printedPart(p, t).tracks[0].clips[0].notes[0].pitch, 72)
  assert.equal(t.clips[0].notes[0].pitch, 60)
  t.mapping!.mode = 'slice'
  assert.equal(zoneFor(t, 48, 1), undefined)
  assert.equal(processNote(t, { pitch: 48, velocity: 1 })?.pitch, 48)
})
test('Zone samples deduplicate, validate, retain credits, rebase independent edits and respect room budgets', async () => {
  const p = instrument(),
    t = p.tracks[0]
  t.zones!.push({ ...zoneFrom(sample(440), t), soft: 1, hard: 60 })
  const file = await writeProject(p).text()
  assert.equal(JSON.parse(file).samples.length, 2)
  assert.deepEqual(readProject(file), p)
  assert.deepEqual(decodePacket(encodePacket(p)), p)
  const mine = structuredClone(p),
    theirs = structuredClone(p)
  mine.tracks[0].zones![0].root = 58
  theirs.tracks[0].zones![1].level = 0.4
  const joined = applyDelta(theirs, projectDelta(p, mine))
  assert.equal(joined.tracks[0].zones![0].root, 58)
  assert.equal(joined.tracks[0].zones![1].level, 0.4)
  assert.throws(() => validateProject(p, t.sampler!.audio.length), /limit/)
  t.zones![0].sample.audio = 'https://example.invalid/audio'
  assert.throws(() => validateProject(p), /audio/)
})
test('timing guides drop filtered notes, audition dry pitches and label cues by the processed pitch', () => {
  const p = instrument(),
    t = p.tracks[0],
    c = t.clips[0]
  c.notes[0].pitch = 47
  t.midiFx = { ...neutral, enabled: true, low: 48, transpose: 12 }
  assert.deepEqual(
    asGuide(t, c).notes.map((n) => n.pitch),
    [60],
  )
  assert.equal(midiMarkers(p, t.id, 'note:72', false)?.count, 1)
  assert.equal(midiMarkers(p, t.id, 'note:60', false)?.count, 0)
  t.zones![0].level = 0
  assert.equal(asGuide(t, c).notes.length, 0)
  assert.equal(midiMarkers(p, t.id, '', false)?.count, 0)
})
const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium'
test(
  'Browser playback and WAV and track stem use the same layer, independent of region gain',
  { skip: !existsSync(executablePath) },
  async (t) => {
    const vite = await createServer({
      configFile: false,
      logLevel: 'error',
      optimizeDeps: { noDiscovery: true },
      server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    })
    t.after(() => vite.close())
    await vite.listen()
    const browser = await chromium.launch({
      executablePath,
      args: ['--autoplay-policy=no-user-gesture-required'],
    })
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.goto(new URL('src/model.ts', vite.resolvedUrls!.local[0]).href)
    const result = await page.evaluate(async (p) => {
      const { engine } = await import('/src/audio.ts')
      const { stems } = await import('/src/stems.ts')
      const [wav, zip] = await Promise.all(
        [await engine.render(p), await stems(p, () => {})].map(
          (b) =>
            new Promise<string>((resolve) => {
              const r = new FileReader()
              r.onload = () => resolve(String(r.result).split(',')[1])
              r.readAsDataURL(b)
            }),
        ),
      )
      const start = AudioBufferSourceNode.prototype.start,
        heard: number[] = []
      AudioBufferSourceNode.prototype.start = function (...args) {
        if (this.buffer && Math.abs(this.buffer.duration - 1) < 0.01) {
          const v = this.buffer.getChannelData(0)
          let n = 0
          for (let j = 1; j < v.length; j++) if (v[j] > 0 && v[j - 1] <= 0) n++
          heard.push(n)
        }
        return start.apply(this, args)
      }
      await engine.ready(p)
      engine.play(p, 0, false, false)
      await new Promise((r) => setTimeout(r, 950))
      engine.stop()
      return { wav, zip, heard }
    }, instrument())
    for (const bytes of [
      Buffer.from(result.wav, 'base64'),
      Buffer.from(Object.values(unzipSync(Buffer.from(result.zip, 'base64')))[0]),
    ]) {
      const rate = bytes.readUInt32LE(24)
      const pitches = [0.08, 0.58].map((v) => {
        let crossings = 0
        const first = Math.round(v * rate)
        for (let f = first; f < first + Math.round(rate / 4); f++)
          if (bytes.readInt16LE(44 + 4 * f) > 0 && bytes.readInt16LE(40 + 4 * f) <= 0) crossings++
        return crossings * 4
      })
      assert.ok(Math.abs(pitches[0] - 220) <= 4 && Math.abs(pitches[1] - 440) <= 4, 'Rendered ' + pitches)
    }
    assert.ok(
      result.heard.some((x) => Math.abs(x - 220) <= 2) && result.heard.some((x) => Math.abs(x - 440) <= 2),
      'Live sources ' + result.heard,
    )
  },
)
