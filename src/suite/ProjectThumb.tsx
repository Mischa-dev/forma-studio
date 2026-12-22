import { useEffect, useState } from 'react'
import { home } from '../home'
import { localPreview } from './storage'
import { previewURL } from './covers'
import { objectURL } from './Workspaces'
import type { Available } from './projectFolders'

export function ProjectThumb({ row }: { row: Available }) {
  const [image, load] = useState('')
  useEffect(() => {
    let url = '',
      live = true
    if (!home.hosted)
      localPreview(row.id)
        .then((blob) => {
          if (blob && live) {
            url = URL.createObjectURL(blob)
            load(url)
          }
        })
        .catch(() => {})
    else if (row.cover) load(previewURL(row.id, row.cover))
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [row.id, row.cover, row.version])
  return <img loading="lazy" alt="" data-auto={!!image} src={image || objectURL(row.kind)} />
}
