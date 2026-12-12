import { alignPCM } from './alignment'
self.onmessage = ({ data }: MessageEvent<Parameters<typeof alignPCM>>) => self.postMessage(alignPCM(...data))
