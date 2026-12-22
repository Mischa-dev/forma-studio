/** Take code out of the fence an AI usually puts around it. */
export function unfence(text: string) {
  const blocks = [...text.matchAll(/^```[\w-]*[ \t]*\n([\s\S]*?)^```[ \t]*$/gm)].map((m) => m[1])
  return blocks.length ? blocks.sort((a, b) => b.length - a.length)[0] : text
}

/** Replace pieces of code. Nothing is guessed: a piece that isn't there, or is there twice, is an error. */
export function editCode(code: string, edits: { old: string; new: string }[]) {
  for (const [i, e] of edits.entries()) {
    const which = 'Edit ' + (i + 1)
    if (typeof e?.old !== 'string' || typeof e?.new !== 'string' || !e.old)
      throw Error(which + ' needs old and new text. Nothing was changed.')
    const at = code.indexOf(e.old)
    if (at < 0) throw Error(which + ': the old text isn’t in the code. Nothing was changed. Read the code again.')
    if (code.indexOf(e.old, at + 1) >= 0)
      throw Error(which + ': the old text appears more than once. Nothing was changed. Include more of the lines around it.')
    code = code.slice(0, at) + e.new + code.slice(at + e.old.length)
  }
  return code
}
