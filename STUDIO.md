# Making a song in Forma

**Choose Music on the home page.** Start blank, pick **Write a song**, **Make a beat** or **Sing something**, or open one of 37 editable arrangements. In a song, **File → New project** offers the same choices. **See an example** opens **Neon Drift**, the demo. **Open demo** in the File menu does the same. Download a copy of important work before changing projects.

## A first session together

**Candy Circuit** is a fast hyperpop track in F♯ minor. Start with the Drop marker. One person can open the Hook track’s **Effects** tab and use the XY pad while the other plays a harmony. For a different direction, choose **Front Porch** in G major. It uses sampled nylon and steel guitars, upright bass and a grand piano. Try recording a melody over the Intro. Each song has a spare Vocal track.

The two listening examples in the download were exported from these templates using 16-bit WAV at 44.1 kHz, with a −14 LUFS target. A loud peak can reduce the applied gain. Use the editable .forma files or choose the template in the studio to change the mix.

Use **Share → Start session** on your own host. Keep the link private. Each browser can move around the song independently. Enable **Follow playback** in Share for linked transport. Live playing stays local by default. For a duet, each player enables **Share and hear live notes** for this session. Reloading turns it off again. The [hosting guide](HOSTING.md) covers trusted Wi-Fi and temporary HTTPS. Save the song as a .forma project before closing the host.

## Keep mixing a song from BandLab or another studio

Download the stems from BandLab, one file for each track. Then choose **Keep mixing a BandLab song** on the **Start a new song** screen, use **File → Import stems**, or drop the files, their folder or a ZIP of them onto a song.

Forma shows every file before it adds anything. Change a name, or untick a part you don't want.

- Every stem starts at bar 1, so the parts line up as they did before. Each plays at the level it had, through the **Clean** master, so the untouched song sounds like the one you exported.
- The speed is taken from a MIDI file or the file names, or found by listening. **Hear it with a click** checks it. If your other studio showed a different number, type that one.
- A finished mix among the files comes in muted, so you can compare your own mix with it. Silent files start unticked.
- WAV stems are kept without loss while they fit. A song can hold about 144 MB of sound on your device and 23 MB on a server. Beyond that Forma keeps high-quality smaller copies, which sound very close but are no longer exact. On your device that starts at about nine 16-bit stems of three and a half minutes. Forma says so before it adds them.

Effects, and notes that were not downloaded as MIDI, stay behind in the other studio: a stem is a recording of the track.

## Find a part

The offline browser contains **2,828 sounds**. It includes 2,108 individual samples, 52 recorded loops, 444 MIDI loops, 128 sampled instruments and 96 instrument presets. The recording zones inside an instrument count as one instrument here.

- **B** opens or closes Sounds. Type a few words such as `nylon guitar`, `808 kick` or `hyperpop bass`. Click **View all** above the artwork to browse the MIDI packs. The filter button narrows results by collection, family, key or tempo within 5 BPM. Hearts save favorites.
- Click a triangle to listen. Click the title to see the source and insertion options. The **+** button adds a track at the current bar. Drag the row onto a free part of a compatible lane for precise placement. An incompatible or occupied destination gets a separate track.
- **Sync** adapts MIDI phrases to the project key and meter. It stretches audio with known tempo and shifts pitched sounds to the project root when tagged. It cannot change individual chord tones inside recorded audio.
- **Files** adds personal audio to this browser visit. Only inserted material travels with the project. An optional online search uses CC0 previews through the host. See [audio collections, terms and setup](SOUNDS.md), [MIDI packs](PACKS.md) and [sampled instruments](INSTRUMENTS.md).

## Take a recording apart

Select an audio region and open the **Audio** tab.

**Parts** splits a finished song into vocals, drums, bass and everything else, each on its own track in a folder. Pick only the parts you want. The original stays where it was, muted, and the parts added together sound exactly like it. It all happens on your computer, and nothing is uploaded. A song can be up to eight minutes long. Chrome and Edge use several processor cores; other browsers use one, so the same song takes much longer. Expect traces of one part in another, most of all with heavily processed voices and synths.

**Chords** listens for the beat, the chords and the key, then writes the chords above your tracks. Click a bar to hear what was found.

- **Speed** can be fixed by typing it, or with **Half** and **Double**.
- **Bars start** moves the bar lines a beat at a time.
- **Match the song to this recording** sets the song’s speed and lines the bars up. It is offered when the recording, or its parts, are the only thing in the song. Otherwise the chords follow the bars you already have.
- **Add chords and a band** goes straight on to session players, who follow the chords.

Clear piano, guitar and full band recordings work best. Dense jazz chords are often heard as simpler ones, so check them by ear. Splitting first usually helps.

## Hum a tune

Choose **Hum a tune** from **+** or the **…** menu under Tracks. Press the microphone, hum, sing or whistle one tune, then press stop. Forma writes it down as notes on a new track you can play with any instrument. To use a recording you already have, select it and choose **Audio → Notes**.

Check it before you add it:

- The thin line is your voice and the blocks are the notes Forma heard. Play **Your voice**, then **The notes**, and compare.
- **Orange notes are the likeliest to be wrong.** Each says why, such as “You sang between G#3 and A3”. Choose **It’s right**, pick the other key, or change it, and Forma moves on to the next one.
- Drag any note up or down, or use the arrow keys. **Split in two** and **Join to the one before** fix notes that were run together or cut apart. **Undo** takes back each change.
- **Timing** keeps the notes as you sang them, or puts them on the beat.
- In an empty song, **Set the song’s speed** makes the song follow your pace. If it counted twice too fast or slow, use **Half** or **Double**.

If you close the window before adding the notes, **Hum a tune** brings your recording back, with the notes you changed, until you leave Music. That works in the middle of a recording too. It listens to the input chosen in the recording settings. After a new recording, your humming stays in the song on its own muted track. An existing recording stays as it was.

“Da da da” reads better than “mmm”, because every note gets a clear start. Use one voice, with no music playing. All of it runs on your device.

How good is it? On 40 recordings of real singers, Forma agreed with a person’s written notes about as often as two people agreed with each other: 70% each, counting only singers that weren’t used to set it up. That compares the pitch that was sung. Written down as piano keys, which is what lands in the song, 55% of notes are within half a semitone of what a person heard, against 67% when one person’s notes are rounded the same way. The orange marks catch about half of the notes that neither person agreed with, so listen once through as well. Steady noise 20 dB below the voice made no difference. At 10 dB the score fell to 65%. `scripts/hum-accuracy.ts` repeats these measurements with [Vocadito](https://zenodo.org/records/5557945) by Rachel Bittner and others (CC BY 4.0), which isn’t part of Forma.

## Play with session players

Choose **Session players** under the track list, or **+ → Session players**. Pick a style, choose who plays, and click **Add the band**. In an empty song, **Full song** also lays out an intro, verses, choruses, a bridge and an outro.

The players follow the chord track, key, tempo, time signature and markers. Change a chord and everyone changes with it. A marker named Chorus or Drop lifts the band. Intro, Breakdown and Outro thin it out. The bass locks to the kick drum and shares the drummer’s swing. Keys and guitar make room for a track named Vocal or Lead.

Double-click a player’s region to open **Player**.

| Control | What it does |
| --- | --- |
| Pad | Up is louder, right is busier. Arrow keys work too. |
| Groove | Four versions of each style |
| Fills, Swing, Feel, Human, Chords | How they play. Chords adds sevenths and ninths that fit the key. |
| Bars | Select one or more bars, then **Redo** them or **Keep as is** |
| New take | Same style, played again |
| Edit notes | Opens the piano roll. A bar you change by hand is marked with a hand and stays yours, while the player keeps following the song around it. |
| Turn into notes | Stops following and leaves an ordinary region |

Drag a region’s right edge to have the player keep going. Double-click an empty spot on their track for another region.

## Compare a take or a sound

Use the instrument icon in the track header to open the instrument, pads, sampler or audio editor. Click **FX** to audition [insert effects](FX.md) from the same header.

Save an arrangement with **File → Version history**. Later, use **Recover part**, choose a track or a single region and click **Copy as muted track**. The copy keeps its original beat. Unmute or solo to listen. Undo removes the copy. Music snapshots are local to this browser.

## Make an instrument from a clip

Select audio and choose **Audio → Sampler**, right-click the region and choose **Play in Sampler**, or click a result name in Sounds and choose **Play as instrument**. The original region stays in place. The new track uses the trimmed source and its direction. To print pitch correction, gain, fades or inserts first, choose **Bounce to audio** in the track’s three-dot menu. Bouncing adds a rendered track and mutes its source. Trim the bounced region before sampling it.

| Mode | Keyboard behavior |
| --- | --- |
| Classic | Transposes around the root note. Release the key to end the note. |
| One shot | Plays through to the end even after key release. |
| Loop | Repeats the selected section while a key is held. |
| Grains | Loops a three-second texture of overlapping sample fragments. Set Grain in milliseconds, Scatter for variation and Scan for movement through the trimmed source. A negative scan moves backward. Zero holds position. |
| Slice | Each consecutive semitone triggers a different slice at the source pitch. |

Drag the two lime handles to trim. In Slice mode, choose even divisions or **Detect hits** for a transient-based starting point. Click the waveform to add a cut, drag a line to adjust it, or right-click to remove it. Up to 64 slices fit on successive keys from the root. Try the pads, a MIDI controller, or the computer keyboard starting with A at C4. The Instrument tab changes the envelope and filter. Recorded notes and sample mappings save together.

To turn your cuts into a playable phrase, stop in an empty part of the sampler track with centered pitch bend and click **Slices to MIDI**. The piano roll opens with one note per slice, timed to the sample even across tempo changes. Move or repeat the notes to remix it. The notes play the current mapping, so changing the cuts later changes what you hear. Undo removes the phrase without touching the original recording.

## Record and edit

1. Click the tempo readout and tap along to set the pace. Shift-drag on the ruler for a recording range. Arm the starting track, or leave all tracks unarmed to start on the selected track.
2. Press **R**. An armed track starts recording right away with your last settings. Otherwise, or after a right-click on the red button, the settings open. Choose a one- or two-bar count-in for a cue. **From playhead** continues until you press Space. **Punch into loop** records one pass between the loop boundaries and stops. Stop during count-in to cancel. A take that overlaps existing material gets its own track. During MIDI recording, click an instrument track to send new notes there. Held notes finish on the track where they began. Stop commits the parts together and one Undo removes the whole pass. Selecting another track leaves a microphone take on its original input.
3. In the settings, **Choose and test an input** picks your microphone or audio interface and shows its level. **Automatic** keeps the side that has something plugged in; choose an input or stereo yourself if you prefer. Takes are named after their track, such as *Lead Vocal take 2*.
   - Sound needs a moment to leave the computer and come back in. Forma moves each take earlier by that **Delay**, so it lands on the beat you heard. The browser's estimate is used until you click **Measure** and let the microphone hear the speakers. It is remembered for each input.
   - Takes are kept without loss on your computer until the song holds about 60 MB of recordings. After that, new takes are high-quality compressed copies, so there is room for many more. In a song on a server they are high-quality compressed copies, to save room.
   - A shared session holds less sound than your computer. If a song is too big for one, Forma shares smaller copies of its long recordings and keeps the originals in **Version history**.
4. Record one voice at a time with headphones. Choose **Pitch** for key-aware correction, hard tune, manual note targets and optional [headphone monitoring](TUNING.md). The original performance remains available.
5. Use [Flex](FLEX.md) to detect tempo, fit an audio region to bars, align transients or normalize it. Use [Takes](TAKES.md) to assemble a performance from the best phrases of multiple recordings.
6. For keyboard parts, try the [MIDI FX](MIDI-TOOLS.md) preview before changing the notes. The piano roll and drum sequencer provide individual note editing.
7. In [Effects](FX.md), choose the current track or Master and add up to 16 inserts per rack. Drag to reorder, bypass individual units or save a chain. **Channel** opens the EQ, sends and basic mix controls.

## Try a different arrangement

Press **M** at the desired bar to label a section. Click the marker to jump back. Double-click to rename it, change its color, move it or delete it.

Click the grid beside **Tracks**. Each row lists a track’s clips in time order. A scene launches clips in the same column, so clips need not start at the same time in the original song. Use **Clear** to begin with silence. Launch a cell, then add more. During playback a flashing cell comes in on the next bar. Click an active cell to silence its row on that boundary. Right-click a cell to edit its source region.

The grid rehearses locally in 64-bar cycles. It loops clips from the launch bar. Short hits under half a beat retrigger once per bar. The grid ignores arrangement volume automation and individual region mutes while auditioning. The mixer’s mute and solo buttons still apply. Editing a source clip or mixer setting changes the shared project.

**Append scene** writes the selected combination, including queued cells, to the end of the song for the chosen number of bars. It sets the loop to the new section and returns to the timeline. This captures a repeating combination from its start. It does not record the history of your live switching. Undo removes the addition. Recording or exporting uses the arrangement.

## Finish the song

Use [Assistant](ASSISTANT.md) to try edits in plain English. For example, select a vocal and ask “Slice this into 8 pieces” or “Hard tune this to the song key”. Use **Undo edit** to reverse a change. **Export → Forma project** saves an editable copy. **Master the song first** finishes it in one step, so it is loud and even everywhere. **Stereo WAV** renders a song with effect tails or an exact loop at 44.1 or 48 kHz. [Mastering and export](MASTERING.md) explains bit depth, loudness and peak protection. Keep a full project backup even when you export stems or MIDI.

### Pasting on the Music timeline

Paste snaps to the arrangement grid and keeps the timing and lanes of a
copied block together. If a region blocks the paste, the block moves to the
next position that fits. With audio, regular Paste can trim an earlier clip
tail at the new hit without changing its source file. Muted or zero-gain
clips, tempo-warped clips, and cuts that would reshape an existing fade are
protected. Choose **Arrange →
Paste with audio overlap** to let both samples finish. One Undo reverses
the whole paste, including any tail trims.
