import { z } from 'zod'
const start = z.int().min(1).max(1000000).optional()
export const pageSchema = z.strictObject({
  firstPoint: start.describe(
    'First point per automation lane on selected Music track. Up to 24 points per lane.',
  ),
  firstItem: start.describe('Visual item number to start at. Returns up to 48 consecutive items.'),
  firstTrack: start.describe('Music track number to start at. Returns up to 40 tracks.'),
  firstClip: start.describe('First clip number on each music track. Up to 6 per track.'),
  firstNote: start.describe('First note number in the selected MIDI clip. Up to 180 notes.'),
})
export type OutlinePage = z.infer<typeof pageSchema>
