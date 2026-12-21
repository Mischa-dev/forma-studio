# Sampled instruments in Forma

The library contains all 128 melodic General MIDI programs, grouped into 16 families. It includes acoustic grand and electric pianos, nylon and steel guitars, basses, orchestral strings, choirs, horns, woodwinds, synths, percussion and sound effects. The separate drum kit maps different sounds to different keys.

## Playing a part

Use the sound browser to audition a sound, assign it to a track and play it with a MIDI keyboard or the piano roll. Notes stay editable, so the same part can switch from a guitar to a marimba. A track can use a library program, a built-in synth or an imported sample.

- Try a nylon string guitar with a short attack and a little room reverb. For acoustic strums, offset the upper notes of a chord by a few milliseconds.
- Try a bright electric piano with a short delay for a hyperpop hook. A quiet second take an octave higher can add sparkle.
- If a part sounds too soft or slow, try a 3 ms attack, 90% sustain and 250 ms release. Open the filter to let the recorded attack through. The instrument recordings already contain their natural attack and decay.
- For a natural tone, keep the notes near the acoustic instrument's normal register. Notes outside the recorded range play a transposed sample, which can sound intentionally unusual.

The studio loads each selected instrument from the same computer that serves the app. The first note of a new instrument may take a moment to load. Playback and WAV rendering use the same sounds and controls. Project files store program numbers, so sharing a project between Forma installations does not require copying this bank.

## What is included

The 42 MiB local bank contains 2,002 sampled notes in 128 MP3 files. The grand piano, bright piano, first electric piano, nylon and steel guitars, fingered bass and violin have two velocity layers. Other sounds use one layer. All respond to velocity through gain and filtering. Repeated sustain regions use phase-matched crossfades. Short percussion samples play once. Pitch, velocity, playback offset, ADSR, detuning and track effects are applied at playback.

These are compact renders of the FluidR3 GM soundfont. They do not include every articulation or velocity switch in the original soundfont. The player uses the nearest available samples and transposes between recorded pitches. Program numbers in project files use the MIDI range 0–127. Devices displaying 1–128 label the same sounds one number higher.

## Drum kits

**Add track → Drum Kit** opens Big Studio. Open Pads to choose another kit:

| Group | Kits |
| --- | --- |
| Recorded drums | Big Studio, Jazz Club, Indie Garage, Soft Brushes, Dusty Tape |
| Drum machines | Studio 808, Club 909, Trap Night, Hyperpop, House Core, Synth kit |
| Sound packs | Fugue State, Studio Hits, Rust & Wood, Chamber Drums and others built from the sound library |
| Basic General MIDI | Seven FluidR3 kits, kept for existing songs |

Every kit maps 22 MIDI pitches to named sounds. Closed, pedal and open hats use MIDI 42, 44 and 46 in one choke group, so a closing hit cuts the open hat short. Compare ride on 51 and ride bell on 53.

The recorded kits have two or three recordings per pad, from soft to hard, chosen by note velocity. Kicks, snares and closed hats in most of them also alternate between two takes, so repeated notes do not sound copied. Claps are single-level with three takes. The drum machine kits use one sound per pad, like the originals.

A song stores only the path of each pad's main sample. The softer layers and extra takes load with it, and a shared session relies on the host's bundled sounds. Personal samples still travel with the song.

### Playing pads from the computer keyboard

Each pad shows its key. The keyboard button beside the pad banks changes the layout, as does **Studio settings → Drum pads**.

- **Pad grid · right hand** uses `7890`, `UIOP`, `JKL;` and `M,./` in the same four rows as the pads. Kick is M and snare is the comma. R still records.
- **Pad grid · left hand** uses `1234`, `QWER`, `ASDF` and `ZXCV`. Hold Shift for a shortcut on a covered key, such as Shift + R to record.
- **Logic Musical Typing** plays General MIDI upward from the kick on A: S is snare, E is clap, T is closed hat, U is open hat. Choosing the Logic Pro key preset selects it.

## MonkSynth: a voice that sings

**Add track → MonkSynth singing voice** opens a singer that slides between notes and vowels. Drag across the pad to change the note, and up or down to move from "oo" to "ee". **In key** keeps the pad to the song's key. The keyboard, MIDI and piano roll play it too.

- It sings one note at a time. Notes that touch slide into each other, at the speed set by **Slide**. Leave a gap for a fresh start. In a chord, the highest note is sung.
- Record a take while you play the pad to keep its notes and vowels. To shape words over notes you already have, turn on **Draw vowels**, press Play and drag. **Vowel** and **Vibrato** are automation lanes, so you can also draw them in the arrangement or map them to a MIDI knob.
- **Singers** adds up to ten voices. **Detune**, **Variety** and **Width** keep them from sounding like copies.
- With **Octave** at 0 it sounds an octave below the written note, like the original plugin.

The six MonkSynth originals are the factory settings from [MonkSynth](https://github.com/JonET/monksynth) by Jonathan Taylor. Its sound engine is ported to run inside Forma, so nothing needs to be installed. A test compares the port with output from the original C code. Forma adds velocity, stereo width, joined phrases and its own voices and design. The [MIT license](third-party/monksynth/LICENSE) applies to the engine. The plugin's artwork is not included.

## Credits and redistribution

Fluid (R3) SoundFont is copyright 2000–2002, 2008 Frank Wen and copyright 2008 Toby Smithe, distributed under the MIT license. The original author describes custom recordings, contributions and edited public-domain samples in the upstream README. Forma renders bank 0 with FluidSynth, normalizes the isolated notes, adds sustain loops and compresses them with FFmpeg. No runtime synthesizer download or third-party sample service is needed.

The copyright notice and full MIT license accompany the sounds in [the instrument license](/instruments/LICENSE.txt) when served by Forma. Keep that file with the sounds when redistributing the library. In the source tree it is at `public/instruments/LICENSE.txt`, and the packaged app includes `dist/instruments/LICENSE.txt`.

The layered kits come from these collections, all dedicated to the public domain under CC0 1.0:

- [Big Rusty Drums](https://github.com/sfzinstruments/karoryfer.big-rusty-drums/tree/f07ce00df34a46b6b08375be56fe116cf15782bc) and [Swirly Drums](https://github.com/sfzinstruments/karoryfer.swirly-drums/tree/c40dafe0011cb2e54c0c220ff0fa308a11fc60f5) by Karoryfer Samples
- [Virtuosity Drums](https://github.com/sfzinstruments/virtuosity_drums/tree/9f04cf9a734527edfbb0a4eee1f674e45bbf71bc) by Versilian Studios, performed by Austin McMahon
- [TR-808 Sound Sample Set](https://github.com/tidalcycles/sounds-tr808-fischer/tree/85fbecf1bec32553395625ea659e2a56dfd7c0e1) by Michael Fischer
- Hand claps from the Versilian Community Sample Library

Club 909, Trap Night and Hyperpop are synthesized by `scripts/render-kits.py`. They contain no samples of commercial machines.

## Rebuilding the layered kits

Clone the four linked repositories at those commits into one folder, keeping their names and naming the last one `t808`. With Python 3, NumPy, SciPy and FFmpeg:

```sh
python3 scripts/render-kits.py /path/to/sources --list
python3 scripts/render-kits.py /path/to/sources
```

The first command lists the recordings needed, which helps with a partial clone. The second writes the MP3 files, `src/kitBank.json` and `src/kitPeaks.json`.

## Rebuilding the FluidR3 bank from source

This optional step concerns developers changing the library. The release includes all rendered files. If using the source ZIP, follow RESTORE-PUBLIC.txt to restore them from the release before building. On Debian or Linux with compatible libraries, the generator uses Python 3, NumPy, SciPy, libfluidsynth 2.4 and FFmpeg with libmp3lame.

The source is [Debian fluid-soundfont-gm 3.1-6](https://deb.debian.org/debian/pool/main/f/fluid-soundfont/fluid-soundfont-gm_3.1-6_all.deb). The author statement and license are in the package under `usr/share/doc/fluid-soundfont-gm/`. The generator checks the SHA-256 digest of the extracted bank before rendering. Run these commands from the source directory to regenerate the MP3 files and zone table.

```sh
curl -fLO https://deb.debian.org/debian/pool/main/f/fluid-soundfont/fluid-soundfont-gm_3.1-6_all.deb
echo "9965fbcc6acee17d6f72b685d28c7f968ec64eba14645445b476d5c6cc2eee4c  fluid-soundfont-gm_3.1-6_all.deb" | sha256sum -c -
dpkg-deb --extract fluid-soundfont-gm_3.1-6_all.deb /tmp/forma-gm
python3 scripts/render-instruments.py /tmp/forma-gm/usr/share/sounds/sf2/FluidR3_GM.sf2
python3 scripts/render-drums.py /tmp/forma-gm/usr/share/sounds/sf2/FluidR3_GM.sf2
node scripts/kit-tour.mjs
```

Run `npm test` for the normal test suite. To exercise all 128 programs in a real browser, set `CHROMIUM_PATH` to the installed Chromium binary and run the following command.

```sh
FULL_GM_TEST=1 node_modules/.bin/tsx --test tests/instruments.test.ts
```

## Performance rack: play a soft and a hard sample

Select a MIDI track and open **Performance rack · MIDI FX** from the instrument menu. On a pitched sampler you can also open **Sample zones and MIDI FX** from the sampler controls. Start with a quiet base sound. Add a louder recording as a zone, set its root note, and leave its minimum velocity at 80. Audition the same key at 60 and 100: the base should sound first, then the new recording. Use a second zone with a different articulation name and change **Playing** to switch techniques across the track.

- The first zone matching articulation, key and velocity wins. Reorder overlapping zones with Earlier and Later. The base covers gaps. The root and level are per zone; trim, loop, reverse and the playback mode come from the sampler. Slice mode bypasses the whole rack to preserve the pad layout.
- Import up to 32 zones, at most 30 seconds each and 120 seconds of zone audio in total. Project recordings use their original source. Include only samples you can share with the project members. Audition and file selection are private until Apply. A single Undo removes the edit.
- MIDI FX filter incoming keys, transpose up to three octaves, then reshape velocity before sample selection. Region gain still affects volume, not which layer is triggered. A velocity curve above 1 softens the touch; the floor and ceiling bound positive strikes. Use **Bypass MIDI FX** to compare. Notes outside the range are silent, not deleted.
- Normal MIDI export keeps the original notes. Export the processed part from the rack for another sequencer. MIDI carries the note changes, not the samples, insert effects or articulation bank. Use a WAV or stem for the sound, and a project file for continuing edits.

The automated audio check plays generated 220 Hz and 440 Hz sources from the same key with different velocities. It compares scheduled voices with decoded WAV and stem PCM in Chromium. This checks the signal path, not physical MIDI latency, speakers or a particular browser's codec support.
