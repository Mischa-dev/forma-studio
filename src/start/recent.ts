import { home, request } from '../home'
import { projectURL, type Workspace } from '../suite/model'
import { deviceURL, localList, localPreview } from '../suite/storage'
import { previewURL } from '../suite/covers'

export type Recent = { id: string; name: string; updated: number; url: string; cover: () => Promise<string> }

/** The newest projects in one workspace, wherever this studio keeps them. */
export async function recentProjects(app: Workspace): Promise<Recent[]> {
  if (!home.hosted)
    return (await localList())
      .filter((p) => p.kind === app)
      .map((p) => ({
        ...p,
        url: app === 'studio' ? deviceURL(p.id) : projectURL(app, p.id),
        cover: async () => {
          const file = await localPreview(p.id)
          return file ? URL.createObjectURL(file) : ''
        },
      }))
  type Song = { id: string; name: string; updated: number; kind?: Workspace; cover?: string }
  const { songs } = (await request('library')) as { songs: Song[] }
  return songs
    .filter((p) => (p.kind || 'studio') === app)
    .sort((a, b) => b.updated - a.updated)
    .map((p) => ({
      ...p,
      url: projectURL(app, p.id),
      cover: async () => (p.cover ? previewURL(p.id, p.cover) : ''),
    }))
}
/** Where switching to a workspace leads: the last thing made there, or a fresh start. */
export async function openWorkspace(app: Workspace) {
  const [last] = await recentProjects(app).catch(() => [])
  return last?.url || '/?' + app + '&new'
}
