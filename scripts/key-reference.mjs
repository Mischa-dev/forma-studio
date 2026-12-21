// Run with node --import tsx scripts/key-reference.mjs
import { writeFileSync } from 'node:fs'
import { commands, layouts } from '../src/keymap.ts'
const lines = [
  '# Music key commands',
  '',
  'Open Project → Studio settings or press Mod + comma. Search by command, category or keys. Choose a preset, then click any binding to record a replacement. Escape cancels. Changes are local to this profile on this device. Each layout keeps its own changes. Use Export settings or Import settings in Playback & editing to move all layouts and playback defaults between devices. Playback & editing includes count-in, grid, keyboard velocity, octave, metronome, cycle, zoom and local checkpoints.',
  '',
  'Mod means Command on Mac and Control elsewhere. Ctrl means Control on Mac. On other platforms Ctrl maps to Mod and Mod+Ctrl maps to Mod+Alt. Go to loop start and end use Alt+Shift+comma and period outside macOS to keep cycle movement separate. Physical positions use a US keyboard. Some browsers and operating systems capture combinations such as Mod+T, Mod+R, Mod+N, F1, F5 and F11 before the app receives them. Rebind these for reliable use. Inputs keep normal editing keys. The typing piano takes priority on its note keys when enabled.',
  '',
  '## Scope',
  '',
  'The three presets share ' +
    commands.length +
    ' commands. ' +
    layouts
      .map((layout) => layout + ' binds ' + commands.filter((c) => c.defaults[layout]).length)
      .join(', ') +
    '. A dash means the action is available to assign. Presets adapt the desktop workflows to a single browser window. Some assignments are Forma shortcuts or approximate equivalents. FL uses Playlist priority for 5, 7, 8 and 9. Shift plus those digits mutes the corresponding channel. Logic T opens tool choices, then T selects, I splits, P draws and M mutes.',
  '',
  '### Focused Piano Roll',
  '',
  'Focus the grid to target notes. Copy, cut, paste at playhead, select, delete, duplicate, nudge, quantize and transpose target notes. In Logic, Mod+J glues. In FL, Mod+L applies Legato, Mod+G glues, Mod+U or Alt+U chops, Alt+S strums, Alt+F adds flams, Alt+X opens velocity shaping, Alt+Y flips time, Shift+D sets grid lengths, Alt+A arpeggiates, Mod+Up/Down shifts octaves and Shift+Enter toggles the lane. These scoped shortcuts take priority and are currently fixed. The note menu also has pitch flip and velocity scaling.',
  '',
  '### Drum pads',
  '',
  'On a drum track with typing on, pads take their keys before other commands. Pad grid · right hand uses 7890, UIOP, JKL; and M,./ in the same rows as the pads on screen. Pad grid · left hand uses 1234, QWER, ASDF and ZXCV. Logic Musical Typing plays General MIDI upward from the kick on A. Hold Shift to reach a command whose key a pad covers. Choose the layout from the keyboard button in Pads or in Studio settings.',
  '',
  '### Desktop command families still to cover',
  '',
  '1. Prioritize recording and arranging. Map punch in/out, collapsible track stacks, take and comp controls, groups, loop and ruler selection, automation point selection, and FL pattern and channel operations. Test with a real keyboard and multitrack session.',
  '2. Expand focused editing. Add remapping per editor, step sequencing, slide notes, detailed MIDI events, score entry, sampler zones, audio file edits, tempo detection and additional tools. Keep focused assignments portable across keyboard hardware.',
  '3. Extend mixer, routing and workspace commands. Cover send and bus selection, insert navigation, controller surfaces, live scenes, screensets, favorites, marker lists and numeric entry. Desktop plug-in windows, OS commands and proprietary scripting hosts require browser-specific alternatives.',
  '',
  'References checked against the [Logic Pro for Mac user guide](https://help.apple.com/pdf/logicpromac/en_US/logic-pro-mac-user-guide.pdf) (US key commands and tool menus) and [Image-Line shortcut manual](https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/basics_shortcuts.htm) (global, channels, Playlist, Piano Roll, mixer and browser). The following table records Forma assignments.',
  '',
]
for (const g of new Set(commands.map((c) => c.group))) {
  lines.push('## ' + g, '', '| Action | ' + layouts.join(' | ') + ' |', '|---|---|---|---|')
  for (const c of commands.filter((c) => c.group === g))
    lines.push('| ' + c.label + ' | ' + layouts.map((layout) => c.defaults[layout] || '—').join(' | ') + ' |')
  lines.push('')
}
writeFileSync('KEY-COMMANDS.md', lines.join('\n'))
