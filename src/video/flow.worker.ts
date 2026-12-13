import { opticalPair, type FlowRequest, type FlowResponse } from './flow'
let tween: ReturnType<typeof opticalPair> | undefined
const worker = globalThis as unknown as {
  onmessage: (e: MessageEvent<FlowRequest>) => void
  postMessage: (msg: FlowResponse, transfer?: Transferable[]) => void
}
worker.onmessage = ({ data }) => {
  try {
    if (data.a && data.b) tween = opticalPair(data.a, data.b, data.width, data.height)
    if (!tween) throw Error('No source pair available for flow.')
    const pixels = tween(data.at)
    worker.postMessage({ pixels }, [pixels.buffer])
  } catch (e) {
    worker.postMessage({ error: e instanceof Error ? e.message : 'Motion estimation failed.' })
  }
}
