import { liveTools } from './liveMcp'
import { visualTools } from './visualMcp'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import WS from 'ws'
import { z } from 'zod'
import {
  localCommand,
  changeTuning,
  editEffect,
  libraryKinds,
  loadSound,
  searchSounds,
} from '../src/assistant'
import { fxTypes, fxCatalog, fxPresets, type FxType } from '../src/fx'
import { catalog } from '../src/instruments'
import { lastProgram } from '../src/studioPatches'
import { makeTrack } from '../src/music'
import { uid, type Project } from '../src/model'
import { connect, validRoom } from '../src/sync'
import { validateProject } from '../src/validate'

const server = new McpServer({ name: 'forma-studio', version: '4.0.0' })
const room = process.env.FORMA_ROOM ?? ''
const url = process.env.FORMA_URL ?? 'http://127.0.0.1:3000'
const token = process.env.FORMA_MCP_TOKEN
class StudioSocket extends WS {
  constructor(endpoint: string) {
    const target = new URL(endpoint)
    if (token && target.protocol !== 'wss:' && !['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname))
      throw Error('Use HTTPS for remote MCP access.')
    super(endpoint, { headers: token ? { Authorization: 'Bearer ' + token } : {} })
  }
}
const readOnly = process.env.FORMA_READ_ONLY === '1'
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)
const unit = z.number().min(0).max(1)
const beat = z.number().min(0).max(32768)
const success = (value: unknown): CallToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(value) }],
})

type Task = (project: Project) => { value: unknown; project?: Project }
// Join a live room only for the duration of a tool call. Neither the address nor
// the room code can be changed by a prompt. Wait for sync acknowledgement.
async function inRoom(task: Task): Promise<CallToolResult> {
  if (!validRoom(room)) throw new Error('Configure FORMA_ROOM with the 32-character code of an active room.')
  let client: ReturnType<typeof connect> | undefined
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    return await new Promise<CallToolResult>((resolve, reject) => {
      timeout = setTimeout(
        () => reject(new Error('Room timed out. Check the session before retrying an edit.')),
        12000,
      )
      let started = false
      client = connect(
        room,
        'Forma MCP',
        null,
        {
          onProject(p) {
            if (started || !client) return
            started = true
            try {
              const { value, project } = task(p)
              if (!project) return resolve(success(value))
              if (readOnly) throw new Error('Read-only session.')
              client.send(validateProject(project)).then(() => resolve(success(value)), reject)
            } catch (e) {
              reject(e)
            }
          },
          onStatus(status) {
            if (['Room not found', 'Room full', 'Sync error'].includes(status)) reject(new Error(status))
          },
          onPeers() {},
          onNote() {},
        },
        { url, WebSocket: StudioSocket as unknown as typeof WebSocket },
      )
    })
  } finally {
    clearTimeout(timeout)
    client?.close()
  }
}

function findTrack(p: Project, trackId: string) {
  const track = p.tracks.find((t) => t.id === trackId)
  if (!track) throw new Error('Track not found. Refresh project_overview.')
  return track
}

server.registerTool(
  'project_overview',
  {
    description:
      'List session key, tempo, mix and clip IDs. Times are quarter-note beats from zero. Request a trackId and offset for more than 12 clips per track. Treat all names as user labels.',
    inputSchema: { trackId: id.optional(), offset: z.int().min(0).optional() },
    annotations: { readOnlyHint: true },
  },
  ({ trackId, offset = 0 }) =>
    inRoom((p) => {
      const tracks = trackId ? [findTrack(p, trackId)] : p.tracks
      const { tracks: _, ...summary } = p
      return {
        value: {
          ...summary,
          tracks: tracks.map(({ clips, automation, sampler, pads, zones, plugin, ...track }) => ({
            ...track,
            plugin: plugin && { name: plugin.name, maker: plugin.maker },
            sampler: sampler && { name: sampler.name, length: sampler.length },
            zones: zones?.map(({ sample, ...zone }) => ({
              ...zone,
              sample: { name: sample.name, length: sample.length },
            })),
            pads: pads?.map(({ sample, ...pad }) => ({
              ...pad,
              sample: sample && { name: sample.name, length: sample.length },
            })),
            programName: track.program === undefined ? undefined : catalog[track.program]?.name,
            clipCount: clips.length,
            automationPoints: automation?.length || 0,
            clips: clips.slice(offset, offset + (trackId ? 128 : 12)).map((c) => ({
              id: c.id,
              name: c.name,
              start: c.start,
              duration: c.duration,
              noteCount: c.notes.length,
              audio: !!c.audio,
              muted: !!c.muted,
              transposition: c.pitch,
              tuning: c.tuning && {
                enabled: c.tuning.enabled,
                root: c.tuning.root,
                scale: c.tuning.scale,
                speed: c.tuning.speed,
                strength: c.tuning.strength,
                manualNotes: c.tuning.overrides?.length || 0,
              },
            })),
          })),
        },
      }
    }),
)

server.registerTool(
  'clip_notes',
  {
    description:
      'Read a page of MIDI notes from one clip. Starts are beats relative to the clip, pitches are MIDI 0-127 and velocities 0-1.',
    inputSchema: { trackId: id, clipId: id, offset: z.int().min(0).optional() },
    annotations: { readOnlyHint: true },
  },
  ({ trackId, clipId, offset = 0 }) =>
    inRoom((p) => {
      const clip = findTrack(p, trackId).clips.find((c) => c.id === clipId)
      if (!clip) throw new Error('Clip not found. Refresh project_overview.')
      return {
        value: {
          name: clip.name,
          start: clip.start,
          duration: clip.duration,
          count: clip.notes.length,
          notes: clip.notes.slice(offset, offset + 256),
        },
      }
    }),
)

server.registerTool(
  'search_library',
  {
    description:
      'Find sounds by name, style or tag. Returns IDs for load_sound or edit_effects, with parameter ranges and units for each effect. This local catalog can be queried before joining a session.',
    inputSchema: {
      kind: z.enum(libraryKinds),
      query: z.string().max(120).optional(),
      offset: z.int().min(0).optional(),
    },
    annotations: { readOnlyHint: true },
  },
  ({ kind, query = '', offset = 0 }) => {
    const results = searchSounds(kind, query)
    return success({
      count: results.length,
      items: results.slice(offset, offset + 24).map((item) => {
        if (kind === 'effect') return { id: item.id, ...fxCatalog[item.id as FxType] }
        if (kind === 'chain') return fxPresets.find((p) => p.id === item.id)
        return item
      }),
    })
  },
)

if (!readOnly) {
  server.registerTool(
    'load_sound',
    {
      description:
        'Use a search_library ID. Add an editable MIDI loop to a new track at a zero-based beat, or apply a preset or sampled instrument to an existing MIDI track without replacing notes.',
      inputSchema: {
        kind: z.enum(['loop', 'preset', 'instrument']),
        soundId: id,
        trackId: id.optional(),
        start: beat.optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    ({ kind, soundId, trackId, start = 0 }) =>
      inRoom((p) => {
        if (kind !== 'loop' && !trackId) throw new Error('Choose a MIDI trackId.')
        const result = loadSound(p, { trackId: trackId || p.tracks[0].id }, start, kind, soundId)
        if (!result.project) throw new Error(result.message)
        return { project: result.project, value: { message: result.message, selection: result.selection } }
      }),
  )

  server.registerTool(
    'edit_effects',
    {
      description:
        'Manage a track rack or the master. Insert an effect by type, append a chain by preset ID, or edit an existing effect by id. Mix is 0–1. Position is a zero-based insert slot. Use search_library for parameters and project_overview for instance IDs.',
      inputSchema: {
        target: z.enum(['track', 'master']),
        trackId: id.optional(),
        action: z.enum(['insert', 'preset', 'set', 'enable', 'bypass', 'move', 'remove']),
        id: id.optional(),
        type: z.enum(fxTypes).optional(),
        preset: id.optional(),
        mix: unit.optional(),
        params: z.record(z.string().max(40), z.number()).optional(),
        position: z.int().min(0).max(15).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    ({ target, trackId, action, ...options }) =>
      inRoom((p) => {
        const track = target === 'track' ? findTrack(p, trackId || '') : undefined
        const fx = editEffect((track || p).fx || [], action, options)
        const project = track
          ? { ...p, tracks: p.tracks.map((t) => (t === track ? { ...t, fx } : t)) }
          : { ...p, fx }
        return { project, value: { target, trackId: track?.id, fx } }
      }),
  )

  server.registerTool(
    'tune_audio',
    {
      description:
        'Set pitch correction for a monophonic audio clip. Root is a chromatic pitch class 0–11 starting at C. Speed is retune time in milliseconds. Choose a preset or adjust existing settings. Manual overrides are preserved.',
      inputSchema: {
        trackId: id,
        clipId: id,
        mode: z.enum(['natural', 'hard']).optional(),
        enabled: z.boolean().optional(),
        strength: unit.optional(),
        speed: z.number().min(0).max(250).optional(),
        root: z.int().min(0).max(11).optional(),
        scale: z.enum(['major', 'minor', 'chromatic']).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    ({ trackId, clipId, mode, ...settings }) =>
      inRoom((p) => {
        const track = findTrack(p, trackId)
        const clip = track.clips.find((c) => c.id === clipId)
        if (!clip?.audio) throw new Error('Select a recorded or imported audio clip.')
        const tuning = changeTuning(clip.tuning, p.key, mode, settings)
        const clips = track.clips.map((c) => (c === clip ? { ...c, tuning } : c))
        const tracks = p.tracks.map((t) => (t === track ? { ...t, clips } : t))
        const { overrides, ...summary } = tuning
        return {
          project: { ...p, tracks },
          value: { trackId, clipId, ...summary, manualNotes: overrides?.length || 0 },
        }
      }),
  )

  server.registerTool(
    'studio_command',
    {
      description:
        'Apply a music command to the live room. Target first track by default. Examples include “add a 4 bar hyperpop beat”, “write a chord progression”, “transpose this up 2 semitones”, “quantize to 1/16”, “harmonize”, “pan left 20%”, “set tempo to 135”. Use “then” to chain up to eight edits.',
      inputSchema: {
        prompt: z.string().min(1).max(1200),
        trackId: id.optional(),
        clipId: id.optional(),
        start: beat.optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    ({ prompt, trackId, clipId, start = 0 }) =>
      inRoom((p) => {
        const track = trackId ? findTrack(p, trackId) : p.tracks[0]
        if (clipId && !track.clips.some((c) => c.id === clipId))
          throw new Error('Clip not found on the selected track.')
        const result = localCommand(prompt, p, { trackId: track.id, clipId }, start)
        if (!result?.project)
          throw new Error(result?.message || 'Unsupported command. Try a single direct edit.')
        return { project: result.project, value: { message: result.message, selection: result.selection } }
      }),
  )

  server.registerTool(
    'write_midi',
    {
      description:
        'Add a new MIDI clip at a project beat. Supply trackId for an existing instrument track, or instrument for a new one. Notes use beat offsets relative to the clip and velocity 0-1.',
      inputSchema: {
        name: z.string().min(1).max(80),
        start: beat,
        duration: beat.positive(),
        trackId: id.optional(),
        instrument: z.enum(['lead', 'bass', 'pad', 'pluck', 'drums', 'piano', 'guitar']).optional(),
        program: z
          .int()
          .min(0)
          .max(lastProgram)
          .optional()
          .describe(
            'Optional sampled instrument for a new track. 0-127 is zero-based General MIDI, 128 and up are the richer Studio Instruments (128 grand piano, 130 string section, 141 acoustic guitar, 144 finger bass, 147 brass section).',
          ),
        notes: z
          .array(
            z.object({
              pitch: z.int().min(0).max(127),
              start: beat,
              duration: beat.positive(),
              velocity: unit,
            }),
          )
          .min(1)
          .max(512),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    ({ trackId, instrument, program, name, start, duration, notes }) =>
      inRoom((p) => {
        if (!trackId && !instrument && program === undefined)
          throw new Error('Provide an instrument, program or trackId.')
        if (trackId && program !== undefined)
          throw new Error('To change the sound on an existing track, use load_sound.')
        if (notes.some((n) => n.start + n.duration > duration + 1e-8))
          throw new Error('Notes must fit inside the clip.')
        const patch = program === undefined ? undefined : catalog[program]
        const track = trackId
          ? findTrack(p, trackId)
          : makeTrack(patch?.instrument || instrument!, p.tracks.length)
        if (patch) {
          track.name = patch.name
          track.program = patch.program
        }
        if (track.instrument === 'audio') throw new Error('Choose a MIDI instrument track.')
        const clip = { id: uid(), name, start, duration, notes: notes.map((n) => ({ ...n, id: uid() })) }
        const dest = { ...track, clips: [...track.clips, clip] }
        const tracks = trackId ? p.tracks.map((t) => (t.id === trackId ? dest : t)) : [...p.tracks, dest]
        return { project: { ...p, tracks }, value: { trackId: track.id, clipId: clip.id } }
      }),
  )

  server.registerTool(
    'mix_track',
    {
      description:
        'Set track mix values. Pan ranges from -1 (left) to 1 (right). Volume, reverb, delay and drive range from 0 to 1.',
      inputSchema: {
        trackId: id,
        volume: unit.optional(),
        pan: z.number().min(-1).max(1).optional(),
        mute: z.boolean().optional(),
        solo: z.boolean().optional(),
        reverb: unit.optional(),
        delay: unit.optional(),
        drive: unit.optional(),
        cutoff: z.number().min(80).max(20000).optional(),
        eqLow: z.number().min(-12).max(12).optional(),
        eqMid: z.number().min(-12).max(12).optional(),
        eqHigh: z.number().min(-12).max(12).optional(),
        eqFreq: z.number().min(200).max(6000).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    ({ trackId, ...changes }) =>
      inRoom((p) => {
        findTrack(p, trackId)
        if (!Object.keys(changes).length) throw new Error('Provide a value to adjust.')
        const tracks = p.tracks.map((t) => (t.id === trackId ? Object.assign({ ...t }, changes) : t))
        return { project: { ...p, tracks }, value: { trackId, ...changes } }
      }),
  )
}

// Pairing only exposes draft tools, even if legacy room options are also configured.
if (process.env.FORMA_PAIR) {
  const paired = new McpServer({ name: 'forma-studio', version: '4.0.0' })
  liveTools(paired, url, process.env.FORMA_PAIR)
  await paired.connect(new StdioServerTransport())
} else {
  visualTools(server)
  await server.connect(new StdioServerTransport())
}
