import { drumPrograms, bundledKit } from './percussion'
import { folderView, makeFolder, members, setFolder, unpack } from './folders'
import { canFreeze } from './freeze'
import { meter } from './conductor'
import { monkPatch, singing } from './monk/schema'
import { voices } from './monk/presets'
import { makeTrack } from './music'
import { loopTo, passLength, passLimit } from './regionLoops'
import { clamp, type Clip, type Project, type Selection, type Track } from './model'
import { addPlayers, chordChoices, fullBars, songEnd, soundChange, type Length } from './players/band'
import { roles, unit, type Player, type Role } from './players/model'
import { refreshPlayers } from './players/refresh'
import { bands, changeStyle, roleNames, styleOf, styles } from './players/styles'

// Requests for session players, folders, kits, freezing, MonkSynth and loops.
// They run before the older note and mixer commands, so “put the drums in a
// folder” is never read as “add drums”.
type Reply = { message: string; project?: Project; selection?: Selection }
const say = (message: string): Reply => ({ message })
const list = (names: string[]) =>
  names.length < 3 ? names.join(' and ') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1)
const nameTracks = (tracks: Track[]) =>
  tracks.length > 4 ? tracks.length + ' tracks' : list(tracks.map((t) => t.name))

const roleWords: Record<Role, RegExp> = {
  drums: /\b(?:drummers?|drums?|percussionist|beat)\b/,
  bass: /\b(?:bassists?|bass(?:line)?)\b/,
  keys: /\b(?:keyboardists?|keyboard|keys|pianists?|piano|organ(?:ist)?|synth)\b/,
  guitar: /\b(?:guitarists?|guitars?)\b/,
}
const musician =
  /\b(?:drummers?|bassists?|guitarists?|keyboardists?|pianists?|(?:bass|guitar|keyboard|keys|piano|drum|session) players?|musicians?|session (?:band|musicians?))\b/
const everyone =
  /\b(?:everything|everyone|everybody|all(?: of)?(?: the| my)? (?:tracks|parts)|all of (?:it|them)|the whole (?:song|project)|every track)\b/
const theBand = /\b(?:the|my|whole) (?:band|players|musicians|group)\b/
const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, 'n')
    .replace(/[^a-z0-9 ]+/g, '')
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const kinds: [RegExp, (t: Track) => boolean][] = [
  [/\b(?:drums?|drummer|beats?|percussion)\b/, (t) => t.instrument === 'drums'],
  [/\b(?:bass(?:line|ist)?|808s?)\b/, (t) => t.instrument === 'bass'],
  [/\b(?:guitars?|guitarist)\b/, (t) => t.instrument === 'guitar'],
  [/\b(?:pianos?|keys|keyboards?|keyboardist)\b/, (t) => t.instrument === 'piano'],
  [/\bpads?\b/, (t) => t.instrument === 'pad'],
  [/\bplucks?\b/, (t) => t.instrument === 'pluck'],
  [/\b(?:leads?|melody|synths?)\b/, (t) => t.instrument === 'lead'],
  [/\b(?:vocals?|voices?|vox|singer)\b/, (t) => t.instrument === 'audio'],
  [/\b(?:recordings?|audio)\b/, (t) => t.instrument === 'audio'],
]
/** Recorded tracks are only known by their names, so “Drum Kit” counts as drums. */
function isKind(t: Track, [re, fits]: (typeof kinds)[number]) {
  if (t.instrument !== 'audio' || re.test('audio')) return fits(t)
  const named = kinds.find(([re]) => re.test(t.name.toLowerCase()))
  return named ? named[0] === re : fits(t)
}
const playerOf = (t: Track) => t.clips.find((c) => c.player)?.player
/** The tracks a request points at. Empty when it names something that isn't in the song. */
export function pointedAt(s: string, p: Project, selection: Selection): Track[] {
  if (everyone.test(s)) return p.tracks
  if (theBand.test(s)) return p.tracks.filter(playerOf)
  const found = new Set<Track>()
  if (/\bthem\b/.test(s)) {
    const at = p.tracks.find((t) => t.id === selection.trackId)
    if (at?.folder) return members(p, at.folder)
  }
  const numbers = s.match(/\btracks?\s+(#?\d+(?:\s*(?:,|and|&|to|-)\s*#?\d+)*)/)
  if (numbers) {
    const range = numbers[1].match(/^#?(\d+)\s*(?:to|-)\s*#?(\d+)$/)
    const ids = range
      ? Array.from({ length: Math.min(128, Math.max(0, +range[2] - +range[1] + 1)) }, (_, i) => +range[1] + i)
      : (numbers[1].match(/\d+/g) || []).map(Number)
    for (const i of ids) if (p.tracks[i - 1]) found.add(p.tracks[i - 1])
    return [...found]
  }
  let rest = s
  // Longer names first, so “Lead vocal” isn’t also taken for every lead.
  for (const t of [...p.tracks].sort((a, b) => b.name.length - a.name.length)) {
    const name = t.name.trim().toLowerCase()
    if (name.length < 3) continue
    const re = new RegExp('(?<![\\w])' + escaped(name) + '(?![\\w])')
    if (!re.test(rest)) continue
    for (const same of p.tracks) if (same.name.trim().toLowerCase() === name) found.add(same)
    rest = rest.replace(re, ' ')
  }
  for (const kind of kinds)
    if (kind[0].test(rest)) for (const t of p.tracks) if (isKind(t, kind)) found.add(t)
  for (const role of roles)
    if (roleWords[role].test(rest)) for (const t of p.tracks) if (playerOf(t)?.role === role) found.add(t)
  if (found.size) return p.tracks.filter((t) => found.has(t))
  if (kinds.some(([re]) => re.test(rest))) return []
  const current = p.tracks.find((t) => t.id === selection.trackId)
  return current ? [current] : []
}
const replace = (p: Project, ids: Set<string>, fn: (t: Track) => Track): Project => ({
  ...p,
  tracks: p.tracks.map((t) => (ids.has(t.id) ? fn(t) : t)),
})
const idsOf = (tracks: Track[]) => new Set(tracks.map((t) => t.id))

const bandWords: [RegExp, string][] = [
  [/\b(?:singer[- ]?songwriter|acoustic|folk|country|campfire)\b/, 'Singer-songwriter'],
  [/\b(?:lo-?fi|chill ?hop|study beats)\b/, 'Lo-fi'],
  [/\b(?:r ?(?:&|n|and) ?b|rnb|neo[- ]?soul|soul(?:ful)?)\b/, 'R&B'],
  [/\b(?:hip[- ]?hop|boom bap|rap)\b/, 'Lo-fi'],
  [/\b(?:trap|drill)\b/, 'Trap'],
  [/\b(?:bossa(?: nova)?|latin)\b/, 'Bossa'],
  [/\b(?:punk|metal|hard rock|rock)\b/, 'Rock'],
  [/\b(?:slow|sad|emotional|ballad)\b/, 'Ballad'],
  [/\b(?:techno|edm|dance|house)\b/, 'House'],
  [/\bfunk(?:y|ier)?\b/, 'Funk'],
  [/\b(?:jazz(?:y|ier)?|swing)\b/, 'Jazz'],
  [/\b(?:reggae|ska)\b/, 'Reggae'],
  [/\bdisco\b/, 'Disco'],
  [/\b(?:indie|alternative)\b/, 'Indie'],
  [/\bpop(?:py)?\b/, 'Pop'],
]
const bandIn = (s: string) => {
  const name = bandWords.find(([re]) => re.test(s))?.[1]
  return bands.find((b) => b.name === name)
}
/** A style this player knows by name, or the one they play in that kind of band. */
function styleIn(s: string, role: Role): string | undefined {
  const words = ' ' + plain(s) + ' '
  const own = Object.entries(styles[role])
    .filter(([id, v]) => words.includes(' ' + plain(v.name) + ' ') || words.includes(' ' + id + ' '))
    .filter(([id]) => id !== 'bass' && id !== 'chords')
    .sort((a, b) => b[1].name.length - a[1].name.length)[0]
  return own?.[0] ?? bandIn(s)?.play[role]
}

const describePlayer = (role: Role, style: string) =>
  'a ' + roleNames[role].toLowerCase() + ' (' + styleOf({ role, style }).name + ')'

const making =
  /\b(?:add|bring in|hire|get|give me|create|make|write|generate|start|build|put|compose|i want|with)\b/
function lengthIn(s: string, p: Project): Length {
  const bars = Number(s.match(/\b(\d+)[- ]?bars?\b/)?.[1])
  if (bars) return ([4, 8, 16, 32] as const).find((n) => n >= bars) ?? 32
  const empty = p.tracks.every((t) => !t.clips.length)
  return empty ? 8 : 'song'
}
function hire(s: string, p: Project, beat: number): Reply | undefined {
  const song = /\b(?:whole|full|complete|entire) (?:[\w&-]+ ){0,3}(?:song|track|arrangement)\b/.test(s)
  const group =
    /\b(?:band|session players?|session musicians?|rhythm section|(?:jazz )?(?:trio|quartet))\b/.test(s)
  // In “add a compressor to the drummer”, the drummer is already here.
  const wanted = s.replace(/\b(?:to|on|onto|for|from|in|of|with) (?:the|my|our|each|every|all) .*$/, '')
  const person = musician.test(wanted) && !/\b(?:give|get) (?:the|my|our|each|every) /.test(wanted)
  if (!making.test(s) || !(group || person || song)) return
  if (/\b(?:folder|busier|simpler|louder|quieter|softer|harder)\b/.test(s)) return
  if (theBand.test(s) && !person) return
  const empty = p.tracks.every((t) => !t.clips.length)
  // Words such as “make the drummer play jazz” are about someone who is already here.
  if (person && !group && /\bmake (?:the|my) \w+/.test(s)) return
  if (song && !empty && !group && !person)
    return say(
      'This song already has parts in it. Say “add a band” to have players join in, or start a new project for a whole new song.',
    )
  let cast = roles.filter((r) => roleWords[r].test(s.replace(/\bbass guitar(?:ist)?\b/g, 'bass')))
  const left = s.match(/\b(?:no|without(?: a)?|except(?: for)?(?: the)?|minus) (.+)$/)?.[1]
  if (/\btrio\b/.test(s)) cast = ['drums', 'bass', 'keys']
  else if (/\brhythm section\b/.test(s)) cast = ['drums', 'bass']
  else if (!person || !cast.length || left) cast = [...roles]
  if (left) cast = cast.filter((r) => !roleWords[r].test(left))
  const band = bandIn(s)
  // Someone joining a band plays what the others are playing.
  const others = new Set(
    p.tracks.flatMap((t) => (playerOf(t) ? [playerOf(t)!] : [])).map((x) => x.role + x.style),
  )
  const joined = [...bands]
    .map((b) => ({ b, n: roles.filter((r) => others.has(r + b.play[r])).length }))
    .sort((a, b) => b.n - a.n)[0]
  const use = band ?? (joined.n ? joined.b : bands[0])
  const play = Object.fromEntries(cast.map((r) => [r, (cast.length === 1 && styleIn(s, r)) || use.play[r]]))
  const length: Length = song && empty ? 'full' : lengthIn(s, p)
  const choices = chordChoices(p)
  const chords = (
    choices.find((c) => c.id === 'track' || c.id === 'heard') ||
    choices.find((c) => c.id === use.chords) ||
    choices[0]
  ).id
  const bpm = Number(s.match(/\b(\d{2,3}) ?bpm\b/)?.[1]) || (empty && !p.tempos?.length ? use.bpm : undefined)
  if (bpm && (bpm < 20 || bpm > 400)) return say('Choose a tempo from 20 to 400 BPM.')
  try {
    const made = addPlayers(p, { play, length, chords, bpm, start: beat })
    const t = made.project.tracks.find((t) => t.id === made.tracks[0])!
    const who =
      cast.length === 4 ? 'a ' + use.name + ' band' : list(cast.map((r) => describePlayer(r, play[r]!)))
    return {
      project: made.project,
      selection: { trackId: t.id, clipId: t.clips[0]?.id },
      message:
        length === 'full'
          ? 'Wrote a ' +
            fullBars +
            '-bar ' +
            use.name +
            ' song in ' +
            p.key +
            ' with an intro, verses, choruses, a bridge and an outro.'
          : 'Added ' +
            who +
            (length === 'song' ? ' playing along with the whole song' : ' for ' + length + ' bars') +
            '. ' +
            (chords === 'track' || chords === 'heard'
              ? 'They follow your chords.'
              : 'They play in ' + p.key + '.'),
    }
  } catch (e) {
    return say((e as Error).message)
  }
}

type Dial = 'busy' | 'energy' | 'fills' | 'swing' | 'feel' | 'human' | 'color'
const dials: [Dial, 1 | -1, RegExp, string][] = [
  ['fills', -1, /\b(?:fewer|less|no|remove(?: the)?|without) (?:drum )?fills\b/, 'fewer fills'],
  ['fills', 1, /\b(?:more|extra|bigger|add(?: some| a few)?) (?:drum )?fills\b/, 'more fills'],
  [
    'color',
    1,
    /\b(?:richer|jazzier|fancier|lusher|more colou?rful|more interesting) (?:chords?|harmon\w+)\b/,
    'richer chords',
  ],
  ['color', -1, /\b(?:plainer|simpler|simple|basic) (?:chords?|harmon\w+)\b/, 'plainer chords'],
  [
    'busy',
    -1,
    /\b(?:less busy|simpler|simplify|sparser|play(?:ing)? less|too busy|more space|fewer notes|less complex|less complicated)\b/,
    'simpler',
  ],
  [
    'busy',
    1,
    /\b(?:busier|more (?:complex|complicated|intricate|notes)|play(?:ing)? more|too (?:simple|empty|boring)|fill (?:it|this) out)\b/,
    'busier',
  ],
  ['feel', -1, /\b(?:laid[- ]?back|lay back|behind the beat|more relaxed|drag(?: it)?)\b/, 'more laid back'],
  [
    'feel',
    1,
    /\b(?:push(?:ing|ier)?(?: ahead)?|ahead of the beat|more urgent|more driving)\b/,
    'pushing ahead',
  ],
  ['swing', -1, /\b(?:less swing|straighter|no swing|play (?:it )?straight)\b/, 'straighter'],
  [
    'swing',
    1,
    /\b(?:more swing|swing (?:it |this )?(?:more|harder)|swingier|add (?:some )?swing|more groove|groovier)\b/,
    'with more swing',
  ],
  [
    'human',
    -1,
    /\b(?:tighter|more (?:robotic|precise|exact)|less (?:human|loose|sloppy)|too (?:loose|sloppy))\b/,
    'tighter',
  ],
  [
    'human',
    1,
    /\b(?:looser|more (?:human|natural)|less (?:robotic|stiff|mechanical)|too (?:robotic|stiff|mechanical))\b/,
    'looser',
  ],
  [
    'energy',
    1,
    /\b(?:harder|more (?:energy|energetic|intense|intensity|powerful|power|aggressive)|bigger|hit harder|punchier playing|go wild|too (?:soft|gentle|weak))\b/,
    'with more energy',
  ],
  [
    'energy',
    -1,
    /\b(?:softer|gentler|calmer|less (?:energy|energetic|intense|aggressive)|more (?:gentle|delicate|subtle)|play (?:quietly|gently|softly)|too (?:hard|intense|aggressive))\b/,
    'more gently',
  ],
]
const strong = (s: string) =>
  /\b(?:a (?:bit|little|touch|tad)|slightly|somewhat)\b/.test(s)
    ? 0.5
    : /\b(?:much|a lot|way|really|very|lots)\b/.test(s)
      ? 2
      : 1

/** The regions a request to players is about, or a reason why there are none. */
function parts(s: string, p: Project, selection: Selection) {
  let tracks = pointedAt(s, p, selection).filter(playerOf)
  const named = theBand.test(s) || everyone.test(s) || roles.some((r) => roleWords[r].test(s))
  // Fills are the drummer's job, and chords belong to the keys and guitar.
  if (!roles.some((r) => roleWords[r].test(s))) {
    const only: Role[] | undefined = /\bfills\b/.test(s)
      ? ['drums']
      : /\b(?:chords?|harmon\w+)\b/.test(s)
        ? ['keys', 'guitar']
        : undefined
    if (only) tracks = p.tracks.filter((t) => only.includes(playerOf(t)?.role as Role))
  }
  const ids = idsOf(tracks)
  const place = s.match(
    /\b(?:in|during|for|on) (?:the |every |each )?((?:first|second|third|final|last|pre-?)?\s*(?:intro|verse|chorus(?:es)?|bridge|outro|drop|hook|verses|break(?:down)?)(?: \d+)?)\b/,
  )?.[1]
  let within: { from: number; to: number }[] | undefined
  if (place) {
    const word = place
      .replace(/^(?:first|second|third|final|last)\s+/, '')
      .replace(/(chorus)es$/, '$1')
      .replace(/^(verse|bridge|intro|outro|drop|hook)s$/, '$1')
    const order = [...(p.markers || [])].sort((a, b) => a.beat - b.beat)
    let hits = order.filter((m) => m.name.toLowerCase().includes(word))
    if (/^first/.test(place)) hits = hits.slice(0, 1)
    if (/^second/.test(place)) hits = hits.slice(1, 2)
    if (/^third/.test(place)) hits = hits.slice(2, 3)
    if (/^(?:final|last)/.test(place)) hits = hits.slice(-1)
    if (!hits.length)
      return say('I can’t find a “' + place + '” in this song. Add a marker with that name first.')
    within = hits.map((m) => ({
      from: m.beat,
      to: order[order.indexOf(m) + 1]?.beat ?? Math.max(m.beat + 1, songEnd(p)),
    }))
  }
  const oneClip =
    !named && !within && tracks.length === 1 && tracks[0].id === selection.trackId && selection.clipId
  const inside = (c: Clip) =>
    !!c.player &&
    (!oneClip || c.id === selection.clipId) &&
    (!within || within.some((w) => c.start >= w.from - 0.01 && c.start + c.duration <= w.to + 0.01))
  const spans =
    within &&
    tracks.some((t) =>
      t.clips.some((c) => c.player && within!.some((w) => c.start < w.to && c.start + c.duration > w.from)),
    )
  if (tracks.length && !tracks.some((t) => t.clips.some(inside)))
    return say(
      spans
        ? 'Those players have one long region there. Split it where the ' +
            place +
            ' starts and ends, then ask again.'
        : 'Nobody plays there. Try a different section.',
    )
  return { tracks, ids, inside, place }
}
function direct(s: string, p: Project, selection: Selection): Reply | undefined {
  const people = p.tracks.some(playerOf)
  const named = musician.test(s) || theBand.test(s)
  const moves = dials.filter(([, , re]) => re.test(s))
  const retake =
    /\b(?:(?:another|new|different|fresh|next) (?:take|version|performance|part|idea|variation)|play (?:it |something )?(?:different(?:ly)?|else|new)|try (?:again|another|something else)|surprise me)\b/.test(
      s,
    )
  const variation = s.match(/\b(?:variation|groove) (\d)\b/)
  const restyle = /\b(?:play|switch|change|turn|make|sound|go)\b/.test(s)
  if (!people) {
    return named && (moves.length || retake || restyle)
      ? say('There are no session players in this song yet. Try “add a band” or “add a drummer”.')
      : undefined
  }
  const about = parts(s, p, selection)
  const wanted = moves.length || retake || variation
  const each = (fn: (x: Player) => Player, message: string): Reply | undefined => {
    if ('message' in about) return about
    if (!about.tracks.length)
      return named ? say('That player isn’t in this song yet. Try “add a drummer”.') : undefined
    let changed = false
    let next = replace(p, about.ids, (t) => {
      const was = playerOf(t)!
      const clips = t.clips.map((c) => {
        if (!about.inside(c)) return c
        const player = fn(c.player!)
        if (JSON.stringify(player) !== JSON.stringify(c.player)) changed = true
        return { ...c, player, name: c.name === styleOf(c.player!).name ? styleOf(player).name : c.name }
      })
      const now = clips.find((c) => c.player)!.player!
      // The instrument belongs to the whole track, so it only follows when everything on it did.
      const all = clips.every((c) => !c.player || c.player.style === now.style)
      return { ...t, clips, ...(all && was.style !== now.style ? soundChange(t, was, now) : {}) }
    })
    if (!changed) return say(nameTracks(about.tracks) + ' can’t go further in that direction.')
    next = refreshPlayers(next)
    const first = next.tracks.find((t) => about.ids.has(t.id))!
    const keep = about.ids.has(selection.trackId)
    return {
      project: next,
      selection: keep ? selection : { trackId: first.id, clipId: first.clips.find(about.inside)?.id },
      message:
        message.replace('{who}', nameTracks(about.tracks)) +
        (about.place ? ' in the ' + about.place : '') +
        '.',
    }
  }
  if (wanted) {
    // “Softer” or “bigger” is about the mix unless it is about someone’s playing.
    const clear =
      named ||
      retake ||
      variation ||
      moves.some(([d]) => d !== 'energy') ||
      /\b(?:play\w*|energ\w+|intens\w+)\b/.test(s)
    if (!clear) return
    if (retake && !moves.length)
      return each(
        (x) => ({
          ...x,
          seed: Math.floor(Math.random() * 1e6),
          edits: x.edits?.filter((e) => e.take === undefined),
        }),
        '{who} played a new take',
      )
    if (variation && !moves.length)
      return each(
        (x) => ({ ...x, groove: clamp(Number(variation[1]) - 1, 0, 3) }),
        '{who} switched to groove ' + clamp(Number(variation[1]), 1, 4),
      )
    const k = strong(s)
    return each(
      (x) => {
        let next = x
        for (const [dial, way, re] of moves) {
          const none = /\bno (?:drum )?fills|no swing|without fills|remove(?: the)? fills\b/.test(
            re.exec(s)?.[0] || '',
          )
          const step = (dial === 'feel' ? 0.4 : 0.22) * k * way
          next = {
            ...next,
            [dial]: none ? 0 : dial === 'feel' ? clamp(next.feel + step, -1, 1) : unit(next[dial] + step),
          }
        }
        return next
      },
      '{who}: ' + list(moves.map((m) => m[3])) + (k < 1 ? ', a little' : k > 1 ? ', a lot' : ''),
    )
  }
  if (!restyle || (!named && !/\bplay\b/.test(s))) return
  const known = 'message' in about ? [] : about.tracks
  const chosen = known.map((t) => styleIn(s, playerOf(t)!.role))
  if (!chosen.some(Boolean)) {
    if (!named || !/\bplay\b/.test(s)) return
    const r = known[0] && playerOf(known[0])!.role
    return r
      ? say(roleNames[r] + 's here can play ' + list(Object.values(styles[r]).map((x) => x.name)) + '.')
      : undefined
  }
  const names = [
    ...new Set(
      known
        .map((t, i) => chosen[i] && styleOf({ role: playerOf(t)!.role, style: chosen[i]! }).name)
        .filter(Boolean),
    ),
  ]
  return each(
    (x) => {
      const style = styleIn(s, x.role)
      return style && style !== x.style ? changeStyle(x, style) : x
    },
    '{who} now ' + (known.length > 1 ? 'play ' : 'plays ') + list(names as string[]),
  )
}

function kitIn(s: string): string | undefined {
  const words = plain(s)
  const exact = drumPrograms.find((k) => words.includes(plain(k)))
  if (exact) return exact
  const hint: [RegExp, string][] = [
    [/\b(?:tr-?)?808\b/, 'Studio 808'],
    [/\b(?:tr-?)?909\b|\b(?:club|house|techno|dance)\b/, 'Club 909'],
    [/\bbrush(?:es)?\b/, 'Soft Brushes'],
    [/\bjazz\b/, 'Jazz Club'],
    [/\b(?:garage|indie)\b/, 'Indie Garage'],
    [/\b(?:dusty|tape|lo-?fi|hip[- ]?hop|vinyl)\b/, 'Dusty Tape'],
    [/\btrap\b/, 'Trap Night'],
    [/\bhyperpop\b/, 'Hyperpop'],
    [/\b(?:acoustic|studio|rock|real|live|big)\b/, 'Big Studio'],
  ]
  const name = hint.find(([re]) => re.test(s))?.[1]
  return name && drumPrograms.includes(name) ? name : undefined
}

/** `raw` keeps the capitals someone typed, for names. */
export function musicRequest(
  raw: string,
  s: string,
  p: Project,
  selection: Selection,
  beat: number,
): Reply | undefined {
  const current = p.tracks.find((t) => t.id === selection.trackId)
  const clip = current?.clips.find((c) => c.id === selection.clipId)

  // Folders
  if (/\bfolders?\b/.test(s)) {
    const called = raw.match(/\b(?:called|named)\s+["“']?(.+?)["”']?$/i)?.[1]?.trim()
    const words = s.replace(/\b(?:called|named)\s.+$/, '')
    if (/\b(?:unpack|remove|delete|ungroup|dissolve|get rid of)\b/.test(words)) {
      const folders = p.folders || []
      const f =
        folders.find((f) => words.includes(folderView(p, f).name.toLowerCase())) ||
        folders.find((f) => f.id === current?.folder) ||
        (folders.length === 1 ? folders[0] : undefined)
      if (!f)
        return say(folders.length ? 'Which folder? Say its name.' : 'There are no folders in this song.')
      return {
        project: unpack(p, f.id),
        selection,
        message: 'Unpacked ' + folderView(p, f).name + '. Its tracks are still here.',
      }
    }
    if (/\b(?:put|move|add|group|make|create|gather|organi[sz]e|place|collect)\b/.test(words)) {
      const into = (p.folders || []).find((f) => words.includes(folderView(p, f).name.toLowerCase()))
      const scope = into ? words.replace(folderView(p, into).name.toLowerCase(), ' ') : words
      const tracks = pointedAt(scope, p, selection)
      if (!tracks.length)
        return say(
          'I can’t find those tracks. Say their names or numbers, like “put tracks 1 and 2 in a folder”.',
        )
      const ids = idsOf(tracks)
      if (into) {
        const all = [...members(p, into.id), ...tracks].map((t) => t.id)
        const view = folderView(p, into)
        const fresh = makeFolder(unpack(p, into.id), all, !!into.bus)
        const { id, bus: _bus, ...look } = view
        return {
          project: setFolder(fresh, fresh.folders!.at(-1)!.id, look),
          selection,
          message: 'Moved ' + nameTracks(tracks) + ' into ' + view.name + '.',
        }
      }
      let next = makeFolder(p, [...ids], /\b(?:mix(?:ed)?|bus|together)\b/.test(words))
      const id = next.folders!.at(-1)!.id
      if (called) next = setFolder(next, id, { name: called.slice(0, 64) })
      return {
        project: next,
        selection,
        message:
          'Put ' +
          nameTracks(tracks) +
          ' in ' +
          folderView(
            next,
            next.folders!.find((f) => f.id === id)!,
          ).name +
          '.',
      }
    }
  }

  // Freezing
  const freeze = s.match(/\b(un-?freeze|thaw|freeze)\b/)
  if (freeze && !/\bwhat\b|\bhow\b/.test(s)) {
    const on = freeze[1] === 'freeze'
    const asked = pointedAt(s, p, selection)
    const tracks = asked.filter((t) => (on ? !t.frozen && canFreeze(t) : t.frozen))
    if (!tracks.length)
      return say(
        !asked.length
          ? 'I can’t find that track.'
          : on
            ? asked.every((t) => t.frozen)
              ? 'That is already frozen.'
              : 'There is nothing on that track to freeze yet.'
            : 'That isn’t frozen.',
      )
    return {
      project: replace(p, idsOf(tracks), (t) => ({ ...t, frozen: on || undefined })),
      selection,
      message: on
        ? 'Froze ' +
          nameTracks(tracks) +
          ' to save computer power. ' +
          (tracks.length > 1 ? 'They still update' : 'It still updates') +
          ' when you edit.'
        : 'Unfroze ' + nameTracks(tracks) + '.',
    }
  }

  // Drum kits
  if (/\bkits?\b/.test(s) && /\b(?:use|switch|change|swap|try|make|give|load|pick|set|put|play)\b/.test(s)) {
    const name = kitIn(s)
    const drums = p.tracks.filter((t) => t.instrument === 'drums')
    const named = pointedAt(s, p, selection).filter((t) => t.instrument === 'drums')
    const tracks = named.length ? named : drums
    if (!drums.length) return say('There are no drums in this song yet. Try “add a drummer” or “add a beat”.')
    if (!name) return say('The kits here are ' + list(drumPrograms.slice(0, 9)) + '.')
    return {
      project: replace(p, idsOf(tracks), (t) => ({
        ...t,
        ...bundledKit(name),
        program: undefined,
        plugin: undefined,
        sampler: undefined,
        zones: undefined,
        mapping: undefined,
      })),
      selection: {
        trackId: tracks[0].id,
        clipId: tracks[0].id === selection.trackId ? selection.clipId : undefined,
      },
      message: 'Changed ' + nameTracks(tracks) + ' to the ' + name + ' kit.',
    }
  }

  // MonkSynth
  const voice = voices.find(({ preset }) =>
    new RegExp('\\b' + escaped(preset.monk.name.toLowerCase()) + '\\b').test(s),
  )
  const sing =
    /\bmonk ?(?:synth)?s?\b/.test(s) ||
    /\b(?:make|let|have) (?:it|this|the \w+|my \w+)(?: \w+)? sing\b/.test(s) ||
    /\b(?:singing|vocal) (?:synth|instrument)\b/.test(s)
  if (sing || (voice && /\bvoice\b/.test(s))) {
    const adding = /\b(?:add|new)\b/.test(s)
    const preset = (
      voice ||
      (/\b(?:group|choir|chant)\b/.test(s) && voices.find((v) => v.preset.monk.name === 'Monastery')) ||
      voices[0]
    ).preset
    if (adding) {
      if (p.tracks.length >= 128) return say('A project can have up to 128 tracks.')
      const base = makeTrack('lead', p.tracks.length)
      const t: Track = { ...base, name: 'MonkSynth', ...monkPatch(base, preset), reverb: 0.14, delay: 0 }
      return {
        project: { ...p, tracks: [...p.tracks, t] },
        selection: { trackId: t.id },
        message:
          'Added a MonkSynth track singing with the ' +
          preset.monk.name +
          ' voice. Play or draw notes to hear it.',
      }
    }
    const tracks = pointedAt(s.replace(/\bvoices?\b/g, ''), p, selection)
    const fit = tracks.filter((t) => t.instrument !== 'audio' && t.instrument !== 'drums')
    if (!fit.length)
      return say('MonkSynth sings melodies. Select an instrument track first, or say “add MonkSynth”.')
    const again = fit.every(singing)
    return {
      project: replace(p, idsOf(fit), (t) => ({ ...t, ...monkPatch(t, preset) })),
      selection,
      message:
        nameTracks(fit) +
        (again ? ' now uses' : ' now sings with') +
        ' the MonkSynth voice ' +
        preset.monk.name +
        '.',
    }
  }

  // Looping a region in place, which never makes separate copies.
  const loop = /^(?:please )?(?:loop|repeat)\b/.test(s) && !/\btrack\b/.test(s)
  if (loop && clip && current) {
    const times = Number(s.match(/\b(\d+) ?(?:times|x)\b/)?.[1]) || (/\btwice\b/.test(s) ? 2 : 0)
    const bar = Number(
      s.match(/\b(?:until|till|to|up to|through) (?:the (?:start|end) of )?bar (\d+)\b/)?.[1],
    )
    const forBars = Number(s.match(/\bfor (\d+) bars?\b/)?.[1])
    const toEnd = /\b(?:until|till|to) the end\b|\bwhole song\b/.test(s)
    if (times || bar || forBars || toEnd) {
      const grid = meter(p),
        pass = passLength(clip)
      const others = p.tracks.flatMap((t) => t.clips.filter((c) => c !== clip))
      const end = times
        ? clip.start + pass * times
        : bar
          ? grid.start(bar - 1)
          : forBars
            ? grid.start(grid.bar(clip.start) + forBars)
            : Math.max(0, ...others.map((c) => c.start + c.duration))
      if (!(end > clip.start + pass + 1e-6))
        return say('Choose a point after the end of ' + clip.name + ', like “loop this 4 times”.')
      if (end > 32768 || end - clip.start > pass * passLimit(clip))
        return say('That is too many loops. Choose an earlier end.')
      const blocked = current.clips.find(
        (c) => c !== clip && c.start >= clip.start + 1e-6 && c.start < end - 1e-6,
      )
      if (blocked)
        return say(
          blocked.name +
            ' is in the way at bar ' +
            (grid.bar(blocked.start) + 1) +
            '. Move it or loop a shorter stretch.',
        )
      const next = loopTo(clip, end - clip.start)
      return {
        project: refreshPlayers(
          replace(p, new Set([current.id]), (t) => ({
            ...t,
            clips: t.clips.map((c) => (c === clip ? next : c)),
          })),
        ),
        selection,
        message: 'Looped ' + clip.name + ' to bar ' + Number((grid.barsAt(end) + 1).toFixed(2)) + '.',
      }
    }
  }

  // Tracks
  const rename =
    raw.match(/^(?:please )?rename (.+?) (?:to|as) ["“']?(.+?)["”']?$/i) ||
    raw.match(
      /^(?:please )?(?:call|name|rename) (this(?: track)?|it|track \d+|.+? track) ["“']?(.+?)["”']?$/i,
    )
  if (rename) {
    const tracks = pointedAt(rename[1].toLowerCase(), p, selection)
    if (tracks.length !== 1) return say('Which track? Select it and say “rename this track to Verse vocal”.')
    const name = rename[2].trim().slice(0, 180)
    return {
      project: replace(p, idsOf(tracks), (t) => ({ ...t, name })),
      selection,
      message: 'Renamed ' + tracks[0].name + ' to ' + name + '.',
    }
  }
  const gone = s.match(
    /^(?:please )?(?:delete|remove|get rid of|erase) (?:the |my |this |that )?(.+?)(?: tracks?| parts?| players?)?$/,
  )
  if (
    gone &&
    !/\b(?:this|that|it|clip|region|notes?|chords?|marker|effects?|from|on|in|background|noise|silence)\b/.test(
      gone[1],
    )
  ) {
    const wanted = gone[1]
    const isWhole =
      p.tracks.some((t) => t.name.toLowerCase() === wanted) ||
      kinds.some(([re]) => wanted.replace(re, '').trim() === '') ||
      Object.values(roleWords).some((re) => wanted.replace(re, '').trim() === '') ||
      /^tracks? #?\d+(?:\s*(?:,|and|&|to|-)\s*#?\d+)*$/.test(wanted) ||
      /^(?:band|musicians)$/.test(wanted)
    if (isWhole) {
      const tracks = pointedAt(/^(?:band|musicians)$/.test(wanted) ? 'the band' : wanted, p, { trackId: '' })
      if (!tracks.length) return say('I can’t find that in this song.')
      if (tracks.length === p.tracks.length) return say('A song needs at least one track, so that one stays.')
      const ids = idsOf(tracks)
      return {
        project: refreshPlayers({
          ...p,
          tracks: p.tracks
            .filter((t) => !ids.has(t.id))
            .map((t) => (t.duck && ids.has(t.duck.source) ? { ...t, duck: undefined } : t)),
        }),
        selection: { trackId: p.tracks.find((t) => !ids.has(t.id))!.id },
        message: 'Deleted ' + nameTracks(tracks) + '.',
      }
    }
  }
  return hire(s, p, beat) ?? direct(s, p, selection)
}
