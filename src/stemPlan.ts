import { busKey, routing } from './routing'
import { type Project, type Track } from './model'

export type StemMode = 'tracks' | 'sources' | 'groups'
export type StemOptions = {
  rate?: 44100 | 48000
  bits?: 16 | 24 | 32
  fixed?: boolean
  mode?: StemMode
  include?: string[]
  signal?: AbortSignal
}
export type Stem = {
  tap: string
  name: string
  color: string
  kind: 'track' | 'source' | 'group' | 'return'
  members: string[]
}
export function stemChoices(p: Project, mode: StemMode = 'tracks'): Stem[] {
  const live = p.tracks.filter((t) => t.clips.length)
  const track = (t: Track): Stem => ({
    tap: t.id,
    kind: mode === 'sources' ? 'source' : 'track',
    name: t.name,
    color: t.color,
    members: [t.id],
  })
  if (mode !== 'groups') return live.map(track)
  const plans = routing(p)
  const audible = live.filter((t) => plans.get(t.id)!.dry)
  const rows = audible.filter((t) => !t.output).map(track)
  for (const b of p.buses || []) {
    const members =
      b.kind === 'group'
        ? audible.filter((t) => t.output === b.id)
        : live.filter(
            (t) => plans.get(t.id)!.returns.has(b.id) && t.sends?.some((s) => s.id === b.id && s.level > 0),
          )
    if (members.length)
      rows.push({
        tap: busKey(b.id),
        name: b.name,
        color: b.color,
        kind: b.kind === 'group' ? 'group' : 'return',
        members: members.map((t) => t.id),
      })
  }
  const ambience = audible.filter(
    (t) => t.reverb || t.delay || t.curves?.reverb?.length || t.curves?.delay?.length,
  )
  if (ambience.length)
    rows.push({
      tap: '@ambience',
      name: 'Room & echo',
      kind: 'return',
      color: '#63d1e6',
      members: ambience.map((t) => t.id),
    })
  return rows
}

// Keep the exact input to each active sidechain detector without adding the
// trigger itself to a render. A trigger is tapped before its own compressor.
export function isolate(p: Project, stem: Stem): Project {
  const active = new Set(stem.members)
  const keys = new Set<string>()
  const raw = stem.kind === 'source'
  if (!raw) for (const t of p.tracks) if (active.has(t.id) && t.duck && !t.duck.off) keys.add(t.duck.source)
  const bus = p.buses?.find((b) => busKey(b.id) === stem.tap)
  const tracks = p.tracks
    .filter((t) => active.has(t.id) || keys.has(t.id))
    .map((t) => {
      const member = active.has(t.id)
      const send = member && bus?.kind === 'aux' ? t.sends?.filter((s) => s.id === bus.id) : undefined
      const ambience = member && stem.tap === '@ambience'
      const curves = raw
        ? undefined
        : ambience
          ? t.curves
          : { ...t.curves, reverb: undefined, delay: undefined }
      return {
        ...t,
        solo: false,
        mute: !member,
        sends: send,
        output: member && bus?.kind === 'group' ? bus.id : undefined,
        reverb: ambience ? t.reverb : 0,
        delay: ambience ? t.delay : 0,
        duck: member && !raw ? t.duck : undefined,
        fx: raw ? undefined : t.fx,
        eq: raw ? undefined : t.eq,
        automation: raw ? undefined : t.automation,
        curves,
      }
    })
  return {
    ...p,
    tracks,
    // Mute and solo are ignored here for folders too. Their level still counts.
    folders: p.folders?.map((f) => ({ ...f, mute: false, solo: false })),
    buses: bus ? [{ ...bus, solo: false, mute: false }] : [],
    masterMode: 'clean',
    master: 1,
    fx: undefined,
    eq: undefined,
  }
}
