import type { Hearing } from './split'
/** Parts split in this session, by region, so the chord finder can listen to them separately. */
export const heardParts = new Map<string, Hearing>()
