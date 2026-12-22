import type { Project } from '../model'
import { isDoc, type Result } from '.'
import { readThrough } from './check'

/** What a run did, in words, for a model to act on. */
export function report({ changes, logs, clashes, project }: Result) {
  const lines = ['It ran. ' + (changes.length ? 'What it changes in the project:' : 'It changes nothing in the project.')]
  for (const c of changes.slice(0, 60)) lines.push('- ' + c.kind + ' ' + c.what)
  if (changes.length > 60) lines.push('- and ' + (changes.length - 60) + ' more')
  if (clashes.length) lines.push('About things people changed by hand:', ...clashes.slice(0, 12).map((c) => '- ' + c))
  if (logs.length) lines.push('Printed:', ...logs.slice(0, 60).map((l) => l.slice(0, 500)))
  if (!isDoc(project)) lines.push('', readThrough(project as Project))
  return lines.join('\n')
}
