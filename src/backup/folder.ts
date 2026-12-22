import { FolderLost, type Folder } from './engine'

// The browser's own folder access. Chrome and Edge on a computer have it.
type Permission = 'granted' | 'denied' | 'prompt'
export type Handle = FileSystemDirectoryHandle & {
  queryPermission(o: { mode: 'readwrite' }): Promise<Permission>
  requestPermission(o: { mode: 'readwrite' }): Promise<Permission>
}
type Picker = (o: { id: string; mode: 'readwrite' }) => Promise<Handle>
const picker = () => (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker
export const canBackUp = () => !!picker() && !!navigator.locks && isSecureContext
export const pickFolder = () => picker()!.call(window, { id: 'forma-backup', mode: 'readwrite' })
export const folderName = 'Forma Backup'

const named = (e: unknown, name: string) => (e as DOMException | null)?.name === name
function lost(e: unknown): Error {
  if (named(e, 'QuotaExceededError'))
    return new FolderLost('The disk with your backup folder is full. Free some space there and Forma will carry on.')
  if (named(e, 'NotAllowedError') || named(e, 'SecurityError'))
    return new FolderLost('Forma isn’t allowed to use the backup folder any more. Connect it again.')
  if (named(e, 'NotFoundError'))
    return new FolderLost('The backup folder can’t be found. Plug in its drive, or choose the folder again.')
  return e as Error
}
/** One part of the backup folder, such as "devices". */
export function openFolder(base: FileSystemDirectoryHandle, part: string, create = true): Folder {
  const dirs = new Map<string, Promise<FileSystemDirectoryHandle>>()
  const dir = (name: string) => {
    let found = dirs.get(name)
    if (!found) {
      found = base.getDirectoryHandle(part, { create }).then((d) => d.getDirectoryHandle(name, { create }))
      dirs.set(name, found)
      found.catch(() => dirs.delete(name))
    }
    return found
  }
  const split = (path: string) => path.split('/') as [string, string]
  return {
    async read(path) {
      const [place, name] = split(path)
      let parent
      try {
        parent = await dir(place)
      } catch (e) {
        throw lost(e)
      }
      try {
        return await (await parent.getFileHandle(name)).getFile()
      } catch (e) {
        if (named(e, 'NotFoundError')) return
        throw lost(e)
      }
    },
    async write(path, data) {
      const [place, name] = split(path)
      let out: FileSystemWritableFileStream | undefined
      try {
        // Nothing replaces the file until close, which swaps in the whole new one.
        out = await (await (await dir(place)).getFileHandle(name, { create: true })).createWritable()
        await out.write(data)
        await out.close()
      } catch (e) {
        await out?.abort().catch(() => {})
        throw lost(e)
      }
    },
    async remove(path) {
      const [place, name] = split(path)
      await (await dir(place)).removeEntry(name)
    },
    async list(place) {
      const names: string[] = []
      try {
        const iterable = (await dir(place)) as unknown as { keys(): AsyncIterable<string> }
        for await (const name of iterable.keys()) names.push(name)
      } catch (e) {
        // A folder that another device has only started to copy.
        if (!create && named(e, 'NotFoundError')) return []
        throw lost(e)
      }
      return names
    },
  }
}
async function names(base: FileSystemDirectoryHandle) {
  const out: string[] = []
  try {
    for await (const name of (base as unknown as { keys(): AsyncIterable<string> }).keys()) out.push(name)
  } catch (e) {
    throw lost(e)
  }
  return out
}
export const parts = async (base: FileSystemDirectoryHandle) =>
  (await names(base)).filter((n) => n === 'devices' || /^account-[A-Za-z0-9_-]{1,32}$/.test(n))

const labelFile = 'forma-backup.json'
const note = `This folder is written by Forma. It holds a backup of your projects and keeps your devices in step.

To use it on another computer, open Forma there and choose this same folder under Backup.
Please don't rename, move or edit anything inside.
`
async function label(base: FileSystemDirectoryHandle) {
  try {
    const value = JSON.parse(await (await (await base.getFileHandle(labelFile)).getFile()).text())
    if (typeof value?.id === 'string') return value.id as string
  } catch (e) {
    if (named(e, 'NotAllowedError')) throw lost(e)
  }
}
async function writeFile(base: FileSystemDirectoryHandle, name: string, text: string) {
  try {
    const out = await (await base.getFileHandle(name, { create: true })).createWritable()
    await out.write(text)
    await out.close()
  } catch (e) {
    throw lost(e)
  }
}
/** Which backup this folder is. A new, empty folder becomes one. */
export async function identify(base: FileSystemDirectoryHandle, id: string) {
  const found = await label(base)
  if (found) return found
  if ((await parts(base)).length)
    throw new FolderLost('The backup folder is still being copied to this device. Forma will try again soon.')
  await writeFile(base, 'READ ME.txt', note)
  await writeFile(base, labelFile, JSON.stringify({ format: 1, id }))
  return id
}
/** Use the chosen folder if it is a backup already. Otherwise keep to one of our own inside it. */
export async function settleIn(chosen: Handle): Promise<Handle> {
  if (chosen.name === folderName || (await label(chosen))) return chosen
  return (await chosen.getDirectoryHandle(folderName, { create: true })) as Handle
}
