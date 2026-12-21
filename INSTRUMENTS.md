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

**Add track → Drum Kit** opens Fluid Standard. Open Pads to try Fluid Room, Power, Electronic, TR-808, Jazz or Brush, or select the synthesized kit. Each sampled kit maps 22 MIDI pitches to named sounds. Closed, pedal and open hats use MIDI 42, 44 and 46 in one choke group. A closing hit cuts the previous open hat short. Compare ride on 51 and ride bell on 53.

The kits share 101 distinct MP3 files, including additional percussion available as one-shots. They are renders of bank 128 in FluidR3 at a single velocity. Several kits share articulations. These are sample-based instruments with velocity control, without multiple microphone positions or round-robin takes. Built-in pads store stable local paths, so a shared session transfers the settings and relies on the host's bundled sounds. Personal samples still travel with the song.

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

## Rebuilding the bank from source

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
