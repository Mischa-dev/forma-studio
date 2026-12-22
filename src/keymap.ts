// Modifier names are portable. Mod = Command on Apple keyboards, Ctrl elsewhere.
export const layouts = ['Forma', 'Logic Pro', 'FL Studio'] as const
export type Layout = (typeof layouts)[number]
type Row = readonly [string, string, string?, string?, string?]
const groups: Record<string, Row[]> = {
  Transport: [
    ['play', 'Play or pause', 'Space', 'Space', 'Space'],
    ['stop', 'Stop', '', 'Numpad0'],
    ['rewind', 'Go to beginning', 'Home', 'Enter', 'Home'],
    ['end', 'End of last region', 'End', 'Alt+Enter', 'End'],
    ['record', 'Record a take', 'R', 'R', 'R'],
    ['stepRecord', 'Step recording on or off'],
    ['playFrom', 'Play from selection', '', 'Shift+Space'],
    ['panic', 'Stop sound', '', '', 'Mod+H'],
    ['prevBar', 'Previous bar', '', ',', 'NumpadDivide'],
    ['nextBar', 'Next bar', '', '.', 'NumpadMultiply'],
    ['metro', 'Metronome', '', 'K', 'Mod+M'],
    ['count', 'Count-in', '', 'Shift+K', 'Mod+P'],
    ['loop', 'Toggle cycle', '', 'C'],
    ['cycle', 'Cycle selected regions', 'Mod+L', 'Mod+U', 'Mod+Enter'],
    ['startLoop', 'Go to loop start', '', 'Ctrl+Shift+,'],
    ['endLoop', 'Go to loop end', '', 'Ctrl+Shift+.'],
    ['marker', 'Add marker', 'M', "Alt+'", 'Alt+T'],
    ['prevMarker', 'Previous marker and cycle', '', 'Alt+,'],
    ['nextMarker', 'Next marker and cycle', '', 'Alt+.'],
    ['cycleBars', 'Round cycle to bars', '', 'U'],
    ['cycleNext', 'Move cycle forward', '', 'Mod+Shift+.'],
    ['cyclePrev', 'Move cycle backward', '', 'Mod+Shift+,'],
    ['markerCycle', 'Cycle current marker section', '', 'Ctrl+Alt+C'],
    ['goTo', 'Go to bar', '', '/'],
    ['tap', 'Tap tempo'],
    ['snap', 'Toggle snap', '', '', 'Backspace'],
    ...Array.from({ length: 9 }, (_, i): Row => [
      'mark' + (i + 1),
      'Go to marker ' + (i + 1),
      '',
      'Numpad' + (i + 1),
    ]),
  ],
  Project: [
    ['settings', 'Studio settings', 'Mod+,', 'Mod+,', 'Mod+,'],
    ['keys', 'Key commands', '', 'Alt+K'],
    ['find', 'Command palette', 'Mod+K', 'Mod+Shift+K', 'Mod+K'],
    ['notes', 'Project notes', 'Mod+Alt+M', 'Mod+Alt+M', 'Mod+Alt+M'],
    ['guide', 'Workspace guide', 'Shift+/', 'Shift+/', 'F1'],
    ['save', 'Save', 'Mod+S', 'Mod+S', 'Mod+S'],
    ['download', 'Download project', 'Mod+Shift+S', 'Mod+Shift+S', 'Mod+Shift+S'],
    ['new', 'New project', '', 'Mod+N'],
    ['open', 'Open project', 'Mod+O', 'Mod+O', 'Mod+O'],
    ['import', 'Import files', 'Mod+I', 'Mod+Shift+I', 'Mod+I'],
    ['version', 'Save a snapshot', '', '', 'Mod+N'],
    ['history', 'Version history'],
    ['project', 'Project settings', '', '', 'F11'],
    ['export', 'Export', 'Mod+E', 'Mod+B', 'Mod+R'],
    ['midiOut', 'Export MIDI', '', '', 'Mod+Shift+M'],
    ['undo', 'Undo', 'Mod+Z', 'Mod+Z', 'Mod+Z'],
    ['redo', 'Redo', 'Mod+Shift+Z', 'Mod+Shift+Z', 'Mod+Shift+Z'],
    ['undoStep', 'Step back in history', '', '', 'Mod+Alt+Z'],
  ],
  Workspace: [
    ['sounds', 'Sound browser', 'B', 'O', 'Alt+F8'],
    ['library', 'Instrument library', '', 'Y'],
    ['mixer', 'Mixer', '', 'X', 'F9'],
    ['piano', 'Piano roll', '', 'P', 'F7'],
    ['score', 'Score', '', 'N'],
    ['audio', 'Audio editor', '', 'W'],
    ['pads', 'Drum pads', 'Shift+D', '', 'F6'],
    ['instrument', 'Instrument controls', '', 'B'],
    ['effects', 'Effects rack', '', 'V', 'F8'],
    ['inspector', 'Track inspector', '', 'I'],
    ['midi', 'MIDI devices', '', '', 'F10'],
    ['automation', 'Show automation', '', 'A'],
    ['rides', 'Write automation', 'Alt+A', 'Alt+A'],
    ['grid', 'Live grid', '', 'Alt+L'],
    ['dock', 'Show or hide editor', '', 'E', 'Enter'],
    ['arrange', 'Focus arrangement', '', '', 'F5'],
    ['zoomIn', 'Zoom in', '', 'Mod+ArrowRight', 'PageUp'],
    ['zoomOut', 'Zoom out', '', 'Mod+ArrowLeft', 'PageDown'],
    ['zoomFit', 'Zoom to selection or fit all', '', 'Z', '5'],
    ['fitAll', 'Fit whole song', '', '', 'Shift+4'],
    ['assistant', 'Open assistant'],
    ['typing', 'Typing keyboard to piano', 'Mod+Shift+K', 'Mod+K', 'Mod+T'],
    ['octDown', 'Typing octave down', 'Z'],
    ['octUp', 'Typing octave up', 'X'],
  ],
  Tracks: [
    ['folder', 'Put tracks in a folder', '', 'Mod+Shift+D'],
    ['toggleFolder', 'Open or close folder'],
    ['groupTracks', 'Put tracks in a folder and mix together', '', 'Mod+Shift+G', 'Alt+G'],
    ['groupMembers', 'Select regions routed to this group', '', '', 'Alt+L'],
    ['sharedPlate', 'Send selection to new plate reverb'],
    ['sharedDelay', 'Send selection to new delay'],
    ['add', 'Add track', '', 'Mod+Alt+N'],
    ['newAudio', 'New audio track', '', 'Mod+Alt+A'],
    ['newSynth', 'New software instrument', '', 'Mod+Alt+S'],
    ['players', 'Add session players', '', 'Mod+Alt+U'],
    ['previous', 'Previous track', '', 'ArrowUp', 'ArrowUp'],
    ['next', 'Next track', '', 'ArrowDown', 'ArrowDown'],
    ['upTrack', 'Move track up', '', '', 'Alt+ArrowUp'],
    ['downTrack', 'Move track down', '', '', 'Alt+ArrowDown'],
    ['mute', 'Mute track', '', 'M'],
    ['solo', 'Solo track', '', 'S', 'S'],
    ['arm', 'Record-enable track', '', 'Ctrl+R'],
    ['clearMute', 'Unmute all tracks', '', 'Ctrl+Shift+M'],
    ['clearSolo', 'Clear all solos'],
    ['clone', 'Duplicate track and contents', '', 'Mod+Alt+Shift+D', 'Alt+C'],
    ['copyTrack', 'New track with duplicate settings', '', 'Mod+D'],
    ['rename', 'Rename track', '', 'Shift+Enter'],
    ['delTrack', 'Delete track', '', 'Mod+Backspace', 'Alt+Delete'],
    ['bounce', 'Bounce track in place', '', 'Mod+Ctrl+B'],
    ...Array.from({ length: 10 }, (_, i): Row => [
      'mute' + i,
      'Mute channel ' + (i + 1),
      '',
      '',
      (i === 4 || (i >= 6 && i <= 8) ? 'Shift+' : '') + String((i + 1) % 10),
    ]),
  ],
  Regions: [
    ['all', 'Select all regions', 'Mod+A', 'Mod+A', 'Mod+A'],
    ['lane', 'Select track regions', 'Mod+Shift+A', 'Mod+Shift+A', 'Shift+C'],
    ['none', 'Deselect all', '', 'Shift+D', 'Mod+D'],
    ['invert', 'Invert selection', '', 'Shift+I', 'Shift+I'],
    ['inside', 'Select inside loop', '', 'Shift+L'],
    ['following', 'Select all following', '', 'Shift+F'],
    ['overlap', 'Select overlapping regions', '', 'Shift+O'],
    ['muted', 'Select muted regions', '', 'Shift+M'],
    ['sameColor', 'Select same color', '', 'Shift+C'],
    ['firstClip', 'Select first region on track', '', 'Shift+Home'],
    ['lastClip', 'Select last region on track', '', 'Shift+End'],
    ['extendLeft', 'Toggle previous region', '', 'Shift+ArrowLeft'],
    ['extendRight', 'Toggle next region', '', 'Shift+ArrowRight'],
    ['laneFollowing', 'Select following on track', '', 'Ctrl+Shift+F'],
    ['regionLeft', 'Previous region', '', 'ArrowLeft'],
    ['regionRight', 'Next region', '', 'ArrowRight'],
    ['copy', 'Copy', 'Mod+C', 'Mod+C', 'Mod+C'],
    ['cut', 'Cut', 'Mod+X', 'Mod+X', 'Mod+X'],
    ['paste', 'Paste', 'Mod+V', 'Mod+V', 'Mod+V'],
    ['pasteOverlap', 'Paste with audio overlap'],
    ['del', 'Delete selection', 'Delete', 'Delete', 'Delete'],
    ['delBack', 'Delete with backspace', 'Backspace', 'Backspace'],
    ['duplicate', 'Duplicate regions', 'Mod+D', 'Mod+R', 'Mod+B'],
    ['loopClip', 'Loop region on or off', '', 'L'],
    ['split', 'Split at playhead', 'Mod+B', 'Mod+T'],
    ['splitCycle', 'Split at loop edges', '', 'Mod+Alt+T'],
    ['join', 'Join MIDI regions', 'Mod+J', 'Mod+J', 'Mod+G'],
    ['regionMute', 'Toggle region mute', 'Mod+M', 'Ctrl+M', 'Alt+M'],
    ['regionUnmute', 'Unmute regions', '', '', 'Alt+Shift+M'],
    ['reverse', 'Reverse selected audio', '', '', '9'],
    ['clip', 'Region settings', '', 'Shift+N', 'F2'],
    ['quantize', 'Quantize MIDI', 'Q', 'Q', 'Shift+Q'],
    ['half', 'Quantize halfway', 'Shift+Q', 'Shift+Q'],
    ['left', 'Nudge left', 'Alt+ArrowLeft', 'Alt+ArrowLeft', 'Shift+ArrowLeft'],
    ['right', 'Nudge right', 'Alt+ArrowRight', 'Alt+ArrowRight', 'Shift+ArrowRight'],
    ['shorter', 'Make shorter', 'Alt+Shift+ArrowLeft', 'Alt+Shift+ArrowLeft', 'Alt+Shift+ArrowLeft'],
    ['longer', 'Make longer', 'Alt+Shift+ArrowRight', 'Alt+Shift+ArrowRight', 'Alt+Shift+ArrowRight'],
    ['pitchUp', 'Transpose up', 'Alt+ArrowUp', 'Alt+ArrowUp', '8'],
    ['pitchDown', 'Transpose down', 'Alt+ArrowDown', 'Alt+ArrowDown', '7'],
    ['octaveUp', 'Transpose up an octave', 'Alt+Shift+ArrowUp', 'Alt+Shift+ArrowUp'],
    ['octaveDown', 'Transpose down an octave', 'Alt+Shift+ArrowDown', 'Alt+Shift+ArrowDown'],
    ['insert', 'Insert time', '', '', 'Mod+Insert'],
    ['remove', 'Remove time', '', '', 'Mod+Delete'],
    ['repeat', 'Repeat loop section'],
    ['lift', 'Clear loop section'],
  ],
  Tools: [
    ['toolMenu', 'Tool menu', '', 'T'],
    ['select', 'Select tool', '', '', 'E'],
    ['draw', 'Draw tool', '', '', 'P'],
    ['paint', 'Paint tool', '', '', 'B'],
    ['erase', 'Erase tool', '', '', 'D'],
    ['scissors', 'Split tool', '', '', 'C'],
    ['muteTool', 'Mute tool', '', '', 'T'],
    ['playTool', 'Playback tool', '', '', 'Y'],
  ],
}
export const commands = Object.entries(groups).flatMap(([group, rows]) =>
  rows.map(([id, label, forma = '', logic = '', fl = '']) => ({
    id,
    label,
    group,
    defaults: { Forma: forma, 'Logic Pro': logic, 'FL Studio': fl },
  })),
)
export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const drumLayouts = ['right', 'left', 'logic'] as const
export type DrumKeys = (typeof drumLayouts)[number]
export const drumLayoutNames: Record<DrumKeys, string> = {
  right: 'Pad grid · right hand',
  left: 'Pad grid · left hand',
  logic: 'Logic Musical Typing',
}
export type Preferences = {
  drumKeys: DrumKeys
  layout: Layout
  custom: Partial<Record<Layout, Record<string, string>>>
  typing: boolean
  count: number
  snap: number
  metro: boolean
  cycle: boolean
  velocity: number
  octave: number
  zoom: number
  checkpoint: number
}
export const defaults: Preferences = {
  drumKeys: 'right',
  layout: 'Forma',
  custom: {},
  typing: true,
  count: 0,
  snap: 1,
  metro: false,
  cycle: true,
  velocity: 0.82,
  octave: 4,
  zoom: 1,
  checkpoint: 10,
}
export function readPrefs(key: string): Preferences {
  try {
    const p = JSON.parse(localStorage.getItem(key) || '{}')
    if (!layouts.includes(p.layout)) return defaults
    const n = { ...defaults, layout: p.layout } as Preferences
    n.drumKeys = drumLayouts.includes(p.drumKeys) ? p.drumKeys : p.layout === 'Logic Pro' ? 'logic' : 'right'
    for (const k of ['typing', 'cycle', 'metro'] as const) if (typeof p[k] === 'boolean') n[k] = p[k]
    for (const k of ['snap', 'count', 'velocity', 'octave', 'zoom', 'checkpoint'] as const)
      if (Number.isFinite(p[k]) && p[k] >= 0 && p[k] <= 60) n[k] = p[k]
    if (n.velocity > 1 || n.velocity < 0.01) n.velocity = defaults.velocity
    if (n.snap < 0.01 || n.snap > 4) n.snap = 1
    if (n.zoom < 1 || n.zoom > 6) n.zoom = 1
    if (n.octave < 1 || n.octave > 6) n.octave = 4
    n.custom = {}
    for (const l of layouts) {
      const custom: Record<string, string> = Object.fromEntries(
        commands.flatMap((c) =>
          typeof p.custom?.[l]?.[c.id] === 'string' ? [[c.id, p.custom[l][c.id]]] : [],
        ),
      )
      // A preset can gain a shortcut on a key that was chosen for something
      // else before. The person's own choice keeps the key.
      const chosen = new Set(Object.values(custom).filter(Boolean))
      for (const c of commands)
        if (custom[c.id] === undefined && chosen.has(c.defaults[l])) custom[c.id] = ''
      n.custom[l] = custom
    }
    return n
  } catch {
    return defaults
  }
}
export function assigned(p: Preferences, id: string) {
  const c = commands.find((c) => c.id === id)
  let key = p.custom[p.layout]?.[id] ?? c?.defaults[p.layout] ?? ''
  if (!isMac && /^Ctrl\+Shift\+[,.]$/.test(key)) return key.replace('Ctrl+', 'Alt+')
  // Command-R already repeats regions, and both are Control here.
  if (!isMac && key === 'Ctrl+R') return 'Alt+R'
  if (!isMac) key = key.replace('Mod+Ctrl+', 'Mod+Alt+').replace('Ctrl+', 'Mod+')
  return key
}
/** Everything that goes with a layout. Logic and FL Studio play notes from the
 * computer keyboard only while their own typing command is on. */
export const withLayout = (p: Preferences, layout: Layout): Preferences => ({
  ...p,
  layout,
  typing: layout === 'Forma',
  drumKeys: layout === 'Logic Pro' ? 'logic' : 'right',
})
export function displayKey(key: string) {
  return key
    .replace('Mod+', isMac ? '⌘ + ' : 'Ctrl + ')
    .replace('Alt+', isMac ? '⌥ + ' : 'Alt + ')
    .replace('Shift+', 'Shift + ')
    .replace('ArrowLeft', '←')
    .replace('ArrowRight', '→')
    .replace('ArrowUp', '↑')
    .replace('ArrowDown', '↓')
}
export function chord(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>,
) {
  if (
    ['Meta', 'Control', 'Alt', 'Shift', 'Dead', 'Process', 'Unidentified', 'CapsLock'].includes(e.key) &&
    !/^Key[A-Z]$/.test(e.code)
  )
    return ''
  const physical: Record<string, string> = {
    Comma: ',',
    Period: '.',
    Slash: '/',
    Quote: "'",
    Semicolon: ';',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Minus: '-',
    Equal: '=',
    Backquote: '`',
    Space: 'Space',
  }
  const key = e.code?.startsWith('Numpad')
    ? e.code
    : (physical[e.code] ??
      (/^(Key[A-Z]|Digit[0-9])$/.test(e.code)
        ? e.code.at(-1)!
        : e.key.length === 1
          ? e.key.toUpperCase()
          : e.key))
  return [
    (e.metaKey || (!isMac && e.ctrlKey)) && 'Mod',
    isMac && e.ctrlKey && 'Ctrl',
    e.altKey && 'Alt',
    e.shiftKey && 'Shift',
    key,
  ]
    .filter(Boolean)
    .join('+')
}
export function keyIndex(p: Preferences) {
  const byKey = new Map<string, string>()
  for (const c of commands) {
    const key = assigned(p, c.id)
    if (key) byKey.set(key, c.id)
  }
  return byKey
}
export function bindKey(p: Preferences, id: string, key: string) {
  const conflict = key && keyIndex(p).get(key)
  return {
    ...p,
    custom: {
      ...p.custom,
      [p.layout]: { ...p.custom[p.layout], ...(conflict ? { [conflict]: '' } : {}), [id]: key },
    },
  }
}
export const noteKeys = 'awsedftgyhujkolp;'
// The two grids sit on the keyboard exactly as the pads sit on screen, top row
// first. The right-hand grid leaves R, B, Q and the edit keys free. Logic plays
// General MIDI upward from the kick on A, as Musical Typing does at C1.
const padGrid = [49, 51, 53, 56, 41, 43, 45, 48, 37, 39, 40, 44, 36, 38, 42, 46]
const drumMaps: Record<DrumKeys, Map<string, number>> = {
  right: new Map([...'7890uiopjkl;m,./'].map((key, i) => [key, padGrid[i]])),
  left: new Map([...'1234qwerasdfzxcv'].map((key, i) => [key, padGrid[i]])),
  logic: new Map([...noteKeys].map((key, i) => [key, 36 + i])),
}
export const drumPitch = (layout: DrumKeys, key: string) => drumMaps[layout].get(key.toLowerCase())
export function drumKey(layout: DrumKeys, pitch: number) {
  for (const [key, p] of drumMaps[layout]) if (p === pitch) return key.toUpperCase()
}
export const reserved = (key: string) =>
  /^(Mod\+(?:[TLWRN]|[0-9]|Shift\+[NTRW])|Alt\+F4|F(?:1|5|11|12))$/.test(key)

export function profile(data: unknown): Preferences {
  const invalid = () => {
    throw Error('Choose a Forma settings JSON file with valid, unique shortcuts.')
  }
  if (!data || typeof data !== 'object') return invalid()
  const p = data as Preferences
  if (
    !layouts.includes(p.layout) ||
    !p.custom ||
    typeof p.custom !== 'object' ||
    ['typing', 'cycle', 'metro'].some((k) => typeof data[k as keyof typeof data] !== 'boolean') ||
    (p.drumKeys !== undefined && !drumLayouts.includes(p.drumKeys))
  )
    return invalid()
  if (
    ![0, 1, 2].includes(p.count) ||
    ![4, 2, 1, 0.5, 0.25, 0.125, 0.01].includes(p.snap) ||
    ![1, 1.5, 2, 3, 4, 6].includes(p.zoom) ||
    ![1, 2, 3, 4, 5, 6].includes(p.octave) ||
    ![0.35, 0.5, 0.65, 0.82, 1].includes(p.velocity) ||
    ![0, 5, 10, 15, 30, 60].includes(p.checkpoint)
  )
    return invalid()
  const result: Preferences = {
    drumKeys: p.drumKeys ?? (p.layout === 'Logic Pro' ? 'logic' : 'right'),
    layout: p.layout,
    custom: {},
    typing: p.typing,
    cycle: p.cycle,
    metro: p.metro,
    snap: p.snap,
    octave: p.octave,
    velocity: p.velocity,
    count: p.count,
    zoom: p.zoom,
    checkpoint: p.checkpoint,
  }
  for (const layout of layouts) {
    const custom: Record<string, string> = {}
    for (const c of commands) {
      const key = p.custom[layout]?.[c.id]
      if (key === undefined) continue
      if (
        typeof key !== 'string' ||
        key.length > 56 ||
        (key && !/^(Mod\+)?(Ctrl\+)?(Alt\+)?(Shift\+)?([A-Za-z0-9]+|[\x21-\x7E])$/.test(key))
      )
        return invalid()
      custom[c.id] = key
    }
    result.custom[layout] = custom
    const test = { ...result, layout }
    if (keyIndex(test).size !== commands.filter((c) => assigned(test, c.id)).length) return invalid()
  }
  return result
}
