/** Open an iPhone photo in a browser that can't, without leaving this device. */
export function openHeic(file: Blob) {
  return new Promise<Blob>((done, fail) => {
    const worker = new Worker(new URL('./heic.worker.ts', import.meta.url), { type: 'module' })
    const end = (blob?: Blob, error?: string) => {
      worker.terminate()
      if (blob) done(blob)
      else fail(Error(error || 'This HEIC photo couldn’t be opened. Export it as a JPEG first.'))
    }
    worker.onmessage = ({ data }: MessageEvent<{ blob?: Blob; error?: string }>) => end(data.blob, data.error)
    worker.onerror = (e) => (e.preventDefault(), end())
    worker.postMessage(file)
  })
}
