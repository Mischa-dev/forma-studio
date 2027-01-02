/** The folder that a dropped file was inside. */
export const folderOf = new WeakMap<File, string>()

/** Everything that was dropped, looking inside folders. Must be called while the drop is handled. */
export async function dropped(data: DataTransfer): Promise<File[]> {
  const entries = [...data.items].flatMap((i) => (i.kind === 'file' && i.webkitGetAsEntry?.()) || [])
  if (!entries.some((e) => e.isDirectory)) return [...data.files]
  const walk = async (entry: FileSystemEntry, depth: number, folder = ''): Promise<File[]> => {
    if (entry.name.startsWith('.')) return []
    if (entry.isFile) {
      const file = await new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no))
      if (folder) folderOf.set(file, folder)
      return [file]
    }
    if (depth > 3) return []
    const reader = (entry as FileSystemDirectoryEntry).createReader(),
      inside: FileSystemEntry[] = []
    // A folder is listed a hundred files at a time.
    for (;;) {
      const some = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no))
      if (!some.length || inside.length > 512) break
      inside.push(...some)
    }
    return (await Promise.all(inside.map((e) => walk(e, depth + 1, entry.name)))).flat()
  }
  return (await Promise.all(entries.map((e) => walk(e, 0)))).flat()
}
