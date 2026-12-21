import { useMemo, useState } from 'react'
import { UsersRound } from 'lucide-react'
import type { S } from '../ui'
import { meter } from '../conductor'
import { Modal } from '../suite/widgets'
import { roles, type Role } from './model'
import { bands, roleNames, styles } from './styles'
import { addPlayers, chordChoices, fullBars, songEnd, type Length } from './band'
import { roleIcons } from './Panel'
import '../suite/workspace.css'
import './players.css'

export default function AddPlayers({ s }: S) {
  const p = s.project
  const fresh = p.tracks.every((t) => !t.clips.length)
  const [band, setBand] = useState(0)
  const [play, setPlay] = useState<Record<Role, string>>(bands[0].play)
  const [cast, setCast] = useState<Role[]>([...roles])
  const choices = useMemo(() => chordChoices(p), [p])
  const [chords, setChords] = useState('')
  const plain = !p.markers?.length && fresh
  const [length, setLength] = useState<Length>(fresh ? 8 : 'song')
  const [tempo, setTempo] = useState(fresh && !p.tempos?.length)
  const bpm = bands[band].bpm
  const picked =
    choices.find((c) => c.id === chords) || choices.find((c) => c.id === bands[band].chords) || choices[0]
  const auto = choices.some((c) => c.id === 'track' || c.id === 'heard')
  const chosen = chords || !auto ? picked : choices[0]
  const lengths: [Length, string][] = [
    ...(fresh ? [] : [['song', 'Whole song'] as [Length, string]]),
    [4, '4 bars'],
    [8, '8 bars'],
    [16, '16 bars'],
    [32, '32 bars'],
    ...(plain ? [['full', 'Full song'] as [Length, string]] : []),
  ]
  function add() {
    if (s.recording) {
      s.tell('Finish recording first.')
      return
    }
    try {
      const result = addPlayers(s.current.current, {
        play: Object.fromEntries(cast.map((r) => [r, play[r]])),
        length,
        chords: chosen.id,
        bpm: tempo && bpm !== p.bpm ? bpm : undefined,
        start: s.beat(),
      })
      if (!s.edit(result.project)) return
      const t = result.project.tracks.find((x) => x.id === result.tracks[0])!
      s.choose(t, t.clips[0])
      s.openPanel('Player')
      s.scrollTrack(t.id)
      s.seek(t.clips[0].start)
      s.show('')
      s.tell('Press Play to hear them')
    } catch (e) {
      s.tell((e as Error).message)
    }
  }
  const start = meter(p).bar(s.beat() + 1e-6) + 1
  return (
    <Modal title="Session players" close={() => s.show('')} width={720} cls="ap">
      <p className="ap-intro">
        Musicians who listen to your song. They follow the chords and sections, and play together.
      </p>
      <h3>Style</h3>
      <div className="ap-bands" role="group" aria-label="Band style">
        {bands.map((b, i) => (
          <button
            key={b.name}
            type="button"
            aria-pressed={band === i}
            onClick={() => {
              setBand(i)
              setPlay(b.play)
            }}
          >
            <b>{b.name}</b>
            <small>{b.info}</small>
          </button>
        ))}
      </div>
      <h3>Players</h3>
      <div className="ap-cast">
        {roles.map((role) => {
          const Icon = roleIcons[role],
            on = cast.includes(role)
          return (
            <div key={role} data-on={on}>
              <label>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() =>
                    setCast(
                      on
                        ? cast.filter((r) => r !== role)
                        : roles.filter((r) => r === role || cast.includes(r)),
                    )
                  }
                />
                <Icon size={19} />
                {roleNames[role]}
              </label>
              <select
                aria-label={roleNames[role] + ' style'}
                disabled={!on}
                value={play[role]}
                onChange={(e) => setPlay({ ...play, [role]: e.target.value })}
              >
                {Object.entries(styles[role]).map(([id, item]) => (
                  <option key={id} value={id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
          )
        })}
      </div>
      <h3>Chords in {p.key}</h3>
      <div className="ap-chords" role="group" aria-label="Chords">
        {choices.map((c) => (
          <button key={c.id} type="button" aria-pressed={chosen.id === c.id} onClick={() => setChords(c.id)}>
            <b>{c.name}</b>
            <small>{c.chords}</small>
          </button>
        ))}
      </div>
      <h3>Length</h3>
      <div className="ap-length" role="group" aria-label="Length">
        {lengths.map(([value, name]) => (
          <button key={value} type="button" aria-pressed={length === value} onClick={() => setLength(value)}>
            {name}
          </button>
        ))}
      </div>
      <p className="ap-note">
        {length === 'full'
          ? 'Lays out ' + fullBars + ' bars with an intro, verses, choruses, a bridge and an outro.'
          : length === 'song'
            ? 'Plays along with everything from bar 1 to bar ' +
              Math.max(4, Math.ceil(meter(p).barsAt(songEnd(p)))) +
              '.'
            : 'Starts at bar ' + start + ', where the playhead is.'}
      </p>
      <div className="ap-end">
        {bpm !== p.bpm && !p.tempos?.length && (
          <label className="checkbox">
            <input type="checkbox" checked={tempo} onChange={(e) => setTempo(e.target.checked)} />
            Set the tempo to {bpm} BPM
          </label>
        )}
        <button type="button" className="primary" disabled={!cast.length} onClick={add}>
          <UsersRound size={17} />
          {cast.length === 4
            ? 'Add the band'
            : cast.length > 1
              ? 'Add ' + cast.length + ' players'
              : cast.length
                ? 'Add ' + roleNames[cast[0]].toLowerCase()
                : 'Choose a player'}
        </button>
      </div>
    </Modal>
  )
}
