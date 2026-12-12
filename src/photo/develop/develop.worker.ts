import {
  neutral,
  type DevelopInput,
  type Request,
  type Report,
  type LinearImage,
  type Negative,
  type Proof,
  type Settings,
} from './profile'
import { autoBalance, scale, linearize, strip, gamma, proof } from './dsp'
import { loadNegative, saveNegative, Png16 } from './negative'

let original: LinearImage | undefined
let standard: LinearImage | undefined
let quick: LinearImage | undefined
function report(msg: Report, transfer: Transferable[] = []) {
  self.postMessage(msg, { transfer })
}
function progress(message: string, value: number) {
  report({ type: 'progress', message, value })
}
function fail(e: unknown) {
  report({ type: 'error', message: e instanceof Error ? e.message : 'Image processing failed.' })
}

async function camera(input: DevelopInput): Promise<Negative> {
  // Terminate the demosaic worker when the RGB pixels arrive. Some cameras
  // need hundreds of MB of temporary WASM storage for a single frame.
  const raw = new Worker(new URL('./raw.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<Negative>((resolve, reject) => {
      raw.onerror = () =>
        reject(Error('The camera decoder could not start. Try a smaller file or half size.'))
      raw.onmessage = ({ data }: MessageEvent<Negative | { error: string }>) => {
        if ('error' in data) reject(Error('Camera RAW · ' + data.error))
        else resolve(data)
      }
      raw.postMessage(input)
    })
  } finally {
    raw.terminate()
  }
}
async function photo(file: Blob) {
  const bitmap = await createImageBitmap(file)
  try {
    const { width, height } = bitmap
    if (width * height > 55000000 || width > 16384 || height > 16384)
      throw Error('Choose an image up to 55 MP and 16,384 pixels per side.')
    const c = new OffscreenCanvas(width, height)
    const ctx = c.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw Error('The device does not have enough memory to develop this image.')
    ctx.drawImage(bitmap, 0, 0)
    const image = linearize(ctx.getImageData(0, 0, width, height))
    c.width = c.height = 1
    return image
  } finally {
    bitmap.close()
  }
}
async function load(input: DevelopInput) {
  const { file, kind } = input
  progress(
    kind === 'camera'
      ? 'Demosaicing sensor data…'
      : kind === 'negative'
        ? 'Reading 16-bit master…'
        : 'Opening image…',
    0.1,
  )
  let info = kind === 'negative' ? '16-bit linear master' : 'Original image'
  if (kind === 'camera') {
    const negative = await camera(input)
    original = negative.image
    info = negative.info
  } else if (kind === 'negative') original = await loadNegative(file)
  else original = await photo(file)
  progress('Measuring light…', 0.8)
  standard = scale(original, 1320)
  quick = scale(standard, 536)
  const before = proof(standard, neutral)
  report(
    {
      type: 'loaded',
      width: original.width,
      height: original.height,
      info,
      auto: autoBalance(standard),
      before,
    },
    [before.pixels.buffer],
  )
}
export async function print(image: LinearImage, settings: Settings, retain: boolean, download: boolean) {
  const { width, height, alpha } = image
  const share = retain ? 0.55 : 1
  const png = new Png16(width, height, false, !!alpha)
  for (let y = 0; y < height; y += 96) {
    const rows = Math.min(96, height - y)
    const rgb = gamma(strip(image, settings, y, rows))
    await png.rows(rgb, alpha?.subarray(y * width, (y + rows) * width))
    progress('Printing 16-bit RGB…', (share * (y + rows)) / height)
  }
  const result = await png.finish()
  const negative = retain
    ? await saveNegative(image, (n) => progress('Preserving linear master…', share + (1 - share) * n))
    : undefined
  report({ type: 'print', negative, print: result, download })
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  if (data.type === 'load') {
    void load(data.input).catch(fail)
    return
  }
  if (!original || !standard || !quick) return
  if (data.type === 'print') {
    void print(original, data.settings, data.retain, data.download).catch(fail)
    return
  }
  try {
    const result: Proof = proof(data.fast ? quick : standard, data.settings, data.mask, data.clip)
    report({ type: 'preview', serial: data.serial, proof: result }, [result.pixels.buffer])
  } catch (e) {
    fail(e)
  }
}
