import { createPortal } from 'react-dom'
import FolderPanel from './FolderPanel'
import { Modal } from './widgets'
import './workspace.css'

/** The project folder window, for pages outside the four workspaces. */
export default function FolderWindow({
  folder,
  project,
  close,
  changed,
}: {
  folder?: number
  project?: { id: string; name: string }
  close: () => void
  changed: () => void
}) {
  return createPortal(
    <Modal title="Project folder" subtitle="FORMA" width={465} close={close}>
      <FolderPanel
        folder={folder}
        project={project?.id}
        name={project?.name}
        changed={changed}
        navigate={(url) => location.assign(url)}
      />
    </Modal>,
    document.body,
  )
}
