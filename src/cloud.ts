import { freshNotes, mapPitches, passLength } from './regionLoops'
import { routeSelection } from './routing'
import { mixerEdit, rideSummary } from './sdk/rides'
import { bundledKit, bundledSource, percussion, categories } from './percussion'
import { kit } from './rhythm'
import { patchPad } from './drumVoice'
import { designSynth, patchSample } from './sdk/design'
import { transformNotes } from './noteTransforms'
import { scorePlan, scoreIssue } from './sdk/score'
import { chordName } from './chords'
import { meter, timing } from './conductor'
import type { Project, Selection, Track, Instrument } from './model'
import { uid } from './model'
import { richest } from './studioPatches'
import { makeTrack } from './music'
import { validateProject } from './validate'
import { fxCatalog, makeFxPreset, makeFx, type FxType } from './fx'
import { loadSound, localCommand, type AssistantReply } from './assistant'

export function summary(
  p: Project,
  s: Selection,
  beat: number,
  page: import('./sdk/pages').OutlinePage = {},
) {
  const { firstTrack = 1, firstClip = 1, firstNote = 1 } = page
  const track = p.tracks.find((t) => t.id === s.trackId)!
  const c = track.clips.find((x) => x.id === s.clipId)
  return {
    name: p.name,
    bpm: p.bpm,
    key: p.key,
    beats: p.beats,
    beatUnit: p.beatUnit || 4,
    position: meter(p).position(beat),
    currentTempo: timing(p).tempo(beat),
    tempos: p.tempos?.slice(0, 48).map((t) => [t.beat, t.bpm, !!t.ramp]),
    meters: p.meters?.slice(0, 48).map((m) => [m.beat, m.beats, m.unit]),
    buses: p.buses?.map((b) => [b.name, b.kind]),
    busMix: p.buses?.map((b, i) => ({
      number: i + 1,
      pan: b.pan,
      volume: b.volume,
      solo: b.solo,
      mute: b.mute,
    })),
    rides: rideSummary(track, page.firstPoint),
    chords: p.chords?.slice(0, 64).map((c) => [c.beat, c.duration, chordName(c, p.key)]),
    markers: p.markers?.slice(0, 48).map((m) => [m.beat, m.name]),
    beat,
    synth: track.orbit,
    singer: track.monk,
    sample: track.sampler?.name,
    mapping: track.mapping,
    masterInserts: p.fx,
    pads: track.pads?.map((pad) => [
      Number(pad.id),
      pad.sample?.name,
      pad.choke,
      {
        level: pad.level,
        tune: pad.tune,
        pan: pad.pan,
        decay: pad.decay,
        from: pad.from,
        to: pad.to,
        reverse: pad.reverse,
        mute: pad.mute,
        solo: pad.solo,
      },
    ]),
    inserts: track.fx,
    selectedTrack: p.tracks.indexOf(track) + 1,
    clip: c?.name,
    selectedClip: c ? track.clips.indexOf(c) + 1 : undefined,
    trackCount: p.tracks.length,
    firstTrack,
    firstClip,
    firstNote,
    noteCount: c?.notes.length,
    duration: c && passLength(c),
    notes: c?.notes
      .slice(firstNote - 1, firstNote + 179)
      .map((n) => [n.pitch, +n.start.toFixed(3), +n.duration.toFixed(3), +n.velocity.toFixed(2)]),
    tracks: p.tracks.slice(firstTrack - 1, firstTrack + 39).map((t, i) => ({
      number: i + firstTrack,
      name: t.name.slice(0, 50),
      instrument: t.instrument,
      output: t.output ? p.buses?.findIndex((b) => b.id === t.output)! + 1 : undefined,
      sends: t.sends?.map((send) => [p.buses?.findIndex((b) => b.id === send.id)! + 1, send.level, send.pre]),
      program: t.program,
      kit: t.kitName,
      volume: t.volume,
      pan: t.pan,
      fx: t.fx?.map((x) => x.type),
      clipCount: t.clips.length,
      clips: t.clips
        .slice(firstClip - 1, firstClip + 5)
        .map((c) => [c.name.slice(0, 24), c.start, c.duration]),
    })),
  }
}
export function execute(
  plan: any,
  project: Project,
  selection: Selection,
  beat: number,
  source: string,
): AssistantReply {
  let p = project,
    s = selection
  const fail = () => {
    throw Error('One edit was invalid. Nothing applied. Try a shorter request.')
  }
  const checked = scorePlan.safeParse(plan)
  if (!checked.success) {
    const index = checked.error.issues[0].path[1]
    if (typeof index === 'number') throw Error(scoreIssue(plan.actions[index], index))
    return fail()
  }
  for (const a of checked.data.actions as any[]) {
    if (a.audioLoop) throw Error('Recorded loops require the paired editor and its installed audio bank.')
    if (a.command) {
      const r = localCommand(a.command, p, s, beat)
      if (!r?.project) return fail()
      p = r.project
      s = r.selection || s
      continue
    }
    const t = a.track === undefined ? p.tracks.find((t) => t.id === s.trackId) : p.tracks[a.track - 1]
    let patch: Partial<Track> = {}
    if (a.ride || a.busMix || a.sendMix) {
      p = mixerEdit(p, t, a)
      continue
    }
    if (a.groupTracks || a.sendTracks) {
      p = routeSelection(p, a.groupTracks || a.sendTracks, a)
      continue
    }
    if (a.transform) {
      const c = a.clip ? t?.clips[a.clip - 1] : t?.clips.find((c) => c.id === s.clipId)
      if (!t || !c) return fail()
      const ids = (a.numbers || []).map((n: number) => {
        if (!c.notes[n - 1]) throw Error('Note number outside clip.')
        return c.notes[n - 1].id
      })
      const { notes } = transformNotes(c, ids, a.transform, a.step, a.amount)
      p = {
        ...p,
        tracks: p.tracks.map((x) =>
          x === t ? { ...x, clips: x.clips.map((y) => (y === c ? { ...c, notes } : y)) } : x,
        ),
      }
      s = { trackId: t.id, clipId: c.id }
      continue
    }
    if (a.synth || a.sampleInstrument) {
      if (!t) return fail()
      if (a.synth) patch = designSynth(t, a.synth)
      else {
        const sound = percussion.find((v) => v.id === a.sampleInstrument.id)
        if (!sound) return fail()
        patch = patchSample(t, bundledSource(sound), a.sampleInstrument)
      }
      p = { ...p, tracks: p.tracks.map((x) => (x === t ? { ...x, ...patch } : x)) }
      continue
    }
    if (a.chain) {
      const target = a.track === 0 ? p : t
      if (!target) return fail()
      const fx = [...(target.fx || []), ...makeFxPreset(a.chain)]
      p = a.track === 0 ? { ...p, fx } : { ...p, tracks: p.tracks.map((x) => (x === t ? { ...x, fx } : x)) }
      continue
    }
    if (a.settings) {
      if (!t || t.instrument !== 'drums' || t.sampler || !kit.includes(a.pad)) return fail()
      p = { ...p, tracks: p.tracks.map((x) => (x === t ? { ...x, ...patchPad(t, a.pad, a.settings) } : x)) }
      continue
    }
    if (a.kit || a.sampleId) {
      if (!t || t.instrument !== 'drums' || t.sampler) return fail()
      if (a.kit) patch = a.kit === 'Synth kit' ? { kitName: undefined, pads: undefined } : bundledKit(a.kit)
      else {
        const sound = percussion.find((x) => x.id === a.sampleId)
        if (!sound || !kit.includes(a.pad)) return fail()
        patch = patchPad(t, a.pad, {
          sample: bundledSource(sound),
          from: 0,
          to: 1,
          mute: false,
          reverse: false,
          ...(categories[a.pad] === 'Hi-hat' ? { choke: 1 } : {}),
        })
      }
      p = { ...p, tracks: p.tracks.map((x) => (x === t ? { ...x, ...patch, program: undefined } : x)) }
      continue
    }
    if (a.library) {
      if (!t) return fail()
      const r = loadSound(
        p,
        t.id === s.trackId ? s : { trackId: t.id },
        a.bar ? meter(p).start(a.bar - 1) : beat,
        a.library,
        a.soundId,
      )
      if (!r.project) return fail()
      p = r.project
      s = r.selection || s
      continue
    }
    if (a.slot) {
      const target = a.track === 0 ? p : t
      const fx = target?.fx?.slice()
      const prev = fx?.[a.slot - 1]
      if (
        !fx ||
        !prev ||
        a.to > fx.length ||
        Object.keys(a.params || {}).some((k) => !Object.hasOwn(prev.params, k))
      )
        return fail()
      fx.splice(a.slot - 1, 1)
      if (!a.remove)
        fx.splice((a.to ?? a.slot) - 1, 0, {
          ...makeFx(prev.type, { ...prev.params, ...a.params }, a.wet ?? prev.mix),
          id: prev.id,
          bypass: a.bypass ?? prev.bypass,
        })
      p = a.track === 0 ? { ...p, fx } : { ...p, tracks: p.tracks.map((x) => (x === t ? { ...x, fx } : x)) }
      continue
    }
    if (a.select || a.editNotes || a.repeat || a.replaceNotes) {
      const clip = a.clip ? t?.clips[a.clip - 1] : t?.clips.find((c) => c.id === s.clipId)
      if (!t || (!clip && (!a.select || a.clip))) return fail()
      s = { trackId: t.id, clipId: clip?.id }
      if (a.select) continue
      if (!clip || clip.audio) return fail()
      if (a.editNotes) {
        const changes = new Map<number, Partial<import('./model').Note> & { remove?: boolean }>()
        for (const { number, ...fields } of a.editNotes) {
          if (!clip.notes[number - 1] || changes.has(number)) return fail()
          changes.set(number, fields)
        }
        const notes = clip.notes.flatMap((n, k) => {
          const edit = changes.get(k + 1)
          if (!edit) return [n]
          const { remove, ...props } = edit
          return remove ? [] : [{ ...n, ...props }]
        })
        if (notes.some((n) => n.start >= passLength(clip))) return fail()
        patch.clips = t.clips.map((c) => (c === clip ? { ...c, notes } : c))
      } else if (a.repeat) {
        if (clip.notes.length * a.repeat > 32768) return fail()
        const copies = Array.from({ length: a.repeat }, (_, k) => ({
          ...clip,
          id: uid(),
          start: clip.start + (k + 1) * (clip.duration + (a.gap ?? 0)),
          ...mapPitches({ ...clip, ...freshNotes(clip) }, (pitch) => pitch + (a.transpose ?? 0)),
          player: undefined,
        }))
        patch.clips = [...t.clips, ...copies]
        s.clipId = copies.at(-1)!.id
      }
    }
    if (a.editNotes || a.repeat) {
      p = { ...p, tracks: p.tracks.map((x) => (x === t ? { ...x, ...patch } : x)) }
      continue
    }
    if (a.notes) {
      const notes = a.notes.map(([pitch, start, duration, velocity = 0.8]: number[]) => ({
        id: uid(),
        pitch,
        start,
        duration,
        velocity,
      }))
      if (!notes.length) return fail()
      if (a.replaceNotes) {
        const clip = t?.clips.find((c) => c.id === s.clipId)
        if (!clip || clip.audio || notes.some((n: { start: number }) => n.start >= passLength(clip)))
          return fail()
        patch.clips = t!.clips.map((c) => (c === clip ? { ...clip, notes } : c))
      } else {
        if (
          !a.addClip &&
          !['piano', 'guitar', 'drums', 'bass', 'pad', 'pluck', 'lead'].includes(a.instrument)
        )
          return fail()
        const track = a.addClip ? t : makeTrack(a.instrument as Instrument, p.tracks.length)
        if (!track || track.instrument === 'audio') return fail()
        if (!a.addClip && a.program === undefined) {
          if (a.instrument === 'drums') Object.assign(track, bundledKit())
          if (a.instrument === 'piano') track.program = richest(0)
          if (a.instrument === 'guitar') track.program = richest(25)
        }
        if (a.program !== undefined) track.program = a.program
        const grid = meter(p),
          first = (a.bar ?? 1) - 1
        const clip = {
          id: uid(),
          name: a.name || track.name,
          start: grid.start(first),
          duration: grid.start(first + (a.bars ?? 4)) - grid.start(first),
          notes,
        }
        if (notes.some((n: any) => n.start >= clip.duration)) return fail()
        p = {
          ...p,
          tracks: a.addClip
            ? p.tracks.map((x) => (x === track ? { ...x, clips: [...x.clips, clip] } : x))
            : [...p.tracks, { ...track, name: clip.name, clips: [clip] }],
        }
        s = { trackId: track.id, clipId: clip.id }
        continue
      }
    } else if (a.effect && Object.hasOwn(fxCatalog, a.effect)) {
      if (Object.keys(a.params || {}).some((k) => !Object.hasOwn(fxCatalog[a.effect as FxType].params, k)))
        return fail()
      const fx = makeFx(a.effect as FxType, a.params || {}, a.wet)
      if (a.track === 0) {
        p = { ...p, fx: [...(p.fx || []), fx] }
        continue
      }
      patch.fx = [...(t?.fx || []), fx]
    } else if (a.mix) {
      for (const k of Object.keys(a.mix))
        if (
          !'volume pan mute solo reverb drive delay cutoff attack decay sustain release resonance detune automation'
            .split(' ')
            .includes(k)
        )
          return fail()
      patch = a.mix
    } else return fail()
    if (!t) return fail()
    p = { ...p, tracks: p.tracks.map((x) => (x === t ? { ...x, ...patch } : x)) }
  }
  if (p !== project) validateProject(p, Infinity)
  return { message: checked.data.answer, source, selection: s, project: p === project ? undefined : p }
}
