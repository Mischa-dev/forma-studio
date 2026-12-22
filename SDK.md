# Working with an agent in Forma

## Try it in the editor

Open **Assistant** in Music or **Ask Forma** in Photo, Video or Boards. Select something first. Choose a configured hosted model and check what to share for this request. Leave the boxes empty for an outline alone. With no server keys, you can use local commands or connect an external client.

| Editor | Optional input | A useful first request |
| --- | --- | --- |
| Music | Up to eight seconds of the mix from the playhead | “Keep my bass line. Repeat it once and change the last two notes of the copy to answer the vocal.” |
| Photo | JPEG of the visible composition | “Place a small editable title in the negative space. Preserve the subject and the crop.” |
| Video | Up to three frames from the playhead, two seconds apart, and optionally eight seconds of the mix | “Check whether the title covers the face during this shot. Move it and ease it in.” |
| Boards | Overview of the board and optionally the first selected visible audio card under 32 MB, from its trim point | “Group the references into a three-column storyboard. Add a note about the transition.” |

Compare the proposal with your original. For audio-capable Music models, or after sharing visual workspace media, the **Send draft** button requests one more pass on the rendered proposal. This uses another API request and can change the draft. Apply when ready or discard. A collaborator changing the source project invalidates a pending proposal. Applying a batch makes one undo step.

The outline includes names, settings and selection details. Music includes up to 180 selected notes and four recent exchanges with the chosen provider model. Visual outlines prioritize selected items within 48 entries. Text excerpts are optional. Visible words in images and voices in mixes travel with those previews. Audio can include other tracks. Excerpts are snapshots. There is no continuous screen, microphone or playback feed.

## Configure hosted models

Follow [RED-HAT.md](RED-HAT.md) for local accounts, provider keys, API base addresses and request limits. Put keys in the server environment. Keep secrets out of the repository, prompts and browser. Check provider terms, age requirements, data handling and spending limits.

Forma recognizes common OpenAI vision models, Claude vision families and OpenAI gpt-audio and GPT-4o audio variants by name. This is a hint rather than a live capability probe. Use a model supporting text output through Chat Completions or Anthropic Messages. Anthropic receives JPEG blocks only. Ollama's existing local integration uses text.

For other compatible endpoints, list the **exact displayed names** separated by commas in FORMA_IMAGE_MODELS or FORMA_AUDIO_MODELS. For example, if the endpoint documents both formats for the configured model, set both variables to `Compatible / your-model-id`. The endpoint must support image_url data URLs or input_audio WAV respectively. A provider may reject a format or return an invalid plan. Choose another model or uncheck media to retry. The application does not silently resubmit. Each input supports at most four attachments within a 4.8 MB request including base64 and JSON.

## Pair one editor with an external agent

1. Open the assistant, choose **Connect an agent**, select any media permissions and create a pairing code. The outline is always shared. Only share the code with a client you trust.
2. Configure that client's local stdio MCP server to run Node 24 with the absolute path to the included `mcp.mjs` as its argument. In a source checkout use `npm run --silent mcp` after installing dependencies. Supply the server environment below using your client's private settings.
3. Keep the editor open. Ask the agent to inspect, draft, review and offer. Apply or discard inside Forma.

| Variable | Value |
| --- | --- |
| FORMA_URL | The same HTTPS origin as the browser, or http://127.0.0.1:3000 locally |
| FORMA_PAIR | The single-use code from the editor |
| FORMA_READ_ONLY | Optional. Set to 1 to expose read-only tools via MCP |

Pairing uses /api/agent on the same server process. It ends on offer, disconnect, closing the panel or after 15 minutes. Restart the client with a fresh code for another session. Keep the code out of chat. Anyone who redeems it can read that snapshot and request repeated previews anywhere in the timeline within your chosen media permissions. The client may forward these to its own model. Check how it handles tool results. Some clients ignore image or audio blocks. The older direct room and file tools are separate and unavailable in paired mode.

| Tool | Usage |
| --- | --- |
| studio_inspect | Start with `{"guide":true}` for selection, outline, revision and supported operations. |
| studio_library | Search by kind and query. Returns IDs and effect parameters or MIDI pad maps. Page with offset in steps of 24. |
| studio_reference | Omit operation for a list. Pass `score` for the music schema or a visual operation like `add` for allowed fields and values. |
| studio_draft | Pass revision and 1–24 actions. Defaults to original. To refine, specify `"state":"draft"` with the latest draft revision. Starting from original replaces the previous proposal. |
| studio_render | Choose original or draft. Optional at is quarter-note beats from zero for Music or seconds for Video. Returns labeled JPEG or WAV content when permitted. |
| studio_variants | Save, list, restore or drop up to four named drafts in this pairing. Use action, name and current draft revision. List needs only action. Restore returns a fresh revision. |
| studio_offer | Pass the draft revision and a short answer explaining the changes. This hands control back to the editor. |

### Work through code

Turn on **Share as code** before creating the pairing code. The client then has two more tools, and they are the most capable ones: they reach every setting in the workspace.

| Tool | Usage |
| --- | --- |
| studio_code | Read the whole project as Forma code. Start with `{"guide":true}` for the language. Long projects come in pages: pass `line` from `next`. |
| studio_run | Run code on the original or the draft. Pass `edits` to change the project’s code, or `source` with a `script` name to add something new. Returns a report of what changed, or which line to fix, and a fresh revision. |

The whole project is shared this way, with all of its text and notes. Files such as recordings and photos are named, not sent. Saved connections can’t use it.

### Work on files from a terminal

`forma-code.mjs` in the release, or `npx tsx scripts/forma-code.ts` in a source checkout, makes and changes `.forma` files with no server or pairing. AI coding tools can use it directly.

```
node forma-code.mjs guide music
node forma-code.mjs new music song.js Song.forma
node forma-code.mjs print Song.forma
node forma-code.mjs run Song.forma changed.js "Song 2.forma"
node forma-code.mjs add Song.forma bridge.js "Song 3.forma"
```

The same is in the SDK as `applyCode`, `codeOf`, `runCode`, `readCode` and `codeGuide`.

## Save one client for a hosted project

For a project you own, open **Connect an agent → Saved connection · this project → Create 7-day connection**. Copy the value shown once into your client's private `FORMA_PAIR` setting, using the same `FORMA_URL` and local stdio command as above. Start the client with those settings. Never paste this value into chat or a project file. Use a separate client configuration for each project.

Choose **Resume saved connection** to share the current outline and selection. The client starts with `studio_inspect`, works on a private draft and can offer it for review. Saved connections always exclude rendered media, even if you checked a media box for a one-off pairing. Only you can apply. Inspect again after reconnecting: draft revisions, selections, and variants do not carry over.

Each session ends when you disconnect, close the panel, receive an offer, sign out, or after 15 minutes. The saved value remains valid until its original seven-day expiry or revocation. Reopen the same project and resume to let the same client connect again, without a new code or any automatic replay of interrupted edits. **Revoke saved connection** ends a live session immediately and removes the grant. Revoke and recreate to replace a lost value. There is no unattended access. Existing one-off pairing is unchanged.

The host stores a digest, project, owner, public grant ID and expiry in SQLite. It checks the signed-in owner's access while relaying requests. Keep `/api/grants` private and uncached. Route `/api/agent` to the same process with WebSocket subprotocols preserved.

## Try the four-app playground

Run `node forma-playground.mjs` from the extracted release, or `node --import tsx scripts/forma-playground.mjs` in a source checkout. The optional argument is a new output directory. It writes an original four-track, eight-bar song, MIDI, layered cover, animated title and song planning board. Each project is reopened and checked. The board is a suggested expanded structure. The title is silent. The script leaves existing files alone.

See [Forma agent skill](skills/forma/SKILL.md) for an agent workflow. No pairing or external model is required for local file creation. `reference(undefined, 'score.')` lists Music schemas. `reference('score.synth')` returns the synth action schema. The corresponding MCP tool accepts query or operation.

- **Music** can design an editable Orbit sound with `{synth:{name:'Frost',a:{harmonics:[1,.24,.1]},routes:[['Velocity','Cutoff',.24]]}}`. Use the synth library for base patches. Use `{sampleInstrument:{id,mode:'granular',grainMs:120,scan:.25,scatter:.1}}` with a sample ID. Full media loading runs inside a paired browser. Standalone execute resolves bundled percussion. Use `{transform:'Arpeggiate',step:.25}` on a selected MIDI clip. Group tracks with `{groupTracks:[1,2],name:'Keys'}` or share one return with `{sendTracks:[1,2],effect:'plate',level:.15}`.
- **Visual projects** support `{op:'asset',id:'signal',title:'Frost'}`. Search the visual library for exact IDs and supported editors. Photo supports `{op:'artboard',name:'Cover',x:0,y:0,w:1200,h:1200}` with top-left coordinates. Video supports `{op:'range',mode:'Extract',from:1,to:2}` across unlocked lanes, with Keep, Repeat and Lift also available. Boards supports brief, arrangement and review layouts.
- **Review** an approved track or item alone with `editor.render('draft',0,2)` or MCP isolate set to 2. Audio and image access remain opt-in. Save a draft with `editor.variants('save','A',draft.revision)`. Restore using `editor.variants('restore','A',latest.revision)` before offering the new revision. In the UI, Keep option allows switching between private alternatives while reviewing. These slots expire with the panel or project revision.

## Shared catalog

In any editor open **Media shelf**. Expand **Browse sounds & patches** in Music or **Browse artwork & type** in the visual editors. The search box filters both the current shelf and that editor’s native catalog. Local Orbit patches stay in that browser until you add an independent copy to a song. Audition before adding a track. Pick a typeface for an editable title rather than flattening its preview. Device fonts may vary; the first five families are bundled.

For SDK searchLibrary or paired studio_library, kind **all** pages over built-ins, not private files. **font** lists the exact IDs accepted by the asset action (for example `{op:"asset",id:"signal",title:"Daybreak",font:"Bodoni Moda Variable"}`). **audioLoop** is a recorded loop, not a MIDI soundId (add a new track with paired action `{audioLoop:id,bar:1,sync:true}`); sample and audioLoop results include source terms. The installed SDK defaults to its offline bank; pass a Sound array as argument four for other installed catalogs. **project** returns track, clip or visible layer numbers from the paired original only; pass a native song or visual document as argument five offline. Use inspection for draft positions. No account-wide listing, private patch bank, file data or text contents are returned. Share new media deliberately through the editor.

## Mixer edits and automation

Use **studio_inspect** for one-based track and bus numbers. The selected track’s rides show 24 points per lane; request `page: { firstPoint: 25 }` for the next page. `{busMix:1,settings:{volume:0.8}}` touches only group or return 1. `{track:2,sendMix:3,level:0.2}` adjusts an existing send to return 3. To draw a pan gesture without changing earlier and later bars, use `{ride:"pan",track:2,from:4,to:8,points:[[5,0.2],[7,0.85]]}`. Points use absolute beats strictly inside the range, with 0–1 normalized values (0.5 is center pan). Volume is a 0–4 gain multiplier. Boundary values are sampled before editing.

## Node SDK

Use the included sdk.mjs or import src/sdk/index.ts from TypeScript. This example expects a selected MIDI clip and permission to hear the mix. The server URL and private code come from the environment.

```js
import { connectStudio } from './sdk.mjs'

const editor = await connectStudio(process.env.FORMA_URL, process.env.FORMA_PAIR)
try {
  const original = await editor.inspect()
  const copy = await editor.draft(original.revision, [{ repeat: 1 }])
  const answer = await editor.draft(copy.revision, [
    { editNotes: [{ number: 1, velocity: 0.62 }] }
  ], 'draft')
  const preview = await editor.render('draft')
  // Forward each approved preview.media item to your model before deciding to offer.
  console.log(preview.media.map(item => item.label))
  await editor.offer(answer.revision, 'Repeated the phrase with a softer first note.')
} finally {
  editor.close()
}
```

Calls are sequential. Track, clip and note numbers start at one. Notes use MIDI pitch, relative start, duration in quarter notes and optional velocity in 0–1. Repeating selects the last copy. Use the original revision to try another idea without accumulating changes. Move the playhead or pass a start beat to render if the new part starts later.

Offline creation needs no model, server or pairing. Use the same validators and editing functions on in-memory documents.

```js
import { createMusic, execute, createVisual, planChanges } from './sdk.mjs'
const song = createMusic()
const riff = execute({answer: 'Pickup', actions: [
  {instrument: 'bass', notes: [[40, 0.75, 0.25], [47, 1, 0.5, 0.7]]}
]}, song, {trackId: song.tracks[0].id}, 0, 'SDK')
const title = planChanges(createVisual('photo'), [], 0, {
  answer: 'Title', actions: [{op: 'add', type: 'text', props: {text: 'Pickup'}}]
})
console.log(riff.project.tracks.at(-1).clips[0].notes, title.doc.items[0].text)
```

Use createVisual with photo, video or board. The SDK also exports scorePlan, visualPlan, docSchema, validateProject, contextFor and summary. Offline calls return data. Rendering the project and offering edits require a paired browser. A pair controls one editor snapshot. No arbitrary script execution or automatic cross-project writes.

## Why these tools

- [Magenta Studio](https://magenta.tensorflow.org/studio) and [Music Transformer](https://magenta.tensorflow.org/music-transformer) illustrate how continuation and recurring motifs can build on an existing phrase. [Live's clip API](https://docs.cycling74.com/apiref/lom/clip/) demonstrates fine note edits. Forma preserves untouched notes and lets the model shape the copy independently.
- [Photoshop document scripting](https://developer.adobe.com/photoshop/uxp/2022/ps_reference/classes/document/), [OpenTimelineIO](https://opentimelineio.readthedocs.io/en/latest/tutorials/otio-timeline-structure.html) and [Remotion still rendering](https://www.remotion.dev/docs/renderer/render-still) informed the separation between editable objects and rendered evidence. A layer list can give exact coordinates. A frame shows whether the title covers a face.
- [MCP tool results](https://modelcontextprotocol.io/specification/2025-11-25/server/tools), [OpenAI vision](https://platform.openai.com/docs/guides/images-vision), [GPT Audio](https://developers.openai.com/api/docs/models/gpt-audio), [Claude vision](https://docs.anthropic.com/en/docs/build-with-claude/vision) and [Gemini compatibility](https://ai.google.dev/gemini-api/docs/openai) describe the media formats. A model that only received metadata should avoid claims about how something sounds or looks.

## Larger projects and portable media

For an ordinary inspection the visual outline prioritizes the selection, then items at the video playhead. Rendering at a different position returns an outline focused there. To read the rest in stable project order, use `studio_inspect` with `{"page":{"firstItem":49}}`. In Node use `editor.inspect('draft', {firstItem:49})`. Start at 1 and advance by 48 until you reach count. Music supports firstTrack (40 per page), firstClip (6 per track) and firstNote (180 in the selected clip). These one-based offsets leave the revision and target numbers unchanged. Audio labels include sample peak and RMS across the rendered PCM channels in dBFS. Neither value is a perceptual loudness estimate.

To write another phrase on the same instrument, use `{addClip:true, track:2, bar:9, bars:2, name:'Answer', notes:[[62,0,0.5],[67,0.75,1]]}`. It appends a separate region and selects it. Overlapping regions play together. Existing clip indices, routing and inserts stay intact.

To deliver layered work with media, use addMedia and packVisual. Supply accurate dimensions, MIME type and duration in seconds. The SDK stores your bytes unchanged. Unpacking remaps the media IDs as in the editor. Reuse the returned files map when repacking.

```js
import { readFile, writeFile } from 'node:fs/promises'
import { createVisual, addMedia, item, packVisual, unpackVisual } from './sdk.mjs'

const files = new Map()
const image = new Blob([await readFile('cover.png')], {type:'image/png'})
const {doc, source} = addMedia(createVisual('photo',1800,1800), files, image, {
  name:'Cover', width:1800, height:1800, duration:0
})
doc.items.push(item('image','Artwork',{source:source.id,x:900,y:900,w:1800,h:1800}))
const archive = await packVisual(doc,files)
await writeFile('cover.forma.zip',new Uint8Array(await archive.arrayBuffer()))
const reopened = await unpackVisual(archive)
console.log(reopened.doc.items.length, reopened.files.size)
```

For video, assign each item a lane ID from doc.lanes and a start and duration. The archive includes source media. Share it only with people who should have the original assets.

## Finding assets and editing a chain

With an active pairing, call `await api.library('sample', 'Fluid Standard open')` to get exact sample IDs. Other kinds are kit, instrument, preset, loop (MIDI), effect and chain. A kit result includes its pad map. Use the program ID as a string for an instrument. Pass the current revision to draft these edits on a selected drum track.

```js
const { items } = await api.library('sample', 'Fluid Standard open')
const state = await api.inspect()
const draft = await api.draft(state.revision, [
  { kit: 'Fluid Room' },
  { pad: 46, sampleId: items[0].id },
  { effect: 'diode', wet: 0.2 },
])
```

Inspect the draft's inserts before moving one with `{slot:2,to:1}`, bypassing it with `{slot:1,bypass:true}`, or changing parameters with `{slot:1,wet:0.3,params:{}}`. Track zero means master. Use `{chain:'hyperpop'}` to append an entire chain, or `{pad:46,settings:{tune:2,decay:0.8}}` to edit an individual drum in place. Change sounds via `{library:'instrument',soundId:'25'}` or add an editable loop with `{library:'loop',soundId:loop.id,bar:5}`. The synchronous SDK includes searchLibrary, drumPrograms, bundledKit, mappedKit, makeFx, makeFxPreset and the instrument and effect catalogs. Offline sample lookup and assignment in execute use the bundled FluidR3 map. Paired calls can resolve the rest of the host's one-shots in the browser.

For visual projects, add a vector with `{op:'add',type:'path',props:{w:100,h:100,closed:true,path:[{x:0,y:100},{x:50,y:0},{x:100,y:100}]}}`. Points are relative to the layer's top-left corner. Use contours with absolute in and out handles for editable cubic curves. The same operation supports gradient fills and strokes. Use `{op:'repeat',copies:5,columns:3,dx:120,dy:120}` for a two-row grid including the original. For a video trail try `{op:'repeat',copies:4,delay:0.08,dx:14,fade:0.65}`. An omitted video delay places copies sequentially. Each new item has its own identity. Group and connector references inside a copied selection are remapped together.
