import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { encodeFlac } from '../src/parts/flac'
import { inputShape, separate, sound, spectrum } from '../src/parts/separate'
import { addParts, type Split, type SplitPart } from '../src/parts/split'
import { hearingOf, keepHearing } from '../src/parts/heard'
import { blank, makeTrack } from '../src/music'
import { validateProject } from '../src/validate'

// Node has no FileReader.
class Reader extends EventTarget {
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

const noise = (length: number, seed: number, level = 0.3) => {
  const out = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    seed = (seed * 16807) % 2147483647
    out[i] = (seed / 2147483647 - 0.5) * 2 * level * (0.5 + 0.5 * Math.sin(i / 9000))
  }
  return out
}
const plane = inputShape[2] * inputShape[3]

test('A spectrum turns back into the same sound', () => {
  const left = noise(475 * 1024, 7),
    right = noise(475 * 1024, 11)
  const [a, b] = sound(spectrum(left, right), 0)
  for (let i = 0; i < left.length; i += 97) {
    assert.ok(Math.abs(a[i] - left[i]) < 1e-5)
    assert.ok(Math.abs(b[i] - right[i]) < 1e-5)
  }
})
test('Segments join without a seam, and the parts add up to the recording', async () => {
  const left = noise(44100 * 21, 3),
    right = noise(44100 * 21, 5)
  let calls = 0
  // Stands in for the network: half of everything is drums and a quarter is bass.
  const parts = await separate([left, right], async (spec) => {
    calls++
    const out = new Float32Array(16 * plane)
    out.set(spec.map((v) => v * 0.5))
    out.set(
      spec.map((v) => v * 0.25),
      4 * plane,
    )
    return out
  })
  assert.equal(calls, 3)
  for (let i = 0; i < left.length; i += 89) {
    assert.ok(Math.abs(parts.drums[0][i] - left[i] / 2) < 1e-3)
    assert.ok(Math.abs(parts.bass[1][i] - right[i] / 4) < 1e-3)
    const sum = parts.vocals[0][i] + parts.drums[0][i] + parts.bass[0][i] + parts.rest[0][i]
    assert.ok(Math.abs(sum - left[i]) < 1e-6)
  }
})
test('Silence is not sent to the network', async () => {
  const quiet = new Float32Array(44100 * 3)
  const parts = await separate([quiet, quiet], () => assert.fail('No need to listen'))
  assert.ok(parts.rest[0].every((v) => v === 0))
})
const hasFfmpeg = !spawnSync('ffmpeg', ['-version']).error
test('FLAC files hold every sample', { skip: hasFfmpeg ? false : 'FFmpeg is required' }, () => {
  const pcm = (x: Float32Array) => Int16Array.from(x, (v) => Math.round(v * 32767))
  const full = Int16Array.from({ length: 5000 }, (_, i) => (i % 2 ? 32767 : -32768))
  for (const [left, right] of [
    [pcm(noise(30001, 9)), pcm(noise(30001, 13, 0.01))],
    [full, full.map((v) => ~v)],
    [new Int16Array(4096), new Int16Array(4096).fill(12)],
    [Int16Array.of(5), Int16Array.of(-5)],
  ]) {
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', '-', '-f', 's16le', '-'], {
      input: encodeFlac(left, right, 44100),
      maxBuffer: 1e8,
    })
    const both = new Int16Array(left.length * 2)
    left.forEach((v, i) => {
      both[i * 2] = v
      both[i * 2 + 1] = right[i]
    })
    assert.ok(raw.equals(Buffer.from(both.buffer)))
  }
})
test('Parts land in a folder under the recording, which is muted and otherwise untouched', async () => {
  const track = makeTrack('audio')
  track.name = 'Bounce'
  track.clips = [
    {
      id: 'mix',
      name: 'Mix',
      audio: '/loops/drums-0.wav',
      notes: [],
      sourceBpm: 100,
      start: 4,
      duration: 8,
      offset: 2,
      fadeIn: 1,
      gain: 0.5,
    },
  ]
  const after = makeTrack('piano', 1)
  const song = { ...blank(), tracks: [track, after] }
  const part = (share: number): SplitPart => ({
    file: encodeFlac(new Int16Array(100), new Int16Array(100), 44100),
    gain: 1.2,
    share,
    peaks: [0.1],
  })
  const none = new Float32Array()
  const result: Split = {
    files: { vocals: part(0), drums: part(0.4), bass: part(0.3), rest: part(0.3) },
    heard: { whole: none, chords: none, bass: none },
  }
  const { project, tracks } = await addParts(song, track.id, 'mix', result, ['vocals', 'drums', 'rest'])
  assert.deepEqual(
    project.tracks.map((t) => t.name),
    ['Bounce', 'Drums', 'Everything else', after.name],
  )
  assert.equal(project.folders![0].name, 'Bounce parts')
  assert.equal(project.tracks[0].clips[0].muted, true)
  const clip = tracks[0].clips[0]
  assert.deepEqual([clip.start, clip.duration, clip.offset, clip.fadeIn, clip.muted], [4, 8, 0, 1, undefined])
  assert.ok(Math.abs(clip.gain! - 0.6) < 1e-9)
  assert.doesNotThrow(() => validateProject(project))
  await assert.rejects(addParts(song, track.id, 'mix', result, ['vocals']), /Nothing could be heard/)
})
test('Trimming a part keeps the chord finder on the section still showing', () => {
  const ramp = Float32Array.from({ length: 11025 * 8 }, (_, i) => i)
  const clip = {
    ...{ id: 'part', name: 'Bass', audio: 'data:audio/flac;base64,AA==', notes: [], sourceBpm: 120 },
    ...{ start: 0, duration: 16, offset: 0 },
  }
  const song = { ...blank(), bpm: 120 }
  keepHearing(clip, { whole: ramp, chords: ramp, bass: ramp })
  assert.equal(hearingOf(song, clip)!.whole.length, 11025 * 8)
  const trimmed = hearingOf(song, { ...clip, start: 4, offset: 2, duration: 4 })!
  assert.deepEqual([trimmed.chords[0], trimmed.chords.length], [22050, 22050])
  assert.equal(hearingOf(song, { ...clip, audio: 'data:audio/flac;base64,AAA=' }), undefined)
  assert.equal(hearingOf(song, { ...clip, id: 'copy' }), undefined)
})
