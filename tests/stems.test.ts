import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { zipSync } from 'fflate'
import { encodeFlac } from '../src/parts/flac'
import { earRate, findMix, sum, toEar } from '../src/stemImport/compare'
import { bare, looksLikeStems, nameStems } from '../src/stemImport/names'
import { pack, roomLeft, roundSpeed, stemSong, addStems } from '../src/stemImport/song'
import { canShrink, fits } from '../src/stemImport/shrink'
import { sortFile } from '../src/fileKinds'
import { unpackSounds } from '../src/stemImport/unpack'
import { readWav } from '../src/stemImport/wav'
import { blank, makeTrack } from '../src/music'
import { timing } from '../src/conductor'
import { validateProject } from '../src/validate'

class Reader {
  result = ''
  onload?: () => void
  readAsDataURL(blob: Blob) {
    void blob.arrayBuffer().then((b) => {
      this.result = 'data:' + blob.type + ';base64,' + Buffer.from(b).toString('base64')
      this.onload?.()
    })
  }
}
Object.assign(globalThis, { FileReader: Reader })

test('Names lose the song, the numbers and the file ending', () => {
  const named = (files: string[], from?: string) => {
    const { names, order, song, bpm } = nameStems(files, from)
    return { names: order.map((i) => names[i]), song, bpm }
  }
  assert.deepEqual(named(['Paper Moons - Drums.wav', 'Paper Moons - Lead Vocal.wav', 'Paper Moons - Mixdown.wav']), {
    names: ['Drums', 'Lead Vocal', 'Mixdown'],
    song: 'Paper Moons',
    bpm: undefined,
  })
  assert.deepEqual(named(['10_bass.wav', '02_lead_vox.wav', '01_Drums.wav'], 'Night Bus 140bpm stems.zip'), {
    names: ['Drums', 'Lead vox', 'Bass'],
    song: 'Night Bus',
    bpm: 140,
  })
  // An instrument called by a number keeps it, and equal names stay apart.
  assert.deepEqual(named(['808.wav', 'Voice_Audio (1).wav', 'Voice_Audio (2).wav']).names, ['808', 'Voice Audio', 'Voice Audio 2'])
  assert.deepEqual(named(['808 Bass.wav', '909 Hats.wav', 'Keys.wav']).names, ['808 Bass', '909 Hats', 'Keys'])
  assert.deepEqual(named(['Song.wav']).names, ['Song'])
  assert.deepEqual(named(['Guitar.wav', 'guitar.wav']).names, ['Guitar', 'Guitar 2'])
  // What a part is stays in its name, though every file says it.
  assert.deepEqual(named(['Moon - Lead Vocal.wav', 'Moon - Backing Vocal.wav']).names, ['Lead Vocal', 'Backing Vocal'])
  assert.deepEqual(named(['Guitar Left.wav', 'Guitar Right.wav']).names, ['Guitar Left', 'Guitar Right'])
  assert.equal(bare('..wav'), '')
})
test('Long sounds together are stems, and a handful of hits are not', () => {
  const file = (size: number, type: string) => ({ file: new File([new Uint8Array(size)], 'x', { type }), kind: 'audio' })
  assert.ok(looksLikeStems([file(5e6, 'audio/wav'), file(5e6, 'audio/wav')]))
  assert.ok(looksLikeStems([file(4e5, 'audio/mpeg'), file(4e5, 'audio/mp4')]))
  assert.ok(!looksLikeStems([file(5e6, 'audio/wav')]))
  assert.ok(!looksLikeStems([file(9e4, 'audio/wav'), file(9e4, 'audio/wav'), file(5e6, 'audio/wav')]))
})
function wav(samples: number[], bits: number, format = 1, channels = 2, size?: number) {
  const b = Buffer.alloc(44 + samples.length * (bits / 8))
  b.write('RIFF')
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(format, 20)
  b.writeUInt16LE(channels, 22)
  b.writeUInt32LE(48000, 24)
  b.writeUInt16LE(bits, 34)
  b.write('data', 36)
  b.writeUInt32LE(size ?? b.length - 44, 40)
  samples.forEach((v, i) => {
    const at = 44 + (i * bits) / 8
    if (format === 3) b.writeFloatLE(v, at)
    else b.writeIntLE(v, at, bits / 8)
  })
  return new Uint8Array(b)
}
test('WAV samples are read exactly', () => {
  const s = readWav(wav([1, -2, 32767, -32768], 16))!
  assert.deepEqual([[...s.left], [...s.right], s.bits, s.rate], [[1, 32767], [-2, -32768], 16, 48000])
  const deep = readWav(wav([8388607, -8388608, -1, 70000], 24))!
  assert.deepEqual([[...deep.left], [...deep.right], deep.bits], [[8388607, -1], [-8388608, 70000], 24])
  const mono = readWav(wav([5, 6, 7], 16, 1, 1))!
  assert.equal(mono.left, mono.right)
  // Louder than full scale is kept, as level.
  const loud = readWav(wav([0.5, -2], 32, 3))!
  assert.equal(loud.gain, 2)
  assert.ok(Math.abs((loud.left[0] / 8388607) * 2 - 0.5) < 1e-6)
  // Never closed, and cut short.
  assert.equal(readWav(wav([1, 2, 3, 4], 16, 1, 2, 0))!.left.length, 2)
  assert.equal(readWav(wav([1, 2, 3, 4], 16, 1, 2, 1e6))!.left.length, 2)
  assert.equal(readWav(wav([1, 2], 16, 85)), undefined)
  assert.equal(readWav(new Uint8Array(20)), undefined)
})
const hasFfmpeg = !spawnSync('ffmpeg', ['-version']).error
test('24-bit FLAC files hold every sample', { skip: hasFfmpeg ? false : 'FFmpeg is required' }, () => {
  let seed = 3
  const noise = (n: number, level: number) =>
    Int32Array.from({ length: n }, () => {
      seed = (seed * 16807) % 2147483647
      return Math.round((seed / 2147483647 - 0.5) * 2 * level)
    })
  const full = Int32Array.from({ length: 5000 }, (_, i) => (i % 2 ? 8388607 : -8388608))
  for (const [l, r] of [
    [noise(20001, 8388607), noise(20001, 300)],
    [full, full.map((v) => ~v)],
    [noise(9000, 2), new Int32Array(9000)],
  ]) {
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', '-', '-f', 's32le', '-'], {
      input: encodeFlac(l, r, 48000, 24),
      maxBuffer: 1e8,
    })
    assert.equal(raw.length, l.length * 8)
    for (let i = 0; i < l.length; i++)
      if (raw.readInt32LE(i * 8) >> 8 !== l[i] || raw.readInt32LE(i * 8 + 4) >> 8 !== r[i]) assert.fail('Sample ' + i)
  }
})
test('The full mix is found, and a loud part is not mistaken for it', () => {
  const tone = (hz: number, level: number) =>
    Float32Array.from({ length: earRate * 4 }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / earRate))
  const parts = [tone(110, 0.5), tone(330, 0.1), tone(523, 0.12)]
  assert.equal(findMix(parts, [false, false, false]), -1)
  const mix = sum(parts).map((v) => Math.tanh(v * 1.6))
  assert.equal(findMix([...parts, mix], [false, false, false, false]), 3)
  assert.equal(findMix([mix, ...parts], [true, false, false, false]), 0)
  // One loud part and its song, where the name settles it.
  assert.equal(findMix(parts.slice(0, 2), [false, false]), -1)
  // A double of one part is not the song.
  assert.equal(findMix([parts[0], parts[0], parts[1], parts[2]], [false, false, false, false]), -1)
})
test('Other sample rates keep their length when listened to', () => {
  for (const rate of [44100, 48000, 96000, 22050, 16000])
    assert.ok(Math.abs(toEar(new Float32Array(rate * 3), rate).length - earRate * 3) < 4, String(rate))
})
const part = (name: string, seconds: number, reference = false, size = 300) => ({
  name,
  seconds,
  reference,
  ear: new Float32Array(1),
  silent: false,
  gain: 1,
  peaks: [0, 1],
  file: new File([new Uint8Array(size)], name + '.flac', { type: 'audio/flac' }),
})
test('Stems become a song at their own level and length', async () => {
  const song = stemSong('Night Bus', await pack([part('Drums', 10), part('Mix', 12, true)]), [], { bpm: 140, key: 'F minor' })
  validateProject(song)
  assert.equal(song.masterMode, 'clean')
  const [drums, mix] = song.tracks
  assert.deepEqual([drums.mute, mix.mute], [false, true])
  // Clip level in the engine, clip gain, fader and master come to exactly one.
  assert.ok(Math.abs(0.8 * drums.clips[0].gain! * drums.volume * song.master - 1) < 1e-9)
  assert.ok(Math.abs(timing(song).seconds(drums.clips[0].duration) - 10) < 1e-6)
  assert.equal(song.loopEnd, 28)
  const old = { ...blank(), tracks: [makeTrack('piano')] }
  const added = addStems(old, await pack([part('Drums', 10)]), [makeTrack('bass')])
  assert.deepEqual(added.tracks.map((t) => t.mute), [false, false, true])
  assert.equal(added.tracks[0], old.tracks[0])
  assert.equal(added.masterMode, undefined)
  const one = await pack([part('a', 1)])
  assert.throws(() => addStems({ ...old, tracks: Array.from({ length: 128 }, () => makeTrack('piano')) }, one, []), /128/)
})
test('What fits depends on where the song lives', () => {
  const long = Array.from({ length: 8 }, (_, i) => part('S' + i, 200, false, 6e6))
  assert.ok(fits(long, roomLeft(undefined, false)))
  assert.ok(!fits(long, roomLeft(undefined, true)))
  assert.ok(canShrink(long, roomLeft(undefined, true)))
  assert.ok(!canShrink(Array.from({ length: 40 }, () => part('S', 300, false, 6e6)), roomLeft(undefined, true)))
})
test('Speeds near a whole number are that number', () => {
  assert.equal(roundSpeed(91.99, 200), 92)
  assert.equal(roundSpeed(92.4, 200), 92.4)
  assert.equal(roundSpeed(127.53, 60), 127.53)
})
test('A ZIP gives its sounds and leaves the rest', async () => {
  const data = new Uint8Array(50000).map((_, i) => i * i)
  const zip = zipSync({
    'Song/Drums.wav': data,
    'Song/Bass.wav': [data, { level: 0 }],
    'Song/notes.txt': new Uint8Array(4),
    '__MACOSX/Song/._Drums.wav': new Uint8Array(4),
    'Song/._Bass.wav': new Uint8Array(4),
  })
  const kind = async (names: string[]) =>
    (await sortFile(new File([zipSync(Object.fromEntries(names.map((n) => [n, data]))) as Uint8Array<ArrayBuffer>], 'x.zip'))).kind
  assert.equal(await kind(['a/Piano.wav', 'b.wav']), 'sounds')
  assert.equal(await kind(['Sans.ttf']), 'font')
  assert.equal(await kind(['notes.txt']), 'unknown')
  const files = await unpackSounds(new File([zip as Uint8Array<ArrayBuffer>], 'Song.zip'))
  assert.deepEqual(files.map((f) => f.name), ['Drums.wav', 'Bass.wav'])
  for (const f of files) assert.deepEqual(new Uint8Array(await f.arrayBuffer()), data)
  await assert.rejects(unpackSounds(new File([zip.slice(0, 20000) as Uint8Array<ArrayBuffer>], 'Song.zip')), /only partly downloaded/)
  await assert.rejects(unpackSounds(new File([zipSync({ 'a.txt': data }) as Uint8Array<ArrayBuffer>], 'a.zip')), /no sounds/)
})
