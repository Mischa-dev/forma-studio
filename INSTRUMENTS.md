# Sampled instruments in Forma

## Studio Instruments

The 25 Studio Instruments are recordings of real players and instruments. They come first in the sound browser, and **Add track** offers the most useful ones directly.

| Family | Instruments |
| --- | --- |
| Piano | Grand Piano, Upright Piano |
| Strings | String Section, Short Strings, Plucked Strings, Tremolo Strings, Violins, Violas, Cellos, Double Bass, Solo Violin, Harp |
| Guitar | Nylon, Acoustic, Clean, Jazz |
| Bass | Finger Bass, Picked Bass, Upright Bass |
| Brass | Brass Section, Brass Stabs, Trumpet, Trombone, French Horn, Tuba |

- Play softly for a softer recording and harder for a louder one. Most have two or three such layers. The harp and nylon guitar have one, and change tone with a filter.
- Guitars, basses, short strings, plucked strings and stabs alternate between two takes, so repeated notes do not sound copied.
- Held strings and brass sustain for as long as the note does.
- String Section and Brass Section cover the whole keyboard, passing from the low instruments to the high ones. Use the separate instruments to write each part yourself.

The session players use these for piano, guitar and bass. Songs made earlier keep the General MIDI sounds they were saved with. To upgrade one of their tracks, choose a Studio Instrument and press **Replace instrument**. Imported MIDI files also start with General MIDI sounds.

A project stores a number from 128 for these. A MIDI file or score can only name the 128 standard sounds, so exports use the nearest one. Older copies of Forma cannot open a song that uses them.

## The General MIDI bank

The General MIDI bank contains all 128 melodic General MIDI programs, grouped into 16 families. It includes acoustic grand and electric pianos, nylon and steel guitars, basses, orchestral strings, choirs, horns, woodwinds, synths, percussion and sound effects. The separate drum kit maps different sounds to different keys.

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

## Plugins on your computer

**Add track → Plugin on this computer** plays the VST3 and Audio Unit instruments installed on your Mac. A small app called Forma Plugins runs them, because a web page can't.

1. Choose **Download for Mac**, unzip it, move it to Applications and open it. macOS stops it the first time, because it isn't signed with an Apple developer account. Go to **System Settings → Privacy & Security** and choose **Open Anyway**.
2. Choose **Connect** in Forma. If the browser asks to reach apps on your device, allow it.
3. Forma Plugins shows the address of the website that wants to connect. Choose **Allow** if it's your Forma.
4. Pick an instrument. Its own window opens, and the piano roll, keyboard, MIDI, mixer, effects, freeze and export work as they do for any other instrument.

- Use Chrome or Edge. Safari doesn't let secure websites reach apps on your computer.
- The song keeps which plugin it uses and its settings, not the plugin. On a computer without it, or while Forma Plugins is closed, the track is silent and keeps its settings. **Bounce to audio** before sharing so everyone hears it.
- Notes in the song play exactly on time. Notes you play by hand arrive about 20 milliseconds later than with a built-in instrument, plus any delay the plugin itself adds.
- If a plugin crashes, its track goes quiet and Forma opens it again once. The rest of the song keeps playing.
- Instruments only. Effect plugins, drawing automation for a plugin's own knobs, and its extra outputs aren't supported yet. The drawn pitch bend assumes the plugin bends by two semitones, the usual setting.
- Other websites can't use your plugins unless you allow them. [How that works](helper/README.md#keeping-other-websites-out).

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

The Studio Instruments are all CC0 1.0 too. [Their credits](/instruments/STUDIO-CREDITS.txt) are at `public/instruments/STUDIO-CREDITS.txt`:

- [Versilian Community Sample Library](https://github.com/sgossner/VCSL/tree/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e): pianos and harp
- [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e): strings and brass
- [FreePats Spanish classical guitar](https://freepats.zenvoid.org/Guitar/acoustic-guitar.html), version 20190618
- Karoryfer Samples: [Shinyguitar](https://github.com/sfzinstruments/karoryfer.shinyguitar/tree/57243cca85277dbcc120ce17c6178032f93c80f3), [Emilyguitar](https://github.com/sfzinstruments/karoryfer.emilyguitar/tree/b4920dc662fd9cad6dcaccdeecffdd91c8725d8c), [Black And Green Guitars](https://github.com/sfzinstruments/karoryfer.black-and-green-guitars/tree/b3b3249d37dc977a1a297bd2dc053e6d9b6b805c), [Black And Blue Basses](https://github.com/sfzinstruments/karoryfer.black-and-blue-basses/tree/6e7d674cdb41be7a54dbccb15472401ad01099b9), [Meatbass](https://github.com/sfzinstruments/karoryfer.meatbass/tree/ac9e859564bda286ab5ec672d00ff1aa2fef2895)

## Rebuilding the Studio Instruments

Put the linked repositories at those commits into one folder, keeping their names, and extract the FreePats SFZ+FLAC archive there as `SpanishClassicalGuitar`. With Python 3, NumPy, SciPy, soundfile and FFmpeg:

```sh
python3 scripts/render-studio.py /path/to/sources --list
python3 scripts/render-studio.py /path/to/sources
```

The first command lists the recordings needed. The second trims, tunes, levels and loops them, matching each instrument's loudness to its General MIDI counterpart, and writes the MP3 files and `public/instruments/studio.json`. New instruments go at the end of the list, here and in `src/studioPatches.ts`, because songs store their number.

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
