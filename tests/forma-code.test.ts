import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { readProject } from '../src/media'
import { unpackVisual } from '../src/sdk/portable'
import { readCode } from '../src/code/remote'
import { blank } from '../src/music'

const script = resolve('scripts/forma-code.ts')
const forma = (dir: string, ...args: string[]) =>
  execFileSync(process.execPath, ['--import', import.meta.resolve('tsx'), script, ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

test('projects can be made, printed and changed from a terminal', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'forma-code-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const put = (name: string, text: string) => writeFileSync(join(dir, name), text)
  put('song.js', "song({ bpm: 84 })\ntrack('Keys', { sound: 'Studio Grand' }, [clip('Chords', 0, [['D3', 0, 4]])])")
  assert.match(forma(dir, 'new', 'music', 'song.js', 'a.forma'), /Saved a\.forma/)
  const code = forma(dir, 'print', 'a.forma')
  put('changed.js', code.replace('bpm: 84', 'bpm: 90'))
  forma(dir, 'run', 'a.forma', 'changed.js', 'b.forma')
  const song = readProject(readFileSync(join(dir, 'b.forma'), 'utf8'))
  assert.equal(song.bpm, 90)
  assert.equal(song.tracks.at(-1)!.name, 'Keys')
  assert.throws(() => forma(dir, 'run', 'a.forma', 'changed.js', 'b.forma'), /there already/)

  put('art.js', "image('Glow', pixels('glow', 16, 16, (x) => [255, 0, 0, 255 * x]), { x: 300, y: 300 })")
  forma(dir, 'new', 'photo', 'art.js', 'c.forma')
  put('more.js', "rect('Frame', { w: 90, h: 90 })")
  forma(dir, 'add', 'c.forma', 'more.js', 'd.forma', 'Extra')
  const { doc, files } = await unpackVisual(new Blob([readFileSync(join(dir, 'd.forma'))]))
  assert.deepEqual(doc.items.map((i) => i.name).slice(-2), ['Glow', 'Frame'])
  assert.deepEqual(doc.scripts!.map((s) => s.name), ['art', 'Extra'])
  assert.equal(files.size, 1)
  assert.throws(() => forma(dir, 'nonsense'))
})
test('long code comes in pages that add up to all of it', () => {
  const p = blank()
  p.tracks[0].clips = Array.from({ length: 60 }, (_, c) => ({
    id: 'c' + c,
    name: 'Part ' + c,
    start: c * 32,
    duration: 32,
    notes: Array.from({ length: 128 }, (_, i) => ({ id: c + 'n' + i, pitch: 60 + (i % 7), start: i / 4, duration: 0.25, velocity: 0.8 })),
  }))
  const parts: string[] = []
  let line: number | undefined = 1
  while (line) {
    const part = readCode(p, line)
    assert.ok(part.code.length < 65000)
    parts.push(part.code)
    line = part.next
  }
  assert.ok(parts.length > 1)
  assert.equal(parts.join('\n').split('\n').length, readCode(p).lines)
})
