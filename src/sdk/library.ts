import { assets } from '../suite/creative'
import { factory } from '../orbit/presets'
import { searchSounds, libraryKinds } from '../assistant'
import { fxCatalog, type FxType } from '../fx'
import { percussion, drumPrograms, mappedKit } from '../percussion'
import type { Sound } from '../soundSources'
import { addedFonts, fonts, type Doc } from '../suite/model'
import type { Project } from '../model'
const builtins = [...libraryKinds, 'sample', 'audioLoop', 'kit', 'synth', 'visual', 'font'] as const
export const kinds = [...builtins, 'all', 'project'] as const
export type Kind = (typeof kinds)[number]
type CatalogProject = Doc | Project
type ContextRow = { id: string; name: string; category: string; track?: number; clip?: number; item?: number }
// Identifiers and labels only. Never enumerate another project, the user's
// device storage, source URLs, hidden layers, lyric bodies or shelf folders.
export function projectCatalog(p?: CatalogProject): ContextRow[] {
  if (!p) return []
  if ('tracks' in p)
    return p.tracks.flatMap((t, i): ContextRow[] => [
      {
        id: 'track-' + (i + 1),
        name: t.name.slice(0, 50),
        track: i + 1,
        category: t.plugin
          ? 'Plugin'
          : t.monk
            ? 'MonkSynth'
            : t.orbit
              ? 'Orbit'
              : t.sampler
                ? 'Sampler'
                : t.instrument,
      },
      ...t.clips.map((clip, j) => ({
        id: 'track-' + (i + 1) + '-clip-' + (j + 1),
        name: clip.name.slice(0, 24),
        category: clip.audio ? 'Recording' : 'MIDI',
        track: i + 1,
        clip: j + 1,
      })),
    ])
  return p.items.flatMap((it, i) =>
    it.hidden
      ? []
      : [
          {
            id: 'item-' + (i + 1),
            item: i + 1,
            category: it.type,
            name: it.text
              ? it.type + ' ' + (i + 1)
              : it.name.replace(/data:[^ ]{40,}/gi, '[media]').slice(0, 80),
          },
        ],
  )
}
function catalog(kind: Exclude<Kind, 'all'>, query: string, bank: Sound[], project?: CatalogProject) {
  const terms = query.toLowerCase().split(/\s+/)
  const matches = (name: string) => terms.every((q) => name.toLowerCase().includes(q))
  return kind === 'project'
    ? projectCatalog(project).filter((x) => matches([x.name, x.category, x.id].join(' ')))
    : kind === 'font'
      ? [...fonts, ...(project && 'items' in project ? addedFonts(project) : [])]
          .map((name, i) => ({
            id: name,
            name,
            pack: i < 5 ? 'Bundled' : i < fonts.length ? 'Device fallback' : 'Added to this project',
            category: 'Typeface',
          }))
          .filter((x) => matches([x.name, x.category, x.pack].join(' ')))
      : kind === 'visual'
        ? assets
            .filter((x) => matches([...Object.values(x), ...(x.category === 'Type' ? fonts : [])].join(' ')))
            .map((x) => ({ ...x, pack: 'Forma Originals', credit: 'Native editable layers' }))
        : kind === 'synth'
          ? factory
              .filter((x) => matches([x.preset.orbit.name, x.category, ...x.tags].join(' ')))
              .map(({ category, preset }) => ({
                id: preset.orbit.name,
                name: preset.orbit.name,
                category,
                oscillators: [preset.orbit.a.shape, preset.orbit.b.shape],
                filter: preset.orbit.filter,
              }))
          : kind === 'kit'
            ? drumPrograms.filter(matches).map((id) => ({
                id,
                pads: mappedKit(id).map(({ row, sample }) => [row, sample.name, sample.id]),
              }))
            : kind === 'sample' || kind === 'audioLoop'
              ? bank
                  .filter(
                    (x) =>
                      x.kind === (kind === 'sample' ? 'sample' : 'loop') &&
                      matches(
                        [x.id, x.pack, x.name, x.category, x.bpm, x.key, x.credit, x.license, ...x.tags].join(
                          ' ',
                        ),
                      ),
                  )
                  .map(({ id, pack, name, license, category, credit, source, bpm, key }) => ({
                    id,
                    pack,
                    name,
                    license,
                    category,
                    credit,
                    source,
                    bpm,
                    key,
                  }))
              : searchSounds(kind, query).map(({ id, name, category, pack }) => ({
                  id,
                  name,
                  category,
                  pack,
                  ...(kind === 'effect' ? fxCatalog[id as FxType] : {}),
                }))
}
export function searchLibrary(
  kind: Kind,
  query = '',
  offset = 0,
  bank: Sound[] = percussion,
  project?: CatalogProject,
) {
  if (
    !kinds.includes(kind) ||
    typeof query !== 'string' ||
    query.length > 150 ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  )
    throw Error('Invalid library query')
  const rows =
    kind === 'all'
      ? builtins.flatMap((k) => catalog(k, query, bank).map((row) => ({ ...row, kind: k })))
      : catalog(kind, query, bank, kind === 'project' ? project : undefined)
  return { kind, total: rows.length, offset, items: rows.slice(offset, offset + 24) }
}
