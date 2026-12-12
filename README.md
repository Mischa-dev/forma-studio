# Forma Studio 3

**Hosting on Red Hat?** Follow [the website setup guide](RED-HAT.md) for accounts, persistent shared projects, HTTPS and model API access. The temporary sessions described below apply when FORMA_DATA is unset.

Forma is a browser music studio for writing, recording and arranging songs together. The instruments and effects run on your computer. You can make music and host a shared session without buying a subscription or providing an API key.

**Using the download?** Unzip it and open START-HERE.txt. Only the host computer needs [Node.js 24](https://nodejs.org/en/download). Run the launcher or type `node studio.mjs` in the extracted folder, then open [Forma in Chrome or Edge](http://localhost:3000).

## Start here

Try the playable synth on the homepage, then choose **Open studio**. In hosted mode, sign in or create an account with your private studio code. Choose an accent color on the homepage or in the project menu. The choice stays on this browser.

[Studio guide](STUDIO.md) covers the new sound browser, song templates, sampler, live grid, markers, recording and mixing. Open **New project → Start with** and try **Candy Circuit** for hyperpop or **Front Porch** for acoustic music.

The [offline library](SOUNDS.md) contains 2,059 CC0 audio files, [444 original MIDI loops and 96 presets](PACKS.md), and [128 sampled instruments](INSTRUMENTS.md). Online search is optional. The other editors have dedicated guides for [Pitch](TUNING.md), [Flex](FLEX.md), [Takes](TAKES.md), [MIDI FX](MIDI-TOOLS.md), [Effects](FX.md) and [mastering](MASTERING.md).

## A first duet

1. Press Space to play *Neon Drift*. Use Home to hear it from the first bar. The demo combines original MIDI parts, synthesized vowel chops, a drum kit and a top loop.
2. Click **Glass Hook** on the purple track and open **Assistant**. Ask the assistant to “transpose this up 3 semitones onto a new track.” Use **Hear edit** to listen and **Undo edit** to roll back.
3. Select **+** next to Tracks. Check the four-bar pattern option and add a drum kit. Paint steps in the grid or switch to the piano roll.
4. Plug in a controller and select **MIDI → Enable MIDI input**. Choose an instrument, click the red record button, and choose the keyboard. Press Space to finish. Use headphones if you record a microphone.
5. Select **Share → Start session**. Invite a trusted collaborator using your own server. For microphone and MIDI access on another computer, follow the [HTTPS setup guide](HOSTING.md). Each listener can enable **Follow playback**. Use different instrument tracks to play a duet.
6. Save a version from the project menu. Choose **Export → Forma project** to keep a portable copy of the session, including your recordings. Export a stereo WAV to listen back, or choose stems to mix in another studio.

## Editing shortcuts

| Action | Control |
| --- | --- |
| Browse sounds | B |
| Mark the current bar | M |
| Play or pause | Space |
| Rewind | Home or the bar counter |
| Record setup | R |
| Play notes | A S D F G H J K for white keys and W E T Y U for sharps |
| Shift keyboard octave | Z or X |
| Add a MIDI clip | Double-click empty instrument lane |
| Open the note or audio editor | Double-click a clip |
| Clip options and looping | Right-click a clip |
| Snap or free placement | Magnet menu |
| Set loop range | Shift-drag the top ruler |
| Change tempo, key or meter | Click the project display |
| Move or copy | Drag a clip or hold Alt while dragging |
| Trim a clip | Drag its edge inward |
| Split at the playhead | Ctrl or Cmd + B |
| Duplicate | Ctrl or Cmd + D |
| Cut, copy and paste a clip | Ctrl or Cmd + X, C and V |
| Delete | Backspace or Delete |
| Undo or redo | Ctrl or Cmd + Z or Shift + Z |
| Save a project file | Ctrl or Cmd + S |
| Select multiple notes | Shift-click or Shift-drag in the piano roll |
| Change a dial | Drag up or down, Shift for fine control, double-click to reset |
| Volume automation | Select the line with points. Click to add, drag to adjust and right-click to remove |
| In-app guide | ? |

**Project versions** are snapshots stored on the current device. Opening another song from a solo session also keeps an automatic snapshot. The current solo draft is saved in browser storage. Clearing site data removes those copies. Shared sessions use server memory and expire after everyone disconnects. Keep a downloaded project for anything you care about.

## Scope and limits

- Instruments use synthesis, the compact FluidR3 GM sample set or your sampler sources. Pitch correction works best on one clear voice at a time. Forma does not load desktop AU or VST plugins.
- One global tempo and quarter-note meter per project. MIDI import uses the first tempo and meter. MIDI export omits audio. Audio import depends on browser codecs. Stereo WAV export supports 44.1 or 48 kHz with 16-bit or 24-bit PCM or 32-bit float. The 20-minute export limit includes tails. Stems use 44.1 kHz and 16-bit PCM. Stem ZIPs can contain up to 512 MiB of uncompressed audio. Monitor mutes and solos are ignored on stems, and clip mutes are preserved.
- Project files are limited to 200 MiB. Shared sessions accept up to 32 MiB of distinct encoded audio plus 15 MiB of metadata. Audio takes are sent after recording ends. Follow playback relays transport controls. Network delay and browser scheduling can affect timing.
- The built-in [assistant](ASSISTANT.md) interprets supported English requests and produces editable patterns. An optional local Ollama model can interpret broader prompts. The assistant uses project data and cannot hear a recording. A separate MCP server exposes editing tools to a trusted client.
- The desktop layout provides the full editing controls. Compact screens support touch keys, scrolling, editing and playback. Hardware permissions generally require HTTPS or localhost.

## Working from source

If you extracted the source ZIP, run `node restore-public.mjs` inside Forma-source to restore the shared assets from the packaged dist folder. Then use Node.js 24 and run `npm ci`. The production server serves the built client and WebSocket rooms on port 3000. Set HOST=127.0.0.1 to limit connections to the host machine.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the local development server |
| `npm run build` | Check TypeScript and build the client |
| `npm start` | Serve the production build |
| `npm test` | Test the engine, assistant, formats, collaboration and MCP |
| `npm run test:studio` | Build and run the Chromium studio, library and recording workflows on port 34678 |
| `npm run release` | Build the portable ZIP including source and licenses |

Set `CHROMIUM_PATH` if Chromium is installed somewhere other than /usr/bin/chromium. See [HOSTING.md](HOSTING.md) for network and Quick Tunnel options and [ASSISTANT.md](ASSISTANT.md) for example prompts and MCP configuration.
