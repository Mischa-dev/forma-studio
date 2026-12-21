import { test } from 'node:test'
import assert from 'node:assert/strict'
import { strToU8, zipSync } from 'fflate'
import { sortFile, type FileKind } from '../src/fileKinds'
import { convertMedia, macSoundToWav } from '../src/convertMedia'
import { errorText, readingTime } from '../src/explain'
import { destinations, planFiles } from '../src/openFiles'

const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
const file = (name: string, data: string | Uint8Array, type = '') =>
  new File([typeof data === 'string' ? bytes(data) : (data as Uint8Array<ArrayBuffer>)], name, { type })

test('Files are recognized by their contents, with or without a name', async () => {
  const cases: [string, string | Uint8Array, FileKind, string][] = [
    ['photo', '\x89PNG\r\n\x1a\n', 'image', 'photo.png'],
    ['holiday.png', '\xff\xd8\xff\xe0', 'image', 'holiday.jpg'],
    ['', 'RIFF\0\0\0\0WEBPVP8 ', 'image', 'Untitled.webp'],
    ['mix v1.2', 'RIFF\0\0\0\0WAVEfmt ', 'audio', 'mix v1.2.wav'],
    ['song.wave', 'RIFF\0\0\0\0WAVEfmt ', 'audio', 'song.wave'],
    ['take', 'FORM\0\0\0\0AIFFCOMM', 'audio', 'take.aif'],
    ['loop', 'caff\0\x01\0\0desc', 'audio', 'loop.caf'],
    ['voice', 'ID3\x04', 'audio', 'voice.mp3'],
    ['voice', '\xff\xfb\x90\x64', 'audio', 'voice.mp3'],
    ['voice', '\xff\xf1\x50\x80', 'audio', 'voice.aac'],
    ['memo', '\0\0\0\x20ftypM4A \0\0\0\0', 'audio', 'memo.m4a'],
    ['IMG_1', '\0\0\0\x20ftypheic\0\0\0\0mif1heic', 'image', 'IMG_1.heic'],
    ['clip.mov', '\0\0\0\x14ftypqt  \0\0\0\0', 'video', 'clip.mov'],
    ['clip.m4a', '\0\0\0\x20ftypisom\0\0\0\0', 'audio', 'clip.m4a'],
    ['beat', 'MThd\0\0\0\x06', 'midi', 'beat.mid'],
    ['cover', '8BPS\0\x01', 'photoshop', 'cover.psd'],
    ['shot.nef', 'MM\0*\0\0\0\x08', 'raw', 'shot.nef'],
    ['scan', 'II*\0\x08\0\0\0', 'image', 'scan.tif'],
    ['logo.txt', '<?xml version="1.0"?>\n<svg xmlns="x">', 'vector', 'logo.txt.svg'],
    ['part', '<?xml version="1.0"?><score-partwise version="4">', 'score', 'part.musicxml'],
    ['words', '1\r\n00:00:01,000 --> 00:00:02,000\r\nHi', 'captions', 'words.srt'],
    ['words', 'WEBVTT\n\n', 'captions', 'words.vtt'],
    ['words', '[00:12.00]Line', 'captions', 'words.lrc'],
    ['film look', 'TITLE "x"\nLUT_3D_SIZE 2\n', 'look', 'film look.cube'],
    ['type', 'OTTO\0', 'font', 'type.otf'],
    ['family', 'ttcf\0\x01', 'font', 'family.ttf'],
    ['Inter.zip', zipSync({ 'static/Inter.ttf': strToU8('x') }), 'font', 'Inter.zip'],
    ['Drift', '{"name":"Drift","bpm":120,"tracks":[]}', 'song', 'Drift.forma'],
    ['Drift.json', '{"name":"Drift","bpm":120,"tracks":[]}', 'song', 'Drift.json'],
    ['Cover', zipSync({ 'project.json': strToU8('{}') }), 'project', 'Cover.forma'],
    ['Cover.forma.zip', zipSync({ 'project.json': strToU8('{}') }), 'project', 'Cover.forma.zip'],
    ['score', zipSync({ 'META-INF/container.xml': strToU8('<x/>') }), 'score', 'score.mxl'],
  ]
  for (const [name, data, kind, result] of cases) {
    const s = await sortFile(file(name, data))
    assert.equal(s.kind, kind, name + ' → ' + result)
    assert.equal(s.file.name, result)
  }
  // The browser's own guess helps when the contents say nothing.
  assert.equal((await sortFile(file('x', 'abc', 'video/mp4'))).kind, 'video')
})
test('Formats Forma cannot open say what to do instead', async () => {
  for (const [name, data, help] of [
    ['old.avi', 'RIFF\0\0\0\0AVI LIST', /MP4/],
    ['menu.pdf', '%PDF-1.7', /PNG or JPEG/],
    ['stuff.zip', zipSync({ 'a.txt': strToU8('a') }), /files from inside/],
    ['notes', 'hello there', /Forma opens/],
    ['blank.png', '', /nothing in it/],
  ] as [string, string | Uint8Array, RegExp][]) {
    const s = await sortFile(file(name, data))
    assert.equal(s.kind, 'unknown')
    assert.match(s.help!, help)
  }
})
test('Fonts are kept apart in every workspace', async () => {
  const type = await sortFile(file('type.woff2', 'wOF2'))
  for (const app of ['studio', 'photo', 'video', 'board'] as const)
    assert.deepEqual(planFiles(app, [type]), { use: [], away: [], problems: [], fonts: [type] })
})
test('Files join this workspace, open their own or go where they fit', async () => {
  const [song, wav, png, midi, cap] = await Promise.all([
    sortFile(file('a', '{"tracks":[]}')),
    sortFile(file('b.wav', 'RIFF\0\0\0\0WAVEfmt ')),
    sortFile(file('c.png', '\x89PNG')),
    sortFile(file('d.mid', 'MThd')),
    sortFile(file('e.vtt', 'WEBVTT')),
  ])
  assert.equal(planFiles('photo', [song]).project, song)
  const mixed = planFiles('photo', [song, wav, png])
  assert.equal(mixed.project, undefined)
  assert.match(mixed.problems[0], /one at a time/)
  assert.deepEqual([mixed.use, mixed.away], [[png], [wav]])
  assert.deepEqual(planFiles('studio', [midi, wav]).use, [midi, wav])
  assert.deepEqual(planFiles('video', [wav, png, cap]).away, [])
  assert.deepEqual(destinations([wav]), ['studio', 'video', 'board'])
  assert.deepEqual(destinations([wav, png]), ['video', 'board'])
  assert.deepEqual(destinations([midi, png]), [])
})

function aiff(samples: number[], type = '') {
  const head = type ? 24 : 18
  const v = new DataView(new ArrayBuffer(12 + 8 + head + 16 + samples.length * 2))
  const put = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  put(0, 'FORM')
  v.setUint32(4, v.byteLength - 8)
  put(8, type ? 'AIFC' : 'AIFF')
  put(12, 'COMM')
  v.setUint32(16, head)
  v.setUint16(20, 1)
  v.setUint32(22, samples.length)
  v.setUint16(26, 16)
  v.setUint16(28, 0x400e) // 44,100 as an 80-bit number
  v.setUint32(30, 0xac440000)
  if (type) put(38, type)
  const at = 20 + head
  put(at, 'SSND')
  v.setUint32(at + 4, 8 + samples.length * 2)
  samples.forEach((n, i) => v.setInt16(at + 16 + i * 2, n, type === 'sowt'))
  return new Uint8Array(v.buffer)
}
function caf(samples: number[]) {
  const v = new DataView(new ArrayBuffer(8 + 12 + 32 + 12 + 4 + samples.length * 4))
  const put = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  put(0, 'caff')
  v.setUint16(4, 1)
  put(8, 'desc')
  v.setBigInt64(12, 32n)
  v.setFloat64(20, 48000)
  put(28, 'lpcm')
  v.setUint32(32, 1)
  v.setUint32(36, 4)
  v.setUint32(40, 1)
  v.setUint32(44, 1)
  v.setUint32(48, 32)
  put(52, 'data')
  v.setBigInt64(56, -1n)
  samples.forEach((n, i) => v.setFloat32(68 + i * 4, n))
  return new Uint8Array(v.buffer)
}
test('Logic recordings in AIFF and CAF become exact WAV copies', async () => {
  const samples = [0, 1, -1, 32767, -32768, 1234]
  for (const type of ['', 'sowt', 'NONE']) {
    const wav = new DataView(macSoundToWav(aiff(samples, type)).buffer)
    assert.equal(wav.getUint32(24, true), 44100)
    assert.equal(wav.getUint16(20, true), 1)
    assert.deepEqual(samples.map((_, i) => wav.getInt16(44 + i * 2, true)), samples)
  }
  const wav = new DataView(macSoundToWav(caf([0.5, -0.25])).buffer)
  assert.equal(wav.getUint32(24, true), 48000)
  assert.equal(wav.getUint16(20, true), 3)
  assert.deepEqual([wav.getFloat32(44, true), wav.getFloat32(48, true)], [0.5, -0.25])
  const s = await sortFile(file('Take 1', aiff(samples)))
  const ready = await convertMedia(s.file)
  assert.equal(ready.name, 'Take 1.wav')
  assert.equal(ready.type, 'audio/wav')
  assert.throws(() => macSoundToWav(aiff(samples, 'ima4')), /WAV or MP3/)
  assert.throws(() => macSoundToWav(aiff(samples).subarray(0, 30)), /damaged/)
})
test('Browser errors become plain words and Forma’s own messages stay', () => {
  assert.equal(errorText(Error('Unlock the track first.')), 'Unlock the track first.')
  assert.match(errorText(new TypeError('Failed to fetch')), /connection/)
  assert.match(errorText(new TypeError("Cannot read properties of undefined (reading 'x')")), /Report a problem/)
  assert.match(errorText(new DOMException('', 'QuotaExceededError')), /out of space/)
  assert.match(errorText(new DOMException('Requested device not found', 'NotFoundError')), /microphone/)
  assert.match(errorText(Object.assign(Error('[{"code":"invalid_type"}]'), { name: 'ZodError' })), /newer version/)
  assert.equal(errorText(undefined, 'Fallback.'), 'Fallback.')
  assert.ok(readingTime('x'.repeat(150)) > readingTime('Saved'))
})
