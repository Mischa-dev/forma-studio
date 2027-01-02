# Forma Studio 4

Make a song, design its cover, cut a video and plan the shoot in one browser studio. [Follow the four-workspace walkthrough](SUITE.md) or choose **Release kit** on the home screen to create three connected projects from your track.

Music → File → **Studio settings** includes [Logic Pro and FL Studio keyboard presets](KEY-COMMANDS.md), custom key assignments, local checkpoints and importable preferences. In each visual editor use File → **Creative library**. Photo also has **Artboards** above its layer list and Video has **Remove silence** in the timeline bar.

Drop any file into any workspace. Forma looks inside it to work out what it is, even when its name or extension is missing. If it belongs somewhere else, Forma offers to open it there. AIFF and uncompressed CAF recordings from Logic work too.

Try the [SDK playground and agent tools](SDK.md).

| Workspace | Try this |
| --- | --- |
| Music | Record a MIDI part, arrange chords and tempo changes, automate a mix, print a score or export stems |
| Photo | Develop a RAW file, mask a subject, add vector artwork and lay out cover type |
| Video | Cut to the beat, draw animation curves, track a mask, mix dialogue and time captions |
| Boards | Gather references, record ideas, storyboard to music and assign shots with due dates |

Use **Ctrl / Cmd + K** to find a command. Use the Forma menu to switch workspaces.

**Hosting on Red Hat?** Follow [the website setup guide](RED-HAT.md) for accounts, persistent shared projects, HTTPS and model API access. The temporary sessions described below apply when FORMA_DATA is unset.

Playback, editing and export run on each person's device. The host stores shared projects, checks access and relays edits. You can run the suite without a subscription or an API key.

**Using the download?** Unzip it and open START-HERE.txt. Only the host computer needs [Node.js 24](https://nodejs.org/en/download). Run the launcher or type `node studio.mjs` in the extracted folder, then open [Forma in Chrome or Edge](http://localhost:3000).

**A demo for visitors?** [The demo](DEMO.md) is a separate build with no server and no accounts. Everything a visitor makes stays in their own browser.

**No connection?** On a local build, use **On this device → Offline studio** to download the four editors and built-in library. [How offline use works](OFFLINE.md) explains installation, updates and which features still need a server.

## Start here

The home page offers **Music**, **Photo**, **Video** and **Boards**. Each one opens a start screen with a blank project, templates and your recent work. Choose a template and select **Create project**, or double-click it. To start from your own work, choose **Open a picture** (or clips, a sound or MIDI), or drop files anywhere on the home page or a start screen. A new picture takes the shape of the first photo you put in it. For a meme, choose **Meme**, then **Choose your picture**, and type. **Show me around** adds a short guide along the top that moves on as you try each thing. Turn it on again from the workspace guide (Shift+?). **See an example** opens a finished project instead. A bookmark to `/?photo` opens the Photo start screen too.

In hosted mode, sign in or create an account with your private studio code. Choose an accent color on the homepage or in the project menu. The choice stays on this browser.

[Studio guide](STUDIO.md) covers the new sound browser, song templates, sampler, live grid, markers, recording and mixing. On the Music start screen, try **Candy Circuit** for hyperpop or **Front Porch** for acoustic music.

The [offline library](SOUNDS.md) contains 2,059 CC0 audio files, nine layered drum kits, 101 MIT-licensed FluidR3 percussion sounds, [444 original MIDI loops and 96 presets](PACKS.md), and [25 recorded Studio Instruments and 128 General MIDI sounds](INSTRUMENTS.md). Online search is optional. The other editors have dedicated guides for [Pitch](TUNING.md), [Flex](FLEX.md), [Takes](TAKES.md), [MIDI FX](MIDI-TOOLS.md), [Effects](FX.md) and [mastering](MASTERING.md).

## A first duet

1. Choose **Music → See an example** and press Space to play *Neon Drift*. Use Home to hear it from the first bar. The demo combines original MIDI parts, synthesized vowel chops, a drum kit and a top loop.
2. Click **Glass Hook** on the purple track and open **Assistant**. Ask the assistant to “transpose this up 3 semitones onto a new track.” Use **Hear edit** to listen and **Undo edit** to roll back.
3. Select **+** next to Tracks. Check the four-bar pattern option and add a drum kit. Paint steps in the grid or switch to the piano roll.
4. Plug in a controller and select **MIDI → Enable MIDI input**. Choose an instrument, click the red record button, and choose the keyboard. Press Space to finish. Use headphones if you record a microphone.
5. Select **Share → Start session**. Invite a trusted collaborator using your own server. For microphone and MIDI access on another computer, follow the [HTTPS setup guide](HOSTING.md). Each listener can enable **Follow playback**. For a duet, both players turn on **Share and hear live notes** in Share.
6. Save a version from the project menu. Choose **Save or share → Forma project** to keep a portable copy of the session, including your recordings. Export a stereo WAV to listen back, or choose stems to mix in another studio.

## Editing shortcuts

| Action | Control |
| --- | --- |
| Browse sounds | B |
| Mark the current bar | M |
| Play or pause | Space |
| Rewind | Home or the bar counter |
| Record on the armed track, or open Record setup | R |
| Play notes | A S D F G H J K for white keys and W E T Y U for sharps |
| Shift keyboard octave | Z or X |
| Add a MIDI clip | Double-click empty instrument lane |
| Open the note or audio editor | Double-click a clip |
| Clip options and looping | Right-click a clip |
| Snap or free placement | Magnet menu |
| Set loop range | Shift-drag the top ruler |
| Change tempo, key or meter | Click the project display |
| Move or copy | Drag a clip or hold Alt while dragging |
| Make a clip longer or shorter | Drag the bottom corner at its right end. Audio stops at the end of the recording |
| Loop a clip | Drag the top corner at its right end. Edits to the clip change every loop |
| Move the start of a clip | Drag its left edge. Hidden notes and sound come back when you drag it out again |
| Split at the playhead | Ctrl or Cmd + B |
| Duplicate | Ctrl or Cmd + D |
| Cut, copy and paste a clip | Ctrl or Cmd + X, C and V |
| Delete | Backspace or Delete |
| Undo or redo | Ctrl or Cmd + Z or Shift + Z |
| Save now | Ctrl or Cmd + S. Projects also save themselves |
| Download a project file | Ctrl or Cmd + Shift + S |
| Open a project or import files | Ctrl or Cmd + O or I |
| Put tracks in a folder | Shift-click track names, then **Put tracks in a folder** in a track's options. Drag names to reorder tracks or move them in and out. Its arrow closes it. Mute, solo and level act on everything inside. **Mix together** sends the tracks through one set of effects |
| Zoom in to single waves | Pinch, hold Alt and scroll, or drag the zoom slider. The ruler and snap get finer as you go |
| Write notes one at a time | Select **Step in** in the piano roll and play. Each note or chord moves the playhead on by the grid. → adds a rest, or a longer note while you hold one. ← goes back and Backspace removes the last |
| See other tracks behind your notes | The ghost menu in the piano roll shows all tracks, the folder or the ones you pick |
| Select multiple notes | Shift-click or Shift-drag in the piano roll |
| Follow a groove | Select a phrase in Piano Roll and open **Groove**. Pick a drum or instrument clip on another track at the same time. Listen to **Original** and **Matched** against that guide. Choose 50% to keep some of your timing or 100% to land on its hits. Apply is one undo. |
| Shape velocities | Open **Velocity → Shape** in the piano roll. Compare the original phrase with Build, Fade or Swell. Apply once to the selected notes, or all visible notes if none are selected. |
| Quantize notes | Q for the grid or Shift + Q for halfway. Focus the piano roll for selected notes (all visible notes if none are selected), or the arrangement for selected regions. |
| Change a dial | Drag up or down, Shift for fine control, double-click to reset |
| Volume automation | Select the line with points. Click to add, drag to adjust and right-click to remove |
| In-app guide | ? |
| Report a problem | Bug button in any workspace. Type it, record a voice note, or record the sound Forma is playing |

**Version history** holds snapshots stored on the current device. To borrow one fader or EQ from an older mix, choose **Recover part**, audition the current and saved versions at the same beat, then restore a setting on the matching track. **Copy as muted track** also recovers a deleted region. In Photo, Video and Boards, **Version history → Compare** shows changes and lets you recover a copy or one property of a matching editable item. If another edit arrives, compare again before merging. Local projects keep five rotating checkpoints, separate from named versions. Set the interval or turn them off under **Music → Studio settings → Local project checkpoints**. Opening another song from a solo session also keeps an automatic snapshot. The current solo draft is saved in browser storage. Clearing site data removes those copies. Temporary music sessions use server memory and expire after everyone disconnects. Hosted songs persist on the server. To keep a second copy of everything and work on two computers, [choose a backup folder](SUITE.md#back-up-and-use-two-computers) on the home page.

## Scope and limits

- Instruments use synthesis, recorded Studio Instruments, the compact FluidR3 GM sample set or your sampler sources. Pitch correction works best on one clear voice at a time. VST3 and Audio Unit instruments play through the [Forma Plugins app](INSTRUMENTS.md#plugins-on-your-computer) for Mac. Effect plugins aren't supported.
- Music plays built-in instruments, samplers and drum pads on the audio thread, about five seconds ahead, so a busy page doesn't interrupt them. Tracks and effects with nothing to play stop computing. **Freeze track** in a track's options goes further and plays a recording of its instrument, effects and volume automation, remade after each edit. Level, pan and sends stay live. Recordings are kept in memory, not in the project, for tracks up to 30 minutes and 1 GB in all. A frozen track's tail is cut at the loop point.
- If a dense song still outruns the computer's audio thread, Music plays the rest of that pass with lighter synth voices and drive instead of crackling. Exports always use every layer. This needs a browser that reports audio dropouts, such as current Chrome or Edge.
- The Music tempo map supports ramps and meter changes. Standard MIDI export approximates ramps with tempo events and omits audio. Audio import depends on browser codecs. MP3 export makes one 320 kbps stereo file, turned down just enough not to distort. Stereo WAV export supports 44.1 or 48 kHz with 16-bit or 24-bit PCM or 32-bit float. A mix can be as long as one 4 GB WAV file allows, over six hours at 44.1 kHz and 16-bit, if the device has the memory: about 1.3 GB an hour. Stem ZIPs use the selected format and can contain up to 512 MiB of uncompressed audio. Dry and processed track stems ignore mixer mutes and solos. Group and return stems respect them.
- Music project files are limited to 200 MiB. Shared sessions accept up to 32 MiB of distinct encoded audio plus 15 MiB of metadata. Audio takes are sent after recording ends. Follow playback relays transport controls. Network delay and browser scheduling can affect timing.
- The built-in [assistant](ASSISTANT.md) interprets supported English requests and produces editable patterns. Optional Ollama and hosted model providers can interpret broader prompts. Supported hosted models can review short mixes and rendered frames with your permission. The [SDK and MCP guide](SDK.md) covers connecting a trusted agent, reviewing drafts and editing native objects in all four apps.
- The desktop layout provides the full editing controls. Tablets and phones support finger scrolling, tapping, holding and pinching ([how](SUITE.md#work-by-touch-or-by-keyboard)). Hardware permissions generally require HTTPS or localhost.

## Working from source

If you extracted the source ZIP, run `node restore-public.mjs` inside Forma-source to restore the shared assets from the packaged dist folder. Then use Node.js 24 and run `npm ci`. The production server serves the built client and WebSocket rooms on port 3000. Set HOST=127.0.0.1 to limit connections to the host machine.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the local development server |
| `npm run build` | Check TypeScript and build the client |
| `npm start` | Serve the production build |
| `npm test` | Test the engine, assistant, formats, collaboration and MCP |
| `npm run test:studio` | Build and run the Chromium suite, including temporary hosted servers and two-user workflows |
| `npm run test:speed` | Build and time a big song, a heavily painted picture, color changes and a half-hour film |
| `npm run release` | Build the portable ZIP including source and licenses |

The browser tests use Chromium, FFmpeg and ffprobe. For a subset after building, run `node scripts/studio-tests.mjs motion planner`. `npm run speech -- base pictures` keeps the models for captions and footage search on your own server. To include real local transcription, run `npm run speech -- base` **after** building, then `FORMA_TEST_SPEECH=1 node scripts/studio-tests.mjs` with an FFmpeg build that includes Flite. Vite clears dist on each rebuild.

GitHub runs all of these on every pull request and every change to main, from `.github/workflows/tests.yml`. The browser workflows are split across six computers there with `--shard=1/6`. When one fails, its screenshots are attached to the run.

Speed depends on the computer, so the speed tests compare two copies of Forma instead of using fixed limits. To check a change, build another checkout and run `npm run test:speed -- --base ../before`. It fails if this copy is at least half again as slow. Add names such as `song`, `paint`, `color` or `video` to run fewer.

Package from a reviewed Git checkout or the extracted Forma source distribution. The ZIP uses indexed source and public paths, an explicit guide list, and generated browser chunks. It skips private handoff notes and fails on unexpected public assets. The inventory selects paths, not the state of your edits: review the actual checkout, keep recordings and host notes outside it, and never put private material in `public` or imported code. Use `node verify-release.mjs` in the unpacked folder to detect missing or changed files. This compares to the included inventory, not a publisher signature.

Only the portable release step fetches additional upstream source archives, from GitHub and SourceForge. It verifies the pinned SHA-256 digests in `scripts/upstream.mjs`. To reuse the files in an extracted release, set `FORMA_SOURCES` to the absolute path of its `Source/Upstream` folder. See [source and license notes](third-party/SOURCES.txt).

Set `CHROMIUM_PATH` if Chromium is installed somewhere other than /usr/bin/chromium. See [HOSTING.md](HOSTING.md) for network and Quick Tunnel options and [ASSISTANT.md](ASSISTANT.md) for example prompts and MCP configuration.
