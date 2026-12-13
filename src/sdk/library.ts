import { assets } from '../suite/creative'
import { factory } from '../orbit/presets'
import { searchSounds, libraryKinds } from '../assistant'
import { fxCatalog, type FxType } from '../fx'
import { percussion, drumPrograms, mappedKit } from '../percussion'
import type { Sound } from '../soundSources'
export const kinds = [...libraryKinds, 'sample', 'kit', 'synth', 'visual'] as const
export type Kind = (typeof kinds)[number]
export function searchLibrary(kind: Kind, query = '', offset = 0, bank: Sound[] = percussion) {
  if (
    !kinds.includes(kind) ||
    typeof query !== 'string' ||
    query.length > 150 ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  )
    throw Error('Invalid library query')
  const terms = query.toLowerCase().split(/\s+/)
  const matches = (name: string) => terms.every((q) => name.toLowerCase().includes(q))
  const rows =
    kind === 'visual'
      ? assets
          .filter((x) => matches(Object.values(x).join(' ')))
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
          ? drumPrograms
              .filter(matches)
              .map((id) => ({
                id,
                pads: mappedKit(id).map(({ row, sample }) => [row, sample.name, sample.id]),
              }))
          : kind === 'sample'
            ? bank
                .filter(
                  (x) =>
                    x.kind === 'sample' && matches([x.id, x.pack, x.name, x.category, ...x.tags].join(' ')),
                )
                .map(({ id, pack, name, license, category }) => ({ id, pack, name, license, category }))
            : searchSounds(kind, query).map(({ id, name, category, pack }) => ({
                id,
                name,
                category,
                pack,
                ...(kind === 'effect' ? fxCatalog[id as FxType] : {}),
              }))
  return { kind, total: rows.length, offset, items: rows.slice(offset, offset + 24) }
}
