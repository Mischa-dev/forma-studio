import { strict as assert } from 'node:assert'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { unzipSync } from 'fflate'
import { stems } from '../src/stems'
import { blank, demo } from '../src/music'
import { validateProject } from '../src/validate'

const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium'

test('Empty and oversized stem exports fail before starting a render', async () => {
  await assert.rejects(
    stems(blank(), () => {}),
    /Add a clip/,
  )
  const project = demo()
  project.tracks[0].clips[0].start = 12000
  await assert.rejects(
    stems(project, () => {}),
    /512 MiB/,
  )
})

test('Track EQ settings are optional and limited to their dial ranges', () => {
  const project = blank()
  assert.deepEqual(validateProject(project), project)
  const track = project.tracks[0]
  Object.assign(track, { eqLow: -12, eqMid: 0, eqHigh: 12, eqFreq: 6000 })
  assert.deepEqual(validateProject(project), project)
  track.eqFreq = 199
  assert.throws(() => validateProject(project), /eqFreq/)
  track.eqFreq = 200
  track.eqMid = 12.1
  assert.throws(() => validateProject(project), /eqMid/)
})

test(
  'Browser engine bounces stereo audio, stretches without pitch drift and loops on the audio clock',
  { skip: existsSync(executablePath) ? false : 'Set CHROMIUM_PATH for Web Audio tests' },
  async (t) => {
    const server = await createServer({
      configFile: false,
      logLevel: 'error',
      optimizeDeps: { noDiscovery: true },
      server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    })
    t.after(() => server.close())
    await server.listen()
    const browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ['--autoplay-policy=no-user-gesture-required'],
    })
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.goto(new URL('src/model.ts', server.resolvedUrls!.local[0]).href)
    const audition = await page.evaluate(async () => {
      const { excerpt } = await import('/src/sdk/capture.ts')
      const { blank, makeTrack } = await import('/src/music.ts')
      const { masterWav } = await import('/src/mastering.ts')
      const project = blank()
      project.masterMode = 'clean'
      project.bpm = 120
      const samples = new Float32Array(44100 * 8).map(
        (_, i) => Math.sin((2 * Math.PI * 330 * i) / 44100) * 0.2,
      )
      const tone = new AudioBuffer({ sampleRate: 44100, length: samples.length, numberOfChannels: 1 })
      tone.getChannelData(0).set(samples)
      const blob = await masterWav(tone)
      const audio = await new Promise((resolve) => {
        const r = new FileReader()
        r.onload = () => resolve(r.result)
        r.readAsDataURL(blob)
      })
      const t = makeTrack('audio')
      t.clips = [
        { id: 'fade', name: 'Fade', audio, sourceBpm: 120, start: 4, duration: 16, fadeIn: 12, notes: [] },
      ]
      project.tracks = [t]
      const whole = await excerpt(project, 4)
      const middle = await excerpt(project, 10)
      const empty = await excerpt(project, 24)
      // Full slow region would require over 64 million mono samples.
      project.tempos = [{ beat: 12, bpm: 60 }]
      t.clips[0].duration = 4500
      const bounded = await excerpt(project, 10)
      if (!bounded.data.length) throw Error('Expected a bounded warped preview')
      // An interval entirely inside a slow section looks steady after slicing.
      // A preview must not stretch the full file (or reuse a full-file variant).
      const { auditionClip } = await import('/src/audio.ts')
      const { loadClips, lookup } = await import('/src/audioBuffers.ts')
      const ctx = new OfflineAudioContext(2, 128, 44100)
      project.tempos = [
        { beat: 6, bpm: 60 },
        { beat: 22, bpm: 120 },
      ]
      const slice = auditionClip(t.clips[0], 6, 14, project)
      t.clips = [{ ...slice }, slice]
      const pool = await loadClips(ctx, project)
      const prepared = lookup(pool, slice, project)
      if (
        !prepared.region ||
        prepared.buffer.length !== 8 * 44100 ||
        lookup(pool, t.clips[0], project).region
      )
        throw Error('A short preview and a full-file stretch must stay distinct')
      if (!(await excerpt(project, 6)).data.length) throw Error('Expected a steady slow preview')
      const hit = { id: 'hit', name: 'Hit', audio, start: 6, duration: 8, notes: [] }
      const native = auditionClip(hit, 8, 12, project)
      const reversed = auditionClip({ ...hit, reverse: true }, 8, 11, project)
      t.clips = [hit, native, reversed]
      const sounds = await loadClips(ctx, project)
      if (
        native.offset !== 2 ||
        reversed.offset !== 3 ||
        lookup(sounds, native, project).buffer !== lookup(sounds, hit, project).buffer ||
        lookup(sounds, reversed, project).buffer.length !== 3 * 44100 ||
        'sourceBpm' in hit
      )
        throw Error('An untagged sound must keep native timing and offsets in a slower passage')
      return [
        [whole.data, 3.04, 3.28],
        [middle.data, 0.04, 0.28],
        [empty.data, 0.05, 1],
      ].map(([data, a, b]) => {
        const pcm = new Int16Array(Uint8Array.from(atob(data), (x) => x.charCodeAt(0)).buffer, 44)
        const section = pcm.slice(Math.round(a * 88200), Math.round(b * 88200))
        return Math.sqrt(section.reduce((sum, x) => sum + x * x, 0) / section.length)
      })
    })
    assert.ok(audition[0] > 100)
    assert.ok(Math.abs(audition[0] - audition[1]) < audition[0] * 0.05, 'A seek must retain the fade level')
    assert.equal(audition[2], 0)
    const result = await page.evaluate(async () => {
      const { engine } = await import('/src/audio.ts')
      const { blank, makeTrack } = await import('/src/music.ts')
      const project = blank()
      project.master = 1
      const track = project.tracks[0]
      Object.assign(track, {
        wave: 'sine',
        detune: 0,
        sustain: 1,
        reverb: 0,
        delay: 0,
        drive: 0,
        pan: -1,
        release: 0.08,
      })
      const phrase = {
        id: 'clip',
        name: 'a',
        start: 0,
        duration: 2,
        notes: [{ id: 'n', start: 0, pitch: 69, velocity: 1, duration: 2 }],
      }
      track.clips = [phrase, { ...phrase, start: 6, id: 'repeat' }]
      const mix = await engine.render(project)
      const file = await mix.arrayBuffer(),
        header = new DataView(file)
      const raw = new Int16Array(file, 44)
      const left = raw.filter((_, i) => !(i % 2)),
        right = raw.filter((_, i) => i % 2)

      track.mute = true
      const mute = new Int16Array(await (await engine.render(project)).arrayBuffer(), 44)
      const dataUrl = await new Promise((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.readAsDataURL(mix)
      })
      const vocal = makeTrack('audio')
      const clip = {
        id: 'v',
        name: 'voice',
        audio: dataUrl,
        sourceBpm: 120,
        start: 0,
        duration: 2,
        notes: [],
        pitch: 0,
      }
      vocal.clips = [clip]
      const slower = { ...project, bpm: 90, tracks: [vocal] }
      const counts = []
      for (const pitch of [0, 12]) {
        clip.pitch = pitch
        const stretched = new Int16Array(await (await engine.render(slower)).arrayBuffer(), 44)
        let cycles = 0
        // Count rising zero crossings over 1s of the stretched 440 Hz phrase.
        for (let i = 8820; i < 97020; i += 2) if (stretched[i - 2] <= 0 && stretched[i] > 0) cycles++
        counts.push(cycles)
      }
      // A looped region must sound exactly like the copies it stands for.
      clip.pitch = 0
      // A fade longer than one pass keeps rising through the next one.
      const loudness = []
      for (const extra of [{ fadeIn: 6 }, {}]) {
        vocal.clips = [{ ...clip, loop: 2, duration: 6, ...extra }]
        const pcm = new Int16Array(
          await (await engine.render({ ...slower, tracks: [{ ...vocal }] })).arrayBuffer(),
          44,
        )
        // 2.9 beats at 90 BPM: inside the second pass, almost halfway up the fade.
        const at = Math.round((2.9 * 60 * 44100) / 90) * 2
        loudness.push(Math.sqrt(pcm.slice(at, at + 17640).reduce((sum, x) => sum + x * x, 0) / 17640))
      }
      const rise = loudness[0] / loudness[1]
      if (rise < 0.42 || rise > 0.62) throw Error('A long fade must span the loops: ' + rise)
      vocal.clips = [{ ...clip, loop: 2, duration: 5, reverse: true, fadeOut: 0.5 }]
      const looped = new Int16Array(await (await engine.render(slower)).arrayBuffer(), 44)
      vocal.clips = [
        { ...clip, reverse: true },
        { ...clip, reverse: true, id: 'v2', start: 2 },
        // The last pass stops halfway: in reverse, that is the later half of the file.
        { ...clip, reverse: true, id: 'v3', start: 4, duration: 1, offset: 0.5, fadeOut: 0.5 },
      ]
      const copied = new Int16Array(await (await engine.render(slower)).arrayBuffer(), 44)
      if (looped.length !== copied.length || looped.some((v, i) => Math.abs(v - copied[i]) > 2))
        throw Error('A looped region must match separate copies')
      if (!looped.slice(88200 * 2).some((v) => Math.abs(v) > 500)) throw Error('Later loops are silent')
      track.mute = false
      project.loopEnd = 2
      await engine.ready(project)
      engine.play(project, 1.8, true, false)
      await new Promise((resolve) => setTimeout(resolve, 340))
      const level = engine.level(track.id)
      engine.stop()
      const beat = engine.position()
      await new Promise((resolve) => setTimeout(resolve, 80))
      return {
        signature: await mix.slice(0, 4).text(),
        channels: header.getUint16(22, true),
        rate: header.getUint32(24, true),
        left: left.slice(44100 * 3).some((v) => Math.abs(v) > 1000),
        right: right.some((v) => Math.abs(v) > 10),
        muted: mute.every((v) => v === 0),
        counts,
        beat,
        level,
        frozen: beat === engine.position(),
      }
    })
    assert.equal(result.signature, 'RIFF')
    assert.equal(result.channels, 2)
    assert.equal(result.rate, 44100)
    assert.ok(result.left && !result.right)
    assert.ok(result.muted)
    assert.ok(Math.abs(result.counts[0] - 440) <= 3, result.counts.join(','))
    assert.ok(Math.abs(result.counts[1] - 880) <= 6, result.counts.join(','))
    assert.ok(result.beat > 0 && result.beat < 1.8 && result.frozen)
    assert.ok(result.level > 0.01)

    const levels = await page.evaluate(async () => {
      const { Mixer } = await import('/src/mixer.ts')
      const { blank, makeTrack } = await import('/src/music.ts')
      const spectra = []
      for (const settings of [{}, { eqLow: 6, eqMid: -9, eqHigh: 6, eqFreq: 440 }]) {
        const track = { ...makeTrack('audio'), ...settings }
        const ctx = new OfflineAudioContext(2, 44100, 44100)
        const mixer = new Mixer(ctx)
        mixer.set({ ...blank(), tracks: [track] })
        for (const [i, hz] of [50, 440, 12000].entries()) {
          const osc = ctx.createOscillator(),
            amp = ctx.createGain()
          amp.gain.value = 0.05
          osc.frequency.value = hz
          osc.connect(amp).connect(mixer.channels.get(track.id).input)
          osc.start(i * 0.3)
          osc.stop(i * 0.3 + 0.3)
        }
        const samples = (await ctx.startRendering()).getChannelData(0)
        spectra.push(
          [0, 13230, 26460].map((i) => samples.slice(i + 6000, i + 10410).reduce((p, x) => p + x * x, 0)),
        )
      }
      return spectra[1].map((power, i) => 10 * Math.log10(power / spectra[0][i]))
    })
    for (const [i, dB] of [6, -9, 6].entries()) assert.ok(Math.abs(levels[i] - dB) < 1, levels.join(','))

    // A folder's level and mute are heard.
    const folder = await page.evaluate(async () => {
      const { excerpt } = await import('/src/sdk/capture.ts')
      const { blank, makeTrack } = await import('/src/music.ts')
      const project = blank()
      project.masterMode = 'clean'
      const notes = [{ id: 'n', start: 0, pitch: 69, duration: 2, velocity: 1 }]
      const lead = { ...makeTrack('lead'), reverb: 0, delay: 0, drive: 0, folder: 'f' }
      lead.clips = [{ id: 'c', name: 'test', start: 0, duration: 2, notes }]
      project.tracks = [lead]
      const labels = []
      for (const v of [{}, { volume: 0.5 }, { mute: true }]) {
        project.folders = [{ id: 'f', name: 'F', color: '#8fa3bf', volume: 1, mute: false, solo: false, ...v }]
        labels.push((await excerpt({ ...project }, 0)).label)
      }
      return labels
    })
    const peaks = folder.map((label) => Number(label.match(/peak (-?[\d.]+)/)?.[1]))
    assert.ok(Math.abs(peaks[0] - peaks[1] - 6) < 0.3, folder.join(', '))
    assert.match(folder[2], /digital silence/)

    const archive = await page.evaluate(async () => {
      const { stems } = await import('/src/stems.ts')
      const { blank, makeTrack } = await import('/src/music.ts')
      const project = blank()
      project.master = 0
      const clip = {
        id: 'c',
        name: 'test',
        start: 0,
        duration: 1,
        notes: [{ id: 'n', start: 0, pitch: 69, duration: 1, velocity: 1 }],
      }
      const lead = { ...makeTrack('lead'), name: 'A/B', mute: true, reverb: 0, delay: 0, clips: [clip] }
      const other = { ...makeTrack('guitar'), name: 'A/B', solo: true, clips: [{ ...clip, start: 2 }] }
      project.tracks = [lead, other, makeTrack('bass')]
      const progress = []
      const zip = await stems(project, (message) => progress.push(message))
      const url = await new Promise((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.readAsDataURL(zip)
      })
      return { url, steps: progress.length, unchanged: lead.mute && other.solo && project.master === 0 }
    })
    assert.ok(archive.unchanged && archive.steps >= 2)
    assert.match(archive.url, /^data:application\/zip;base64,/)
    const entries = unzipSync(Buffer.from(archive.url.split(',')[1], 'base64'))
    assert.deepEqual(Object.keys(entries), ['01 A B.wav', '02 A B.wav'])
    const [first, second] = Object.values(entries)
    assert.equal(first.length, second.length)
    for (const file of [first, second]) {
      const header = Buffer.from(file)
      assert.equal(header.toString('ascii', 0, 4), 'RIFF')
      assert.equal(header.readUInt32LE(4), file.length - 8)
      assert.equal(header.readUInt32LE(40), file.length - 44)
      assert.equal(header.readUInt16LE(22), 2)
    }
    assert.ok(first.slice(44, 44100).some(Boolean))
    assert.ok(first.slice(-44100).every((v) => !v))
    assert.ok(second.slice(44, 44 + 44100 * 4).every((v) => !v))
    assert.ok(second.slice(44 + 44100 * 4).some(Boolean))
  },
)
