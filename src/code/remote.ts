// Forma code for AI tools outside of Forma: a connected agent, or a script on a computer.
import { apply, codeOf, CodeError, CodeProblems, isDoc, type Files, type Result, type Work } from '.'
import type { Workspace } from '../suite/model'
import { report } from './report'
import { editCode, unfence } from './text'

export type RunRequest = {
  /** Complete code. */
  source?: string
  /** Changes to the whole project's code instead. Each old text must appear exactly once. */
  edits?: { old: string; new: string }[]
  /** Keep the code as a script of this name, which adds to the project, rather than being all of it. */
  script?: string
}
const page = 60_000

/** The project as code, from this line on. Long projects come in pages. */
export function readCode(p: Work, line = 1) {
  const rows = codeOf(p).code.split('\n')
  let end = Math.max(0, line - 1),
    size = 0
  const start = end
  while (end < rows.length && (end === start || size + rows[end].length < page)) size += rows[end++].length + 1
  return { workspace: (isDoc(p) ? p.kind : 'studio') as Workspace, code: rows.slice(start, end).join('\n').slice(0, 4 * page), lines: rows.length, next: end < rows.length ? end + 1 : undefined }
}

export type Outcome = { result: Result; report: string } | { result?: undefined; report: string }
/** Run code on a project. Mistakes in the code come back as text to act on. */
export async function runCode(p: Work, { source, edits, script }: RunRequest, files: Files): Promise<Outcome> {
  try {
    if (!!source === !!edits?.length) throw Error('Give either the complete code or edits.')
    if (script && edits?.length) throw Error('Edits change the code of the whole project. For a script, give its complete code.')
    const before = codeOf(p).code
    const code = edits?.length ? editCode(before, edits) : unfence(source!)
    const saved = script ? p.scripts?.find((s) => s.name === script) : undefined
    const result = await apply(p, script ? { source: code, script: { id: saved?.id, name: script } } : { source: code, before, from: p }, files)
    return { result, report: report(result) }
  } catch (e) {
    return { report: 'It didn’t run, so nothing changed.\n' + faults(e) }
  }
}
export const faults = (e: unknown) =>
  e instanceof CodeProblems
    ? e.problems.slice(0, 30).map((p) => p.where + ' ' + p.message).join('\n')
    : e instanceof CodeError && e.line
      ? 'Line ' + e.line + ': ' + e.message
      : e instanceof Error
        ? e.message
        : 'Something went wrong.'
