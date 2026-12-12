import { camera } from './raw'
import type { DevelopInput } from './profile'

self.onmessage = ({ data }: MessageEvent<DevelopInput>) => {
  void camera(data.file, data.small)
    .then((negative) => {
      self.postMessage(negative, { transfer: [negative.image.rgb.buffer] })
    })
    .catch((e: unknown) =>
      self.postMessage({ error: e instanceof Error ? e.message : 'Unsupported RAW file.' }),
    )
}
