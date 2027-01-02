import { LibRaw } from '@colorhythm/libraw-wasm'
import type { Negative } from './profile'

function infoOf(raw: LibRaw) {
  const labels: string[] = []
  // Do not copy EXIF fields wholesale. In particular coordinates, serial
  // numbers, user strings and timestamps stay in the original file.
  try {
    const camera = raw.getIParams()
    const label = [camera.normalized_make || camera.make, camera.normalized_model || camera.model]
      .filter(Boolean)
      .join(' ')
      .trim()
    if (label) labels.push(label.replace(/[\u0000-\u001f]/g, '').slice(0, 64))
    const { iso_speed, aperture, shutter, focal_len } = raw.getImgOther()
    if (focal_len > 0) labels.push(Math.round(focal_len * 10) / 10 + ' mm')
    if (aperture > 0) labels.push('ƒ/' + Math.round(aperture * 10) / 10)
    if (shutter > 0)
      labels.push((shutter < 0.5 ? '1/' + Math.round(1 / shutter) : Math.round(shutter * 100) / 100) + ' s')
    if (iso_speed > 0) labels.push('ISO ' + Math.round(iso_speed))
  } catch {
    /* Metadata is optional. */
  }
  return labels.join('   ·   ') || 'Camera RAW'
}

/** Throws when a file isn’t a RAW photo this build of LibRaw can read. */
export async function checkCamera(file: Blob) {
  if (file.size > 250 * 1024 ** 2) throw Error('Choose a RAW file under 250 MB.')
  await LibRaw.initialize()
  const raw = new LibRaw()
  await raw.waitUntilReady()
  try {
    raw.open(await file.arrayBuffer())
    const size = raw.getActiveWidth() * raw.getActiveHeight()
    if (!size || size > 150e6) throw Error('This sensor size is unsupported. Use a smaller RAW file.')
  } finally {
    raw.dispose()
  }
}
export async function camera(file: Blob, small = false): Promise<Negative> {
  if (file.size > 250 * 1024 ** 2) throw Error('Choose a RAW file under 250 MB.')
  await LibRaw.initialize()
  const raw = new LibRaw()
  await raw.waitUntilReady()
  try {
    raw.open(await file.arrayBuffer())
    const w = raw.getActiveWidth(),
      h = raw.getActiveHeight()
    if (!w || !h || w * h > 150e6) throw Error('This sensor size is unsupported. Use a smaller RAW file.')
    if (!small && (w * h > 55e6 || w > 16384 || h > 16384))
      throw Error('Choose half size for cameras over 55 megapixels or 16,384 px on one side.')
    const info = infoOf(raw)
    // Ask LibRaw for camera-balanced scene-linear sRGB primaries, preserving
    // the full sixteen bits until we convert for display or make a print.
    raw.setHalfSize(small ? 1 : 0)
    raw.setUseCameraWb(1)
    raw.setGamma(0, 1)
    raw.setGamma(1, 1)
    raw.setNoAutoBright(1)
    raw.setOutputBps(16)
    raw.setOutputColor(1)
    raw.setHighlight(2)
    raw.unpack()
    raw.dcrawProcess()
    const { width, height, colors, bits, data } = raw.dcrawMakeMemImage()
    if (
      !width ||
      !height ||
      width > 16384 ||
      height > 16384 ||
      width * height > 55000000 ||
      bits !== 16 ||
      ![1, 3].includes(colors) ||
      data.byteLength !== width * height * colors * 2
    )
      throw Error(
        'This RAW format cannot be processed at this size. Try half size or export it as a PNG first.',
      )
    const samples = new Uint16Array(data.buffer, data.byteOffset, data.length / 2)
    let rgb = samples
    if (colors === 1) {
      rgb = new Uint16Array(samples.length * 3)
      for (let n = 0; n < samples.length; n++) rgb[n * 3] = rgb[n * 3 + 1] = rgb[n * 3 + 2] = samples[n]
    }
    return { image: { width, height, rgb }, info, raw: true }
  } finally {
    raw.dispose()
  }
}
