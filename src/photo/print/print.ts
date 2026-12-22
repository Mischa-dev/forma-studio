import type { PrintColors } from '../../suite/model'
import type { Shader } from '../../suite/gpu'
import { graphicsCard } from '../../suite/gpu'
import { lookupTable, shaderHeader } from '../../suite/shaders'
import { sampleRGB } from '../../suite/lut'
import { canvas, draw } from '../../suite/media'
import { type Paper, paper, readDeep, writeDeep } from '../../suite/paper'
import { networkFile } from '../../vision/networks'
import { type Profile, conversion, readProfile } from './icc'

const presses: Record<PrintColors['profile'], { file: string; size: number }> = {
  fogra39: {
    file: 'Coated_Fogra39L_VIGC_300.icc',
    size: 8652444,
  },
  gracol: {
    file: 'GRACoL2006_Coated1v2.icc',
    size: 2747956,
  },
  swop: {
    file: 'SWOP2006_Coated3v2.icc',
    size: 2747952,
  },
}
type Loaded = { bytes: Uint8Array<ArrayBuffer>; profile: Profile }
const loaded = new Map<string, Promise<Loaded>>()
/** Fetch a print profile the first time it is needed. */
export function loadPress(id: PrintColors['profile']) {
  let found = loaded.get(id)
  if (!found) {
    const { file, size } = presses[id]
    found = networkFile('/print/' + file, size).then((bytes) => ({ bytes, profile: readProfile(bytes) }))
    loaded.set(id, found)
    found.catch(() => loaded.delete(id))
  }
  return found
}

const size = 33
/** A table from screen colors to how they will look in print. */
export function proofTable(p: Profile, print: PrintColors, space: Paper['space'], mark: boolean) {
  const c = conversion(p, print.intent, space, print.plainBlack),
    strict = mark ? conversion(p, 'relative', space) : undefined,
    out = new Float32Array(size ** 3 * 3),
    ink = new Float32Array(4)
  for (let b = 0, j = 0; b < size; b++)
    for (let g = 0; g < size; g++)
      for (let r = 0; r < size; r++, j += 3) {
        const at = [r, g, b].map((v) => v / (size - 1)) as [number, number, number]
        c.ink(...at, ink)
        const lost = strict && strict.miss(...at) > 6
        const seen = lost ? [0.5, 0.5, 0.5] : c.screen(ink)
        for (let k = 0; k < 3; k++) out[j + k] = seen[k] * 255
      }
  return out
}
const proofShader: Shader<Float32Array> = {
  name: 'proof',
  fragment:
    shaderHeader +
    `uniform sampler3D cube;
${lookupTable(size)}
void main() {
  vec4 c = texelFetch(picture, position(), 0);
  result = c.a == 0.0 ? vec4(0.0) : vec4(lookup(c.rgb / c.a * 255.0) / 255.0 * c.a, c.a);
}`,
  bind({ cube }, table) {
    cube('cube', 1, table, size)
  },
}
/** A copy of a picture in the colors that print can show. */
export function proof(picture: HTMLCanvasElement, table: Float32Array) {
  const { width: w, height: h } = picture,
    c = canvas(w, h),
    ctx = draw(c)
  ctx.drawImage(picture, 0, 0)
  if (graphicsCard()?.run(proofShader, c, table)) return c
  const { deep } = paper(),
    image = deep ? readDeep(ctx, 0, 0, w, h) : ctx.getImageData(0, 0, w, h),
    { data } = image,
    step = (size - 1) / 255,
    out = new Float32Array(3)
  for (let j = 0; j < data.length; j += 4) {
    if (!data[j + 3]) continue
    sampleRGB(table, size, data[j] * step, data[j + 1] * step, data[j + 2] * step, out)
    data[j] = out[0]
    data[j + 1] = out[1]
    data[j + 2] = out[2]
  }
  if (deep) writeDeep(ctx, image as ReturnType<typeof readDeep>)
  else ctx.putImageData(image as ImageData, 0, 0)
  return c
}

const breathe = () => new Promise((done) => setTimeout(done))
/** The picture as cyan, magenta, yellow and black, one byte each. Empty areas are bare paper. */
export async function inks(
  picture: HTMLCanvasElement,
  p: Profile,
  print: PrintColors,
  progress?: (n: number) => void,
) {
  const { width: w, height: h } = picture,
    { deep, space } = paper(),
    c = conversion(p, print.intent, space, print.plainBlack)
  const flat = canvas(w, h),
    ctx = draw(flat, true)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(picture, 0, 0)
  const out = new Uint8Array(w * h * 4),
    mix = new Float32Array(4),
    rows = Math.max(1, Math.floor(250000 / w))
  let r = -1,
    g = -1,
    b = -1
  for (let y = 0; y < h; y += rows) {
    const n = Math.min(rows, h - y),
      { data } = deep ? readDeep(ctx, 0, y, w, n) : ctx.getImageData(0, y, w, n)
    for (let j = 0, at = y * w * 4; j < data.length; j += 4, at += 4) {
      if (data[j] !== r || data[j + 1] !== g || data[j + 2] !== b) {
        r = data[j]
        g = data[j + 1]
        b = data[j + 2]
        c.ink(r / 255, g / 255, b / 255, mix)
      }
      for (let k = 0; k < 4; k++) out[at + k] = mix[k] * 255 + 0.5
    }
    progress?.((y + n) / h)
    await breathe()
  }
  return out
}
