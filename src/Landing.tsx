import { useState, useRef, useEffect, lazy, Suspense } from 'react'
import { Bug, Disc3, ArrowUpRight, AudioLines, Minus, Plus, Check } from 'lucide-react'
import { home } from './home'
import { openReport } from './report/report'
import { Tiles, LocalProjects, Credits } from './suite/Workspaces'
import { SignIn } from './House'

const tones = { Lime: '#c0fa69', Sky: '#80d6ff', Iris: '#beacff', Rose: '#ffa1be', Mango: '#ffac6c' }
function paint(name: string) {
  const color = tones[name as keyof typeof tones] || tones.Lime
  document.documentElement.style.setProperty('--lime', color)
}
const initial = localStorage.getItem('forma-accent') || 'Lime'
paint(initial)
export function Palette() {
  const [tone, set] = useState(() => localStorage.getItem('forma-accent') || initial)
  return (
    <div className="welcome-swatches" aria-label="Studio accent" role="group">
      {Object.entries(tones).map(([name, color]) => (
        <button
          key={name}
          style={{ backgroundColor: color }}
          aria-label={name + ' accent'}
          title={name}
          aria-pressed={tone === name}
          onClick={() => {
            paint(name)
            set(name)
            localStorage.setItem('forma-accent', name)
          }}
        >
          {tone === name && <Check size={13} strokeWidth={3} />}
        </button>
      ))}
    </div>
  )
}

const white = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23]
const keymap = 'awsedftgyhujkolp'
const notes = 'C C♯ D D♯ E F F♯ G G♯ A A♯ B'.split(' ')
function Synth() {
  const ctx = useRef<AudioContext | null>(null)
  const [oct, o] = useState(3),
    [tone, t] = useState(45),
    [tail, r] = useState(35)
  const [key, k] = useState(-1)
  function hit(n: number) {
    const c = (ctx.current ??= new AudioContext())
    void c.resume()
    const a = c.createOscillator(),
      b = c.createOscillator(),
      f = c.createBiquadFilter(),
      v = c.createGain()
    const now = c.currentTime,
      hz = 440 * 2 ** ((n + 12 * (oct + 1) - 69) / 12)
    a.type = 'triangle'
    b.type = 'sawtooth'
    a.frequency.value = hz
    b.frequency.value = hz * 2.003
    a.connect(f)
    b.connect(f)
    f.connect(v)
    v.connect(c.destination)
    f.frequency.setValueAtTime(hz * (1 + tone * 0.12), now)
    f.frequency.exponentialRampToValueAtTime(hz * 0.8, now + 0.35)
    v.gain.setValueAtTime(0, now)
    v.gain.linearRampToValueAtTime(0.13, now + 0.008)
    const end = now + 0.2 + tail * 0.024
    v.gain.exponentialRampToValueAtTime(0.0001, end)
    a.start()
    b.start()
    a.stop(end)
    b.stop(end)
    k(n)
  }
  useEffect(() => {
    function down(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.repeat ||
        (e.target instanceof HTMLElement &&
          (e.target.isContentEditable || e.target.matches('input, select, textarea'))) ||
        document.querySelector('dialog[open]')
      )
        return
      const n = keymap.indexOf(e.key.toLowerCase())
      if (n >= 0) hit(n)
    }
    const up = () => k(-1)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', up)
    }
  })
  function piano(n: number, black = false) {
    const name = notes[n % 12] + (oct + Math.floor(n / 12))
    return (
      <button
        aria-label={name}
        key={n}
        className={(black ? 'ebony ' : 'ivory ') + (key === n ? 'lit' : '')}
        onPointerDown={() => hit(n)}
        onPointerLeave={() => k(-1)}
        onPointerUp={() => k(-1)}
        onPointerCancel={() => k(-1)}
        onClick={(e) => {
          if (!e.detail) {
            hit(n)
            setTimeout(() => k(-1), 200)
          }
        }}
      />
    )
  }
  return (
    <div className="synth-wrap">
      <div className="welcome-instrument">
        <div className="face">
          <div className="welcome-display">
            <div>
              <b>01 / GLASS</b>
              <span>{key < 0 ? 'FM–01' : notes[key % 12] + (oct + Math.floor(key / 12))}</span>
            </div>
            <svg viewBox="0 0 240 64" preserveAspectRatio="none" aria-hidden="true">
              {Array.from({ length: 15 }, (_, i) => (
                <polyline
                  key={i}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.1"
                  points={Array.from({ length: 241 }, (_, x) => {
                    const u = x / 240,
                      phase = u * 6.28 * (1.75 + Math.max(key, 0) / 16) + i * 0.125
                    return (
                      x +
                      ',' +
                      (32 +
                        Math.sin(Math.PI * u) *
                          (Math.sin(phase) * (17 + tone * 0.09) + Math.sin(phase * 2.2 + i * 0.18) * 7))
                    )
                  }).join(' ')}
                />
              ))}
            </svg>
          </div>
          {(['Tone', 'Decay'] as const).map((name, i) => (
            <label className="welcome-dial" key={name}>
              <span style={{ transform: 'rotate(' + ((i ? tail : tone) - 50) * 2.6 + 'deg)' }} />
              <input
                type="range"
                value={i ? tail : tone}
                onChange={(e) => (i ? r : t)(Number(e.target.value))}
              />
              {name}
            </label>
          ))}
          <div className="speaker" />
        </div>
        <div className="strip">
          <b>
            <i className="logomark" />
            Forma
          </b>
          <span>POLY SYNTH</span>
          <div />
          <button aria-label="Octave down" disabled={oct <= 1} onClick={() => o(oct - 1)}>
            <Minus size={13} />
          </button>
          OCT {oct}
          <button aria-label="Octave up" disabled={oct >= 6} onClick={() => o(oct + 1)}>
            <Plus size={13} />
          </button>
        </div>
        <div className="pkeys">
          {white.map((n, i) => (
            <div key={n}>
              {piano(n)}
              {white[i + 1] === n + 2 && piano(n + 1, true)}
            </div>
          ))}
        </div>
      </div>
      <div className="try">
        <AudioLines size={15} /> Play the keys <span>or use A – P on your keyboard</span>
      </div>
    </div>
  )
}
const Release = lazy(() => import('./release/Release'))
export function Landing() {
  const [release, showRelease] = useState(false)
  const locked = home.hosted && !home.user
  function jumpToProjects() {
    const library = document.getElementById('recent')
    library?.focus({ preventScroll: true })
    library?.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }
  const projects = (
    <button className="s-my-projects" type="button" aria-controls="recent" onClick={jumpToProjects}>
      My projects
    </button>
  )
  return (
    <div className={'landing creative' + (locked ? ' locked' : '')}>
      <div className="front">
        <nav>
          <b>
            <i className="logomark" />
            Forma
          </b>
          <span className="suite-edition">Creative suite</span>
          {!locked && projects}
          <Palette />
          <button type="button" title="Report a problem" aria-label="Report a problem" onClick={openReport}>
            <Bug size={18} />
          </button>
        </nav>
        <section className="lead">
          <div>
            {locked ? (
              <SignIn />
            ) : (
              <>
                <small>
                  <i /> IN YOUR BROWSER
                </small>
                <h1>
                  Create.
                  <br />
                  <em>Together.</em>
                </h1>
                <p>
                  Make the music, design the cover and cut the video. One shared studio, from the first idea
                  to the final mix.
                </p>
                <div className="s-start-actions">
                  <button
                    className="primary launch"
                    onClick={() => location.assign('/?studio' + location.hash)}
                  >
                    Open studio <ArrowUpRight size={20} />
                  </button>
                  {projects}
                </div>
              </>
            )}
          </div>
          <Synth />
        </section>
        <section className="s-hub">
          <div className="s-home-line">
            <h2>Workspaces</h2>
            {!locked && (
              <button type="button" className="s-release-link" onClick={() => showRelease(true)}>
                <Disc3 size={15} />
                Release kit <ArrowUpRight size={13} />
              </button>
            )}
          </div>
          <Tiles locked={locked} />
        </section>
        {!locked && <LocalProjects key={Number(release)} />}
        <Credits />
        {release && (
          <Suspense fallback={null}>
            <Release close={() => showRelease(false)} />
          </Suspense>
        )}
      </div>
    </div>
  )
}
