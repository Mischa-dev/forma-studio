import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { endBeat, type Instrument } from '../src/model'
import { blank, demo, makePattern, makeTrack } from '../src/music'
import { validateProject } from '../src/validate'

test('Neon Drift loops on bar 17 and each waveform follows its bundled PCM samples', () => {
  const project = validateProject(demo())
  assert.equal(project.loopStart, 0)
  assert.equal(project.loopEnd, project.beats * 16)
  assert.equal(project.loopEnd, endBeat(project))
  for (const track of project.tracks) {
    let previousEnd = 0
    for (const clip of track.clips) {
      assert.ok(clip.start >= previousEnd)
      previousEnd = clip.start + clip.duration
      if (!clip.audio) {
        assert.ok(clip.notes.length > 0)
        assert.ok(clip.notes.every((n) => n.start + n.duration <= clip.duration))
        continue
      }
      assert.equal(clip.sourceBpm, project.bpm)
      const wav = readFileSync(new URL('../public' + clip.audio, import.meta.url))
      assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
      assert.equal(wav.toString('ascii', 36, 40), 'data')
      assert.equal(wav.readUInt16LE(20), 1) // PCM
      assert.equal(wav.readUInt16LE(22), 1) // mono
      assert.equal(wav.readUInt16LE(34), 16)
      const rate = wav.readUInt32LE(24)
      const samples = (wav.length - 44) / 2
      assert.equal(samples, ((clip.duration * 60) / project.bpm) * rate)
      assert.ok(clip.peaks && clip.peaks.length > 0)
      const window = samples / clip.peaks.length
      assert.equal(window, Math.floor(window))
      const envelope = clip.peaks.map((_, i) => {
        let peak = 0
        for (let j = 0; j < window; j++) {
          peak = Math.max(peak, Math.abs(wav.readInt16LE(44 + 2 * (i * window + j))))
        }
        return peak
      })
      const max = Math.max(...envelope)
      assert.ok(max > 0 && max < 32767)
      clip.peaks.forEach((peak, i) => assert.ok(Math.abs(peak - envelope[i] / max) <= 0.501 / 255))
    }
  }
})

test('editable patterns fit the active meter and scale', () => {
  const instruments: Instrument[] = ['lead', 'bass', 'drums', 'pluck', 'guitar', 'piano', 'pad']
  for (const beats of [1, 3, 4, 7]) {
    for (const [key, scale] of [
      ['F# minor', [6, 8, 9, 11, 1, 2, 4]],
      ['Bb major', [10, 0, 2, 3, 5, 7, 9]],
    ] as const) {
      const project = { ...blank(), beats, key }
      for (const style of [
        'hyperpop',
        'house',
        'jazz',
        'trap',
        'acoustic',
        'arpeggio',
        'reggaeton',
        'funk',
        'dnb',
        'afrobeat',
      ]) {
        for (const instrument of instruments) {
          const clip = makePattern(makeTrack(instrument), project, beats, 4, style)
          assert.equal(clip.start, beats)
          assert.equal(clip.duration, beats * 4)
          assert.ok(clip.notes.length)
          for (const note of clip.notes) {
            assert.ok(note.start >= 0 && note.start + note.duration <= clip.duration)
            if (instrument !== 'drums') assert.ok(scale.some((pc) => pc === note.pitch % 12))
          }
        }
      }
    }
  }
})

test('a later-generated part continues a progression from the current bar', () => {
  const track = makeTrack('piano')
  const project = blank()
  const full = makePattern(track, project, 0, 4, 'chords')
  const ending = makePattern(track, project, 8, 2, 'chords')
  assert.deepEqual(
    ending.notes.map((n) => n.pitch),
    full.notes.filter((n) => n.start >= 8).map((n) => n.pitch),
  )
})
