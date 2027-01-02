// What a control does, in plain words. Keys are the labels the controls already
// carry, and `command` finds the shortcut in the layout the person has chosen.
export type Hint = { title: string; text?: string; command?: string }
const known: Record<string, Omit<Hint, 'title'>> = {
  'Return to start': { text: 'Jump back to the beginning.', command: 'rewind' },
  'Stop and rewind': { text: 'Stop and go back to the beginning.', command: 'stop' },
  Play: { command: 'play' },
  Pause: { command: 'play' },
  Record: { text: 'Record your voice, an instrument or notes. Starts at once on an armed track. Right-click for settings.', command: 'record' },
  'Loop playback': { text: 'Repeat the part marked at the top of the ruler.', command: 'loop' },
  Metronome: { text: 'Play a click to keep time with.', command: 'metro' },
  Tempo: { text: 'How fast the song plays, in beats per minute.' },
  'Time signature': { text: 'How many beats are in each bar.' },
  'Song key': { text: 'The notes and chords the song is built on.' },
  'Find a command': { text: 'Search for anything Forma can do.', command: 'find' },
  'Report a problem': { text: 'Send what went wrong, with your voice or the sound.' },
  Share: { text: 'Work on this song with someone else, live.' },
  Export: { text: 'Save the finished song as a sound file.', command: 'export' },
  'Sound library': { text: 'Loops, samples and instruments to add.', command: 'sounds' },
  'Show assistant': { text: 'Ask for a change in your own words.', command: 'assistant' },
  'Server projects': { text: 'Songs saved on your Forma server.' },
  Undo: { command: 'undo' },
  Redo: { command: 'redo' },
  Tool: { text: 'Choose what clicking in the song does. Escape goes back to Select.', command: 'toolMenu' },
  Automation: {
    text: 'Draw changes over time, such as a volume fade.',
    command: 'automation',
  },
  'Arrange regions': { text: 'Copy, split, loop and move parts of the song.' },
  'Step recording': {
    text: 'Add notes one at a time, without keeping time. Each one moves the playhead on.',
    command: 'stepRecord',
  },
  'Show other tracks': { text: 'See what other tracks play here, faintly, behind these notes.' },
  'Open folder': { text: 'Show the tracks inside.', command: 'toggleFolder' },
  'Close folder': { text: 'Hide the tracks inside. They keep playing.', command: 'toggleFolder' },
  'Add marker': { text: 'Name a place in the song, such as Chorus.', command: 'marker' },
  'Snap to grid': {
    text: 'Clips line up with this note length when you drag them. Zoomed far in, they line up with the finer lines.',
  },
  'Zoom in': {
    text: 'All the way in to single waves. You can also pinch, or hold Alt and scroll.',
    command: 'zoomIn',
  },
  'Zoom out': { text: 'You can also pinch, or hold Alt and scroll.', command: 'zoomOut' },
  'Add track': { text: 'Add an instrument, drums or a recording.', command: 'add' },
  'More track tools': { text: 'Live grid, session players, humming a tune and importing.' },
  'Plugin on this computer': { text: 'Play a VST or Audio Unit instrument you own.' },
  Instrument: { text: 'Change the sound of this track.', command: 'instrument' },
  Pads: { text: 'Play and shape the drum kit.', command: 'pads' },
  Sampler: { text: 'Play a recording as an instrument.' },
  Player: { text: 'Tell the session player how to play this part.' },
  'Piano Roll': { text: 'Write and move notes on a grid.', command: 'piano' },
  Audio: { text: 'Trim, fade and repair this recording.', command: 'audio' },
  Pitch: { text: 'Tune a voice or melody, note by note.' },
  Takes: { text: 'Combine the best moments of several recordings.' },
  'Split into parts': { text: 'Pull the vocals, drums, bass and the rest onto their own tracks.' },
  'Find chords': { text: 'Listen to this recording and write its chords above the tracks.' },
  'Turn into notes': { text: 'Write down the tune someone hums, sings or whistles here.' },
  Mixer: { text: 'Balance how loud every track is.', command: 'mixer' },
  Effects: { text: 'Add reverb, delay, distortion and more.', command: 'effects' },
  'More editors': { text: 'The rest of the editors for this track.' },
  'Connect MIDI': { text: 'Play Forma with a music keyboard.', command: 'midi' },
  'Expand editor': { text: 'Give the editor more room, or put it back.' },
  'Open editor': { command: 'dock' },
  'Collapse editor': { text: 'Hide the editor to see more of the song.', command: 'dock' },
  Quantize: { text: 'Move notes onto the beat.', command: 'quantize' },
  'Choose instrument': { text: 'Swap this sound for another one.' },
}
const patterns: [RegExp, Omit<Hint, 'title'>][] = [
  [/ folder options$/, { text: 'Rename the folder, mix its tracks together or take it away.' }],
  [/^Mute /, { text: 'Silence this track. Drag across tracks to mute several.', command: 'mute' }],
  [
    /^Solo /,
    { text: 'Hear only this track. Alt-click to solo it alone or to clear every solo.', command: 'solo' },
  ],
  [/^Arm /, { text: 'Choose this track to record on. Then the record button starts right away.', command: 'arm' }],
  [/^Audio FX/, { text: 'Effects, EQ and sends for this track.' }],
  [/ options$/, { text: 'Rename, move, copy or delete this track.' }],
]
/** Labels can end in a fixed shortcut, such as “Play (Space)”. The chosen layout may differ. */
export function hintFor(label: string): Hint {
  const title = label.replace(/ \([^)]*\)$/, '')
  return { title, ...(known[title] ?? patterns.find(([p]) => p.test(title))?.[1]) }
}
