import { useEffect, useRef } from 'react'
import { EditorState, Compartment } from '@codemirror/state'
import { EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language'
import { javascriptLanguage } from '@codemirror/lang-javascript'
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search'
import { setDiagnostics } from '@codemirror/lint'
import { classHighlighter } from '@lezer/highlight'
import type { Trouble } from './session'

/** The code itself. Colors are in code.css, so both themes apply. */
export default function Editor({
  value,
  change,
  run,
  locked,
  trouble,
}: {
  value: string
  change: (text: string) => void
  run: () => void
  /** Claude is typing. */
  locked: boolean
  trouble: Trouble[]
}) {
  const place = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const now = useRef({ change, run })
  now.current = { change, run }
  const lock = useRef(new Compartment())
  useEffect(() => {
    const editor = (view.current = new EditorView({
      parent: place.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          foldGutter(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          drawSelection(),
          history(),
          indentOnInput(),
          indentUnit.of('  '),
          bracketMatching(),
          closeBrackets(),
          highlightSelectionMatches(),
          javascriptLanguage,
          syntaxHighlighting(classHighlighter),
          keymap.of([
            { key: 'Mod-Enter', run: () => (now.current.run(), true) },
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...searchKeymap,
            ...historyKeymap,
            ...foldKeymap,
            indentWithTab,
          ]),
          EditorView.contentAttributes.of({ 'aria-label': 'Code', spellcheck: 'false', autocapitalize: 'off' }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.transactions.some((t) => t.isUserEvent('forma'))) now.current.change(u.state.doc.toString())
          }),
          lock.current.of([]),
        ],
      }),
    }))
    return () => editor.destroy()
  }, [])
  useEffect(() => {
    const editor = view.current!
    const old = editor.state.doc.toString()
    if (old === value) return
    // Replace only what differs, so that undo and the scroll position still make sense.
    let from = 0
    while (from < old.length && from < value.length && old[from] === value[from]) from++
    let to = old.length,
      end = value.length
    while (to > from && end > from && old[to - 1] === value[end - 1]) (to--, end--)
    editor.dispatch({ changes: { from, to, insert: value.slice(from, end) }, userEvent: 'forma' })
    if (locked) editor.scrollDOM.scrollTop = editor.scrollDOM.scrollHeight
  }, [value])
  useEffect(() => {
    view.current!.dispatch({ effects: lock.current.reconfigure(locked ? [EditorState.readOnly.of(true)] : []) })
  }, [locked])
  useEffect(() => {
    const editor = view.current!,
      { doc } = editor.state
    const marks = trouble
      .filter((t) => t.line && t.line <= doc.lines)
      .map((t) => {
        const line = doc.line(t.line!)
        return { from: Math.min(line.to, line.from + Math.max(0, (t.column || 1) - 1)), to: line.to, severity: 'error' as const, message: t.message }
      })
    editor.dispatch(setDiagnostics(editor.state, marks))
    if (marks.length) editor.dispatch({ effects: EditorView.scrollIntoView(marks[0].from, { y: 'center' }) })
  }, [trouble])
  return <div className="code-editor" ref={place} onKeyDown={(e) => e.key !== 'Escape' && e.stopPropagation()} />
}
