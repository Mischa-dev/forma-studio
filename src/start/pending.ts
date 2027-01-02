import type { Project } from '../model'
/** A song made on the start screen, waiting for Music to open with it. */
export const pending: { song?: { project: Project; folder: number }; stems?: File[] } = {}
