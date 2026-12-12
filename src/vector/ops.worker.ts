import init from 'pathkit-wasm'
import url from 'pathkit-wasm/bin/pathkit.wasm?url'
import { operate, type PathTask } from './pathOps'
import { errorText } from '../suite/model'

self.onmessage = async ({ data }: MessageEvent<PathTask>) => {
  try {
    const kit = await init({ locateFile: () => url })
    self.postMessage(operate(kit, data))
  } catch (e) {
    self.postMessage({ error: errorText(e) })
  }
}
