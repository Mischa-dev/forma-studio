import { Pair, Inputs, useAlternatives } from './sdk/Controls'
import { reviewScope, pairedPreview, loopCommand, localAtCap } from './sdk/musicReview'
import { excerpt } from './sdk/capture'
import type { Channels } from './sdk/media'
import type { Selection } from './model'
import { summary } from './cloud'
import { musicChanges } from './musicChanges'
import { repeatRequest } from './suite/assist/again'
import { findTools, followUp, plainly, redoing, undoing } from './suite/assist/words'
import { forceModel } from './assistantSyntax'
import { octaveRequest, selectNotes } from './phraseRequest'
import { home } from './home'
import { useBudget, Budget, ToolChoice } from './sdk/Budget'
import { memo, useMemo, useState, useRef, useEffect } from 'react'
import {
  LibraryBig,
  FileCode2,
  Play,
  ArrowUp,
  ArrowUpRight,
  RotateCcw,
  PanelRightClose,
  X,
  Drum,
  Layers2,
  Sparkles,
  Music2,
  Undo2,
  AudioLines,
  Lightbulb,
  KeyboardMusic,
  LoaderCircle,
  SlidersHorizontal,
} from 'lucide-react'
import { makeSampler, equalCuts } from './samplerVoice'
import { LogoIcon, Btn, type S } from './ui'
import type { Project } from './model'
import type { Command } from './suite/widgets'
const Ribbon = memo(function Ribbon() {
  const curves = Array.from({ length: 50 }, (_, i) => {
    const u = i / 49
    const path = Array.from({ length: 171 }, (_, j) => {
      const x = j / 170,
        k = 2 * Math.PI
      const y =
        85 +
        Math.sin(x * k * 1.86 - 1.4 + u * 3.75) * Math.sin(Math.PI * x) * 39 +
        Math.sin(x * 17 + u * 1.1) * 13 +
        Math.cos((x - 0.65) * 9 - u * 4.4) * Math.sin(x * 3.5) * 14 +
        Math.sin(x * 10 + 2.6) * u * 16
      return (j ? 'L' : 'M') + (x * 360).toFixed(1) + ',' + y.toFixed(2)
    }).join('')
    return <path d={path} key={i} strokeWidth={0.8} opacity={0.32 + Math.cos(u * 6.28) * 0.24 + u * 0.36} />
  })
  return (
    <div className="ribbon">
      <svg viewBox="0 0 360 170" preserveAspectRatio="none">
        <defs>
          <linearGradient id="lines" x1="0" x2="1">
            <stop stopColor="#92d944" stopOpacity=".3" />
            <stop offset=".23" stopColor="#c7ff70" />
            <stop offset=".54" stopColor="#c0ff54" />
            <stop offset=".83" stopColor="#d4ff8f" />
            <stop offset="1" stopColor="#95df39" stopOpacity=".3" />
          </linearGradient>
        </defs>
        <g fill="none" stroke="url(#lines)">
          {curves}
        </g>
      </svg>
    </div>
  )
})
interface Entry {
  prompt: string
  answer: string
  project?: Project
  at?: number
  source?: string
  target: string
  before?: Project
  changes?: string[]
  tools?: string[]
}
const Audition = ({ src }: { src: string }) =>
  src === 'error' ? <p>Preview unavailable</p> : <audio controls autoPlay src={src} />
function Changes({ list }: { list: string[] }) {
  if (!list.length) return null
  return (
    <ul className="edit-changes" aria-label="What changed">
      {list.slice(0, 7).map((text, i) => (
        <li key={i}>{text}</li>
      ))}
      {list.length > 7 && <li>And {list.length - 7} more</li>}
    </ul>
  )
}
function planLabel(p: Project, sel: Selection) {
  const t = p.tracks.find((t) => t.id === sel.trackId)
  return 'Draft · ' + (t?.name || p.name) + ' · ' + p.tracks.length + ' tracks'
}
export default function Assistant({ s }: S) {
  const [choice, attach] = useState<Channels>({})
  const [audience, scope] = useState('mix')
  const [draft, propose] = useState<{
    original: Project
    project: Project
    selection: Selection
    at: number
    answer: string
    intent?: string
    reviewTrack?: string
    reviewAt?: number
  }>()
  const [preview, listen] = useState('')
  const budget = useBudget(s.ai)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [s.ai])
  async function openTool(name: string) {
    const { commands } = await import('./MusicBridge')
    commands(s)
      .find((tool) => tool.name === name)
      ?.run()
  }
  async function audition(song: Project, at: number, trackId?: string) {
    setBusy(true)
    listen('')
    try {
      listen('data:audio/wav;base64,' + (await excerpt(song, at, trackId)).data)
    } catch {
      listen('error')
    } finally {
      setBusy(false)
    }
  }
  const draftChanges = useMemo(() => (draft ? musicChanges(draft.original, draft.project) : []), [draft])
  // Paired offers keep the agent's playhead. Local A/B always compares
  // full mixes. Sharing is a separate, explicitly labelled preview.
  const [anchor, setAnchor] = useState<{ project: Project; beat: number }>()
  useEffect(() => {
    if (!draft) setAnchor(undefined)
  }, [draft])
  const clipAt = draft ? reviewScope(draft.project, draft.selection, draft.at).at : 0
  const comparisonAt = !draft
    ? 0
    : anchor?.project === draft.project
      ? anchor.beat
      : draft.intent
        ? clipAt
        : pairedPreview(draft.project, draft.selection, draft.at, draft.original)
  const targetAudio =
    draft?.intent && (!draft.reviewTrack || draft.project.tracks.some((t) => t.id === draft.reviewTrack))
      ? reviewScope(draft.project, draft.selection, draft.at, draft.reviewTrack, draft.reviewAt)
      : undefined
  async function review() {
    if (!draft?.intent || !targetAudio || busy || budget.exhausted || s.current.current !== draft.original)
      return
    const call = (active.current = new AbortController())
    setBusy(true)
    listen('')
    try {
      const { perform, suggestions } = await import('./sdk/perform')
      const target = targetAudio
      const audio = await excerpt(draft.project, target.at, draft.reviewTrack)
      const media = [
        { ...audio, label: audio.label.replace('Selected track', target.label.split(' from beat')[0]) },
      ]
      const library = await suggestions(draft.intent)
      if (s.current.current !== draft.original) return
      const plan = await budget.post(
        {
          model,
          media,
          song: {
            ...summary(draft.project, draft.selection, target.at),
            library,
          },
          prompt: (
            'Listen to this already edited draft. Suggest only further refinements, or return empty actions if satisfied. Original request: ' +
            draft.intent
          ).slice(0, 2000),
        },
        call.signal,
      )
      const r = await perform(plan, draft.project, draft.selection, target.at, model)
      call.signal.throwIfAborted()
      if (s.current.current !== draft.original) return
      propose({
        ...draft,
        project: r.project ?? draft.project,
        selection: r.selection ?? draft.selection,
        answer: 'Sent draft · ' + media[0].label + ' — ' + (r.message || 'Review the draft.'),
      })
    } catch (err) {
      propose({
        ...draft,
        answer:
          (call.signal.aborted
            ? 'Request cancelled.'
            : err instanceof Error
              ? err.message
              : 'Review unavailable.') + ' Your previous draft is intact.',
      })
    } finally {
      active.current = null
      setBusy(false)
    }
  }
  function commit() {
    if (!draft || s.current.current !== draft.original || !s.edit(draft.project)) return
    set((list) =>
      [
        ...list,
        {
          prompt: draft.intent || 'Suggested changes',
          answer: 'Applied the changes.',
          target: s.track.name,
          at: comparisonAt,
          before: draft.original,
          project: s.current.current,
          changes: draftChanges,
        },
      ].slice(-24),
    )
    const track = draft.project.tracks.find((t) => t.id === draft.selection.trackId)
    if (track) {
      s.choose(
        track,
        track.clips.find((c) => c.id === draft.selection.clipId),
      )
      s.scrollTrack(track.id)
    }
    propose(undefined)
    listen('')
  }
  const [model, selectModel] = useState('')
  const [prompt, type] = useState('')
  const [entries, set] = useState<Entry[]>([])
  const [busy, setBusy] = useState(false)
  const alternatives = useAlternatives(
    s.project,
    draft,
    (v) => {
      listen('')
      propose(v)
    },
    busy,
  )
  const log = useRef<HTMLDivElement>(null),
    input = useRef<HTMLTextAreaElement>(null)
  const c = s.clip,
    t = s.track
  const target = c?.name || t.name
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [entries, busy])
  const lastEdit = useRef('')
  async function submit(text: string) {
    let prompt = text.trim()
    const again = !model && followUp(prompt)
    const repeated = again && repeatRequest(lastEdit.current, again)
    if (again && !repeated) {
      type('')
      set([
        ...entries,
        { prompt, answer: 'Say what to change, such as “make the drums a bit louder”.', target },
      ])
      return
    }
    if (repeated) prompt = repeated
    if (!prompt || busy || draft || (model && budget.exhausted && !localAtCap(prompt, !!c))) return
    const call = (active.current = model ? new AbortController() : null)
    attach({})
    scope('mix')
    type('')
    setBusy(true)
    const entry = { prompt: text.trim(), answer: '', target }
    // A request that came to nothing goes back in the box, unless something new is there.
    const giveBack = () => type((now) => now || text.trim())
    set([...entries, entry])
    try {
      const command = prompt.toLowerCase().replace(/[.!?]+$/, '')
      // Resolve synchronously, while the piano roll still owns this selection.
      const layer = !model && !forceModel.test(prompt) && octaveRequest(prompt)
      if (layer) {
        const answer = typeof layer === 'string' ? layer : (s.previewOctave.current?.(layer) ?? selectNotes)
        set([...entries, { ...entry, answer, source: 'Local' }])
        return
      }
      const browse = command.match(
        /^(?:please )?(?:find|browse|look for|search(?: for)?|show)(?: me)?(?: some| a| an| the)?(?: (.+?))? (samples?|sounds?|one[ -]shots?|loops?|instruments?)(?: for (.+))?$/,
      )
      if (!model && browse) {
        const match = browse[3] || browse[1] || ''
        const category = browse[2].startsWith('loop')
          ? 'Loops'
          : browse[2].startsWith('instrument')
            ? 'Instruments'
            : browse[2].startsWith('sound')
              ? 'All'
              : 'Samples'
        set([
          ...entries,
          {
            ...entry,
            answer:
              'Opened ' +
              category.toLowerCase() +
              (match ? ' matching “' + match + '”.' : '.') +
              ' Preview with Play and use + to add a track.',
          },
        ])
        s.openSounds(category, match)
        return
      }
      const chop = command.match(
        /^(?:please )?(?:chop|slice|cut) (?:this(?: clip| sample| vocal)?|it|the selection)(?: (?:up|evenly))?(?: (?:into|in) (\d+)(?: equal)?(?: pieces| slices| parts| chops)?)?$/,
      )
      const sample =
        /^(?:please )?(?:(?:play|use|load|map) (?:this|it)(?: clip| sample)? (?:on|as|in|into) (?:a |an |the )?(?:instrument|sampler|keyboard)|(?:turn|make) (?:this|it)(?: clip| sample)? (?:into )?(?:a |an )?(?:instrument|sampler))$/.test(
          command,
        )
      if (!model && (chop || sample)) {
        if (!c?.audio) {
          set([...entries, { ...entry, answer: 'Select a recorded or imported audio clip first.' }])
          return
        }
        const slices = Number(chop?.[1] || 8)
        if (chop && (slices < 2 || slices > 64)) {
          set([...entries, { ...entry, answer: 'Choose between 2 and 64 slices.' }])
          return
        }
        const part = makeSampler(c, s.project.bpm, s.project.tracks.length)
        if (chop) {
          part.mapping.mode = 'slice'
          part.mapping.cuts = equalCuts(slices)
        }
        s.adopt(part, 'Sampler')
        set([
          ...entries,
          {
            ...entry,
            answer: chop
              ? 'Made ' + slices + ' playable slices starting on C4. Drag the cut lines to refine them.'
              : 'Mapped this sample to the keyboard. C4 plays the original pitch.',
            project: s.current.current,
          },
        ])
        return
      }
      const simple = plainly(command)
      if (undoing.test(simple) || redoing.test(simple) || /^(undo|redo) (last )?edit$/.test(simple)) {
        const redo = simple.startsWith('redo')
        const available = redo ? s.history.next.length : s.history.past.length
        if (available) s.undo(redo)
        set([
          ...entries,
          {
            ...entry,
            answer: available
              ? redo
                ? 'Redid the last edit.'
                : 'Undid the last edit.'
              : 'There’s no edit to ' + (redo ? 'redo.' : 'undo.'),
          },
        ])
        return
      }
      if (c && loopCommand.test(command)) {
        s.patch({ loopStart: c.start, loopEnd: c.start + c.duration })
        s.setLoop(true)
        s.seek(c.start)
        set([
          ...entries,
          {
            ...entry,
            answer: 'Set the loop to ' + c.name + '. Press Play to hear it.',
            project: s.current.current,
          },
        ])
        return
      }
      const { ask } = await import('./assistant')
      const selection = { trackId: t.id, clipId: c?.id }
      const beat = s.beat()
      const result = await (async () => {
        if (!model) return ask(prompt, s.project, selection, beat)
        const { perform, suggestions } = await import('./sdk/perform')
        const media = choice.audio
          ? [
              await excerpt(
                s.project,
                audience === 'region' && c ? c.start : beat,
                audience === 'mix' ? undefined : t.id,
              ),
            ]
          : undefined
        const library = await suggestions(prompt)
        if (s.current.current !== s.project) throw Error('Song changed. Try again.')
        const plan = await budget.post(
          {
            model,
            prompt,
            media,
            song: { ...summary(s.project, selection, beat), library },
            history: entries
              .filter((e) => e.source === model)
              .slice(-4)
              .map((e) => [e.prompt, e.answer.slice(0, 600)]),
          },
          call!.signal,
          () => s.current.current === s.project,
        )
        const reply = await perform(plan, s.project, selection, beat, model)
        call!.signal.throwIfAborted()
        if (media) reply.message = 'Sent · ' + media[0].label + ' — ' + reply.message
        return reply
      })()
      if (s.current.current !== s.project && result.project) {
        set([
          ...entries,
          {
            ...entry,
            answer: 'The song changed while I was working. Send that again to use the latest version.',
          },
        ])
        giveBack()
        return
      }
      if (model && result.project) {
        const next = result.selection || selection
        const at =
          result.project.tracks.find((t) => t.id === next.trackId)?.clips.find((c) => c.id === next.clipId)
            ?.start ?? beat
        propose({
          original: s.project,
          project: result.project,
          selection: next,
          at,
          intent: prompt,
          reviewTrack: choice.audio && audience !== 'mix' ? t.id : undefined,
          reviewAt:
            choice.audio && audience !== 'mix' ? (audience === 'region' && c ? c.start : beat) : undefined,
          answer: planLabel(result.project, next),
        })
        set(
          [...entries, { ...entry, answer: result.message || 'Review the draft.', source: model }].slice(-24),
        )
        return
      }
      if (result.project) {
        listen('')
        if (!s.edit(result.project)) {
          set([
            ...entries,
            { ...entry, answer: 'That would exceed the song or clip limit. Try a smaller edit.' },
          ])
          return
        }
        if (result.selection) {
          const selection = result.selection
          const track = result.project.tracks.find((x) => x.id === selection.trackId)
          if (track) {
            s.choose(
              track,
              track.clips.find((x) => x.id === selection.clipId),
            )
            s.scrollTrack(track.id)
          }
        }
      }
      const tools: Command[] = result.unmatched
        ? findTools(prompt, (await import('./MusicBridge')).commands(s))
        : []
      // A plain “less” turns the last request around, so remember what was typed first.
      if (result.project && again !== 'less') lastEdit.current = prompt
      const changes = result.project ? musicChanges(s.project, s.current.current) : []
      set(
        [
          ...entries,
          {
            ...entry,
            tools: tools.map((tool) => tool.name),
            before: result.project ? s.project : undefined,
            // One change is already said in the answer.
            changes: changes.length > 1 ? changes : undefined,
            answer: tools.length
              ? 'This one needs a tool where you can choose and check the result.'
              : result.message,
            at:
              result.project?.tracks
                .find((t) => t.id === result.selection?.trackId)
                ?.clips.find((c) => c.id === result.selection?.clipId)?.start ??
              c?.start ??
              0,
            project: result.project ? s.current.current : undefined,
            source: result.source,
          },
        ].slice(-24),
      )
    } catch (err) {
      giveBack()
      set([
        ...entries,
        {
          ...entry,
          answer: call?.signal.aborted
            ? 'Request cancelled. No edits applied.'
            : model
              ? err instanceof Error
                ? err.message
                : 'Model request failed'
              : 'I couldn’t complete that edit. Try “add a hyperpop beat” or “transpose up 3 semitones”.',
        },
      ])
    } finally {
      active.current = null
      setBusy(false)
      input.current?.blur()
    }
  }
  const canLayer =
    !model &&
    c &&
    !c.audio &&
    s.panel === 'Piano Roll' &&
    !s.folded &&
    t.instrument !== 'drums' &&
    t.mapping?.mode !== 'slice'
  const suggestions =
    !c && !t.clips.length
      ? ([
          [KeyboardMusic, 'Write a chord progression'],
          [Music2, 'Add acoustic guitar'],
          [Drum, 'Add a hyperpop beat'],
          [Layers2, 'Add an indie band'],
        ] as const)
      : c?.audio
        ? ([
            [AudioLines, 'Hard tune this to the song key'],
            [Music2, 'Transpose up 3 semitones'],
            [SlidersHorizontal, 'Add a compressor'],
            [KeyboardMusic, 'Slice this into 8 pieces'],
          ] as const)
        : ([
            [Music2, 'Transpose up 3 semitones'],
            [Layers2, 'Harmonize this melody'],
            [Drum, 'Add a hyperpop beat'],
            canLayer
              ? ([Layers2, 'Layer an octave below'] as const)
              : ([Sparkles, 'Make it dreamier'] as const),
          ] as const)
  return (
    <aside className={'assistant' + (!s.ai ? ' hidden' : '')}>
      <div className="assist-head">
        <button className="side-tab" onClick={() => s.openSounds()}>
          <LibraryBig size={16} />
          Sounds
        </button>
        <button className="side-tab active">
          <LogoIcon size={18} />
          Assistant
        </button>
        <div className="grow" />
        {entries.length > 0 && (
          <Btn
            label="Clear conversation"
            icon={RotateCcw}
            size={15}
            disabled={busy}
            onClick={() => set([])}
          />
        )}
        <Btn label="Hide assistant" icon={PanelRightClose} size={17} onClick={() => s.setAi(false)} />
      </div>
      {entries.length === 0 ? (
        <div className="welcome">
          <Ribbon />
          <div className="intro">
            <h2>How can I help?</h2>
            <p>Tell me what you want to change, or try one of these ideas.</p>
            <div className="ideas">
              <button onClick={() => s.show('code')}>
                <FileCode2 size={16} />
                <span>Write a whole song as code</span>
                <ArrowUpRight size={15} />
              </button>
              {suggestions.map(([Icon, text]) => (
                <button key={text} onClick={() => submit(text)}>
                  <Icon size={16} />
                  <span>{text}</span>
                  <ArrowUpRight size={15} />
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div ref={log} className="messages">
          {entries.map(({ prompt, answer, project, source, target, at, before, changes, tools }, i) => (
            <div className="entry" key={i}>
              <span>{target}</span>
              <p className="question">{prompt}</p>
              <div className="author">
                <LogoIcon size={16} />
                Assistant <small>{source}</small>
              </div>
              {answer ? <p>{answer}</p> : <LoaderCircle size={15} className="loading" />}
              {changes && <Changes list={changes} />}
              {!!tools?.length && (
                <div className="reply-actions">
                  {tools.map((name) => (
                    <button key={name} onClick={() => void openTool(name)}>
                      <ArrowUpRight size={13} />
                      {name.split(' · ')[0]}
                    </button>
                  ))}
                </div>
              )}
              {project === s.project && (
                <div className="reply-actions">
                  {at !== undefined && before && (
                    <button
                      disabled={busy || s.recording}
                      onClick={() => {
                        if (s.playing) s.togglePlay()
                        void audition(before, at)
                      }}
                    >
                      <Play size={12} />
                      Hear before
                    </button>
                  )}
                  {at !== undefined && (
                    <button
                      disabled={s.recording}
                      onClick={() => {
                        s.seek(at)
                        if (!s.playing) s.togglePlay()
                      }}
                    >
                      <Play size={12} />
                      Hear edit
                    </button>
                  )}
                  <button onClick={() => s.undo()}>
                    <Undo2 size={13} />
                    Undo edit
                  </button>
                </div>
              )}
              {project === s.project && !draft && i === entries.length - 1 && preview && (
                <Audition src={preview} />
              )}
            </div>
          ))}
        </div>
      )}
      {alternatives}
      {model && (
        <Budget
          state={budget}
          busy={busy}
          cancel={active.current ? () => active.current?.abort() : undefined}
        />
      )}
      {draft && (
        <div className="agent-review">
          <strong>{draft.answer}</strong>
          <Changes list={draftChanges} />
          {draft.original !== s.project ? (
            <p>Song changed. Discard and request a fresh draft.</p>
          ) : (
            <>
              {clipAt !== draft.at && (
                <label>
                  Compare from
                  <select
                    aria-label="Compare from"
                    disabled={busy}
                    value={comparisonAt}
                    onChange={(e) => {
                      listen('')
                      setAnchor({ project: draft.project, beat: Number(e.target.value) })
                    }}
                  >
                    <option value={draft.at}>Original position · {draft.at.toFixed(2)}</option>
                    <option value={clipAt}>Draft clip · {clipAt.toFixed(2)}</option>
                  </select>
                </label>
              )}
              <div>
                <button disabled={busy} onClick={() => audition(draft.original, comparisonAt)}>
                  Hear original
                </button>
                <button disabled={busy} onClick={() => audition(draft.project, comparisonAt)}>
                  Hear draft
                </button>
                <button
                  disabled={busy}
                  onClick={() => audition(draft.project, comparisonAt, draft.selection.trackId)}
                >
                  Solo draft track
                </button>
              </div>
              {preview && <Audition src={preview} />}
              {draft.intent && !budget.tools && home.mediaModels[model]?.audio && (
                <>
                  <small>
                    {targetAudio ? targetAudio.label + ' · up to 8 seconds' : 'Isolated track unavailable'}
                  </small>
                  <button
                    disabled={busy || !targetAudio}
                    onClick={() => targetAudio && audition(draft.project, targetAudio.at, draft.reviewTrack)}
                  >
                    Preview shared excerpt
                  </button>
                  <button disabled={busy || !targetAudio || budget.exhausted} onClick={review}>
                    {draft.reviewTrack
                      ? 'Send isolated draft track for review · 1 request'
                      : 'Send draft mix for review · 1 request'}
                  </button>
                </>
              )}
              <button disabled={busy || s.recording} onClick={commit}>
                Apply changes
              </button>
            </>
          )}
          <button
            disabled={busy}
            onClick={() => {
              propose(undefined)
              listen('')
            }}
          >
            Discard
          </button>
        </div>
      )}
      {s.ai && !busy && !draft && (
        <Pair
          key={s.room || 'local'}
          project={home.hosted && s.status === 'Live' ? s.room || undefined : undefined}
          kind="music"
          catalog={(v) => v.project}
          base={{
            project: s.project,
            selection: { trackId: t.id, clipId: c?.id } as Selection,
            beat: s.beat(),
          }}
          current={() => s.project === s.current.current}
          outline={(v, page, at) => summary(v.project, v.selection, at ?? v.beat, page)}
          render={async (v, _, at, isolate) => {
            const track = isolate ? v.project.tracks[isolate - 1] : undefined
            if (isolate && !track) throw Error('Invalid isolation target.')
            return [await excerpt(v.project, at ?? v.beat, track?.id)]
          }}
          draft={async (v, actions) => {
            const { perform } = await import('./sdk/perform')
            const result = await perform({ actions, answer: '' }, v.project, v.selection, v.beat, 'Agent')
            return { ...v, project: result.project ?? v.project, selection: result.selection ?? v.selection }
          }}
          made={(v, result) => {
            const project = result.project as typeof v.project
            const track = project.tracks.find((t) => t.id === v.selection.trackId) ?? project.tracks[0]
            const clip = track?.clips.find((c) => c.id === v.selection.clipId)
            return { ...v, project, selection: { trackId: track?.id, clipId: clip?.id } }
          }}
          offer={(v, answer) => propose({ original: s.project, ...v, at: v.beat, answer })}
        />
      )}
      {!draft && !!home.models.length && (
        <div className="model-choice">
          <select
            aria-label="Assistant model"
            disabled={busy}
            value={model}
            onChange={(e) => {
              scope('mix')
              budget.mode(false)
              selectModel(e.target.value)
              attach({})
            }}
          >
            <option value="">Built-in helper</option>
            {home.models.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          {model && <p>Uses API credit. Shares prompt, recent chat, song details and selected MIDI.</p>}
          {model && (
            <ToolChoice
              state={budget}
              busy={busy}
              clearMedia={() => {
                attach({})
                scope('mix')
              }}
            />
          )}
          <Inputs
            kind="music"
            choice={choice}
            caps={budget.tools ? {} : home.mediaModels[model] || {}}
            disabled={busy}
            set={attach}
          />
          {choice.audio && (
            <select
              disabled={busy}
              value={audience}
              onChange={(e) => scope(e.target.value)}
              aria-label="Audio excerpt"
            >
              <option value="mix">Full mix at playhead</option>
              <option value="solo">Selected track at playhead</option>
              <option value="region" disabled={!c}>
                Selected track from region start
              </option>
            </select>
          )}
        </div>
      )}
      {!draft && (
        <div className="compose">
          <div className="target">
            <b style={{ background: t.color }} />
            {target}
            {c && (
              <button title="Use whole track" onClick={() => s.choose(t)}>
                <X size={12} />
              </button>
            )}
          </div>
          <textarea
            aria-label="Ask assistant"
            ref={input}
            rows={2}
            placeholder="Say what you want to change…"
            maxLength={1000}
            value={prompt}
            onChange={(e) => type(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submit(prompt)
              }
            }}
          />
          <div>
            <button className="tip" title="Show the studio guide" onClick={() => s.show('help')}>
              <Lightbulb size={14} />
              Tips
            </button>
            <button
              className="send"
              aria-label="Send message"
              disabled={!prompt.trim() || busy || (!!model && budget.exhausted && !localAtCap(prompt, !!c))}
              onClick={() => submit(prompt)}
            >
              <ArrowUp size={17} strokeWidth={2.4} />
            </button>
          </div>
        </div>
      )}
    </aside>
  )
}
