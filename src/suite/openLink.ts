import { pieceURL, type Available } from './projectFolders'

/** Open a project beside this one. Live links pick up what is saved there. */
export const openLink = (row: Pick<Available, 'id' | 'kind'>) =>
  window.open(pieceURL(row), '_blank', 'noopener,noreferrer')
