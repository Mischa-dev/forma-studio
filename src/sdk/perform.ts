import { patchSample } from './design'
import { execute } from '../cloud'
import { scorePlan } from './score'
import { getSounds } from '../soundSources'
import { kit } from '../rhythm'
import { patchPad } from '../drumVoice'
import { validateProject } from '../validate'
import type { AssistantReply } from '../assistant'
import { searchLibrary } from './library'

// Resolve media in the editor, on a private project, before offering any changes.
export async function perform(...args: Parameters<typeof execute>): Promise<AssistantReply> {
  const [plan, project, selection, beat, source] = args
  const checked = scorePlan.parse(plan)
  if (
    !checked.actions.some((a) => 'audioLoop' in a || 'kit' in a || 'sampleId' in a || 'sampleInstrument' in a)
  )
    return execute(...args)
  const { buildKit, padSample, categories } = await import('../kits')
  let p = project,
    s = selection
  for (const a of checked.actions) {
    if ('audioLoop' in a) {
      const sound = (await getSounds()).find((x) => x.kind === 'loop' && x.id === a.audioLoop)
      if (!sound) throw Error('Choose a recorded loop ID from the audioLoop catalog.')
      const { buildTrack, sampleEntry } = await import('../browse')
      const { meter } = await import('../conductor')
      const track = await buildTrack(
        sampleEntry(sound),
        p,
        a.bar ? meter(p).start(a.bar - 1) : beat,
        a.sync ?? true,
      )
      p = { ...p, tracks: [...p.tracks, track] }
      s = { trackId: track.id, clipId: track.clips[0].id }
    } else if ('sampleInstrument' in a) {
      const t = a.track ? p.tracks[a.track - 1] : p.tracks.find((x) => x.id === s.trackId)
      const sound = (await getSounds()).find((x) => x.id === a.sampleInstrument.id && x.kind === 'sample')
      if (!sound || !t) throw Error('Choose a MIDI track and a one-shot from the sample catalog.')
      const patch = patchSample(t, await padSample(sound), a.sampleInstrument)
      p = { ...p, tracks: p.tracks.map((x) => (x === t ? { ...x, ...patch } : x)) }
    } else if ('kit' in a || 'sampleId' in a) {
      const t = a.track ? p.tracks[a.track - 1] : p.tracks.find((x) => x.id === s.trackId)
      if (!t || t.instrument !== 'drums' || t.sampler) throw Error('Choose a drum track.')
      let patch
      if ('kit' in a) patch = await buildKit(a.kit)
      else {
        const sound = (await getSounds()).find((x) => x.id === a.sampleId && x.kind === 'sample')
        if (!sound || !kit.includes(a.pad)) throw Error('Unknown sample or drum pitch.')
        patch = patchPad(t, a.pad, {
          sample: await padSample(sound),
          from: 0,
          to: 1,
          mute: false,
          reverse: false,
          ...(categories[a.pad] === 'Hi-hat' ? { choke: 1 } : {}),
        })
      }
      p = { ...p, tracks: p.tracks.map((x) => (x === t ? { ...x, ...patch, program: undefined } : x)) }
    } else {
      const result = execute({ actions: [a] }, p, s, beat, source)
      p = result.project ?? p
      s = result.selection ?? s
    }
  }
  validateProject(p, Infinity)
  return { project: p, selection: s, source, message: checked.answer }
}

export async function suggestions(prompt: string) {
  const terms =
    prompt
      .toLowerCase()
      .match(/[a-z0-9-]{3,}/g)
      ?.filter(
        (t) =>
          ![
            'the',
            'this',
            'track',
            'with',
            'and',
            'play',
            'more',
            'some',
            'for',
            'make',
            'add',
            'like',
            'sound',
            'use',
          ].includes(t),
      )
      .slice(0, 10) || []
  if (!terms.length) return []
  const bank = await getSounds().catch(() => [])
  return (['instrument', 'loop', 'preset', 'sample'] as const).map((kind) => {
    const hits = new Map<string, string>()
    for (const term of terms)
      for (const row of searchLibrary(kind, term, 0, bank).items.slice(0, 4)) {
        if ('name' in row) hits.set(row.id, row.name)
      }
    return {
      kind,
      matches: [...hits]
        .sort(
          (a, b) =>
            terms.filter((t) => b[1].toLowerCase().includes(t)).length -
            terms.filter((t) => a[1].toLowerCase().includes(t)).length,
        )
        .slice(0, 6),
    }
  })
}
