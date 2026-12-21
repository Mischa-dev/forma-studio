import type { Player, Role } from './model'

type Common = {
  name: string
  info: string
  sound: number | string[] // GM program, or drum kits in order of preference
  grooves: [string, string, string, string]
  triplet?: boolean // swing the eighths, as in jazz
  set?: Partial<Player> // where the controls start
}
export type DrumStyle = Common & {
  kick: string[]
  snare: string[]
  ghost?: string
  time: string[] // hats or ride
  open?: string[]
  pedal?: string
  voice?: 'snare' | 'rim' | 'clap' | 'brush'
  ride?: boolean // move to the ride when it gets loud
  fill?: 'toms' | 'snare' | 'roll' | 'brush'
  rolls?: boolean
  perc?: string[] // a rim or cowbell line
}
/** Notes are step:degree:length:level. Lengths are sixteenths. */
export type BassStyle = Common & {
  lines: string[]
  lock?: number
  low?: boolean
  short?: number
}
export type KeysStyle = Common & {
  play: 'hit' | 'hold' | 'arp' | 'broken'
  right: string[]
  left: string[]
  gate: number
  rootless?: boolean
}
export type GuitarStyle = Common & {
  play: 'strum' | 'pick' | 'scratch' | 'power' | 'swell'
  lines: string[]
  shape: 'open' | 'mid' | 'top' | 'power'
  gate?: number
  bass?: string
  sixteenths?: boolean
}

const back = '....1.......1...'
const half = '........1.......'
const four = '1...1...1...1...'

const drums: Record<string, DrumStyle> = {
  pop: {
    name: 'Pop',
    info: 'Clean and steady',
    sound: ['Big Studio', 'Fluid Standard'],
    grooves: ['Classic', 'Four on the floor', 'Syncopated', 'Half-time'],
    kick: [
      '1.....6.1.5.....|1.....6.1.1...7.',
      four,
      '1..4..1...1..6..|1..4..1...1.....',
      '1.....4....6....|1..5..1.......7.',
    ],
    snare: [back, back, back, half],
    ghost: '.......6.8.....7',
    time: ['1727172717271727', '1727172717271727', '1727172717271727', '1323132313231323'],
    open: ['..............6.', '..5...5...5...5.', '......6.......7.', '..............7.'],
    ride: true,
  },
  rock: {
    name: 'Rock',
    info: 'Big kick, big fills',
    sound: ['Big Studio', 'Fluid Power'],
    grooves: ['Straight', 'Driving', 'Push', 'Half-time'],
    kick: [
      '1.......1.3.....|1.....5.1.3.....',
      '1.1.....1.1..6..|1.1...5.1.1.....',
      '1.....1...1.....|1..6..1...1...5.',
      '1..5......1.....|1.....4...1..7..',
    ],
    snare: [back, back, back, half],
    ghost: '.......7.9......',
    time: ['1.1.1.1.1.1.1.1.', '1.1.1.1.1.1.1.1.', '1.1.1.1.1.1.1.1.', '1...1...1...1...'],
    open: ['..............6.', '......8.......5.', '..............6.', '................'],
    ride: true,
    set: { energy: 0.7, human: 0.45 },
  },
  indie: {
    name: 'Indie',
    info: 'Driving and a little loose',
    sound: ['Indie Garage', 'Fluid Room'],
    grooves: ['Motorik', 'Dance', 'Tom groove', 'Laid back'],
    kick: [
      '1.1...1.1.1...1.',
      four,
      '1.....1...1.....|1.....1...1...5.',
      '1......4..1.....|1..5......1.....',
    ],
    snare: [back, back, '....1.......1.6.', back],
    ghost: '.......7........',
    time: ['1.1.1.1.1.1.1.1.', '1.4.1.4.1.4.1.4.', '................', '1.3.1.3.1.3.1.3.'],
    open: ['................', '..1...1...1...1.', '................', '..............6.'],
    perc: ['', '', 'floor:1.1.1.1.1.1.1.1.', ''],
    ride: true,
    set: { human: 0.6 },
  },
  ballad: {
    name: 'Ballad',
    info: 'Slow, warm and patient',
    sound: ['Big Studio', 'Fluid Room'],
    grooves: ['Side stick', 'Open snare', 'Heartbeat', 'Half-time'],
    kick: ['1.........4.....|1......5..4.....', '1.......1.5.....', '1.1.......4.....', '1.........5.....'],
    snare: [back, back, back, half],
    time: ['1.1.1.1.1.1.1.1.', '1.2.1.2.1.2.1.2.', '1...1...1...1...', '1.3.1.3.1.3.1.3.'],
    voice: 'rim',
    ride: true,
    set: { energy: 0.38, busy: 0.3, fills: 0.3, feel: -0.3 },
  },
  folk: {
    name: 'Folk',
    info: 'Brushes and train beats',
    sound: ['Soft Brushes', 'Fluid Brush'],
    grooves: ['Train beat', 'Two-step', 'Stomp', 'Whisper'],
    kick: ['1.......1.......', '1.......1.....6.', '1...1...1...1...', '1...............'],
    snare: ['..1...1...1...1.', back, back, '....1.......1...'],
    ghost: '1212121212121212',
    time: ['................', '1.3.1.3.1.3.1.3.', '..3...3...3...3.', '1...1...1...1...'],
    pedal: '....1.......1...',
    voice: 'brush',
    fill: 'brush',
    set: { energy: 0.42, fills: 0.3 },
  },
  funk: {
    name: 'Funk',
    info: 'Tight, with ghost notes',
    sound: ['Big Studio', 'Fluid Standard'],
    grooves: ['Pocket', 'On the one', 'Linear', 'Shuffle'],
    kick: [
      '1.1....5..1..5..|1.1....5..1....6',
      '1..1..5...1..1..',
      '1..1...5..1.....|1.....1...1..1..',
      '1......1..1.....',
    ],
    snare: [back, back, '....1.......1...|....1....1..1...', back],
    ghost: '...6.3.3.3.6...4',
    time: ['1212121212121212', '1.1.1.1.1.1.1.1.', '1.11.11.1.11.11.', '1.121.121.121.12'],
    open: ['......5.........', '..............3.', '..............4.', '................'],
    set: { busy: 0.62, human: 0.4 },
  },
  soul: {
    name: 'R&B',
    info: 'Behind the beat',
    sound: ['Dusty Tape', 'Fluid Standard'],
    grooves: ['Neo soul', 'Slow jam', 'Bounce', 'Half-time'],
    kick: [
      '1......1..1....6|1..5...1..1.....',
      '1.........1.....|1.....5...1..5..',
      '1..1..1...1.....|1..1......1..1..',
      '1......4..5.....',
    ],
    snare: [back, back, back, half],
    ghost: '.......5.5.....6',
    time: ['1.2.1.2.1.2.1.25', '1.1.1.1.1.1.1.1.', '1212121212121212', '1.2.1.2.1.2.1.2.'],
    open: ['..............6.', '................', '..........5.....', '................'],
    voice: 'rim',
    set: { energy: 0.45, swing: 0.35, feel: -0.55, human: 0.65 },
  },
  hiphop: {
    name: 'Lo-fi hip hop',
    info: 'Dusty and swung',
    sound: ['Dusty Tape', 'Fluid Jazz'],
    grooves: ['Boom bap', 'Head nod', 'Late kick', 'Sparse'],
    kick: [
      '1......3..1.....|1..5...1..1.....',
      '1.1.....1.1.....|1.......1.1..5..',
      '1......1...1....|1......1..1...6.',
      '1.........1.....',
    ],
    snare: [back, back, back, back],
    ghost: '.......7.....7..',
    time: ['1.1.1.1.1.1.1.16', '1.1.1.1.1.1.1.1.', '1.1.1.161.1.1.1.', '1...1...1...1...'],
    open: ['..............7.', '......6.........', '................', '................'],
    fill: 'snare',
    set: { energy: 0.45, swing: 0.5, feel: -0.5, fills: 0.25, human: 0.6 },
  },
  trap: {
    name: 'Trap',
    info: 'Half-time with hat rolls',
    sound: ['Trap Night', 'Fluid TR-808'],
    grooves: ['Classic', 'Bounce', 'Drill', 'Slow'],
    kick: [
      '1.....1...4..1..|1.....1....5....',
      '1..1......1..5..|1..1..1...1.....',
      '1..4..1....1....|1.....1..1....5.',
      '1.........1.....',
    ],
    snare: [half, half, '......1.......1.|......1....1....', half],
    time: ['1.1.1.1.1.1.1.1.', '1141114111411141', '1..1..1.1..1..1.', '1.1.1.1.1.1.1.1.'],
    open: ['......6.........', '..............5.', '................', '................'],
    voice: 'clap',
    fill: 'roll',
    rolls: true,
    set: { human: 0.08, fills: 0.35, energy: 0.65 },
  },
  house: {
    name: 'House',
    info: 'Four on the floor',
    sound: ['Club 909', 'Fluid Electronic'],
    grooves: ['Classic', 'Garage', 'Deep', 'Peak'],
    kick: [four, '1.....1...5.....|1..5..1...1.....', four, '1...1...1...1.6.'],
    snare: [back, back, '....3.......3...', back],
    time: ['4.4.4.4.4.4.4.4.', '1212121212121212', '3231323132313231', '1111111111111111'],
    open: ['..1...1...1...1.', '..1...1...1...1.', '..1...1...1...1.', '..1...1...1...1.'],
    perc: ['', 'rim:...4..4....4..4.', 'rim:...3..3...3...3.', ''],
    voice: 'clap',
    fill: 'roll',
    set: { human: 0.1, energy: 0.66 },
  },
  disco: {
    name: 'Disco',
    info: 'Open hats and movement',
    sound: ['Big Studio', 'Fluid Standard'],
    grooves: ['Classic', 'Sixteenths', 'Cowbell', 'Breakdown'],
    kick: [four, four, four, '1.......1.......'],
    snare: [back, back, back, back],
    ghost: '.......7.7.....7',
    time: ['1...1...1...1...', '12.212.212.212.2', '1.2.1.2.1.2.1.2.', '1.1.1.1.1.1.1.1.'],
    open: ['..1...1...1...1.', '..1...1...1...1.', '..3...3...3...3.', '................'],
    perc: ['', '', 'bell:1..1..1...1.1...', ''],
    set: { human: 0.3, energy: 0.62 },
  },
  jazz: {
    name: 'Jazz',
    info: 'Swinging ride and brushes',
    sound: ['Jazz Club', 'Fluid Jazz'],
    grooves: ['Swing', 'Two feel', 'Brushes', 'Up'],
    triplet: true,
    kick: ['3...3...3...3...', '1.......1.......', '4...............', '..............5.|......5.........'],
    snare: [
      '......6.........|..6.......5...7.',
      '..............6.',
      back,
      '......4.......6.|..5.......4.....',
    ],
    ghost: '..7.....8.6...7.',
    time: ['1...1.1.1...1.1.', '1.......1...1.1.', '1...1.1.1...1.1.', '1...1.1.1.1.1.1.'],
    pedal: '....1.......1...',
    voice: 'brush',
    ride: true,
    fill: 'snare',
    set: { swing: 0.9, energy: 0.42, human: 0.6, fills: 0.4 },
  },
  bossa: {
    name: 'Bossa',
    info: 'Rim clave and soft hats',
    sound: ['Jazz Club', 'Fluid Room'],
    grooves: ['Bossa nova', 'Samba', 'Partido', 'Bolero'],
    kick: ['1.....11......1.', '1..11..11..11..1', '1.....1...1.....', '1.......1.....4.'],
    snare: ['1.....1.....1...|....1.....1.....', '1..1..1...1..1..', '1..1...1..1.1...', '....1.1.....1...'],
    time: ['1.1.1.1.1.1.1.1.', '1212121212121212', '1.1.1.1.1.1.1.1.', '1.2.1.2.1.2.1.2.'],
    pedal: '....5.......5...',
    voice: 'rim',
    fill: 'snare',
    set: { energy: 0.36, fills: 0.2, human: 0.4 },
  },
  reggae: {
    name: 'Reggae',
    info: 'One drop',
    sound: ['Indie Garage', 'Fluid Room'],
    grooves: ['One drop', 'Rockers', 'Steppers', 'Dub'],
    kick: [half, '1.......1.......', four, '........1.....6.'],
    snare: [half, half, half, half],
    time: ['1.1.1.1.1.1.1.1.', '1.1.1.1.1.1.1.1.', '1.1.1.1.1.1.1.1.', '..1...1...1...1.'],
    open: ['......6.........', '..............6.', '................', '..............4.'],
    voice: 'rim',
    set: { swing: 0.45, energy: 0.45, feel: -0.25 },
  },
}

const bass: Record<string, BassStyle> = {
  simple: {
    name: 'Simple',
    info: 'Holds down the roots',
    sound: 33,
    grooves: ['Long notes', 'On the beat', 'Push', 'Root and fifth'],
    lines: [
      '0:R:15:1 8:R:8:4 14:A:2:7',
      '0:R:7:1 8:R:6:1 14:A:2:6 4:R:3:7',
      '0:R:5:1 6:R:9:2 14:5:2:7',
      '0:R:7:1 8:5:6:1 14:A:2:6',
    ],
    set: { busy: 0.3 },
  },
  pocket: {
    name: 'Pocket',
    info: 'Glued to the kick drum',
    sound: 33,
    grooves: ['Kick lock', 'Melodic', 'Pushy', 'Octaves'],
    lines: [
      '0:R:5:1 6:R:2:5 8:R:5:2 14:A:2:6',
      '0:R:5:1 6:5:2:4 8:8:3:4 11:5:2:6 14:A:2:3',
      '0:R:3:1 3:R:3:3 6:R:4:2 10:R:4:3 14:B:2:6',
      '0:R:5:1 6:8:2:3 8:R:4:2 13:8:1:7 14:A:2:5',
    ],
    lock: 1,
  },
  drive: {
    name: 'Driving eighths',
    info: 'Rock with a pick',
    sound: 34,
    grooves: ['Eighths', 'Quarters', 'Gallop', 'Walk-up'],
    lines: [
      '0:R:2:1 2:R:2:1 4:R:2:1 6:R:2:1 8:R:2:1 10:R:2:1 12:R:2:1 14:R:2:1 15:A:1:8',
      '0:R:4:1 4:R:4:1 8:R:4:1 12:R:3:1 14:A:2:5',
      '0:R:2:1 2:R:1:1 3:R:1:3 4:R:2:1 6:R:1:1 7:R:1:3 8:R:2:1 10:R:1:1 11:R:1:3 12:R:2:1 14:R:1:1 15:A:1:5',
      '0:R:2:1 2:R:2:1 4:R:2:1 6:R:2:1 8:R:2:1 10:3:2:3 12:5:2:3 14:A:2:3',
    ],
    set: { energy: 0.7 },
  },
  funk: {
    name: 'Funk',
    info: 'Ghost notes and octave pops',
    sound: 36,
    grooves: ['On the one', 'Chatter', 'Sparse', 'Climb'],
    lines: [
      '0:R:3:1 3:x:1:4 4:8:1:3 6:7:2:4 7:8:1:7 10:R:2:1 11:x:1:5 12:8:1:4 13:R:1:5 14:A:2:4',
      '0:R:2:1 2:x:1:3 3:R:1:2 5:x:1:5 6:8:1:1 8:R:2:2 9:x:1:6 10:5:1:3 11:7:1:4 12:8:2:2 14:x:1:5 15:A:1:4',
      '0:R:2:1 3:R:1:2 7:8:1:4 10:R:3:1 14:7:1:5 15:A:1:7',
      '0:R:2:1 2:x:1:5 3:3:1:3 4:4:2:2 6:5:2:2 8:7:2:3 10:8:3:1 13:x:1:5 14:5:2:4',
    ],
    lock: 0.4,
    short: 0.7,
    set: { busy: 0.65, energy: 0.65 },
  },
  motown: {
    name: 'Motown',
    info: 'Melodic and always moving',
    sound: 33,
    grooves: ['Classic', 'Bouncy', 'Climbing', 'Chromatic'],
    lines: [
      '0:R:4:1 4:R:1:4 6:3:2:2 8:5:3:1 11:6:1:5 12:5:2:3 14:A:2:2',
      '0:R:3:1 3:R:1:3 4:5:2:2 6:8:2:2 8:R:3:1 11:R:1:5 12:6:2:3 14:5:2:2',
      '0:R:4:1 4:3:2:2 6:4:2:4 8:5:4:1 12:6:2:3 14:A:2:2',
      '0:R:3:1 3:R:1:4 6:5:2:3 8:R:2:1 10:3:1:3 11:4:1:4 12:5:2:2 14:B:1:4 15:A:1:3',
    ],
    lock: 0.2,
  },
  octaves: {
    name: 'Disco octaves',
    info: 'Bouncing low and high',
    sound: 33,
    grooves: ['Classic', 'Gallop', 'Syncopated', 'With fifths'],
    lines: [
      '0:R:2:1 2:8:2:1 4:R:2:1 6:8:2:1 8:R:2:1 10:8:2:1 12:R:2:1 14:8:2:1',
      '0:R:2:1 2:R:1:2 3:8:1:1 4:R:2:1 6:R:1:2 7:8:1:1 8:R:2:1 10:R:1:2 11:8:1:1 12:R:2:1 14:R:1:2 15:8:1:1',
      '0:R:2:1 3:8:1:1 6:8:2:1 8:R:2:1 11:8:1:2 12:7:1:4 14:8:2:1',
      '0:R:2:1 2:8:2:1 4:5:2:3 6:8:2:1 8:R:2:1 10:8:2:1 12:5:2:3 14:A:2:3',
    ],
    short: 0.7,
    set: { energy: 0.62 },
  },
  soul: {
    name: 'R&B',
    info: 'Deep, late and smooth',
    sound: 35,
    grooves: ['Neo soul', 'Slow jam', 'Melodic', 'Bounce'],
    lines: [
      '0:R:6:1 7:R:1:4 8:8:1:6 10:R:4:2 14:7:1:5 15:A:1:3',
      '0:R:9:1 10:5:4:3 14:A:2:4',
      '0:R:5:1 6:5:1:4 7:7:2:3 10:8:3:2 13:7:1:5 14:5:2:4',
      '0:R:3:1 3:R:2:2 7:8:1:4 10:R:3:2 13:x:1:6 14:A:2:3',
    ],
    lock: 0.7,
    set: { feel: -0.55, energy: 0.5, human: 0.55 },
  },
  sub: {
    name: '808 sub',
    info: 'Long, low and heavy',
    sound: 38,
    grooves: ['Kick lock', 'Drones', 'Bounce', 'Jumps'],
    lines: ['0:R:10:1 10:R:6:4', '0:R:16:1', '0:R:3:1 3:R:7:2 10:R:6:2', '0:R:6:1 6:8:2:4 10:R:4:2 14:5:2:5'],
    lock: 1,
    low: true,
    set: { human: 0.08, energy: 0.7 },
  },
  house: {
    name: 'House',
    info: 'Bounces between the kicks',
    sound: 38,
    grooves: ['Offbeat', 'Rolling', 'Deep', 'Jacking'],
    lines: [
      '2:R:2:1 6:R:2:1 10:R:2:1 14:R:2:1 15:8:1:6',
      '2:R:1:1 3:R:1:1 6:R:1:1 7:8:1:2 10:R:1:1 11:R:1:1 14:R:1:1 15:8:1:2',
      '0:R:3:1 3:R:2:2 6:7:2:3 10:R:3:1 14:5:2:4',
      '0:R:2:1 3:8:1:2 6:R:2:1 8:R:1:4 11:8:1:2 14:7:2:2',
    ],
    short: 0.75,
    set: { human: 0.1, energy: 0.65 },
  },
  walking: {
    name: 'Walking jazz',
    info: 'A new note on every beat',
    sound: 32,
    grooves: ['Walking', 'Two feel', 'With skips', 'Pedal'],
    triplet: true,
    lines: ['walk', '0:R:7:1 8:5:6:1 14:A:2:6', 'walk+', '0:R:4:1 4:R:4:2 8:R:4:1 12:5:4:2 14:A:2:7'],
    set: { swing: 0.9, energy: 0.5, human: 0.5 },
  },
  bossa: {
    name: 'Bossa',
    info: 'Root and fifth with a lilt',
    sound: 32,
    grooves: ['Bossa', 'Samba', 'Tumbao', 'Bolero'],
    lines: [
      '0:R:6:1 6:5:2:1 8:5:6:1 14:N:2:1',
      '0:R:3:1 3:R:1:3 4:5:4:1 8:R:3:1 11:R:1:3 12:5:4:1',
      '0:R:4:4 6:5:4:1 12:N:4:1',
      '0:R:7:1 8:5:3:1 12:8:4:1',
    ],
    set: { energy: 0.45 },
  },
  folk: {
    name: 'Folk',
    info: 'Two to the bar, with walk-ups',
    sound: 32,
    grooves: ['Two-step', 'Walk-ups', 'Quarter notes', 'Long notes'],
    lines: [
      '0:R:6:1 8:5:6:1 14:A:2:7',
      '0:R:7:1 8:5:4:1 12:3:2:3 14:A:2:3',
      '0:R:3:1 4:R:3:1 8:5:3:1 12:R:3:1',
      '0:R:15:1',
    ],
    set: { energy: 0.5, busy: 0.4 },
  },
  reggae: {
    name: 'Reggae',
    info: 'Heavy, with holes in it',
    sound: 33,
    grooves: ['Drop', 'Roots', 'Steppers', 'Dub'],
    lines: [
      '2:R:2:1 4:3:2:1 6:5:4:1 11:5:1:4 12:R:3:1',
      '0:R:3:1 3:R:1:3 4:5:2:2 6:8:4:1 12:5:2:2 14:3:2:3',
      '0:R:3:1 4:R:2:1 6:3:2:2 8:5:3:1 12:3:2:2 14:A:2:4',
      '0:R:3:1 6:5:2:3 8:8:5:1',
    ],
    set: { swing: 0.45, feel: -0.3, energy: 0.6 },
  },
}

const keys: Record<string, KeysStyle> = {
  chords: {
    name: 'Simple chords',
    info: 'Lets the song breathe',
    sound: 0,
    grooves: ['Held', 'Twice a bar', 'With pickups', 'Rolled'],
    play: 'hold',
    right: ['1.......6.......', '1.......1.....7.', '1.......4.....2.', '1.......6.......'],
    left: ['0:R:16:1', '0:R:8:1 8:R:8:2', '0:R:12:1 14:A:2:6', '0:R:16:1 8:5:8:6'],
    gate: 0.98,
    set: { busy: 0.3, energy: 0.42, color: 0.25 },
  },
  pop: {
    name: 'Pop piano',
    info: 'Pulsing quarter-note chords',
    sound: 0,
    grooves: ['Quarters', 'Eighths', 'Syncopated', 'Anthem'],
    play: 'hit',
    right: ['1...1...1...1.6.', '1.3.1.3.1.3.1.3.', '1..1..1...1..1..', '1.....1.....1.1.'],
    left: [
      '0:R:8:1 8:R:6:1 14:5:2:6',
      '0:R:8:1 8:R:8:1',
      '0:R:6:1 6:R:4:3 10:R:6:2',
      '0:R:8:1 8:5:4:4 12:8:4:4',
    ],
    gate: 0.86,
    set: { energy: 0.55 },
  },
  ballad: {
    name: 'Ballad piano',
    info: 'Broken chords with a melody on top',
    sound: 0,
    grooves: ['Flowing', 'Gentle', 'Rising', 'Waltzing'],
    play: 'broken',
    right: ['1.......1.4...5.', '1...........4...', '1...4...1...4.5.', '1.....1.....3...'],
    left: [
      '0:R:16:1 2:5:14:1 4:8:12:1 6:10:4:3 8:5:8:2 10:8:6:3 12:10:4:4 14:8:2:5',
      '0:R:16:1 4:5:12:1 8:8:8:1 12:5:4:3',
      '0:R:16:1 2:5:14:1 4:8:12:1 6:10:10:2 8:12:8:4 12:8:4:4',
      '0:R:16:1 3:5:12:1 6:8:10:1 9:10:6:3 12:8:4:2',
    ],
    gate: 1,
    set: { energy: 0.38, human: 0.55, feel: -0.2, color: 0.45 },
  },
  arpeggio: {
    name: 'Arpeggios',
    info: 'Rolling patterns that never stop',
    sound: 0,
    grooves: ['Up and down', 'Rising', 'Three over four', 'Pedal note'],
    play: 'arp',
    right: ['1212121212121212', '1212121212121212', '1212121212121212', '1212121212121212'],
    left: ['0:R:16:1', '0:R:8:1 8:5:8:3', '0:R:16:1', '0:R:16:1'],
    gate: 1.6,
    set: { busy: 0.55, energy: 0.45 },
  },
  soul: {
    name: 'Neo soul',
    info: 'Rich chords, late and lazy',
    sound: 4,
    grooves: ['Laid back', 'Stabs', 'Two-hander', 'Floating'],
    play: 'hit',
    right: [
      '1......3..1....5|1..4......1..6..',
      '...1..1....3..4.|1.....1...4..1..',
      '1..3..1.....2..5',
      '1.........3.....|1......4........',
    ],
    left: ['0:R:9:1 10:R:6:3', '0:R:6:1 10:5:4:5', '0:R:3:1 7:8:3:4 10:R:6:3', '0:R:16:1'],
    gate: 0.92,
    rootless: true,
    set: { color: 0.9, feel: -0.6, swing: 0.35, human: 0.7, energy: 0.42 },
  },
  jazz: {
    name: 'Jazz comping',
    info: 'Sparse, rootless and swinging',
    sound: 0,
    grooves: ['Charleston', 'Offbeats', 'Conversation', 'Ballad'],
    triplet: true,
    play: 'hit',
    right: [
      '1.....1.......7.|......1.......5.',
      '..1.......1.....|......1.......1.',
      '1.....1...4.....|..1.......5...1.',
      '1...............|1.......5.......',
    ],
    left: ['0:R:4:1 8:5:4:4', '0:R:8:3', '0:R:4:1 8:R:4:5', '0:R:16:1'],
    gate: 0.42,
    rootless: true,
    set: { color: 1, swing: 0.9, human: 0.65, energy: 0.42 },
  },
  house: {
    name: 'House piano',
    info: 'Bright, bouncing stabs',
    sound: 1,
    grooves: ['Classic', 'Offbeat', 'Rave', 'Deep'],
    play: 'hit',
    right: ['1..1..1...1..1..', '..1...1...1...1.', '1..1..1.1..1..1.', '...1..1......1..'],
    left: ['0:R:3:1 8:R:3:4', '', '0:R:2:2 6:8:2:4 8:R:2:3', '0:R:4:2'],
    gate: 0.62,
    set: { energy: 0.7, human: 0.15, color: 0.45 },
  },
  organ: {
    name: 'Organ',
    info: 'Smooth, sustained and churchy',
    sound: 16,
    grooves: ['Held', 'Swells', 'Bubble', 'Stabs'],
    play: 'hold',
    right: ['1...............', '1.......1.......', '1.1.1.1.1.1.1.1.', '....1.......1...'],
    left: ['', '', '', ''],
    gate: 1,
    set: { energy: 0.45, color: 0.3 },
  },
  reggae: {
    name: 'Reggae skank',
    info: 'Short chords on the offbeat',
    sound: 16,
    grooves: ['Skank', 'Bubble', 'Double', 'Dub'],
    play: 'hit',
    right: ['....1.......1...', '..1...1...1...1.', '....1.2.....1.2.', '....1...........'],
    left: ['', '0:R:1:3 4:R:1:3 8:R:1:3 12:R:1:3', '', ''],
    gate: 0.3,
    set: { swing: 0.45, energy: 0.5 },
  },
  synth: {
    name: 'Synth pulse',
    info: 'Steady eighths for electronic pop',
    sound: 81,
    grooves: ['Eighths', 'Gallop', 'Dotted', 'Sixteenths'],
    play: 'hit',
    right: ['1.1.1.1.1.1.1.1.', '1.111.111.111.11', '1..1..1..1..1.1.', '1111111111111111'],
    left: ['', '', '', ''],
    gate: 0.55,
    set: { human: 0.05, energy: 0.5 },
  },
}

const guitar: Record<string, GuitarStyle> = {
  strum: {
    name: 'Campfire strum',
    info: 'Open acoustic chords',
    sound: 25,
    grooves: ['Classic', 'Simple', 'Driving', 'Sixteenths'],
    play: 'strum',
    shape: 'open',
    lines: ['1...1.2...2.1.2.', '1...3...1...3.6.', '1.4.1.2.1.4.1.2.', '1.4.1.32..321.32'],
    set: { energy: 0.5 },
  },
  folk: {
    name: 'Folk picking',
    info: 'Travis picking with an alternating thumb',
    sound: 25,
    grooves: ['Travis', 'Rolling', 'Pinched', 'Sparse'],
    play: 'pick',
    shape: 'open',
    // Thumb T/t, then strings counted from the top.
    lines: [
      '0:T:1 2:2:3 4:t:1 6:1:1 8:T:1 10:2:1 12:t:1 14:1:4',
      '0:T:1 2:3:1 4:t:1 6:2:1 8:T:1 10:1:1 12:t:1 14:2:1 7:1:7 15:3:8',
      '0:T:1 0:1:1 4:t:1 6:2:1 8:T:1 10:1:1 12:t:1 14:2:3',
      '0:T:1 4:2:1 8:t:1 12:1:1 6:3:5 14:2:6',
    ],
    set: { energy: 0.42, human: 0.5 },
  },
  arpeggio: {
    name: 'Ringing arpeggios',
    info: 'Clean electric, one string at a time',
    sound: 27,
    grooves: ['Up and back', 'Rolling', 'Skipping', 'Slow'],
    play: 'pick',
    shape: 'mid',
    lines: [
      '0:T:1 2:4:1 4:3:1 6:2:1 8:1:1 10:2:1 12:3:1 14:2:1',
      '0:T:1 2:3:1 4:2:1 6:1:1 8:3:1 10:2:1 12:1:1 14:2:1 7:2:7 15:3:7',
      '0:T:1 3:3:1 6:2:1 8:1:2 11:2:1 14:3:1',
      '0:T:1 4:3:1 8:2:1 12:1:1',
    ],
    set: { energy: 0.45 },
  },
  jangle: {
    name: 'Indie jangle',
    info: 'Bright, busy eighths up the neck',
    sound: 27,
    grooves: ['Eighths', 'Choppy', 'Dance', 'Wide'],
    play: 'strum',
    shape: 'top',
    lines: ['1.1.1.1.1.1.1.1.', '1.1..11.1.1..11.', '..1...1...1...1.', '1.....1.....1.5.'],
    gate: 0.8,
    set: { energy: 0.6 },
  },
  funk: {
    name: 'Funk scratch',
    info: 'Tight chords and muted sixteenths',
    sound: 27,
    grooves: ['On the one', 'Chatter', 'Offbeat', 'Stabs'],
    play: 'scratch',
    shape: 'top',
    lines: ['1..1....1.3..1..', '..11..1...11.31.', '..1...1...1...1.', '1.......4.1.....'],
    gate: 0.4,
    sixteenths: true,
    set: { busy: 0.6, color: 0.7, human: 0.35 },
  },
  power: {
    name: 'Power chords',
    info: 'Overdriven rock',
    sound: 29,
    grooves: ['Palm mutes', 'Let it ring', 'Chug', 'Accents'],
    play: 'power',
    shape: 'power',
    lines: ['1.1.1.1.1.1.1.1.', '1.......5.......', '1.111.111.111.11', '1..1..1.1..1..1.'],
    set: { energy: 0.75 },
  },
  ballad: {
    name: 'Fingerstyle ballad',
    info: 'Soft nylon strings',
    sound: 24,
    grooves: ['Flowing', 'Gentle', 'Classical', 'Pinched'],
    play: 'pick',
    shape: 'open',
    lines: [
      '0:T:1 2:3:1 4:2:1 6:1:1 8:2:1 10:3:1 12:2:3 14:3:3',
      '0:T:1 4:3:1 6:2:2 8:1:1 12:2:2',
      '0:T:1 2:3:1 4:2:1 6:3:1 8:1:1 10:3:1 12:2:1 14:3:1',
      '0:T:1 0:1:1 4:3:1 8:2:1 8:t:3 12:3:1',
    ],
    set: { energy: 0.35, human: 0.6, feel: -0.2 },
  },
  jazz: {
    name: 'Jazz rhythm',
    info: 'Four to the bar, short and warm',
    sound: 26,
    grooves: ['Four to the bar', 'Charleston', 'Offbeats', 'Ballad'],
    triplet: true,
    play: 'strum',
    shape: 'mid',
    lines: [four, '1.....1.........|1.....1.......4.', '......1.......1.', '1...............'],
    gate: 0.55,
    set: { swing: 0.9, color: 0.9, energy: 0.4 },
  },
  bossa: {
    name: 'Bossa',
    info: 'Thumb and fingers, nylon strings',
    sound: 24,
    grooves: ['Bossa nova', 'Samba', 'Partido', 'Bolero'],
    play: 'strum',
    shape: 'mid',
    lines: ['1.....1...1.....|..1...1.....1...', '..1.1..1..1.1..1', '1..1...1..1.1...', '..1.1.....1.1...'],
    bass: '0:T 8:t',
    gate: 0.7,
    set: { color: 0.9, energy: 0.4 },
  },
  reggae: {
    name: 'Reggae skank',
    info: 'Short upstrokes on the offbeat',
    sound: 27,
    grooves: ['Skank', 'Double', 'Offbeats', 'Dub'],
    play: 'strum',
    shape: 'top',
    lines: ['....1.......1...', '....1.1.....1.1.', '..1...1...1...1.', '............1...'],
    gate: 0.28,
    set: { swing: 0.45, energy: 0.55 },
  },
  swell: {
    name: 'Ambient',
    info: 'Slow chords that hang in the air',
    sound: 27,
    grooves: ['Slow rolls', 'Twice a bar', 'High voicing', 'Drone'],
    play: 'swell',
    shape: 'mid',
    lines: ['1...............', '1.......1.......', '1...............', '1...............|................'],
    set: { energy: 0.35, busy: 0.25, human: 0.6 },
  },
}

export const styles = { drums, bass, keys, guitar }
export type Style = DrumStyle | BassStyle | KeysStyle | GuitarStyle
export function styleOf(p: Pick<Player, 'role' | 'style'>): Style {
  const list = styles[p.role] as Record<string, Style>
  return Object.hasOwn(list, p.style) ? list[p.style] : Object.values(list)[0]
}
export const defaults: Omit<Player, 'role' | 'style' | 'seed'> = {
  groove: 0,
  energy: 0.55,
  busy: 0.45,
  fills: 0.5,
  swing: 0,
  feel: 0,
  human: 0.35,
  color: 0.2,
  sections: true,
  listen: true,
}
export function newPlayer(role: Role, style: string, seed = Math.floor(Math.random() * 1e6)): Player {
  return { ...defaults, role, style, seed, ...styleOf({ role, style }).set }
}
/** Changing style brings its own feel, but keeps how loud, how busy and how song-aware they were. */
export function changeStyle(p: Player, style: string): Player {
  const next = newPlayer(p.role, style, p.seed)
  return {
    ...next,
    energy: p.energy,
    busy: p.busy,
    fills: p.fills,
    sections: p.sections,
    listen: p.listen,
    edits: p.edits,
  }
}

export const roleNames: Record<Role, string> = {
  drums: 'Drummer',
  bass: 'Bass player',
  keys: 'Keyboardist',
  guitar: 'Guitarist',
}
/** Bands that already know each other. */
export const bands: {
  name: string
  info: string
  bpm: number
  chords: string
  play: Record<Role, string>
}[] = [
  {
    name: 'Pop',
    info: 'Bright and catchy',
    bpm: 112,
    chords: 'Hook',
    play: { drums: 'pop', bass: 'pocket', keys: 'pop', guitar: 'jangle' },
  },
  {
    name: 'Singer-songwriter',
    info: 'Acoustic and warm',
    bpm: 92,
    chords: 'Lift',
    play: { drums: 'folk', bass: 'folk', keys: 'chords', guitar: 'folk' },
  },
  {
    name: 'Rock',
    info: 'Loud guitars',
    bpm: 128,
    chords: 'Hook',
    play: { drums: 'rock', bass: 'drive', keys: 'organ', guitar: 'power' },
  },
  {
    name: 'Indie',
    info: 'Jangly and driving',
    bpm: 122,
    chords: 'Indie',
    play: { drums: 'indie', bass: 'drive', keys: 'synth', guitar: 'jangle' },
  },
  {
    name: 'Ballad',
    info: 'Slow and emotional',
    bpm: 72,
    chords: 'Lift',
    play: { drums: 'ballad', bass: 'simple', keys: 'ballad', guitar: 'ballad' },
  },
  {
    name: 'R&B',
    info: 'Smooth and late',
    bpm: 78,
    chords: 'Late night',
    play: { drums: 'soul', bass: 'soul', keys: 'soul', guitar: 'arpeggio' },
  },
  {
    name: 'Lo-fi',
    info: 'Dusty and relaxed',
    bpm: 80,
    chords: 'Late night',
    play: { drums: 'hiphop', bass: 'soul', keys: 'soul', guitar: 'swell' },
  },
  {
    name: 'Funk',
    info: 'Tight and busy',
    bpm: 104,
    chords: 'Late night',
    play: { drums: 'funk', bass: 'funk', keys: 'soul', guitar: 'funk' },
  },
  {
    name: 'Disco',
    info: 'Made for dancing',
    bpm: 118,
    chords: 'Late night',
    play: { drums: 'disco', bass: 'octaves', keys: 'house', guitar: 'funk' },
  },
  {
    name: 'House',
    info: 'Four on the floor',
    bpm: 124,
    chords: 'Hook',
    play: { drums: 'house', bass: 'house', keys: 'house', guitar: 'swell' },
  },
  {
    name: 'Trap',
    info: '808s and hat rolls',
    bpm: 140,
    chords: 'Lift',
    play: { drums: 'trap', bass: 'sub', keys: 'arpeggio', guitar: 'arpeggio' },
  },
  {
    name: 'Jazz',
    info: 'Swinging trio and guitar',
    bpm: 132,
    chords: 'Resolve',
    play: { drums: 'jazz', bass: 'walking', keys: 'jazz', guitar: 'jazz' },
  },
  {
    name: 'Bossa',
    info: 'Soft and sunny',
    bpm: 126,
    chords: 'Resolve',
    play: { drums: 'bossa', bass: 'bossa', keys: 'jazz', guitar: 'bossa' },
  },
  {
    name: 'Reggae',
    info: 'One drop',
    bpm: 76,
    chords: 'Lift',
    play: { drums: 'reggae', bass: 'reggae', keys: 'reggae', guitar: 'reggae' },
  },
]
