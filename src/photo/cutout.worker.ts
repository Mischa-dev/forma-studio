import {
  plainBackground,
  tracePlain,
  smallRaster,
  segment,
  selectSubjects,
  refineCutout,
  type Settings,
  type Raster,
} from './cutout'
export type Request = { id: number; preview?: Raster; output?: Raster; options: Settings }
export type Reply = {
  id: number
  mask?: Uint8Array
  error?: string
  visible: number
  plain?: 'transparent' | 'solid'
  traced?: boolean
}
let baseline: Uint8Array | undefined,
  baseBias = 0
let preview: Raster | undefined,
  guide: Raster | undefined,
  background: ReturnType<typeof plainBackground>,
  last = '',
  matte: Uint8Array | undefined
const worker = globalThis as unknown as {
  postMessage: (data: Reply, transfer?: Transferable[]) => void
  onmessage: (event: MessageEvent<Request>) => void
}
worker.onmessage = ({ data: { id, preview: input, output, options } }) => {
  try {
    if (input) {
      preview = input
      guide = smallRaster(input)
      background = plainBackground(guide)
      last = ''
      baseline = undefined
    }
    if (!preview || !guide) throw Error('No source image.')
    const { marks, bias, grow, detail, subjects } = options
    let mask = options.guidedOnly ? undefined : tracePlain(output || preview, background, options)
    const traced = !!mask
    if (!mask) {
      const next = JSON.stringify({ marks, bias })
      if (!matte || next !== last) {
        if (!marks.some((m) => m.keep) && (!baseline || bias !== baseBias)) {
          baseline = segment(guide, [], bias)
          baseBias = bias
        }
        matte = marks.length ? segment(guide, marks, bias, baseline) : baseline!
        last = next
      }
      const selected = selectSubjects(matte, guide.width, marks, subjects)
      mask = refineCutout(output || preview, guide, selected, detail, grow)
    }
    let visible = 0
    for (let i = 0; i < mask.length; i++) if (mask[i] >= 128) visible++
    const plain = !background || background === 'transparent' ? background : 'solid'
    worker.postMessage({ id, mask, visible, plain, traced }, [mask.buffer])
  } catch (e) {
    worker.postMessage({ id, error: e instanceof Error ? e.message : 'Unable to create mask.', visible: 0 })
  }
}
